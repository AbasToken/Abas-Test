// Shared by the Orders page and its page for other chains: showing mined addresses, reading contract code, and choosing what to launch.
"use strict";
// What the time estimates assume: one RTX 5070 running the B0x miner at full load, measured 2026-12-26.
// GHS: tries a second at our own launcher's addresses. PERM_GHS: Keccak permutations a second on vanity-wallet
// (recipe) addresses, which take `weight` permutations per try (a Safe: 3), so a wallet's try costs weight / PERM_GHS.
const GHS = 0.575, PERM_GHS = 0.83, GPU_NAME = "one RTX 5070";
const DAY = 86400;
// No short-term cache: a read made just before a transaction must not be reused just after it
const reader = rpcProvider();
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function link(path, text) {
  if (!EXPLORER) return el("span", "addr", text);
  const a = el("a", "addr", text); a.href = EXPLORER + path; a.target = "_blank"; a.rel = "noopener"; a.style.color = "inherit"; return a;
}
const short = (a) => a.slice(0, 8) + "..." + a.slice(-6);
const eth = (wei) => ethers.formatEther(wei).replace(/\.0$/, "") + " " + CURRENCY;
function plural(n, unit) { return n + " " + unit + (n === 1 ? "" : "s"); }
function span(seconds) {
  for (const [unit, size] of [["year", 31557600], ["day", DAY], ["hour", 3600], ["minute", 60]]) {
    if (seconds >= size) { const n = seconds / size; return plural(n < 10 ? Number(n.toFixed(1)) : Math.round(n), unit); }
  }
  return seconds < 1 ? "under a second" : plural(Math.round(seconds), "second");
}
const bitsOf = (mask) => mask.toString(2).split("1").length - 1;
const aboutSpan = (s) => (s < 1 ? "" : "about ") + span(s);
/** average seconds to find a pattern of `bits` fixed bits; `weight` > 1 for a vanity wallet's address */
const secondsFor = (bits, weight = 1) => (weight > 1 ? (2 ** bits * weight) / (PERM_GHS * 1e9) : 2 ** bits / (GHS * 1e9));

/** The 40 digits of a mask and pattern as text, with the free ones as dots and the fixed ones highlighted */
function patternNode(mask, pattern) {
  const m = mask.toString(16).padStart(40, "0"), p = pattern.toString(16).padStart(40, "0");
  const out = el("span", "", "0x");
  for (let i = 0; i < 40; i++) {
    const fixed = m[i] === "f", part = m[i] !== "0" && !fixed;
    out.append(fixed ? el("b", "fixed", p[i]) : part ? el("b", "fixed", "?") : "·");
  }
  return out;
}

/** What can be read from Solidity creation code, or null if it has no compiler stamp.
 *  Version: from the stamp Solidity puts in every contract. Arguments: a constructor that takes any starts by pushing the
 *  code's own length and subtracting it from the total size, so that number is exactly where the arguments begin. */
function inspectCode(code) {
  const hex = code.slice(2).toLowerCase(), size = hex.length / 2; let length = size, takesArgs = false;
  for (const m of hex.slice(0, 240).matchAll(/(?=(61[0-9a-f]{4}|62[0-9a-f]{6})(?:..){0,4}?38(?:..){0,3}?03)/g)) {
    const n = parseInt(m[1].slice(2), 16);
    if (m.index % 2 === 0 && n > 64 && n <= size && (size - n) % 32 === 0) { length = n; takesArgs = true; break; }
  }
  let version = null;
  for (const m of hex.slice(0, length * 2).matchAll(/64736f6c6343([0-9a-f]{6})([0-9a-f]{4})/g)) {
    const start = m.index + 18 - parseInt(m[2], 16) * 2;
    if (m.index % 2 === 0 && start >= 0 && /^a[1-4]/.test(hex.slice(start, start + 2))) version = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).join(".");
  }
  return version && { version, full: SOLC_VERSIONS[version] || "v" + version, takesArgs, args: hex.slice(length * 2) };
}

/** A best guess at what encoded arguments say. The types are not in the code, so this can only show what they look like. */
function guessArgs(args) {
  const words = args.match(/.{64}/g) || [], out = []; let heads = words.length;
  for (let i = 0; i < Math.min(words.length, heads); i++) {
    const v = BigInt("0x" + words[i]), at = Number(v / 32n);
    if (v % 32n === 0n && v > 0n && at > i && at < words.length) { // points at something longer further on, such as text
      const size = BigInt("0x" + words[at]);
      if (size <= BigInt((words.length - at - 1) * 32)) {
        heads = Math.min(heads, at);
        const bytes = words.slice(at + 1).join("").slice(0, Number(size) * 2);
        let text = null; try { text = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes.match(/../g) || [], (b) => parseInt(b, 16))); } catch {}
        out.push(text !== null && !/[\x00-\x08\x0e-\x1f]/.test(text) ? `text "${text.slice(0, 80)}"` : plural(Number(size), "byte") + " of data or a list"); continue;
      }
    }
    if (v >> 160n === 0n && v >> 88n > 0n) { const a = ethers.getAddress("0x" + words[i].slice(24)); out.push("address " + a + (App.user && same(a, App.user) ? " (your wallet)" : "")); }
    else out.push(v < 10n ** 15n ? "number " + v : v >> 200n ? "0x" + words[i] : `number ${v} (${ethers.formatEther(v)} with 18 decimals)`);
  }
  return out;
}

/** True if this looks like the code of a deployed contract. Solidity's creation code has the contract's own code inside it. */
const looksDeployed = (code) => !!inspectCode(code) && !/fe60[0-9a-f]{2}(80){0,3}60405[0-9a-f]/.test(code);

/** Fills `box` with what can be read from creation code, and what looks wrong with it */
function showCodeInfo(box, code) {
  clearStatus(box);
  const found = inspectCode(code);
  if (!found) return setStatus(box, "info", "Could not read a compiler version or constructor arguments from this code. That is fine if it was not built with Solidity, or if its metadata was switched off.");
  if (looksDeployed(code)) return setStatus(box, "error", `Solidity ${found.version}. This looks like the code of a contract that is already deployed, not its creation code. Its constructor would not run, so it cannot have constructor arguments. Paste the creation code (your compiler calls it bytecode, not deployedBytecode).`);
  setStatus(box, "info", "Solidity " + found.version + ".");
  if (found.takesArgs && !found.args) return setStatus(box, "warn", `Solidity ${found.version}. This contract's constructor needs arguments, and there are none on the end of the code. Add them, encoded, before you go on.`);
  if (!found.args) { box.append(el("br"), "Its constructor takes no arguments."); return; }
  box.append(el("br"), `Constructor arguments found (${found.args.length / 2} bytes). In plain words they look like:`);
  const list = el("ul"); list.style.margin = "6px 0 0"; list.style.paddingLeft = "18px";
  for (const t of guessArgs(found.args)) list.append(el("li", "", t));
  box.append(list);
  const raw = el("div", "preview", found.args); raw.id = "codeArgs"; raw.style.margin = "6px 0"; raw.style.maxHeight = "96px"; raw.style.overflowY = "auto";
  const copy = el("button", "secondary small", "Copy for Etherscan");
  copy.addEventListener("click", async () => { try { await navigator.clipboard.writeText(found.args); copy.textContent = "Copied"; } catch { getSelection().selectAllChildren(raw); } });
  const how = el("div", "", "Etherscan wants this encoded version, not the words, and without 0x in front:"); how.style.marginTop = "8px";
  box.append(how, raw, copy);
}

/** Pasted creation code, cleaned up, or what is wrong with it */
function cleanCode(text, limit) {
  let code = text.replace(/\s+/g, "");
  if (code && !code.startsWith("0x")) code = "0x" + code;
  if (code.includes("__$")) return { error: "This code has an unlinked library. Link it first." };
  if (!ethers.isHexString(code) || code.length % 2 || code.length < 10) return { error: "Paste the contract's creation code as hex." };
  if ((code.length - 2) / 2 > limit) return { error: `This code is over the ${limit.toLocaleString("en-US")} byte limit${limit < 49152 ? " here. Launch it normally first, then use a fixed proxy to it" : ""}.` };
  return { code: code.toLowerCase(), label: "Your own contract" };
}

/** The creation code of a simple token with these details */
function tokenCode({ name, symbol, supply, owner }) {
  name = name.trim(); symbol = symbol.trim(); owner = owner.trim();
  const amount = parseAmount(supply.replace(/,/g, ""), 18);
  if (!name || !symbol) return { error: "Enter the token's name and symbol." };
  if (amount <= 0n) return { error: "Enter the total supply." };
  if (!ethers.isAddress(owner) || BigInt(owner) === 0n) return { error: "Enter the owner's address." };
  const args = ethers.AbiCoder.defaultAbiCoder().encode(["string", "string", "address", "uint256"], [name, symbol, owner, amount]);
  return { code: SIMPLE_TOKEN_CODE + args.slice(2), label: `${name} (${symbol})` };
}

/** Many reads in few requests: through Multicall3 where the chain has it, one by one where it does not.
 *  Each item is [contract, method, ...args]. Gives each result (as contract.method would), or null where a read failed.
 *  Public RPCs limit how many requests a visitor makes, so pages that read a lot use this. */
const multicallHere = new WeakMap();
async function batchRead(provider, items, size = 100) {
  if (!multicallHere.has(provider)) multicallHere.set(provider, provider.getCode(MULTICALL3).then((c) => c !== "0x", () => false));
  const one = async ([c, method, ...args]) => { try { return await c[method](...args); } catch { return null; } };
  if (!(await multicallHere.get(provider))) {
    const out = [];
    for (let i = 0; i < items.length; i += 20) out.push(...await Promise.all(items.slice(i, i + 20).map(one)));
    return out;
  }
  const mc = new ethers.Contract(MULTICALL3, MULTICALL_ABI, provider), out = [];
  for (let i = 0; i < items.length; i += size) {
    const part = items.slice(i, i + size);
    const res = await mc.aggregate3.staticCall(part.map(([c, method, ...args]) => ({ target: c.target, allowFailure: true, callData: c.interface.encodeFunctionData(method, args) })));
    res.forEach((r, k) => {
      const [c, method] = part[k];
      if (!r.success) return out.push(null);
      try { const d = c.interface.decodeFunctionResult(method, r.returnData); out.push(d.length === 1 ? d[0] : d); } catch { out.push(null); }
    });
  }
  return out;
}

/* ---------- loading a compiled contract, with a box for each constructor argument ---------- */

/** Reads a file a compiler wrote: Foundry (out/X.sol/X.json), Hardhat (artifacts/...json), solc's combined output, our
 *  order files, or plain hex. Gives { bytecode, abi (or null), name }. */
function readArtifact(text, fileName = "") {
  text = text.trim();
  if (!text.startsWith("{")) return { bytecode: text.replace(/\s+/g, ""), abi: null, name: fileName };
  const j = JSON.parse(text);
  const bytecode = j.bytecode?.object ?? j.bytecode ?? j.evm?.bytecode?.object ?? j.code ?? j.creationCode ?? j.bin;   // creationCode: this site's launch backups
  if (typeof bytecode !== "string" || !bytecode) throw new Error("No creation code in that file. Foundry keeps it in out/<File>.sol/<Contract>.json, Hardhat in artifacts/.");
  return { bytecode: bytecode.startsWith("0x") ? bytecode : "0x" + bytecode, abi: Array.isArray(j.abi) ? j.abi : null, name: j.contractName || fileName.replace(/\.json$/, "") };
}

/** One value typed by a person, as the ABI coder wants it for `type` */
function parseArg(type, text) {
  text = text.trim();
  if (/\[\d*\]$/.test(type) || type.startsWith("tuple")) { try { return JSON.parse(text); } catch { throw new Error(`Write the ${type} as JSON, like ["0x...", "0x..."]`); } }
  if (type === "bool") { if (!/^(true|false)$/i.test(text)) throw new Error("Write true or false"); return /^true$/i.test(text); }
  if (type === "address") { if (!ethers.isAddress(text)) throw new Error("Not an address"); return text; }
  if (/^u?int/.test(type)) { if (!/^-?\d+$/.test(text.replace(/[_,]/g, ""))) throw new Error("Write a whole number, in the smallest unit (for 18 decimals, 1 token = 1000000000000000000)"); return BigInt(text.replace(/[_,]/g, "")); }
  if (/^bytes/.test(type)) { if (!ethers.isHexString(text)) throw new Error("Write it as hex, starting with 0x"); return text; }
  return text; // string
}

/** An "Upload your contract" button for a code box. It takes the contract's .sol file (compiled here: see compile.js) or
 *  the JSON a compiler wrote, shows a box for each constructor argument, and keeps the code box filled with the code plus
 *  the encoded arguments. `changed` runs after every update. Gives { source() }: for a compiled .sol, what publishing the
 *  source needs ({ input, compiler, id }), while the code box still holds that code. */
function addArtifactLoader(area, changed, place = area) {
  const wrap = el("div"), btn = el("button", "secondary small", "Upload your contract"); btn.type = "button";
  const note = el("div", "small-note");
  note.append(el("b", "", "Your contract's .sol file"), " works: this page compiles it, here in your browser, and fetches OpenZeppelin and other npm imports by itself. If it imports your own other files, choose them too.", el("br"),
    "Or the JSON file your tool wrote when it compiled the contract: Foundry's ", el("code", "", "out/Name.sol/Name.json"), ", Hardhat's ", el("code", "", "artifacts/contracts/Name.sol/Name.json"), ".");
  const opts = el("details"), evm = el("select"), runs = el("input");
  for (const [v, t] of [["paris", "paris: runs on every chain"], ["shanghai", "shanghai"], ["cancun", "cancun"], ["prague", "prague"]]) { const o = el("option", "", t); o.value = v; evm.append(o); }
  runs.type = "text"; runs.inputMode = "numeric"; runs.value = "200"; runs.setAttribute("aria-label", "Optimizer runs");
  const l1 = el("label", "", "EVM version"), l2 = el("label", "", "Optimizer runs (0 for off)"); l1.append(evm); l2.append(runs);
  opts.append(el("summary", "", "Compiler settings, for a .sol file"), l1, l2, el("div", "small-note", "The Solidity version comes from the contract's pragma line: the newest one it allows."));
  const fields = el("div"), progress = el("div", "small-note");
  // The compiler is about 9 MB: a bar shows it coming in, the first time
  const dl = el("div", "download hidden"), dlText = el("div", "small-note"), bar = el("progress"); bar.max = 1; bar.value = 0; dl.append(dlText, bar);
  wrap.style.marginBottom = "10px"; wrap.append(btn, note, opts, dl, progress, fields); place.before(wrap);
  const mb = (n) => (n / 1e6).toFixed(1);
  const showDownload = (got, total, version) => {
    dl.classList.remove("hidden"); bar.max = total; bar.value = got;
    dlText.textContent = got >= total ? `Solidity ${version} compiler downloaded (${mb(got)} MB). Checking it...` : `Downloading the Solidity ${version} compiler, once: ${mb(got)} of about ${mb(total)} MB`;
  };
  let art = null;

  btn.addEventListener("click", async () => {
    const files = await new Promise((ok) => { const i = el("input"); i.type = "file"; i.multiple = true; i.accept = ".sol,.json,.txt,.bin,.hex"; i.addEventListener("change", () => ok([...i.files])); i.addEventListener("cancel", () => ok([])); i.click(); });
    if (!files.length) return;
    fields.textContent = ""; progress.textContent = ""; art = null;
    try {
      const sol = files.filter((f) => /\.sol$/i.test(f.name));
      if (sol.length) {
        btn.disabled = true;
        const texts = Object.fromEntries(await Promise.all(sol.map(async (f) => [f.name, await f.text()])));
        const r = Number(runs.value.trim() || "200");
        const built = await compileSolidity(texts, { evmVersion: evm.value, runs: Number.isInteger(r) && r >= 0 ? r : 200 }, (t) => (progress.textContent = t), showDownload);
        dl.classList.add("hidden");
        const guess = built.contracts.find((c) => sol[0].name.replace(/\.sol$/i, "") === c.name) || built.contracts[built.contracts.length - 1];
        const id = built.contracts.length === 1 ? guess.id : await askChoice(progress, "Which contract will you launch?", built.contracts.map((c) => c.id), guess.id);
        if (!id) { progress.textContent = ""; return; }
        const c = built.contracts.find((x) => x.id === id);
        art = { bytecode: c.bytecode, abi: c.abi, name: c.name, source: { input: built.input, compiler: built.compiler, id, ...(Object.keys(built.libraries || {}).length ? { libraries: built.libraries } : {}) } };
        progress.textContent = `Compiled ${c.name} with Solidity ${built.compiler.replace(/^v/, "")}, EVM ${evm.value}, optimizer ${r > 0 ? r + " runs" : "off"}${built.checked ? " (the compiler matched soliditylang.org's published fingerprint)" : ""}${Object.keys(built.libraries || {}).length ? ", with " + Object.entries(built.libraries).map(([k, v]) => `${k} ${v}`).join(", ") : ""}. The page keeps the source and these settings, to publish the source later.`;
      } else art = readArtifact(await files[0].text(), files[0].name);
    } catch (e) { progress.textContent = ""; dl.classList.add("hidden"); fields.append(el("div", "status show error", errorText(e))); return; }
    finally { btn.disabled = false; }
    const inputs = (art.abi || []).find((x) => x.type === "constructor")?.inputs || [];
    const boxes = inputs.map((p, i) => {
      const l = el("label", "", `${p.name || "argument " + (i + 1)} (${p.type})`), b = el("input", "ctor-arg"); b.type = "text"; b.autocomplete = "off"; b.spellcheck = false;
      b.placeholder = p.type === "address" ? "0x..." : /int/.test(p.type) ? "a whole number" : p.type === "bool" ? "true or false" : /\[|tuple/.test(p.type) ? "JSON" : "";
      if (p.type === "address" && /owner|admin|recipient|to$/i.test(p.name || "") && App.user) b.value = App.user;
      l.append(b); fields.append(l); return [p, b];
    });
    const err = el("div", "small-note"); fields.append(err);
    const update = () => {
      err.textContent = ""; err.style.color = "";
      try {
        const args = boxes.length ? ethers.AbiCoder.defaultAbiCoder().encode(inputs.map((p) => (p.type.startsWith("tuple") ? ethers.ParamType.from(p).format() : p.type)), boxes.map(([p, b]) => parseArg(p.type, b.value))).slice(2) : "";
        area.value = art.bytecode + args;
        if (boxes.length) err.textContent = "The code box below has your contract's code with these arguments on the end.";
      } catch (e) { area.value = art.bytecode; err.textContent = "Arguments: " + (e.shortMessage || e.message); err.style.color = "var(--red)"; }
      changed?.();
    };
    for (const [, b] of boxes) b.addEventListener("input", update);
    if (!art.abi) fields.append(el("div", "small-note", "This file has no ABI, so add any constructor arguments to the code yourself, encoded."));
    update();
  });
  const current = () => !!art && area.value.toLowerCase().startsWith(art.bytecode.toLowerCase());
  return { source: () => (current() && art.source ? art.source : null), name: () => (current() && art.name ? art.name : null) };
}

/** A Copy button for the text of `node`, placed after it */
function addCopy(node, label = "Copy") {
  const b = el("button", "secondary small", label); b.type = "button"; b.style.marginTop = "6px";
  b.addEventListener("click", async () => { try { await navigator.clipboard.writeText(node.textContent); b.textContent = "Copied"; setTimeout(() => (b.textContent = label), 1500); } catch { getSelection().selectAllChildren(node); } });
  node.after(b); return b;
}

/** Asks for one value inside the page, just after `after`: gives the text, or null if cancelled.
 *  Used instead of prompt(), which looks out of place and which some wallets' built-in browsers block. */
function askInline(after, label, placeholder = "", value = "") {
  document.querySelectorAll(".ask").forEach((x) => x.querySelector("button.secondary")?.click()); // one question at a time
  return new Promise((done) => {
    const box = el("div", "ask"), l = el("label", "", label), row = el("div", "ask-row"), i = el("input");
    i.type = "text"; i.placeholder = placeholder; i.value = value; i.autocomplete = "off"; i.inputMode = "decimal";
    i.setAttribute("aria-label", label);
    const ok = el("button", "primary small", "OK"), no = el("button", "secondary small", "Cancel");
    const finish = (v) => { box.remove(); done(v); };
    ok.addEventListener("click", () => finish(i.value.trim() || null)); no.addEventListener("click", () => finish(null));
    i.addEventListener("keydown", (e) => { if (e.key === "Enter") ok.click(); if (e.key === "Escape") no.click(); });
    row.append(i, ok, no); box.append(l, row); after.after(box); i.focus();
  });
}

/** Asks yes or no inside the page, just after `after`. Gives true or false. Used instead of confirm(). */
function askConfirm(after, text, yes = "Yes") {
  document.querySelectorAll(".ask").forEach((x) => x.querySelector("button.secondary")?.click());
  return new Promise((done) => {
    const box = el("div", "ask confirm status show warn"), row = el("div", "ask-row");
    const ok = el("button", "primary small", yes), no = el("button", "secondary small", "Cancel");
    const finish = (v) => { box.remove(); done(v); };
    ok.addEventListener("click", () => finish(true)); no.addEventListener("click", () => finish(false));
    row.style.marginTop = "8px"; row.append(ok, no); box.append(el("div", "", text), row); after.after(box); ok.focus();
  });
}

/** Like askInline, with a list to choose from: gives the choice, or null if cancelled */
function askChoice(after, label, options, chosen) {
  document.querySelectorAll(".ask").forEach((x) => x.querySelector("button.secondary")?.click());
  return new Promise((done) => {
    const box = el("div", "ask"), row = el("div", "ask-row"), pick = el("select");
    for (const o of options) { const x = el("option", "", o); x.value = o; x.selected = o === chosen; pick.append(x); }
    pick.style.margin = "0"; pick.setAttribute("aria-label", label);
    const ok = el("button", "primary small", "OK"), no = el("button", "secondary small", "Cancel");
    const finish = (v) => { box.remove(); done(v); };
    ok.addEventListener("click", () => finish(pick.value)); no.addEventListener("click", () => finish(null));
    row.append(pick, ok, no); box.append(el("label", "", label), row); after.after(box); pick.focus();
  });
}

/* ---------- choosing what to launch at an address that can hold any contract ---------- */

const ANY_CODE_LIMIT = 24576;
const LAUNCH_KINDS = {
  fixed: ["Fixed proxy to a contract you already deployed", "A tiny contract that passes every call on to yours, for good. Works with a contract of any size."],
  upgradeable: ["Upgradeable proxy to a contract you already deployed", "The same, but its owner can replace the contract behind it at any time. People who use it have to trust that owner."],
  code: ["Real code, no proxy", "Your whole contract sits at the address. Its constructor runs normally, with its arguments."],
  token: ["A simple token", "A plain token with 18 decimals, as real code. The supply is fixed: nobody can ever create more."],
  safe: ["A Safe (multisig)", "A real Safe (safe.global) at this address: the same code as one Safe's factory makes, set up with your owners in the same transaction, so nobody can do it first. It works in the Safe app and Den like any other Safe."],
  coinbase: ["A Coinbase Smart Wallet", "A real Coinbase Smart Wallet at this address: the same code as Coinbase's factory makes, with these owners, set up in the same transaction. Any owner can use it, and add more owners (passkeys too) later."],
  kernel: ["A ZeroDev Kernel smart account", "A real Kernel 3.1 account at this address: the same code as ZeroDev's factory makes, with ZeroDev's standard signer check and this owner, set up in the same transaction."],
  nft: ["An NFT account (ERC-6551)", "A wallet that belongs to one NFT: whoever holds the NFT controls it, and it moves with the NFT. The same code as the ERC-6551 registry makes (Tokenbound's AccountV3 unless you name other account code). Nothing to set up."],
};

/* Smart wallets at a launched address: src/web/ProxyAtAddress.sol (compiled for paris, so it runs on every chain). Its
 * constructor stores the implementation where the wallet's proxy looks (Safe: slot 0; Coinbase, Kernel: ERC-1967), runs
 * the wallet's own set-up call by delegatecall, and leaves the code the wallet's own factory leaves. Each is compared byte
 * for byte with its factory's wallet on a mainnet fork (test/ProxyAtAddress.t.sol). */
const PROXY_AT_CODE = "0x6080604052610247803803806100148161009c565b9283398101608082820312610081578151602083015190926001600160a01b03821682036100815760408101516001600160401b038111610081578361005b9183016100e1565b60608201519093906001600160401b0381116100815761007b92016100e1565b926101ae565b600080fd5b634e487b7160e01b600052604160045260246000fd5b6040519190601f01601f191682016001600160401b038111838210176100c157604052565b610086565b6001600160401b0381116100c157601f01601f191660200190565b81601f82011215610081578051906101006100fb836100c6565b61009c565b92828452602083830101116100815760005b82811061012757505060206000918301015290565b80602080928401015182828701015201610112565b1561014357565b60405162461bcd60e51b815260206004820152601660248201527f4e6f20696d706c656d656e746174696f6e2068657265000000000000000000006044820152606490fd5b3d156101a9573d9061019c6100fb836100c6565b9182523d6000602084013e565b606090565b91909183511561020e576001600160a01b0383166101cf575b835160208501f35b82906101dd823b151561013c565b55805180156101c7576000926020849301905af46101f9610188565b90156102065780806101c7565b602081519101fd5b60405162461bcd60e51b815260206004820152601060248201526f4e6f20636f646520746f206c6561766560801b6044820152606490fdfe";
const ERC1967_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const solady1967 = (impl) => ethers.concat(["0x603d3d8160223d3973", impl, "0x60095155f3363d3d373d3d363d7f360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc545af43d6000803e6038573d6000fd5b3d6000f3"]);
const proxyAt = (slot, impl, init, runtime) => PROXY_AT_CODE + ethers.AbiCoder.defaultAbiCoder().encode(["bytes32", "address", "bytes", "bytes"], [slot, impl, init, runtime]).slice(2);
/** What a creation code leaves behind, worked out on this chain without sending anything */
async function runtimeOf(creation) {
  const r = await reader.call({ data: creation });
  if (!r || r === "0x") throw new Error("Could not work out the wallet's code on this network.");
  return r;
}
function launchOwners(text, what = "owner") {
  const list = text.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  if (!list.length) throw new Error(`Name the ${what}s.`);
  const bad = list.find((x) => !ethers.isAddress(x) || BigInt(x) === 0n);
  if (bad) throw new Error(`"${bad}" is not a wallet address.`);
  if (new Set(list.map((x) => x.toLowerCase())).size !== list.length) throw new Error(`An ${what} is named twice.`);
  return list.map((x) => ethers.getAddress(x.toLowerCase()));
}
async function needCode(a, what) { if ((await reader.getCode(a)) === "0x") throw new Error(`${what} is not on this network.`); }
const SAFE_LAUNCH_VERSIONS = {
  v150l2: ["Safe 1.5.0 L2 (newest; every chain, Ethereum included)", "0x14F2982D601c9458F93bd70B218933A6f8165e7b", "0xEdd160fEBBD92E350D4D398fb636302fccd67C7e", "0x3EfCBb83A4A7AfcB4F68D501E2c2203a38be77f4"],
  v150: ["Safe 1.5.0 (newest; Ethereum, a little less gas per transaction)", "0x14F2982D601c9458F93bd70B218933A6f8165e7b", "0xFf51A5898e281Db6DfC7855790607438dF2ca44b", "0x3EfCBb83A4A7AfcB4F68D501E2c2203a38be77f4"],
  v141l2: ["Safe 1.4.1 L2 (every chain, Ethereum included)", "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67", "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762", "0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99"],
  v141: ["Safe 1.4.1 (Ethereum, a little less gas per transaction)", "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67", "0x41675C099F32341bf84BFc5382aF534df5C7461a", "0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99"],
  v130l2: ["Safe 1.3.0 L2 (older)", "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2", "0x3E5c63644E683549055b9Be8653de26E0B4CD36E", "0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4"],
  v130: ["Safe 1.3.0 (older)", "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2", "0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552", "0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4"],
};
/** The creation code that leaves a set-up Safe where it is launched: { code, label } */
async function safeLaunchCode(ownersText, thresholdText, version) {
  const [name, factory, singleton, fallback] = SAFE_LAUNCH_VERSIONS[version] || SAFE_LAUNCH_VERSIONS.v141l2, short = name.split(" (")[0];
  const owners = launchOwners(ownersText), t = Number(thresholdText);
  if (!Number.isInteger(t) || t < 1 || t > owners.length) throw new Error(`Signatures needed must be 1 to ${owners.length}.`);
  await needCode(factory, short + "'s factory"); await needCode(singleton, short);
  const proxyCreation = await new ethers.Contract(factory, ["function proxyCreationCode() view returns (bytes)"], reader).proxyCreationCode();
  const runtime = await runtimeOf(ethers.concat([proxyCreation, ethers.zeroPadValue(singleton, 32)]));
  const setup = new ethers.Interface(["function setup(address[],uint256,address,bytes,address,address,uint256,address)"])
    .encodeFunctionData("setup", [owners, t, ethers.ZeroAddress, "0x", fallback, ethers.ZeroAddress, 0, ethers.ZeroAddress]);
  return { code: proxyAt(ethers.ZeroHash, singleton, setup, runtime), label: `${short}, ${t} of ${owners.length} owner${owners.length > 1 ? "s" : ""}` };
}
const COINBASE_FACTORY_ADDR = "0x0BA5ED0c6AA8c49038F819E587E2633c4A9F428a", KERNEL_FACTORY_ADDR = "0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419";
const KERNEL_ECDSA_ADDR = "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57", REGISTRY_6551_ADDR = "0x000000006551c19487814612e58FE06813775758", TOKENBOUND_V3_ADDR = "0x41C8f39463A868d3A88af00cd0fe7102F30E44eC";
async function coinbaseLaunchCode(ownersText) {
  const owners = launchOwners(ownersText);
  await needCode(COINBASE_FACTORY_ADDR, "Coinbase's Smart Wallet factory");
  const impl = await new ethers.Contract(COINBASE_FACTORY_ADDR, ["function implementation() view returns (address)"], reader).implementation();
  const init = new ethers.Interface(["function initialize(bytes[])"]).encodeFunctionData("initialize", [owners.map((a) => ethers.AbiCoder.defaultAbiCoder().encode(["address"], [a]))]);
  return { code: proxyAt(ERC1967_SLOT, impl, init, await runtimeOf(solady1967(impl))), label: `Coinbase Smart Wallet, ${owners.length} owner${owners.length > 1 ? "s" : ""}` };
}
async function kernelLaunchCode(ownerText) {
  const [owner] = launchOwners(ownerText); if (launchOwners(ownerText).length > 1) throw new Error("A Kernel account has one owner here.");
  await needCode(KERNEL_FACTORY_ADDR, "ZeroDev's Kernel factory"); await needCode(KERNEL_ECDSA_ADDR, "ZeroDev's signer check");
  const impl = await new ethers.Contract(KERNEL_FACTORY_ADDR, ["function implementation() view returns (address)"], reader).implementation();
  const init = new ethers.Interface(["function initialize(bytes21,address,bytes,bytes,bytes[])"]).encodeFunctionData("initialize", [ethers.concat(["0x01", KERNEL_ECDSA_ADDR]), ethers.ZeroAddress, owner, "0x", []]);
  return { code: proxyAt(ERC1967_SLOT, impl, init, await runtimeOf(solady1967(impl))), label: `ZeroDev Kernel 3.1, owner ${owner.slice(0, 8)}...` };
}
async function nftLaunchCode(tokenText, idText, chainText, implText) {
  if (!ethers.isAddress(tokenText)) throw new Error("Enter the NFT's contract address.");
  let id; try { id = BigInt(idText); } catch { throw new Error("Enter the NFT's token ID, a whole number."); }
  if (idText === "" || id < 0n) throw new Error("Enter the NFT's token ID, a whole number.");
  const chainId = BigInt(chainText || CONFIG.chainId); if (chainId <= 0n) throw new Error("Enter the chain ID the NFT lives on.");
  const impl = implText || TOKENBOUND_V3_ADDR; if (!ethers.isAddress(impl)) throw new Error("The account code is not an address.");
  await needCode(impl, "That account code");
  const token = ethers.getAddress(tokenText.toLowerCase());
  // the ERC-6551 account code (what the registry leaves, with salt 0): it reads the NFT from its own last bytes
  const runtime = ethers.concat(["0x363d3d373d3d3d363d73", ethers.getAddress(impl.toLowerCase()), "0x5af43d82803e903d91602b57fd5bf3", ethers.ZeroHash,
    ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address", "uint256"], [chainId, token, id])]);
  return { code: proxyAt(ethers.ZeroHash, ethers.ZeroAddress, "0x", runtime), label: `NFT account for token ${id} of ${token.slice(0, 8)}...` };
}

// Tested on Sepolia 2026-12-17: contracts launched by the loader cannot be verified directly, but show as a Similar Match
const COPY_HELP = "After it launches, this page helps publish its source code: keep your Standard-JSON input file (your compiler or tool writes it when it builds). Sourcify checks this contract directly. Etherscan needs one normal copy of it verified, which the page can launch for you.";

/* Burning an address on a chain: a contract of one byte (INVALID) goes there, so every call to it fails, ETH sent to it
 * too, and nothing else can ever be put at that address on that chain. Paris-safe creation code: PUSH1 fe PUSH1 0
 * MSTORE8 PUSH1 1 PUSH1 0 RETURN. Done per chain: a key that leaks can still launch on chains not burned. */
const BURN_CODE = "0x60fe60005360016000f3";
const isBurned = (code) => code === "0xfe";
const BURN_WARNING = "Burning puts an empty contract at this address on this chain: nobody, you included, can ever launch anything here, and anything sent to it is lost. Only this chain: do it on every chain you care about.";

/** A form for choosing a contract. `read()` gives { code, label, value } after checking it, or throws what is wrong. */
function launchForm() {
  const box = el("div", "launch-form"), inputs = {}, parts = {};
  const field = (into, key, label, placeholder, value = "") => {
    const l = el("label", "", label), i = el("input"); i.type = "text"; i.autocomplete = "off"; i.spellcheck = false; i.placeholder = placeholder; i.value = value; i.dataset.field = key;
    l.append(i); into.append(l); inputs[key] = i; return i;
  };
  const warn = (into, ...text) => { const w = el("div", "status warn show"); w.style.margin = "0 0 10px"; w.append(...text); into.append(w); return w; };
  const pick = el("select"); pick.dataset.field = "kind";
  for (const [key, [name]] of Object.entries(LAUNCH_KINDS)) { const o = el("option", "", name); o.value = key; pick.append(o); }
  const pickLabel = el("label", "", "What will you launch here?"); pickLabel.append(pick);
  const about = el("div", "small-note"); about.style.margin = "0 0 12px"; box.append(pickLabel, about);
  for (const key of Object.keys(LAUNCH_KINDS)) { parts[key] = el("div"); box.append(parts[key]); }

  for (const key of ["fixed", "upgradeable"]) {
    const at = parts[key];
    field(at, key + "To", "Your deployed contract", "0x...");
    if (key === "upgradeable") field(at, "admin", "Owner, who can replace the contract", "0x...", App.user || "");
    field(at, key + "Setup", "Setup call, encoded (optional)", "0x...");
    warn(at, "A proxy cannot use the constructor arguments of the contract behind it. Anything its constructor stored, such as an owner, is ", el("b", "", "not"), " there. Set it up with a function like initialize(...) and put that call above. It runs in the same transaction. If you leave it out, anyone could call it before you.");
  }
  const area = el("textarea"), info = el("div", "status"), codeLabel = el("label", "", "Creation code, with its constructor arguments on the end");
  area.placeholder = "0x6080..."; area.spellcheck = false; area.dataset.field = "code"; info.style.margin = "0 0 10px"; codeLabel.append(area);
  area.addEventListener("input", () => {
    clearStatus(info); if (!area.value.trim()) return;
    const c = cleanCode(area.value, ANY_CODE_LIMIT); if (c.error) setStatus(info, "error", c.error); else showCodeInfo(info, c.code);
  });
  parts.code.append(codeLabel, info);
  const loader = addArtifactLoader(area, () => area.dispatchEvent(new Event("input")), codeLabel);
  warn(parts.code, "Constructor arguments must be encoded and on the end of the code. They cannot be added or changed after launching.");
  warn(parts.code, "Your contract is created by a helper contract, not your wallet. If it gives its supply or ownership to ", el("b", "", "msg.sender"), ", they are lost for good. Pass your wallet as a constructor argument instead.");
  parts.code.append(el("div", "small-note", COPY_HELP));
  field(parts.safe, "safeOwners", "Owners: their wallets, separated by commas", "0x..., 0x...", App.user || "");
  field(parts.safe, "safeThreshold", "Signatures needed", "1", "1");
  { const l = el("label", "", "Safe version"), sel = el("select"); sel.dataset.field = "safeVersion";
    for (const [k, [name]] of Object.entries(SAFE_LAUNCH_VERSIONS)) { const o = el("option", "", name); o.value = k; sel.append(o); }
    l.append(sel); parts.safe.append(l); inputs.safeVersion = sel; }
  parts.safe.append(el("div", "small-note", "The owners and threshold can be changed later in the Safe app, like any Safe's. The same version and owners give the same Safe on every chain you launch it on."));
  field(parts.coinbase, "cbOwners", "Owners: their wallets, separated by commas", "0x..., 0x...", App.user || "");
  field(parts.kernel, "kernelOwner", "Owner: the wallet that signs for it", "0x...", App.user || "");
  field(parts.nft, "nftToken", "NFT contract", "0x..."); field(parts.nft, "nftId", "Token ID", "42");
  field(parts.nft, "nftChain", "The NFT's chain ID", String(Number(CONFIG.chainId)), String(Number(CONFIG.chainId))); field(parts.nft, "nftImpl", "Account code (optional)", "Tokenbound AccountV3");
  field(parts.token, "name", "Token name", ""); field(parts.token, "symbol", "Symbol", ""); field(parts.token, "supply", "Total supply", "1000000"); field(parts.token, "owner", "Owner, who receives the whole supply", "0x...", App.user || "");
  const ethPart = el("div"); box.append(ethPart); field(ethPart, "value", CURRENCY + " to send along (optional)", "0");

  const show = () => { for (const [k, d] of Object.entries(parts)) d.classList.toggle("hidden", k !== pick.value); about.textContent = LAUNCH_KINDS[pick.value][1]; ethPart.classList.toggle("hidden", pick.value === "token"); };
  pick.addEventListener("change", show); show();

  const read = async () => {
    const kind = pick.value, v = (k) => inputs[k].value.trim(), coder = ethers.AbiCoder.defaultAbiCoder();
    let out;
    if (kind === "token") out = tokenCode({ name: v("name"), symbol: v("symbol"), supply: v("supply"), owner: v("owner") });
    else if (kind === "safe") out = await safeLaunchCode(v("safeOwners"), v("safeThreshold"), v("safeVersion"));
    else if (kind === "coinbase") out = await coinbaseLaunchCode(v("cbOwners"));
    else if (kind === "kernel") out = await kernelLaunchCode(v("kernelOwner"));
    else if (kind === "nft") out = await nftLaunchCode(v("nftToken"), v("nftId"), v("nftChain"), v("nftImpl"));
    else if (kind === "code") {
      out = cleanCode(area.value, ANY_CODE_LIMIT);
      if (!out.error && looksDeployed(out.code) && !(await askConfirm(box.lastElementChild, "This looks like the code of a contract that is already deployed. Its constructor would not run, so it cannot have constructor arguments. Use it anyway?", "Use it anyway"))) return null;
      if (!out.error && inspectCode(out.code)?.takesArgs && !inspectCode(out.code).args) out = { error: "This contract's constructor needs arguments. Add them, encoded, on the end of the code." };
    } else {
      const to = v(kind + "To"), setup = v(kind + "Setup") || "0x";
      if (!ethers.isAddress(to)) throw new Error("Enter the address of your deployed contract.");
      if (!ethers.isHexString(setup) || setup.length % 2 || (setup.length > 2 && setup.length < 10)) throw new Error("The setup call must be encoded as hex, starting with 0x.");
      if (await reader.getCode(to) === "0x") throw new Error("There is no contract at that address on this network.");
      if (kind === "fixed") out = { code: FIXED_PROXY_CODE + coder.encode(["address", "bytes"], [to, setup]).slice(2), label: "Fixed proxy to " + short(to) };
      else {
        if (!ethers.isAddress(v("admin")) || BigInt(v("admin")) === 0n) throw new Error("Enter who will own the upgradeable proxy.");
        out = { code: UPGRADEABLE_PROXY_CODE + coder.encode(["address", "address", "bytes"], [to, v("admin"), setup]).slice(2), label: "Upgradeable proxy to " + short(to) };
      }
      if (setup === "0x" && !(await askConfirm(box.lastElementChild, "You left out the setup call. If your contract has one, anyone could make it before you and take control. Launch without it?", "Launch without it"))) return null;
    }
    if (out.error) throw new Error(out.error);
    const text = kind === "token" ? "" : v("value"), value = parseAmount(text, 18);
    if (text && value === 0n && Number(text) !== 0) throw new Error(`Enter a valid amount of ${CURRENCY}.`);
    if (kind === "code" && loader.name()) out.label = loader.name(); // the uploaded contract's own name, not "Your own contract"
    return { ...out, value, ...(kind === "code" && loader.source() ? { source: loader.source() } : {}) };
  };
  return { box, read };
}

/* ---------- what both pages need to launch ---------- */

const LAUNCHER_ABI = [
  "function launch(bytes32,bytes32,bytes) payable returns (address)", "function launchAny(bytes32,bytes32,bytes) payable returns (address)", "function LOADER_HASH() view returns (bytes32)",
  "function released(address) view returns (bool)", "function releaseBySig(address,address,bytes32,uint96,bytes32,bytes) returns (address)",
];
const ORDER_TUPLE = "tuple(address customer, uint96 payment, bytes32 initCodeHash, uint64 refundableAt, uint32 notice, uint160 mask, uint160 pattern)";
const FILL_TUPLE = "tuple(address mined, uint96 payment, bytes32 challenge, bytes32 salt, bytes signature)";

/* An order for finished code only fits that exact code, so the code is kept in this browser and offered as a file. */
const codeKey = (hash) => "b0x.order." + HOME.chainId + "." + hash.toLowerCase();
function saveCode(hash, code, label, source) { try { localStorage.setItem(codeKey(hash), JSON.stringify({ code, label, ...(source ? { source } : {}) })); return true; } catch { return false; } }
function savedCode(hash) { try { const s = JSON.parse(localStorage.getItem(codeKey(hash))); return s && same(ethers.keccak256(s.code), hash) ? s : null; } catch { return null; } }

/** Asks for an order file. Gives { code, label }, or null if nothing was picked. */
function pickOrderFile() {
  return new Promise((done, stop) => {
    const pick = el("input"); pick.type = "file"; pick.accept = ".json,.txt";
    pick.addEventListener("cancel", () => done(null));
    pick.addEventListener("change", async () => {
      try {
        const t = (await pick.files[0].text()).trim(); let code = t, label = "Your own contract";
        let source;
        if (t.startsWith("{")) { const j = JSON.parse(t); code = j.code; label = j.label || label; source = j.source; }
        if (!ethers.isHexString(code)) throw new Error("That file has no contract code in it.");
        done({ code, label, source });
      } catch (e) { stop(e); }
    });
    pick.click();
  });
}

/* ---------- outside-factory orders: how a factory takes the salt and the code ---------- */
/** How each known factory takes a salt and creation code. Others: the customer picks the call. */
const FACTORY_CALLS = {
  raw: { name: "salt, then the code (no function)", data: (salt, code) => ethers.concat([salt, code]) },
  safeCreate2: { name: "safeCreate2(bytes32 salt, bytes code)", data: (salt, code) => new ethers.Interface(["function safeCreate2(bytes32,bytes)"]).encodeFunctionData("safeCreate2", [salt, code]) },
  deploy: { name: "deploy(bytes32 salt, bytes code)", data: (salt, code) => new ethers.Interface(["function deploy(bytes32,bytes)"]).encodeFunctionData("deploy", [salt, code]) },
};
const KNOWN_FACTORIES = { // the same address on most chains
  "0x4e59b44847b379578588920ca78fbf26c0b4956c": { label: "the public CREATE2 factory", call: "raw" },
  "0x0000000000ffe8b47b3e2130213b802212439497": { label: "the protected factory (ImmutableCreate2Factory)", call: "safeCreate2", senderMustMatch: true },
};
/* ---------- Safes: links to manage one in the Safe app ---------- */
// Safe's own short chain names (EIP-3770), only chains the Safe app runs on
const SAFE_SHORT = { 1: "eth", 11155111: "sep", 10: "oeth", 8453: "base", 84532: "basesep", 42161: "arb1", 137: "matic", 100: "gno", 56: "bnb",
  43114: "avax", 59144: "linea", 534352: "scr" };
const safeSeen = new Map();
/** Whether a Safe is live at this address (asks once per address) */
function isSafeAt(address, provider = reader) {
  const k = String(address).toLowerCase();
  if (!safeSeen.has(k)) safeSeen.set(k, (async () => {
    const s = new ethers.Contract(address, ["function getThreshold() view returns (uint256)", "function getOwners() view returns (address[])", "function VERSION() view returns (string)"], provider);
    try { const [t, o, v] = await Promise.all([s.getThreshold(), s.getOwners(), s.VERSION()]); return t > 0n && o.length > 0 && /^1\./.test(v); } catch { return false; }
  })().then((x) => { if (!x) safeSeen.delete(k); return x; }));   // not a Safe yet: ask again later, it may be deployed by then
  return safeSeen.get(k);
}
/** Links to a Safe in the Safe app: its settings (owners, signatures needed) and its home page */
function safeLinks(address, chainId = Number(CONFIG.chainId)) {
  const pre = SAFE_SHORT[Number(chainId)], box = el("span", "safe-links card-links");
  if (!pre) { box.append(el("span", "small-note", "The Safe app does not run on this chain yet; manage this Safe with any Safe-compatible tool.")); return box; }
  const a = el("a", "maxlink", "Manage it in the Safe app: owners and signatures"); a.href = `https://app.safe.global/settings/setup?safe=${pre}:${address}`;
  const b = el("a", "maxlink", "Its Safe app home page"); b.href = `https://app.safe.global/home?safe=${pre}:${address}`;
  for (const x of [a, b]) { x.target = "_blank"; x.rel = "noopener"; }
  box.append(a, b); return box;
}
/** Adds the Safe app links under `container` if a Safe is live at the address */
async function addSafeLinks(container, address, chainId, provider) {
  if (!address || container.querySelector(".safe-links")) return;
  if (await isSafeAt(address, provider)) container.append(safeLinks(address, chainId));
}

/** What was launched at an address for "any contract", remembered in this browser to help verify it later */
const anyKey = (mined) => "b0x.any." + CONFIG.chainId + "." + mined.toLowerCase();
function savedAny(mined) { try { return JSON.parse(localStorage.getItem(anyKey(mined))); } catch { return null; } }

/** Whether creation code can run SELFDESTRUCT (opcode 0xff), skipping PUSH data and Solidity's metadata */
function hasSelfdestruct(code) {
  const c = ethers.getBytes(code);
  for (let i = 0; i < c.length; i++) {
    const o = c[i];
    if (o === 0xa2 && c[i + 1] === 0x64 && c[i + 2] === 0x69 && c[i + 3] === 0x70 && c[i + 4] === 0x66 && c[i + 5] === 0x73) { i += 52; continue; } // a2 64 "ipfs": metadata
    if (o >= 0x60 && o <= 0x7f) { i += o - 0x5f; continue; }
    if (o === 0xff) return true;
  }
  return false;
}
/** Whether a chain has EIP-6780 (Cancun or later: a live contract can no longer be deleted). Tried, not guessed: TLOAD came in the
 *  same upgrade, so a call running PUSH1 0, TLOAD only works where EIP-6780 holds. Asked once per chain. */
const eip6780Seen = new Map();
function hasEip6780(provider) {
  const k = provider;
  if (!eip6780Seen.has(k)) eip6780Seen.set(k, (async () => {
    try { await provider.send("eth_call", [{ data: "0x60005c5000" }, "latest"]); return true; }
    catch (e) { return /opcode|not ?activated|not defined|undefined instruction|bad instruction|invalid/i.test(String(e?.message || e)) ? false : true; } // another error: unknown, no warning
  })());
  return eip6780Seen.get(k);
}
/** Launches code at an ordered address on this page's chain. `any`: the order left the contract open. */
async function launchAt(status, { challenge, salt, mined }, { code, label, value = 0n, source }, any) {
  const launcher = new ethers.Contract(CONFIG.addressLauncher, LAUNCHER_ABI, App.signer), method = any ? launcher.launchAny : launcher.launch;
  if (any && hasSelfdestruct(code) && !(await hasEip6780(App.signer.provider))) {
    const net = (await App.signer.provider.getNetwork()).chainId;
    if (!(await askConfirm(status, `Careful: this contract can self-destruct, and chain ${net} does not have EIP-6780 (Ethereum's 2024 rule that a live contract can never be deleted). `
      + "Launched this way (any contract), the address does not depend on the code: after it self-destructs, your wallet could launch different code at the same address, "
      + "and people who trusted the old code would never see the change. If that is not your plan, cancel and remove the self-destruct, or order this exact code instead.", "Launch anyway"))) throw new Error("Not launched.");
  }
  setStatus(status, "info", "Checking that your contract can launch...");
  let at; try { at = await method.staticCall(challenge, salt, code, { value }); } catch (e) { throw new Error("This contract would fail to launch, so nothing was sent: " + errorText(e)); }
  if (!same(at, mined)) throw new Error("This would not land at the ordered address.");
  const receipt = await sendTx(status, "Launch", method(challenge, salt, code, { value }), { address: mined, detail: label });
  if (any) try { localStorage.setItem(anyKey(mined), JSON.stringify({ code, label })); } catch {}
  // The launch is done: nothing after this may turn it into an error on screen
  try { rememberLaunch(mined, code, label, any, source); } catch {}
  try { if (typeof downloadLaunch === "function") downloadLaunch(mined, receipt.hash); } catch {} // a backup on the computer too
}
