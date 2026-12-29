// Compiling Solidity in the browser, with the official compiler from binaries.soliditylang.org, in a background worker.
// Imports are found here: npm packages such as @openzeppelin/contracts come from cdn.jsdelivr.net, and a person's own
// files must be chosen with the contract. The result includes the exact Standard-JSON input, so the source can be
// published later with nothing more to upload.
"use strict";
const SOLC_BIN = "https://binaries.soliditylang.org/bin/", NPM_CDN = "https://cdn.jsdelivr.net/npm/";

/* ---------- which compiler: the newest one every pragma allows ---------- */

const verParts = (v) => v.split(".").map(Number);
const verCmp = (a, b) => { const x = verParts(a), y = verParts(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };

/** Whether version v (like "0.8.28") meets a pragma range (like "^0.8.20", ">=0.7.0 <0.9.0", "0.8.28" or "~0.8.0") */
function meetsPragma(v, range) {
  return range.split("||").some((part) => part.trim().split(/\s+/).filter(Boolean).every((c) => {
    const m = c.match(/^(\^|~|>=|<=|>|<|=)?\s*v?(\d+(?:\.\d+){0,2})$/); if (!m) return true;
    const [op = "=", want] = [m[1], m[2]], full = (want.split(".").concat(["0", "0"])).slice(0, 3).join("."), [a, b] = verParts(full), d = verCmp(v, full);
    if (op === "^") return d >= 0 && (a > 0 ? verParts(v)[0] === a : verParts(v)[1] === b);
    if (op === "~") return d >= 0 && verParts(v)[0] === a && verParts(v)[1] === b;
    return { ">=": d >= 0, "<=": d <= 0, ">": d > 0, "<": d < 0, "=": want.split(".").length < 3 ? verParts(v).slice(0, want.split(".").length).join(".") === want : d === 0 }[op];
  }));
}

function pickVersion(sources) {
  const ranges = Object.values(sources).flatMap((s) => [...s.content.matchAll(/pragma\s+solidity\s+([^;]+);/g)].map((m) => m[1].trim()));
  const ok = Object.keys(SOLC_VERSIONS).filter((v) => verCmp(v, "0.6.0") >= 0 && ranges.every((r) => meetsPragma(v, r))).sort(verCmp);
  if (!ok.length) throw new Error(ranges.length ? `No compiler this page has fits "pragma solidity ${ranges.join('" and "')}".` : "No compiler version found.");
  return ok[ok.length - 1];
}

/* ---------- imports ---------- */

/** a/b/../c.sol -> a/c.sol */
function normalPath(path) {
  const out = [];
  for (const part of path.split("/")) { if (part === "..") out.pop(); else if (part !== "." && part !== "") out.push(part); }
  return out.join("/");
}
const importsOf = (content) => [...content.matchAll(/^\s*import\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/gm)].map((m) => m[1]);

/** Library versions, pinned exactly: a version number on npm can never be republished with other code, so the same
 *  contract always compiles from the same source. OpenZeppelin 5 needs Solidity 0.8.20 or newer. */
const NPM_PINS = {
  "@openzeppelin/contracts": { 5: "5.7.0", 4: "4.9.6" },
  "@openzeppelin/contracts-upgradeable": { 5: "5.7.0", 4: "4.9.6" },
};
const npmResolved = new Map(); // other packages: their newest version, looked up once and then used exactly
/** The package of an npm import path: "@scope/name" or "name", with any "@version" the import itself gives */
function npmPackageOf(path) {
  const parts = path.split("/"), n = path.startsWith("@") ? 2 : 1;
  const head = parts.slice(0, n).join("/"), at = head.lastIndexOf("@");
  const [name, given] = at > 0 ? [head.slice(0, at), head.slice(at + 1)] : [head, null];
  return { name, given: given && /^\d+\.\d+\.\d+$/.test(given) ? given : null, rest: parts.slice(n).join("/") };
}
/** The URL of an npm import at an exact version, recorded in `used` (package -> version) */
async function npmUrl(path, version, used = {}) {
  const { name, given, rest } = npmPackageOf(path);
  let v = given || (NPM_PINS[name] && NPM_PINS[name][verCmp(version, "0.8.20") >= 0 ? 5 : 4]);
  if (!v) {
    if (!npmResolved.has(name)) npmResolved.set(name, fetch(`https://data.jsdelivr.com/v1/packages/npm/${name}/resolved`).then((r) => r.json()).then((j) => j.version).catch(() => null));
    v = await npmResolved.get(name);
    if (!v || !/^\d+\.\d+\.\d+/.test(v)) throw new Error(`Could not find which version of ${name} to use. Try again in a moment.`);
  }
  if (used[name] && used[name] !== v) throw new Error(`${name} is imported at two versions (${used[name]} and ${v}): use one.`);
  used[name] = v;
  return `${NPM_CDN}${name}@${v}/${rest}`;
}

/** Every source the chosen files need: theirs, and npm imports fetched. Says which of the person's own files are missing. */
async function gatherSources(files, version, say, used = {}) {
  const sources = {}, fromNpm = new Set(), missing = new Set(), queue = Object.keys(files);
  for (const [name, content] of Object.entries(files)) sources[name] = { content };
  while (queue.length) {
    const from = queue.shift();
    for (const imp of importsOf(sources[from].content)) {
      const rel = imp.startsWith(".");
      const key = rel ? normalPath((from.includes("/") ? from.slice(0, from.lastIndexOf("/") + 1) : "") + imp) : normalPath(imp);
      if (sources[key]) continue;
      // The person's own files go by name alone, wherever they were kept
      const own = Object.keys(files).find((f) => f === key || f.split("/").pop() === key.split("/").pop() && rel && !fromNpm.has(from));
      if (own && own !== key) { sources[key] = { content: files[own] }; queue.push(key); continue; }
      if (rel && !fromNpm.has(from)) { missing.add(imp); continue; }
      say?.(`Getting ${key}...`);
      const r = await fetch(await npmUrl(key, version, used));
      if (!r.ok) { missing.add(imp); continue; }
      sources[key] = { content: await r.text() }; fromNpm.add(key); queue.push(key);
    }
  }
  if (missing.size) throw new Error(`This contract imports files this page could not find: ${[...missing].join(", ")}. Choose them too, with the contract (hold Ctrl or Cmd to choose several files).`);
  return sources;
}

/* ---------- compiling ---------- */

const WORKER = `self.onmessage = (e) => { try { importScripts(e.data.url); const c = Module.cwrap("solidity_compile", "string", ["string", "number", "number"]); postMessage({ out: c(e.data.input, 0, 0) }); } catch (err) { postMessage({ error: String(err) }); } };`;
/* Downloading the compiler: shown as it comes in, and checked against the SHA-256 soliditylang.org publishes for it */
const compilers = new Map(); // full name -> a local copy, checked
const hexOf = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function fetchCompiler(version, full, onProgress) {
  if (compilers.has(full)) return compilers.get(full);
  const url = `${SOLC_BIN}soljson-${full}.js`;
  let r;
  try { r = await fetch(url); } catch { throw new Error("Could not download the Solidity compiler. Check your internet connection, then try again."); }
  if (!r.ok || !r.body) throw new Error(`Could not download the Solidity compiler (${r.status}). Try again in a moment.`);
  const total = Number(r.headers.get("content-length")) || 9.2e6, reader = r.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress?.(got, Math.max(total, got)); }
  const blob = new Blob(parts, { type: "text/javascript" }), want = SOLC_SHA256?.[version];
  let checked = false;
  if (want && globalThis.crypto?.subtle) {
    if (hexOf(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())) !== want) throw new Error("The compiler did not arrive intact: its fingerprint does not match the one soliditylang.org publishes. Nothing was compiled. Try again.");
    checked = true;
  }
  const local = { url: URL.createObjectURL(blob), size: got, checked };
  compilers.set(full, local); return local;
}

function runSolc(full, input) {
  return new Promise((ok, no) => {
    const w = new Worker(URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" })));
    const stop = setTimeout(() => { w.terminate(); no(new Error("The compiler took too long.")); }, 180000);
    w.onmessage = (e) => { clearTimeout(stop); w.terminate(); e.data.error ? no(new Error("The compiler could not start: " + e.data.error)) : ok(JSON.parse(e.data.out)); };
    w.onerror = (e) => { clearTimeout(stop); w.terminate(); no(new Error("The compiler could not start: " + (e.message || "download failed"))); };
    w.postMessage({ url: full, input });
  });
}

/** Compiles the chosen .sol files. Gives { compiler: "v0.8.28+commit.x", input (Standard-JSON text), contracts: [{ id, name, abi, bytecode }] }.
 *  options: { evmVersion, runs } (optimizer off when runs is 0). `say` hears progress. */
async function compileSolidity(files, { evmVersion = "paris", runs = 200 } = {}, say, onProgress) {
  const version = pickVersion(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { content: v }])));
  const full = SOLC_VERSIONS[version] || "v" + version;
  const libraries = {}; // npm package -> the exact version compiled
  const sources = await gatherSources(files, version, say, libraries);
  if (Object.keys(libraries).length) say?.("Libraries, at exact versions: " + Object.entries(libraries).map(([k, v]) => `${k} ${v}`).join(", "));
  const settings = { optimizer: { enabled: runs > 0, runs: runs || 200 }, evmVersion, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } };
  const input = JSON.stringify({ language: "Solidity", sources, settings });
  const local = await fetchCompiler(version, full, (got, total) => onProgress?.(got, total, version));
  say?.(`Compiling with Solidity ${version}${local.checked ? " (downloaded and checked against soliditylang.org's fingerprint)" : ""}...`);
  const out = await runSolc(local.url, input);
  const errors = (out.errors || []).filter((e) => e.severity === "error");
  if (errors.length) throw new Error("It does not compile: " + errors.slice(0, 3).map((e) => e.formattedMessage || e.message).join("\n"));
  const contracts = [];
  for (const path of Object.keys(files)) for (const [name, c] of Object.entries(out.contracts?.[path] || {})) {
    if (c.evm?.bytecode?.object) contracts.push({ id: `${path}:${name}`, name, abi: c.abi, bytecode: "0x" + c.evm.bytecode.object });
  }
  if (!contracts.length) throw new Error("Nothing to launch in that file: it has no contract with code (only interfaces, libraries or abstract contracts).");
  // For publishing the source later: the same input, asking only for what explorers need
  const keep = JSON.stringify({ language: "Solidity", sources, settings: { ...settings, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "metadata"] } } } });
  return { compiler: full, input: keep, contracts, checked: local.checked, libraries };
}
