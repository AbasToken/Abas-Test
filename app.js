// Shared by every page: wallet connection, contracts, formatting and status messages.
"use strict";

const ABI = {
  erc20: [
    "function approve(address spender, uint256 amount) returns (bool)",
    "function allowance(address owner, address spender) view returns (uint256)",
    "function balanceOf(address account) view returns (uint256)",
    "function symbol() view returns (string)",
    "function decimals() view returns (uint8)",
  ],
  vault: [
    "function deposit(uint256,uint256,uint256,uint256,address,uint256) returns (uint256,uint256,uint256)",
    "function redeem(uint256,address,address,uint256,uint256,uint256) returns (uint256,uint256)",
    "function exit(uint256,uint256,uint256) returns (uint256,uint256)",
    "function getReward()",
    "function getRewardForTokens(address[])",
    "function setRewardParams(address)",
    "function transfer(address,uint256) returns (bool)",
    "function balanceOf(address) view returns (uint256)",
    "function totalSupply() view returns (uint256)",
    "function exitFeeBps() view returns (uint256)",
    "function poolId() view returns (bytes32)",
    "function refreshRewardStatus(address)",
    "function isExcluded(address) view returns (bool)",
    "function earned(address,address) view returns (uint256)",
    "function rewardData(address) view returns (uint256,uint256)",
    "function currentStream(address) view returns (uint256,uint256,uint256)",
    "function claimedThrough(address,address) view returns (uint256)",
    "function owed(address,address) view returns (uint256)",
    "function rewardTokenCount() view returns (uint256)",
    "function rewardsStartTime() view returns (uint256)",
    "function getActiveTokens() view returns (address[])",
    "function archive(uint256)",
    "function RENEWAL_GRACE_PERIOD() view returns (uint256)",
    "function RENEWAL_WINDOW() view returns (uint256)",
    "function LISTING_COOLDOWN() view returns (uint256)",
    "function lastNewListingTime() view returns (uint256)",
    "function quoteListing(address,uint256) view returns (uint256)",
    "function listRewardToken(address,uint256,uint256,uint256) returns (uint256)",
    "function isActive(address) view returns (bool)",
  ],
  lens: [
    "function getRewardOwedStats(address,address) view returns (address[],uint256[],uint256[],uint256[],bool,bool)",
    "function previewDeposit(address,uint256,uint256) view returns (uint256,uint256,uint256)",
    "function previewRedeem(address,uint256) view returns (uint256,uint256,uint256,uint256)",
    "function getUnderlyingBalances(address,address) view returns (uint256,uint256)",
    "function getRewardTokens(address,uint256,uint256) view returns (address[])",
    "function getVotingWeight(address,address,uint256) view returns (uint256)",
    "function getTotalVotingWeight(address,uint256) view returns (uint256)",
  ],
  hook: [
    "function previewSwapFee(bool,int256) view returns (uint24)",
    "function BASE_FEE_PIPS() view returns (uint24)",
    "function countedFrom() view returns (uint128)",
    "function countedTo() view returns (uint128)",
    "function countedSince() view returns (uint256)",
    "function LIQUIDITY_DELAY() view returns (uint256)",
  ],
  router: [
    "function swapTokenTWOTOKENS(address,address,address,address,uint256,uint256,address,address,uint256) payable returns (uint256)",
    "function swapTwoPoolsMultiHop(address,address,address,address,address,address,uint256,uint256,address,address,address,uint256) payable returns (uint256)",
    "function getOutput(address,address,address,address,uint128) returns (uint256)",
    "function getOutputMultiHop(address,address,address,address,address,address,address,address,uint128) returns (uint256)",
    "function swapRoute(address,address,(uint8,address,address,uint24,int24,address)[],uint256,uint256,address,uint256) payable returns (uint256)",
    "function swapSplitRoutes(address,address,(uint8,address,address,uint24,int24,address)[][],uint256[],uint256,address,uint256) payable returns (uint256)",
    "function quoteRoute(address,address,(uint8,address,address,uint24,int24,address)[],uint256) returns (uint256)",
  ],
  stateView: [
    "function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)",
    "function getLiquidity(bytes32) view returns (uint128)",
  ],
};

const STATE_VIEW = "0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c";
// Multicall3, at the same address on Ethereum and every fork of it. Batches many reads into one eth_call.
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const MULTICALL_ABI = ["function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])"];

/**
 * Runs many calls in one eth_call through Multicall3, in batches so no single call gets too big.
 * Each item is { target, iface, method, args }. Returns the decoded first result of each, or null if it failed.
 */
async function multicall(items, batchSize = 25) {
  const mc = new ethers.Contract(MULTICALL3, MULTICALL_ABI, rpcProvider());
  const out = new Array(items.length).fill(null);
  const batches = [];
  for (let i = 0; i < items.length; i += batchSize) batches.push(i);
  await Promise.all(batches.map(async (start) => {
    const slice = items.slice(start, start + batchSize);
    const calls = slice.map((c) => ({ target: c.target, allowFailure: true, callData: c.iface.encodeFunctionData(c.method, c.args) }));
    const res = await mc.aggregate3.staticCall(calls);
    res.forEach((r, k) => {
      if (!r.success) return;
      try { out[start + k] = slice[k].iface.decodeFunctionResult(slice[k].method, r.returnData)[0]; } catch {}
    });
  }));
  return out;
}
const TX_DEADLINE_SECONDS = 20 * 60;
const DECIMALS = { [CONFIG.b0x.toLowerCase()]: 18, [CONFIG.xbtc.toLowerCase()]: 8, [CONFIG.weth.toLowerCase()]: 18, [CONFIG.usdc.toLowerCase()]: 6,
  ...(CONFIG.rightsTo0xBitcoin ? { [CONFIG.rightsTo0xBitcoin.toLowerCase()]: 18 } : {}) };
const VERIFIED = new Set([CONFIG.b0x, CONFIG.xbtc, CONFIG.weth, CONFIG.usdc, ...(CONFIG.rightsTo0xBitcoin ? [CONFIG.rightsTo0xBitcoin] : []),
  ...(CONFIG.verifiedRewardTokens || [])].map((a) => a.toLowerCase()));

/** Block explorer for the site's network, or "" where there is none (a local test chain). */
const EXPLORER = { 1: "https://etherscan.io", 11155111: "https://sepolia.etherscan.io" }[Number(CONFIG.chainId)] || (typeof CHAINS !== "undefined" && CHAINS.get(Number(CONFIG.chainId))?.[3]) || "";
const NETWORK_NAME = { 1: "Ethereum Mainnet", 11155111: "Sepolia (test network)" }[Number(CONFIG.chainId)] || (typeof CHAINS !== "undefined" && !CONFIG.testChains && CHAINS.get(Number(CONFIG.chainId))?.[0]) || "the local test chain (chain " + CONFIG.chainId + ")";

const App = { provider: null, signer: null, user: null, onConnect: () => {} };

const $ = (id) => document.getElementById(id);

function setStatus(el, type, text, txHash) {
  el.className = "status show " + type;
  el.textContent = text;
  if (txHash && EXPLORER) {
    el.append(" ");
    const a = document.createElement("a");
    a.href = EXPLORER + "/tx/" + encodeURIComponent(txHash);
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = "View on Etherscan";
    el.append(a);
  }
}
function clearStatus(el) { el.className = "status"; el.textContent = ""; }

function fmt(value, decimals, places = 4) {
  const s = ethers.formatUnits(value, decimals);
  const [whole, frac = ""] = s.split(".");
  const trimmed = frac.slice(0, places).replace(/0+$/, "");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (value > 0n && whole === "0" && !trimmed) return "< 0." + "0".repeat(places - 1) + "1";
  return trimmed ? grouped + "." + trimmed : grouped;
}

function parseAmount(text, decimals) {
  const t = (text || "").trim();
  if (!t) return 0n;
  try { return ethers.parseUnits(t, decimals); } catch { return 0n; }
}

// On the local test chain the clock can be moved forward, so deadlines follow the chain, not this computer.
let chainClockOffset = 0;
async function syncChainClock() {
  if (!CONFIG.dev) return;
  try {
    const p = App.provider || rpcProvider();
    const block = await p.getBlock("latest");
    chainClockOffset = Number(block.timestamp) - Math.floor(Date.now() / 1000);
  } catch {}
}
if (CONFIG.dev) { syncChainClock(); setInterval(syncChainClock, 10000); }
function deadline() { return BigInt(Math.floor(Date.now() / 1000) + chainClockOffset + TX_DEADLINE_SECONDS); }
function minusSlippage(amount, bps) { return (amount * (10000n - bps)) / 10000n; }
function slippageBps(input) {
  const pct = Number(input.value);
  if (!Number.isFinite(pct) || pct < 0 || pct >= 50) return 100n;
  return BigInt(Math.round(pct * 100));
}
// Wallets wrap their real reason in errors ethers cannot read ("could not coalesce error"): dig it out
const errorText = (e) => {
  const top = e?.reason || e?.shortMessage || e?.message || String(e);
  if (/missing revert data/i.test(top)) return "The wallet could not work out the gas (missing revert data). Most often the wallet has no coin for gas on this chain, or is on another chain.";
  if (!/coalesce|internal json-rpc|unknown error/i.test(top)) return top;
  const inner = [e?.info?.error, e?.error, e?.data].flatMap((x) => (x ? [x?.data?.message, x?.data?.cause?.message, x?.message] : [])).find((m) => typeof m === "string" && m && !/coalesce|internal json-rpc/i.test(m));
  return inner ? "Your wallet said: " + inner : top + " (your wallet gave no reason: check it is on the right network and has enough ETH for the payment and gas)";
};

/** A contract whose reads go through the site's RPCs (where they are folded into Multicall3) and whose sends go
 *  through the wallet. Reading through the wallet would cost its RPC one request per read, and some wallets' RPCs
 *  refuse a busy page ("Request exceeds defined limit"). A view is asked with no sender, so it can be folded; a
 *  simulation of a send (staticCall) keeps the wallet as sender, as the real transaction will. */
function contract(address, abi) {
  if (!App.signer) return new ethers.Contract(address, abi, App.provider || rpcProvider());
  const iface = ethers.Interface.from(abi), read = rpcProvider(), signer = App.signer;
  const isView = (data) => { try { const f = iface.getFunction(String(data).slice(0, 10)); return !!f && (f.stateMutability === "view" || f.stateMutability === "pure"); } catch { return false; } };
  const runner = {
    provider: read,
    call: (tx) => (isView(tx.data) && !tx.from ? read.call({ to: tx.to, data: tx.data }) : read.call({ ...tx, from: tx.from ?? App.user })),
    estimateGas: (tx) => signer.estimateGas(tx),
    sendTransaction: (tx) => signer.sendTransaction(tx),
  };
  return new ethers.Contract(address, iface, runner);
}

/* ---------- the two staking pools ---------- */

const TOKEN = {
  b0x: { address: CONFIG.b0x, symbol: "B0x", decimals: 18, places: 4 },
  xbtc: { address: CONFIG.xbtc, symbol: "0xBTC", decimals: 8, places: 6 },
  // 1 0xBTC is worth about 0.00001 WETH, so WETH needs more places to show anything
  weth: { address: CONFIG.weth, symbol: "WETH", decimals: 18, places: 10 },
  rights: { address: CONFIG.rightsTo0xBitcoin, symbol: "R0xBTC", decimals: 18, places: 6 },
};

/**
 * Each staking vault and its pool. `a` and `b` are the two tokens in the order the page shows them, and the
 * price is shown as `quote` per 1 `base`. `note` says what is special about the pool.
 */
const VAULT_POOLS = [
  {
    key: "b0x", name: "B0x / 0xBTC", vault: CONFIG.vault, hook: CONFIG.hook, a: TOKEN.b0x, b: TOKEN.xbtc,
    base: TOKEN.xbtc, quote: TOKEN.b0x,
    note: "Earns this pool's swap fees, 85% of the B0x and ETH that mining pays stakers, every mining bonus token, and 3% to 33% (25% to start) of the 0xBTC/WETH pool's swap fees.",
  },
];
if (CONFIG.wethVault) {
  VAULT_POOLS.push({
    key: "weth", name: "0xBTC / WETH", vault: CONFIG.wethVault, hook: CONFIG.wethHook, a: TOKEN.xbtc, b: TOKEN.weth,
    base: TOKEN.xbtc, quote: TOKEN.weth,
    note: "Earns 67% to 97% of this pool's swap fees (75% to start; the rest goes to B0x/0xBTC stakers) and 10% of the B0x and ETH that mining pays stakers.",
  });
}
if (CONFIG.rightsVault) {
  VAULT_POOLS.push({
    key: "rights", name: "B0x / R0xBTC", vault: CONFIG.rightsVault, hook: CONFIG.rightsHook, a: TOKEN.b0x, b: TOKEN.rights,
    base: TOKEN.rights, quote: TOKEN.b0x,
    note: "Earns this pool's swap fees and 5% of the B0x and ETH that mining pays stakers. R0xBTC (RightsTo0xBitcoin) comes from converting 0xBTC on the Swap page: 3 0xBTC give 3 R0xBTC + 1 B0x. It also trades against B0x there.",
  });
}
for (const p of VAULT_POOLS) p.aIsToken0 = p.a.address.toLowerCase() < p.b.address.toLowerCase();

/** [amount0, amount1] in the pool's order, from amounts of a and b */
function sortAmounts(pool, amountA, amountB) { return pool.aIsToken0 ? [amountA, amountB] : [amountB, amountA]; }
/** { a, b } from amounts in the pool's order */
function unsortAmounts(pool, amount0, amount1) { return pool.aIsToken0 ? { a: amount0, b: amount1 } : { a: amount1, b: amount0 }; }

/** The pool chosen with ?pool=weth in the address, or remembered from last time, or B0x / 0xBTC. */
function initialPool() {
  let want = new URLSearchParams(location.search).get("pool");
  if (!want) { try { want = localStorage.getItem("b0x.pool"); } catch {} }
  return VAULT_POOLS.find((p) => p.key === want) || VAULT_POOLS[0];
}
App.pool = initialPool();
function choosePool(key) {
  App.pool = VAULT_POOLS.find((p) => p.key === key) || VAULT_POOLS[0];
  try { localStorage.setItem("b0x.pool", App.pool.key); } catch {}
  const url = new URL(location.href);
  url.searchParams.set("pool", App.pool.key);
  history.replaceState(null, "", url);
}

const vault = (pool = App.pool) => contract(pool.vault, ABI.vault);
const hook = () => contract(CONFIG.hook, ABI.hook);
const router = () => contract(CONFIG.router, ABI.router);
const lens = () => contract(CONFIG.lens, ABI.lens);
const stateView = () => contract(STATE_VIEW, ABI.stateView);
const erc20 = (a) => contract(a, ABI.erc20);

// The B0x pool's currency0 (the lower address), for the swap page's fee preview.
const b0xIsToken0 = CONFIG.b0x.toLowerCase() < CONFIG.xbtc.toLowerCase();
const token0 = b0xIsToken0 ? CONFIG.b0x : CONFIG.xbtc;

/** A pool's price as a display number: `pool.quote` per 1 `pool.base`, or null before the pool exists. */
const POOL_IDS = {}; // a vault's pool never changes: asked once per page
async function poolPrice(pool = App.pool) {
  const id = await (POOL_IDS[pool.vault] ||= vault(pool).poolId().catch((e) => { delete POOL_IDS[pool.vault]; throw e; }));
  const [sqrt] = await stateView().getSlot0(id);
  if (sqrt === 0n) return null;
  const raw = (Number(sqrt) / 2 ** 96) ** 2; // raw currency1 per raw currency0
  const [t0, t1] = pool.aIsToken0 ? [pool.a, pool.b] : [pool.b, pool.a];
  const oneIn0 = raw * 10 ** (t0.decimals - t1.decimals); // whole currency1 per whole currency0
  return pool.base === t0 ? oneIn0 : 1 / oneIn0;
}
function priceText(pool, price, digits = 4) {
  if (!price) return "Pool not created yet";
  // Small prices (WETH per 0xBTC is about 0.00001) keep their significant digits
  const opts = price < 1 ? { maximumSignificantDigits: 6 } : { maximumFractionDigits: digits };
  return price.toLocaleString(undefined, opts) + " " + pool.quote.symbol + " per " + pool.base.symbol;
}

/** Waits for a transaction and reports each step. Returns the receipt. */
/* ---------- history: what this browser did on the site, kept only here ---------- */

const HISTORY_KEY = "b0x.history", HISTORY_MAX = 500;
/** How many days of history to keep (the visitor can change it on the History page) */
const historyDays = () => { try { return Math.max(1, Number(localStorage.getItem("b0x.historyDays")) || 180); } catch { return 180; } };
function readHistory() { try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); } catch { return []; } }
function writeHistory(list) {
  const cut = Date.now() - historyDays() * 86400e3;
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.filter((x) => x.t >= cut).slice(0, HISTORY_MAX))); } catch {}
}
/** Notes one thing done here: { action, address?, order?, tx?, status?, detail? }. Adds when, where, and which wallet. */
function addHistory(item) {
  const chain = Number(CONFIG.chainId);
  const entry = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: Date.now(), chain,
    chainName: (typeof CHAIN_NAME !== "undefined" && CHAIN_NAME) || NETWORK_NAME, explorer: EXPLORER || "",
    wallet: App.user || null, page: location.pathname.split("/").pop() || "index.html", status: "done", ...item };
  writeHistory([entry, ...readHistory()]); return entry.id;
}
/** Entries still marked "sent" (the page closed or reloaded before the confirmation came) are looked up on their own
 *  chain, and marked done or failed. Runs when any page opens, and on the History page. */
async function settleHistory() {
  const open = readHistory().filter((x) => x.status === "sent" && x.tx);
  if (!open.length) return false;
  let changed = false;
  for (const chain of new Set(open.map((x) => x.chain))) {
    if (!rpcList(chain).length) continue;
    const site = rpcProvider(chain);
    for (const x of open.filter((y) => y.chain === chain)) {
      try {
        // Public RPCs share the work between servers, and some do not keep older receipts: ask a few times
        let r = null;
        for (let i = 0; i < 5 && !r; i++) { if (i) await new Promise((ok) => setTimeout(ok, 1000)); r = await site.getTransactionReceipt(x.tx).catch(() => null); }
        if (r) { historyByTx(x.tx, { status: r.status === 1 ? "done" : "failed" }); changed = true; }
        else if (Date.now() - x.t > 3 * 86400e3 && !(await site.getTransaction(x.tx))) { historyByTx(x.tx, { status: "failed", detail: (x.detail ? x.detail + " · " : "") + "never mined" }); changed = true; }
      } catch {} // that chain did not answer: try again next time
    }
  }
  return changed;
}

function historyByTx(hash, change) { writeHistory(readHistory().map((x) => (x.tx === hash ? { ...x, ...change } : x))); }
function updateHistory(id, change) { writeHistory(readHistory().map((x) => (x.id === id ? { ...x, ...change } : x))); }

/** Sends a transaction and waits for it, saying how it goes in statusEl. Each one is noted in the history.
 *  @param about optional: { address, order, detail } that the action was about, for finding it again later */
async function sendTx(statusEl, label, promise, about = {}) {
  setStatus(statusEl, "info", label + ": confirm in your wallet...");
  const tx = await promise;
  const noted = addHistory({ action: label, tx: tx.hash, status: "sent", ...about });
  setStatus(statusEl, "info", label + ": waiting for confirmation...", tx.hash);
  // Wait through the site's own connection: wallets' free RPCs often refuse the repeated checks ("rate limit exceeded")
  // even though the transaction went through
  let receipt;
  try {
    const site = typeof reader !== "undefined" ? reader : (App.site ??= rpcProvider());
    for (let i = 0; !(receipt = await site.getTransactionReceipt(tx.hash)); i++) { // checks every 3 seconds (a block is 12), for up to an hour
      if (i > 1200) throw new Error("not seen");
      await new Promise((r) => setTimeout(r, i < 2 ? 1500 : 3000));
    }
    // Then until the same connection's latest state includes it (its sender's count has moved past it), so reading
    // right after sees the change: a connection can answer the receipt before its "latest" state has caught up
    for (let i = 0; i < 40 && Number(await site.send("eth_getTransactionCount", [tx.from, "latest"])) <= tx.nonce; i++) await new Promise((r) => setTimeout(r, 500));
  } catch { receipt = await tx.wait().catch((e) => e.receipt); } // the site's connection failed: ask the wallet
  if (!receipt || receipt.status !== 1) { updateHistory(noted, { status: "failed" }); throw new Error(label + " failed on chain. Nothing changed, apart from the gas."); }
  updateHistory(noted, { status: "done" });
  setStatus(statusEl, "success", label + ": done.", tx.hash);
  if ($("walletBalance")) showBalance(true); // it paid gas, and maybe more
  return receipt;
}

async function ensureAllowance(statusEl, token, spender, amount, symbol) {
  const current = await erc20(token).allowance(App.user, spender);
  if (current >= amount) return;
  // Exactly this much: an unlimited approval would stay open for good, should the contract ever turn out to have a flaw
  await sendTx(statusEl, "Approve " + symbol, erc20(token).approve(spender, amount));
}

/** Asks the wallet to move to chain `id`. If it does not know the chain, adds it from `info` ([name, RPC, currency, explorer]) and moves. */
async function walletTo(id, info) {
  try { return await walletMove(id, info); } catch (e) { try { sessionStorage.removeItem("b0x.reconnect"); } catch {} throw e; }
}
async function walletMove(id, info) {
  const chainId = "0x" + Number(id).toString(16), ask = (method, params) => window.ethereum.request({ method, params: [params] });
  try { sessionStorage.setItem("b0x.reconnect", "1"); } catch {} // the wallet's move reloads the page: connect again after
  try { return await ask("wallet_switchEthereumChain", { chainId }); }
  catch (e) {
    // Wallets say "unknown chain" in different ways: MetaMask 4902 (sometimes wrapped in -32603), Rabby and others in words
    const code = e.code ?? e.data?.originalError?.code, said = String(e.message || "");
    if (code === 4001 || /reject|denied|cancel/i.test(said) || !info?.[1]) throw e;
    if (code !== 4902 && code !== -32603 && !/unrecognized|not (been )?added|unknown chain|not supported|no chain|add (it|the chain)/i.test(said)) throw e;
  }
  const [name, rpc, currency = "ETH", explorer] = info;
  await ask("wallet_addEthereumChain", { chainId, chainName: name, rpcUrls: [rpc], nativeCurrency: { name: currency, symbol: currency, decimals: 18 }, ...(explorer ? { blockExplorerUrls: [explorer] } : {}) });
  try { await ask("wallet_switchEthereumChain", { chainId }); } catch {} // most wallets move when adding; some need asking again
}

/** Moves the wallet to this page's chain: the picked one on pages with a chain picker, otherwise the site's own */
const moveWallet = () => (typeof switchChain === "function" ? switchChain() : walletTo(CONFIG.chainId, [NETWORK_NAME.replace(/ \(.*\)$/, ""), CONFIG.rpc, "ETH", EXPLORER]));

/** The wallet's coin on this page's chain, read through the site's connection: an empty wallet cannot pay gas */
async function showBalance(right) {
  const box = $("walletBalance"); if (!box) return;
  try {
    const site = typeof reader !== "undefined" ? reader : (App.site ??= rpcProvider());
    const wei = await site.getBalance(App.user), coin = (typeof CURRENCY !== "undefined" && CURRENCY) || "ETH";
    box.textContent = Number(ethers.formatEther(wei)).toLocaleString(undefined, { maximumFractionDigits: 5 }) + " " + coin;
    box.style.color = wei === 0n && right ? "var(--red)" : "";
    if (wei === 0n && right) box.textContent += " (nothing for gas: add some first)";
  } catch { box.textContent = "-"; }
}

/** A message under the Connect button, instead of a pop-up */
function connectNote(text, ...links) {
  const btn = $("connectBtn"); if (!btn) return alert(text);
  let box = $("connectNote"); if (!box) { box = document.createElement("div"); box.id = "connectNote"; box.className = "status"; btn.after(box); }
  setStatus(box, "error", text);
  for (const [label, href] of links) { const a = document.createElement("a"); a.href = href; a.target = "_blank"; a.rel = "noopener"; a.textContent = label; box.append(" ", a); }
}

async function connectWallet() {
  if (!window.ethereum) {
    connectNote("No wallet found in this browser. Install one, then reload this page:", ["Rabby", "https://rabby.io"], ["MetaMask", "https://metamask.io"]);
    return;
  }
  App.provider = new ethers.BrowserProvider(window.ethereum);
  await App.provider.send("eth_requestAccounts", []);
  // Every page moves the wallet to its chain on connecting, adding the chain if needed. The wallet reports that, which reloads the page.
  if ((await App.provider.getNetwork()).chainId !== BigInt(CONFIG.chainId)) {
    try { await moveWallet(); App.provider = new ethers.BrowserProvider(window.ethereum); } catch {}
    try { sessionStorage.removeItem("b0x.reconnect"); } catch {} // connecting carries on here, with no reload needed
  }
  App.signer = await App.provider.getSigner();
  App.user = await App.signer.getAddress();
  const network = await App.provider.getNetwork();
  $("walletDisconnected").classList.add("hidden");
  $("walletConnected").classList.remove("hidden");
  $("walletAddress").textContent = App.user;
  await syncChainClock();
  const right = network.chainId === BigInt(CONFIG.chainId);
  const want = NETWORK_NAME;
  $("networkStatus").textContent = right ? want.replace(/^the l/, "L") : "Wrong network, switch to " + want;
  $("networkStatus").style.color = right ? "" : "var(--red)";
  if (!right) { // one click to move the wallet, adding the chain if it does not know it
    const b = document.createElement("button"); b.className = "secondary small"; b.textContent = "Switch wallet"; b.style.marginLeft = "8px";
    b.addEventListener("click", () => moveWallet().catch((e) => { b.textContent = "Switch wallet (" + errorText(e).slice(0, 60) + ")"; })); $("networkStatus").append(b);
  }
  if ($("walletBalance")) showBalance(right);
  if (right) await App.onConnect();
}

/* ---------- Sepolia only: test 0xBitcoin and free Sepolia ETH, from the top of every page ---------- */

const SEPOLIA_FAUCETS = [
  ["Google Cloud", "https://cloud.google.com/application/web3/faucet/ethereum/sepolia"],
  ["Mine it in your browser, no account", "https://sepolia-faucet.pk910.de/"],
  ["Chainlink", "https://faucets.chain.link/sepolia"],
  ["Alchemy", "https://www.alchemy.com/faucets/ethereum-sepolia"],
];
function testFaucetBar() {
  if (Number(CONFIG.chainId) !== 11155111 || !CONFIG.xbtc || !document.querySelector(".tabs")) return;
  const bar = document.createElement("div"); bar.className = "panel"; bar.id = "faucetBar"; bar.style.cssText = "padding:12px 16px;margin-bottom:16px";
  const head = document.createElement("div"); head.style.cssText = "display:flex;gap:10px;align-items:center;flex-wrap:wrap";
  const title = document.createElement("span"); title.style.cssText = "font-size:12px;color:var(--text-dim)"; title.textContent = "Testing on Sepolia:";
  const btn = document.createElement("button"); btn.className = "primary small"; btn.type = "button"; btn.textContent = "Get 1,000 test 0xBitcoin";
  const links = document.createElement("div"); links.className = "small-note"; links.append("Free Sepolia ETH for gas: ");
  SEPOLIA_FAUCETS.forEach(([name, href], i) => { const a = document.createElement("a"); a.href = href; a.target = "_blank"; a.rel = "noopener"; a.textContent = name; a.style.color = "var(--accent)"; links.append(i ? " · " : "", a); });
  links.append(". Some ask for a little real ETH on mainnet, or an account; mining in your browser asks for neither.");
  const status = document.createElement("div"); status.className = "status";
  // The vanity pages (Orders, Shop, Mine) have no 0xBitcoin button: they keep the Sepolia ETH links
  const vanity = !!document.querySelector(".subtabs");
  if (vanity) btn.classList.add("hidden");
  let mine = null;
  if (document.querySelector('a[href="mine.html"]') || vanity) { // the new site: B0x comes from mining, on the Mine page
    mine = document.createElement("div"); mine.className = "small-note";
    const a = document.createElement("a"); a.href = "mine.html#mining"; a.textContent = "Mine test B0x: download the miner, or try it in your browser"; a.style.color = "var(--accent)";
    mine.append("Need test B0x? ", a, ".");
  }
  head.append(title, btn); bar.append(head, links, ...(mine ? [mine] : []), status); [...document.querySelectorAll(".tabs")].pop().after(bar); // below the tabs, and the vanity pages' own row
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      if (!App.user) await connectWallet();
      if (!App.user) throw new Error("Connect your wallet first.");
      if ((await App.provider.getNetwork()).chainId !== 11155111n) { await moveWallet(); throw new Error("Your wallet was not on Sepolia. Once it has switched, press the button again."); }
      const x = new ethers.Contract(CONFIG.xbtc, ["function claim()", "function balanceOf(address) view returns (uint256)"], App.signer);
      const held = await x.balanceOf(App.user);
      if (held >= 100000n * 10n ** 8n) throw new Error("You already hold 100,000 test 0xBitcoin, the most allowed. Use some first.");
      await sendTx(status, "Get test 0xBitcoin", x.claim(), { address: CONFIG.xbtc, detail: "1,000 test 0xBTC from the Sepolia faucet" });
      setStatus(status, "success", `Done. You now hold ${Number(ethers.formatUnits(await x.balanceOf(App.user), 8)).toLocaleString()} test 0xBitcoin. Add it to your wallet as a token: ${CONFIG.xbtc} (8 decimals).`);
      if (typeof refreshAll === "function") refreshAll().catch(() => {});
    } catch (e) { setStatus(status, "error", errorText(e)); }
    btn.disabled = false;
  });
}

/* Every "Connect wallet to ..." button connects the wallet when clicked, instead of sitting greyed out until the wallet is
 * connected at the top of the page. Once connected, the page takes the button over as before. */
const isConnectButton = (b) => !!b && b.tagName === "BUTTON" && b.id !== "connectBtn" && /^Connect wallet/.test(b.textContent.trim());
function freeConnectButtons() {
  if (App.user) return;
  for (const b of document.querySelectorAll("button")) if (b.disabled && isConnectButton(b)) b.disabled = false;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("button");
  if (App.user || !isConnectButton(b)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const n = document.getElementById("connectNote"); if (n && typeof clearStatus === "function") clearStatus(n);
  connectWallet().catch((err) => (typeof connectNote === "function" ? connectNote(errorText(err)) : alert(errorText(err))));
}, true);

window.addEventListener("DOMContentLoaded", () => {
  freeConnectButtons();
  new MutationObserver(freeConnectButtons).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["disabled"] });
  testFaucetBar();
  for (const wait of [1500, 20000, 60000]) setTimeout(() => settleHistory().catch(() => {}), wait); // after the page's own reads, and again in case a server did not know yet
  const btn = $("connectBtn");
  if (btn) btn.addEventListener("click", () => { const n = $("connectNote"); if (n) clearStatus(n); connectWallet().catch((e) => connectNote(errorText(e))); });
  try { if (sessionStorage.getItem("b0x.reconnect")) { sessionStorage.removeItem("b0x.reconnect"); connectWallet().catch(() => {}); } } catch {}
  if (window.ethereum?.on) {
    // Reload only for a wallet connected on this page, and only on a real change. Some wallets repeat these
    // events, and several wallet extensions in one browser can send them over and over: that reloaded pages
    // every few seconds. Pages read the chain through public RPCs, so before connecting the wallet's chain
    // and accounts change nothing shown. At most one such reload every 15 seconds.
    const reloadOnce = () => {
      try { const t = Number(sessionStorage.getItem("b0x.walletReload") || 0); if (Date.now() - t < 15000) return; sessionStorage.setItem("b0x.walletReload", String(Date.now())); } catch {}
      location.reload();
    };
    window.ethereum.on("accountsChanged", (a) => {
      if (!App.user) return;
      const now = (a && a[0] ? a[0] : "").toLowerCase();
      if (now && now !== App.user.toLowerCase()) reloadOnce();
    });
    window.ethereum.on("chainChanged", async (c) => {
      if (!App.user || !App.provider) return;
      let id = null; try { id = BigInt(c); } catch { return; }
      if (id !== BigInt(CONFIG.chainId)) { reloadOnce(); return; } // moved off this page's chain: show it as wrong
      if ($("networkStatus") && /Wrong network/.test($("networkStatus").textContent)) reloadOnce(); // moved onto it
    });
  }
});

/* ---------------- price chart (pricechart.js) ----------------
 * Our three pools, read from their vaults (pool id, tokens, the PoolManager), then PriceChart draws every trade.
 * Keys match B0xScan's, so the chart can start from a data host's candles.json. */
async function mountPriceChart(el, startKey) {
  if (typeof PriceChart === "undefined") return null;
  const rpc = rpcProvider();
  const V = ["function poolId() view returns (bytes32)", "function currency0() view returns (address)", "function currency1() view returns (address)", "function manager() view returns (address)"];
  const T = ["function symbol() view returns (string)", "function decimals() view returns (uint8)"];
  const known = { [String(CONFIG.b0x).toLowerCase()]: "B0x", [String(CONFIG.xbtc).toLowerCase()]: "0xBTC", [String(CONFIG.weth).toLowerCase()]: "WETH", [String(CONFIG.rightsTo0xBitcoin || "").toLowerCase()]: "R0xBTC" };
  const token = async (a) => {
    const c = new ethers.Contract(a, T, rpc);
    return { symbol: known[a.toLowerCase()] || await c.symbol().catch(() => "?"), decimals: Number(await c.decimals()) };
  };
  const defs = [["b0x-xbtc", CONFIG.vault], ["xbtc-weth", CONFIG.wethVault], ["b0x-rights", CONFIG.rightsVault]].filter(([, v]) => v);
  let manager = null;
  const pools = (await Promise.all(defs.map(async ([key, v]) => {
    try {
      const c = new ethers.Contract(v, V, rpc);
      const [poolId, a0, a1, m] = await Promise.all([c.poolId(), c.currency0(), c.currency1(), c.manager().catch(() => null)]);
      if (m) manager = m;
      const [c0, c1] = await Promise.all([token(a0), token(a1)]);
      return { key, poolId, c0, c1, label: `${c0.symbol}/${c1.symbol}` };
    } catch { return null; }
  }))).filter(Boolean);
  const feeds = { 1: "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419", 11155111: "0x694AA1769357215DE4FAC081bf1f309aDC325306", 31337: "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419" /* a local fork of Ethereum */ };
  const ethUsd = async () => {
    const f = feeds[Number(CONFIG.chainId)]; if (!f) return null;
    const r = await new ethers.Contract(f, ["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"], rpc).latestRoundData();
    return Date.now() / 1000 - Number(r[3]) < 86400 * 2 ? Number(r[1]) / 1e8 : null;
  };
  return PriceChart.mount(el, { ethers, chainId: Number(CONFIG.chainId), call: (m, p) => rpc.send(m, p), pools, poolManager: manager, ethUsd, start: startKey, startBlock: Number(CONFIG.startBlock) || 0 });
}

/* ---------------- a vault's returns ----------------
 * What staking pays right now, read from the chain: the vault's value in USD (its tokens through the lens, priced
 * with our pools and Chainlink's ETH/USD) and its reward streams (each pays its amount evenly over its 30 days). */
const RETURNS_ETH_FEED = { 1: "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419", 11155111: "0x694AA1769357215DE4FAC081bf1f309aDC325306", 31337: "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419" /* a local fork of Ethereum */ };
async function vaultReturns(pool) {
  const rpc = App.site ??= rpcProvider();
  const chain = Number(CONFIG.chainId);
  const V = new ethers.Contract(pool.vault, ["function totalSupply() view returns (uint256)", "function poolId() view returns (bytes32)", "function currency0() view returns (address)",
    "function getActiveTokens() view returns (address[])", "function currentStream(address) view returns (uint256 amount, uint256 startDay, uint256 endDay)"], rpc);
  const lens = new ethers.Contract(CONFIG.lens, ["function previewRedeem(address,uint256) view returns (uint256,uint256,uint256,uint256)"], rpc);
  const sv = new ethers.Contract(STATE_VIEW, ["function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)"], rpc);
  // USD of each of our tokens: ETH from Chainlink, then through the three pools
  const usd = {};
  try { const r = await new ethers.Contract(RETURNS_ETH_FEED[chain], ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"], rpc).latestRoundData(); if (Date.now() / 1000 - Number(r[3]) < 2 * 86400) usd.WETH = usd.ETH = Number(r[1]) / 1e8; } catch {}
  usd.USDC = 1;
  const pxs = sv ? await Promise.all(VAULT_POOLS.map(async (p) => {
    try { const v = new ethers.Contract(p.vault, ["function poolId() view returns (bytes32)", "function currency0() view returns (address)"], rpc);
      const [id, c0] = await Promise.all([v.poolId(), v.currency0()]); const s = await sv.getSlot0(id);
      const t0 = p.a.address.toLowerCase() === c0.toLowerCase() ? p.a : p.b, t1 = t0 === p.a ? p.b : p.a;
      const r = Number(s[0]) / 2 ** 96; return { t0, t1, px: r * r * 10 ** (t0.decimals - t1.decimals) }; } catch { return null; }
  })) : [];
  for (let pass = 0; pass < 3; pass++) for (const x of pxs) if (x && x.px) {
    if (usd[x.t1.symbol] != null && usd[x.t0.symbol] == null) usd[x.t0.symbol] = x.px * usd[x.t1.symbol];
    if (usd[x.t0.symbol] != null && usd[x.t1.symbol] == null) usd[x.t1.symbol] = usd[x.t0.symbol] / x.px;
  }
  const supply = await V.totalSupply();
  let tvlUsd = null;
  if (supply > 0n) {
    const [r, c0] = await Promise.all([lens.previewRedeem(pool.vault, supply), V.currency0()]);
    const t0 = pool.a.address.toLowerCase() === c0.toLowerCase() ? pool.a : pool.b, t1 = t0 === pool.a ? pool.b : pool.a;
    const a0 = Number(ethers.formatUnits(r[0] + r[2], t0.decimals)), a1 = Number(ethers.formatUnits(r[1] + r[3], t1.decimals));
    if (usd[t0.symbol] != null && usd[t1.symbol] != null) tvlUsd = a0 * usd[t0.symbol] + a1 * usd[t1.symbol];
  }
  const today = Math.floor(Date.now() / 86400000);
  const streams = [];
  for (const t of await V.getActiveTokens().catch(() => [])) {
    const [amount, startDay, endDay] = await V.currentStream(t).catch(() => [0n, 0n, 0n]);
    if (amount === 0n || Number(endDay) <= today) continue;
    const tok = Object.values(TOKEN).find((x) => x.address && x.address.toLowerCase() === t.toLowerCase()) || (t.toLowerCase() === String(CONFIG.usdc).toLowerCase() ? { symbol: "USDC", decimals: 6 } : null);
    const days = Math.max(1, Number(endDay - startDay)), perDay = tok ? Number(ethers.formatUnits(amount, tok.decimals)) / days : null;
    streams.push({ token: t, symbol: tok ? tok.symbol : t.slice(0, 8) + "…", perDay, usdPerDay: tok && usd[tok.symbol] != null ? perDay * usd[tok.symbol] : null, endDay: Number(endDay) });
  }
  const year = streams.reduce((s, x) => s + (x.usdPerDay || 0) * 365, 0);
  return { tvlUsd, streams, rewardApr: tvlUsd ? year / tvlUsd : null, unpriced: streams.filter((x) => x.usdPerDay == null).length, usd };
}
