// Reading the chain without depending on one RPC. Loaded right after config.js on every page.
//
// Every read goes through rpcProvider(): an ethers provider that tries a list of RPCs in order and moves on when one is
// down, slow, or rate-limited (a revert or any real answer is an answer, never a reason to move on). The list, best first:
//   1. RPCs this visitor added on the Settings page (stored in this browser only),
//   2. the site's own (config.js) and, for other chains, the chain list's,
//   3. a few well-known public ones,
//   4. free public RPCs from chainlist.org, fetched only once the others have failed (kept for a day).
// An RPC that fails is skipped for a while (longer each time), then tried again. Sending transactions always goes
// through the visitor's wallet, which has its own RPC.
"use strict";
const RPC_DEFAULTS = {
  1: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org", "https://cloudflare-eth.com", "https://eth.llamarpc.com", "https://1rpc.io/eth"],
  11155111: ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.drpc.org", "https://gateway.tenderly.co/public/sepolia", "https://1rpc.io/sepolia"],
  8453: ["https://base-rpc.publicnode.com", "https://mainnet.base.org"], 84532: ["https://base-sepolia-rpc.publicnode.com", "https://sepolia.base.org"],
  42161: ["https://arbitrum-one-rpc.publicnode.com", "https://arb1.arbitrum.io/rpc"], 421614: ["https://arbitrum-sepolia-rpc.publicnode.com", "https://sepolia-rollup.arbitrum.io/rpc"],
  10: ["https://optimism-rpc.publicnode.com", "https://mainnet.optimism.io"], 137: ["https://polygon-bor-rpc.publicnode.com", "https://polygon-rpc.com"],
  56: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org"],
};
const RPC_USER_KEY = (id) => "b0x.rpc.user." + id;       // [url, ...] the visitor's own, first
const RPC_LIST_KEY = (id) => "b0x.rpc.chainlist." + id;  // { at, urls } from chainlist.org
const RPC_STATE = {};                                    // chainId -> { url -> { fails, downUntil, ms, last } }
const rpcState = (id) => (RPC_STATE[id] ||= {});

function rpcUser(id) { try { const x = JSON.parse(localStorage.getItem(RPC_USER_KEY(id)) || "[]"); return Array.isArray(x) ? x.filter((u) => typeof u === "string") : []; } catch { return []; } }
function rpcSetUser(id, urls) { try { localStorage.setItem(RPC_USER_KEY(id), JSON.stringify([...new Set(urls)])); } catch {} delete RPC_PROVIDERS[id]; }
function rpcChainlist(id) { try { const x = JSON.parse(localStorage.getItem(RPC_LIST_KEY(id)) || "null"); return x && Date.now() - x.at < 86400000 ? x.urls : []; } catch { return []; } }
/** Every RPC for a chain, best first, without repeats */
function rpcList(chainId) {
  const id = Number(chainId);
  const site = id === Number(CONFIG.chainId) ? CONFIG.rpc : null;
  const listed = typeof CHAINS !== "undefined" && CHAINS.get(id) ? CHAINS.get(id)[1] : null;
  // a node on this computer (a dev chain, a fork) is a chain of its own: public RPCs would show a different state
  const local = (u) => typeof u === "string" && /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u);
  if (local(site) || local(listed)) return [...new Set([...rpcUser(id), site, listed].filter(Boolean))];
  return [...new Set([...rpcUser(id), site, listed, ...(RPC_DEFAULTS[id] || []), ...rpcChainlist(id)].filter((u) => typeof u === "string" && /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(u)))];
}
/** Free public RPCs from chainlist.org (no keys, no tracking first), fetched at most once a day */
async function rpcFetchChainlist(chainId) {
  const id = Number(chainId);
  if (rpcChainlist(id).length) return rpcChainlist(id);
  try {
    const all = await (await fetch("https://chainlist.org/rpcs.json")).json();
    const c = all.find((x) => Number(x.chainId) === id); if (!c) return [];
    const urls = c.rpc.map((r) => (typeof r === "string" ? { url: r } : r)).filter((r) => /^https:\/\//.test(r.url) && !/\$\{|API_KEY|<|\{/.test(r.url))
      .sort((a, b) => (a.tracking === "none" ? 0 : 1) - (b.tracking === "none" ? 0 : 1)).map((r) => r.url).slice(0, 10);
    localStorage.setItem(RPC_LIST_KEY(id), JSON.stringify({ at: Date.now(), urls }));
    return urls;
  } catch { return []; }
}

// An answer that means "this RPC can't serve you now", as opposed to a real answer (a revert is a real answer)
const RPC_BUSY = /rate.?limit|too many requests|capacity|exceeded|limit reached|unavailable|temporarily|timeout|timed out|overloaded|internal error|header not found|backend|upstream|bad gateway|try again|quota|daily request|plan|unauthori[sz]ed|api key|authenticate|forbidden|batch/i;

// Multicall3, at the same address on nearly every chain: many reads in one eth_call
const MC3_ADDR = "0xcA11bde05977b3631167028862bE2a173976CA11";
const MC3_IFACE = new ethers.Interface(["function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])",
  "function getEthBalance(address addr) view returns (uint256 balance)"]);
const RPC_MERGE_MAX = 50;  // reads per Multicall3 call: well inside the gas public RPCs give one eth_call
let RPC_MC_ID = 1;
const RPC_NO_MERGE = (() => { try { return localStorage.getItem("b0x.multicall") === "off"; } catch { return false; } })();
/** A read that gives the same answer through Multicall3: no sender (msg.sender would change), no value, no overrides */
function rpcMergeable(item) {
  const p = item && item.params;
  if (item.method === "eth_getBalance" && Array.isArray(p) && typeof p[0] === "string" && p.length <= 2)
    return { item, tag: String(p[1] ?? "latest"), target: MC3_ADDR, data: MC3_IFACE.encodeFunctionData("getEthBalance", [p[0]]), balance: true };
  if (item.method !== "eth_call" || !Array.isArray(p) || p.length > 2 || !p[0] || typeof p[0] !== "object") return null;
  const tx = p[0];
  if (!tx.to || tx.from || (tx.value && BigInt(tx.value) !== 0n) || tx.to.toLowerCase() === MC3_ADDR.toLowerCase()) return null;
  if (Object.keys(tx).some((k) => !["to", "data", "input", "chainId"].includes(k))) return null;
  return { item, tag: String(p[1] ?? "latest"), target: tx.to, data: tx.data || tx.input || "0x" };
}

/** An ethers provider over many RPCs */
class FailoverProvider extends ethers.JsonRpcApiProvider {
  constructor(chainId, opts = {}) {
    super(ethers.Network.from(Number(chainId)), { staticNetwork: ethers.Network.from(Number(chainId)), batchMaxCount: opts.batchMaxCount ?? 100, cacheTimeout: opts.cacheTimeout ?? -1 });
    this.chain = Number(chainId); this.timeoutMs = opts.timeout || 12000;
  }
  _getConnection() { return new ethers.FetchRequest(this.current || rpcList(this.chain)[0] || "about:blank"); }
  /** Reads made at the same moment travel together (ethers gathers them for a few milliseconds). Of those, plain reads
   *  (eth_call with no sender, eth_getBalance) are folded into one Multicall3 call, so 30 reads cost the RPC 1 request,
   *  not 30. A revert comes back exactly as it would alone; anything Multicall3 can't answer is asked on its own. */
  async _send(payload) {
    if (!Array.isArray(payload) || payload.length < 2 || RPC_NO_MERGE) return this._sendRaw(payload);
    const groups = new Map(); // block tag -> [{ item, target, data, balance }]
    for (const item of payload) {
      const m = rpcMergeable(item); if (!m) continue;
      const g = groups.get(m.tag) || []; g.push(m); groups.set(m.tag, g);
    }
    const merged = [...groups.values()].filter((g) => g.length >= 2);
    if (!merged.length || !(await this.hasMulticall())) return this._sendRaw(payload);
    const folded = new Set(), packs = [];
    for (const g of merged) for (let i = 0; i < g.length; i += RPC_MERGE_MAX) {
      const part = g.slice(i, i + RPC_MERGE_MAX); if (part.length < 2) continue;
      part.forEach((m) => folded.add(m.item));
      packs.push({ part, req: { jsonrpc: "2.0", id: "mc" + (RPC_MC_ID++), method: "eth_call",
        params: [{ to: MC3_ADDR, data: MC3_IFACE.encodeFunctionData("aggregate3", [part.map((m) => [m.target, true, m.data])]) }, part[0].tag] } });
    }
    const rest = payload.filter((x) => !folded.has(x));
    const answers = await this._sendRaw([...rest, ...packs.map((p) => p.req)]);
    const byId = new Map(answers.map((a) => [String(a.id), a])), out = rest.map((x) => byId.get(String(x.id)));
    const again = []; // reads to ask on their own: the whole pack failed, or one ran out of gas inside it
    for (const { part, req } of packs) {
      const a = byId.get(String(req.id)); let res = null;
      try { if (a && a.result) res = MC3_IFACE.decodeFunctionResult("aggregate3", a.result)[0]; } catch {}
      part.forEach((m, k) => {
        const r = res && res[k];
        if (!r || (!r.success && r.returnData === "0x")) return again.push(m.item);
        if (!r.success) return out.push({ jsonrpc: "2.0", id: m.item.id, error: { code: 3, message: "execution reverted", data: r.returnData } });
        out.push({ jsonrpc: "2.0", id: m.item.id, result: m.balance ? ethers.toQuantity(ethers.AbiCoder.defaultAbiCoder().decode(["uint256"], r.returnData)[0]) : r.returnData });
      });
    }
    if (again.length) out.push(...await this._sendRaw(again));
    return out;
  }
  /** Whether this chain has Multicall3 (asked once, remembered for a week) */
  hasMulticall() {
    const key = "b0x.mc3." + this.chain;
    try { const x = JSON.parse(localStorage.getItem(key) || "null"); if (x && Date.now() - x.at < 7 * 86400000) return Promise.resolve(x.has); } catch {}
    return (this._mc3 ||= this._sendRaw({ jsonrpc: "2.0", id: "mc3", method: "eth_getCode", params: [MC3_ADDR, "latest"] }).then((j) => {
      const has = typeof j[0]?.result === "string" && j[0].result.length > 2;
      try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), has })); } catch {}
      return has;
    }, () => false));
  }
  async _sendRaw(payload) {
    const body = JSON.stringify(payload), st = rpcState(this.chain);
    let urls = rpcList(this.chain), tried = new Set(), last = null, fetchedList = false;
    for (let round = 0; round < 2; round++) {
      const now = Date.now();
      const ready = urls.filter((u) => !tried.has(u) && !((st[u] || {}).downUntil > now));
      const resting = urls.filter((u) => !tried.has(u) && (st[u] || {}).downUntil > now); // if every RPC is resting, try them anyway
      for (const url of [...ready, ...resting]) {
        tried.add(url);
        const s = (st[url] ||= { fails: 0, downUntil: 0, ms: null, last: 0 });
        const ctl = new AbortController(), t0 = performance.now(), timer = setTimeout(() => ctl.abort(), this.timeoutMs);
        try {
          // free plans often cap batches (drpc: 3): send in pieces of the size this RPC took last time
          const items = Array.isArray(payload) ? payload : [payload];
          const post = async (part) => {
            const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: Array.isArray(payload) ? JSON.stringify(part) : body, signal: ctl.signal });
            let j = null; try { j = await r.json(); } catch {}
            if (!r.ok && !(j && (Array.isArray(j) || j.error))) throw new Error(`HTTP ${r.status}`);
            if (!Array.isArray(j)) j = [j];
            const busy = j.filter((x) => x && x.error && RPC_BUSY.test(String(x.error.message || "")) && !/revert/i.test(String(x.error.message || "")));
            if (busy.length && busy.length === j.length) throw Object.assign(new Error(busy[0].error.message), { batch: /batch/i.test(busy[0].error.message) || r.status === 400 || r.status === 413 });
            if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { batch: r.status === 400 || r.status === 413 });
            return j;
          };
          let j = [];
          for (let k = 0; k < items.length; k += s.batch || items.length) {
            const part = items.slice(k, k + (s.batch || items.length));
            try { j.push(...await post(part)); }
            catch (e) { // a batch refused: try it in threes, then one at a time, on the same RPC
              if (!e.batch || part.length === 1) throw e;
              s.batch = part.length > 3 ? 3 : 1; k -= s.batch || items.length; continue;
            }
          }
          // every request must have its answer, or this RPC is not answering properly
          const got = new Set(j.filter((x) => x && x.id != null).map((x) => String(x.id)));
          if (items.some((x) => !got.has(String(x.id)))) throw new Error((j.find((x) => x && x.error) || {}).error?.message || "an answer was missing");
          s.fails = 0; s.downUntil = 0; s.ms = Math.round(performance.now() - t0); s.last = Date.now(); s.error = "";
          if (this.current !== url) { this.current = url; window.dispatchEvent(new CustomEvent("b0x-rpc", { detail: { chainId: this.chain, url } })); }
          return j;
        } catch (e) {
          last = e; s.fails++; s.error = String(e.name === "AbortError" ? "no answer in " + this.timeoutMs / 1000 + "s" : e.message || e).slice(0, 120);
          s.downUntil = Date.now() + Math.min(600000, 5000 * 2 ** Math.min(s.fails, 7));
        } finally { clearTimeout(timer); }
      }
      if (fetchedList) break;
      fetchedList = true; urls = [...new Set([...urls, ...await rpcFetchChainlist(this.chain)])]; // everything failed: ask chainlist.org once
    }
    throw new Error(`No RPC for chain ${this.chain} answered (${last ? last.message || last : "none set"}). Add one on the Settings page.`);
  }
}
const RPC_PROVIDERS = {};
/** The page's provider for reading a chain (the site's chain by default), shared by everything on the page */
function rpcProvider(chainId = CONFIG.chainId, opts) {
  const id = Number(chainId);
  return opts ? new FailoverProvider(id, opts) : (RPC_PROVIDERS[id] ||= new FailoverProvider(id));
}
/** Checks one RPC: its chain id and how fast it answers. Returns { ok, chainId, ms, block, error } */
async function rpcCheck(url, wantChain) {
  const t0 = performance.now();
  try {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 10000);
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, signal: ctl.signal,
      body: JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }, { jsonrpc: "2.0", id: 2, method: "eth_blockNumber", params: [] }]) });
    clearTimeout(timer);
    if (!r.ok) throw new Error("HTTP " + r.status);
    let j = await r.json(); if (!Array.isArray(j)) j = [j];
    const get = (k) => (j.find((x) => x.id === k) || {}).result;
    let chain = get(1), block = get(2);
    if (chain == null) { // some RPCs refuse batches: ask one at a time
      const one = async (m) => { const x = await (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: [] }) })).json(); if (x.error) j = [x]; return x.result; };
      chain = await one("eth_chainId"); if (chain != null) block = await one("eth_blockNumber");
    }
    if (chain == null) { const err = (j.find((x) => x && x.error) || {}).error; throw new Error(err ? String(err.message || err).slice(0, 120) : "it gave no chain id"); }
    const id = Number(chain), ms = Math.round(performance.now() - t0);
    if (wantChain != null && id !== Number(wantChain)) return { ok: false, chainId: id, ms, error: `this RPC is for chain ${id}, not ${wantChain}` };
    return { ok: true, chainId: id, ms, block: Number(block) };
  } catch (e) { return { ok: false, ms: Math.round(performance.now() - t0), error: e.name === "AbortError" ? "no answer in 10 seconds" : String(e.message || e) }; }
}

// Keep this site's own files in the browser (sw.js), so it still opens when its host is down
// (not in automated browsers, whose tests rewrite requests a service worker would make out of their sight, unless asked)
if ("serviceWorker" in navigator && /^https:|^http:\/\/(127\.0\.0\.1|localhost)/.test(location.href) && (!navigator.webdriver || localStorage.getItem("b0x.sw") === "on")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
