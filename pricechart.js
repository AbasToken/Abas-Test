/* B0x price charts: every trade in our Uniswap v4 pools, as candles.
 *
 * Shared by the site's Swap page and B0xScan (the same file in both). Where the prices come from:
 *   1. candles.json from a B0xScan data host (hourly candles for 120 days, daily forever), if one answers;
 *   2. what this browser saved on an earlier visit (localStorage), if it reaches further;
 *   3. the chain itself, for every block after that: one eth_getLogs for our pools' Swap events (never all of
 *      Uniswap's: the request names our pool ids), then the blocks' times.
 * So the chart works with no data host at all (it then starts from the last day the RPCs keep), and stays current
 * every 30 seconds. A candle is [t, open, high, low, close, volume0, volume1, trades], prices in the pool's own terms
 * (token1 per token0, decimals applied), exactly as B0xScan's core builds them.
 *
 * PriceChart.mount(element, {
 *   ethers, chainId,
 *   call: (method, params) => Promise,       // JSON-RPC through the page's RPC (or wallet)
 *   pools: [{ key, label, poolId, c0: { symbol, decimals }, c1: { symbol, decimals } }],
 *   poolManager,                              // Uniswap v4 PoolManager address
 *   data: [base URLs of data hosts]           // optional; defaults to data.bzerox.org for the chain
 *   candles, prices,                          // optional: already loaded (B0xScan passes its own)
 *   ethUsd: () => Promise<number|null>,       // today's ETH price (Chainlink), for USD
 *   start: pool key to show first
 * })
 * Needs LightweightCharts (vendor/lightweight-charts.standalone.production.js, Apache-2.0, by TradingView). */
(function (root) {
  "use strict";
  const DEFAULT_DATA = { 1: ["https://data.bzerox.org/mainnet/"], 11155111: ["https://data.bzerox.org/sepolia/"] };
  const HOUR_DAYS = 120;
  const FILL_MAX = 200000; // most blocks read from the chain in one go (about 4 weeks on Ethereum)
  const css = `
.pc { position: relative; }
.pc-top { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: baseline; justify-content: space-between; margin-bottom: 8px; }
.pc-what { font-size: 13px; color: #e6e9f0; font-weight: 600; margin-bottom: 2px; }
.pc-price { font-size: 26px; font-weight: 700; font-variant-numeric: tabular-nums; }
.pc-chg { font-weight: 600; margin-left: 8px; font-size: 14px; }
.pc-up { color: #3ecf8e; } .pc-down { color: #ef5959; }
.pc-stats { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: 12.5px; color: #8b93a7; }
.pc-stats b { color: #e6e9f0; font-weight: 600; font-variant-numeric: tabular-nums; }
.pc-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 6px 0 8px; }
.pc-bar .pc-g { display: inline-flex; border: 1px solid #232838; border-radius: 8px; overflow: hidden; }
.pc-bar button { background: transparent; color: #8b93a7; border: 0; padding: 5px 10px; font-size: 12.5px; cursor: pointer; }
.pc-bar button + button { border-left: 1px solid #232838; }
.pc-bar button.on { background: #4f8cff; color: #fff; }
.pc-bar button:hover:not(.on) { color: #e6e9f0; }
.pc-bar .pc-sp { flex: 1; }
.pc-chart { height: 340px; width: 100%; }
.pc-note { font-size: 12px; color: #8b93a7; margin-top: 6px; min-height: 16px; }
.pc-empty[hidden] { display: none; }
.pc-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center; color: #8b93a7; font-size: 14px; padding: 20px; pointer-events: none; }
.pc-tip { position: absolute; top: 4px; left: 8px; font-size: 12px; color: #8b93a7; pointer-events: none; z-index: 3; font-variant-numeric: tabular-nums; }
.pc-tip b { color: #e6e9f0; font-weight: 600; }
@media (max-width: 600px) { .pc-chart { height: 260px; } .pc-price { font-size: 21px; } }`;

  /* ---------- candles (the same rules as B0xScan's core) ---------- */
  function priceOf(pool, sqrt) {
    const r = Number(BigInt(sqrt)) / 2 ** 96;
    return r * r * 10 ** (pool.c0.decimals - pool.c1.decimals);
  }
  function addToCandle(list, t, px, v0, v1) {
    const last = list[list.length - 1];
    if (last && last[0] === t) { last[2] = Math.max(last[2], px); last[3] = Math.min(last[3], px); last[4] = px; last[5] += v0; last[6] += v1; last[7]++; return; }
    if (last && last[0] > t) return;
    const open = last ? last[4] : px;
    list.push([t, open, Math.max(open, px), Math.min(open, px), px, v0, v1, 1]);
  }
  function foldSwap(K, pool, b, i, t, amount0, amount1, sqrt) {
    if (K.last && (b < K.last.b || (b === K.last.b && i <= K.last.i))) return;
    const px = priceOf(pool, sqrt); if (!px || !isFinite(px)) return;
    const v0 = Math.abs(Number(amount0)) / 10 ** pool.c0.decimals, v1 = Math.abs(Number(amount1)) / 10 ** pool.c1.decimals;
    const c = K.pools[pool.key] ||= { h: [], d: [] };
    addToCandle(c.h, Math.floor(t / 3600) * 3600, px, v0, v1);
    addToCandle(c.d, Math.floor(t / 86400) * 86400, px, v0, v1);
    const cut = t - HOUR_DAYS * 86400; let k = 0; while (k < c.h.length && c.h[k][0] < cut) k++; if (k) c.h.splice(0, k);
    K.last = { b, i };
  }

  /* ---------- numbers ---------- */
  const SUB = "₀₁₂₃₄₅₆₇₈₉";
  /** what each token is called in the headline */
  const NAME = { "0xBTC": "0xBitcoin (0xBTC)", B0x: "B0x", R0xBTC: "RightsTo0xBitcoin (R0xBTC)", WETH: "WETH (ETH)", ETH: "ETH" };
  /** 0.00000312 -> "0.0₅312": small prices stay readable */
  function fmt(x, usd) {
    if (x == null || !isFinite(x)) return "–";
    const a = Math.abs(x), pre = usd ? "$" : "";
    if (a === 0) return pre + "0";
    if (a >= 1000) return pre + x.toLocaleString(undefined, { maximumFractionDigits: 2 });
    if (a >= 1) return pre + x.toLocaleString(undefined, { maximumFractionDigits: 4 });
    const zeros = Math.floor(-Math.log10(a)); // zeros right after the decimal point
    if (zeros >= 4) {
      const digits = (a * 10 ** (zeros + 1)).toPrecision(4).replace(".", "").replace(/0+$/, "") || "0";
      return `${pre}0.0${String(zeros).split("").map((d) => SUB[d]).join("")}${digits}`; // 0.0000427 -> 0.0₄427
    }
    return pre + a.toPrecision(4).replace(/0+$/, "").replace(/\.$/, "");
  }
  const fmtVol = (x, sym) => {
    if (x == null) return "–";
    const n = x >= 1e6 ? (x / 1e6).toFixed(2) + "M" : x >= 1e4 ? (x / 1e3).toFixed(1) + "k" : fmt(x);
    return sym === "USD" ? "$" + n : n + (sym ? " " + sym : "");
  };
  const precisionOf = (x) => (!x || !isFinite(x) ? 4 : Math.min(15, Math.max(2, Math.ceil(-Math.log10(Math.abs(x))) + 3)));

  /* ---------- the chart ---------- */
  function mount(el, opts) {
    const LW = root.LightweightCharts;
    if (!LW) { el.textContent = "The chart library did not load."; return; }
    if (!document.getElementById("pc-css")) { const st = document.createElement("style"); st.id = "pc-css"; st.textContent = css; document.head.append(st); }
    const ethers = opts.ethers || root.ethers;
    const pools = opts.pools.filter((p) => p && p.poolId);
    const store = `b0x.candles.${opts.chainId}.${pools.map((p) => p.poolId.slice(2, 10)).join("")}`; // new pools after a relaunch: start afresh
    const ui = { pool: opts.start && pools.some((p) => p.key === opts.start) ? opts.start : pools[0] && pools[0].key, range: "1W", unit: "pair", kind: "candle", flip: {} };
    try { Object.assign(ui, JSON.parse(localStorage.getItem("b0x.chart.ui") || "{}"), opts.start ? { pool: opts.start } : {}); } catch {}
    if (!pools.some((p) => p.key === ui.pool)) ui.pool = pools[0] && pools[0].key;
    let lastSig = "", fitted = false, K = { v: 1, to: 0, pools: {} }, prices = [], ethNow = null, source = "", gap = "", busy = false, timer = null, dead = false;

    el.classList.add("pc");
    el.innerHTML = `<div class="pc-top"><div><div class="pc-what"></div><span class="pc-price">–</span><span class="pc-chg"></span><div class="pc-pair" style="font-size:12.5px;color:#8b93a7"></div></div><div class="pc-stats"></div></div>
      <div class="pc-bar"><span class="pc-g" data-g="pool">${pools.map((p) => `<button data-v="${p.key}">${esc(p.label)}</button>`).join("")}</span>
        <span class="pc-sp"></span>
        <span class="pc-g" data-g="range">${["1D", "1W", "1M", "3M", "1Y", "All"].map((r) => `<button data-v="${r}">${r}</button>`).join("")}</span>
        <span class="pc-g" data-g="unit"><button data-v="pair">Pair</button><button data-v="usd">USD</button></span>
        <span class="pc-g" data-g="kind"><button data-v="candle" title="Candles">Candles</button><button data-v="line" title="Line">Line</button></span>
        <span class="pc-g"><button data-flip title="Show the other token's price">⇄</button></span></div>
      <div style="position:relative"><div class="pc-tip"></div><div class="pc-chart"></div><div class="pc-empty" hidden></div></div>
      <div class="pc-note"></div>`;
    const $ = (s) => el.querySelector(s);
    const chart = LW.createChart($(".pc-chart"), {
      autoSize: true,
      layout: { background: { type: "solid", color: "transparent" }, textColor: "#8b93a7", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: "rgba(35,40,56,0.6)" }, horzLines: { color: "rgba(35,40,56,0.6)" } },
      rightPriceScale: { borderColor: "#232838", scaleMargins: { top: 0.12, bottom: 0.26 } },
      timeScale: { borderColor: "#232838", timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: { mode: 0 },
      localization: { priceFormatter: (x) => fmt(x, ui.unit === "usd") },
    });
    const up = "#3ecf8e", down = "#ef5959";
    const candleS = chart.addSeries(LW.CandlestickSeries, { upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false });
    const lineS = chart.addSeries(LW.AreaSeries, { lineColor: "#4f8cff", topColor: "rgba(79,140,255,0.28)", bottomColor: "rgba(79,140,255,0.02)", lineWidth: 2, visible: false });
    const volS = chart.addSeries(LW.HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    let shownRows = [];
    chart.subscribeCrosshairMove((p) => {
      const tip = $(".pc-tip");
      if (!p || !p.time) { tip.innerHTML = ""; return; }
      const r = shownRows.find((x) => x.time === p.time); if (!r) { tip.innerHTML = ""; return; }
      const u = ui.unit === "usd";
      tip.innerHTML = `${new Date(r.time * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: r.daily ? undefined : "short" })} · O <b>${fmt(r.open, u)}</b> H <b>${fmt(r.high, u)}</b> L <b>${fmt(r.low, u)}</b> C <b>${fmt(r.close, u)}</b> · ${r.trades} trade${r.trades === 1 ? "" : "s"} · vol <b>${fmtVol(r.vol, r.volSym)}</b>`;
    });

    /* which token's price a pool shows: B0x where there is one, else the first token; ⇄ swaps it */
    function orient(p) {
      // R0xBTC's price in B0x for that pool (B0x's own price is in B0x/0xBTC), B0x's where it's paired, else the first
      const has = (sym) => p.c0.symbol === sym || p.c1.symbol === sym;
      let baseIs0 = has("R0xBTC") ? p.c0.symbol === "R0xBTC" : has("B0x") ? p.c0.symbol === "B0x" : true;
      if (ui.flip[p.key]) baseIs0 = !baseIs0;
      return { baseIs0, base: baseIs0 ? p.c0 : p.c1, quote: baseIs0 ? p.c1 : p.c0 };
    }
    /* a pool's close at or before time t (hourly where kept, else daily), oriented as asked */
    function closeAt(key, t, wantBaseSym) {
      const c = K.pools[key], p = pools.find((x) => x.key === key); if (!c || !p) return null;
      const list = c.h.length && c.h[0][0] <= t ? c.h : c.d;
      let lo = 0, hi = list.length - 1, best = null;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m][0] <= t) { best = list[m]; lo = m + 1; } else hi = m - 1; }
      if (!best) best = list[0]; if (!best) return null;
      return p.c0.symbol === wantBaseSym ? best[4] : 1 / best[4];
    }
    /* ETH in USD at time t: the data host's samples where there are some, else today's (Chainlink) */
    function ethUsdAt(t) {
      let best = null;
      for (const s of prices) { if (!s.ethUsd) continue; if (s.t <= t) best = s.ethUsd; else { if (best == null) best = s.ethUsd; break; } }
      return best || ethNow;
    }
    /* a token's USD at time t, through our pools: ETH from Chainlink, 0xBTC from 0xBTC/WETH, B0x from B0x/0xBTC,
       R0xBTC from B0x/R0xBTC */
    function usdOf(sym, t, depth = 0) {
      if (depth > 3) return null;
      if (sym === "ETH" || sym === "WETH") return ethUsdAt(t);
      const via = { "0xBTC": ["WETH", "xbtc"], B0x: ["0xBTC", "b0x"], R0xBTC: ["B0x", "rights"] }[sym]; if (!via) return null;
      const p = pools.find((x) => (x.c0.symbol === sym && x.c1.symbol === via[0]) || (x.c1.symbol === sym && x.c0.symbol === via[0])); if (!p) return null;
      const px = closeAt(p.key, t, sym), u = usdOf(via[0], t, depth + 1);
      return px != null && u != null ? px * u : null;
    }

    function rows() {
      const p = pools.find((x) => x.key === ui.pool); if (!p) return [];
      const c = K.pools[p.key]; if (!c) return [];
      const daily = ui.range === "1Y" || ui.range === "All";
      const list = daily ? c.d : c.h.length ? c.h : c.d;
      const span = { "1D": 86400, "1W": 7 * 86400, "1M": 30 * 86400, "3M": 90 * 86400, "1Y": 365 * 86400, All: Infinity }[ui.range];
      const now = Math.floor(Date.now() / 1000), o = orient(p), usd = ui.unit === "usd";
      // hours (or days) with no trade are drawn flat at the last price, so the time axis is honest
      const step = daily ? 86400 : 3600, nowSlot = Math.floor(now / step) * step;
      const filled = [];
      let prev = null;
      for (const x of list) {
        if (prev) for (let t = prev[0] + step; t < x[0] && filled.length < 5000; t += step) filled.push([t, prev[4], prev[4], prev[4], prev[4], 0, 0, 0]);
        filled.push(x); prev = x;
      }
      if (prev) for (let t = prev[0] + step; t <= nowSlot && filled.length < 6000; t += step) filled.push([t, prev[4], prev[4], prev[4], prev[4], 0, 0, 0]);
      const out = [];
      for (const x of filled) {
        if (x[0] < now - span) continue;
        let [t, op, hi, lo, cl] = x; const v0 = x[5], v1 = x[6], n = x[7];
        if (!o.baseIs0) { [op, hi, lo, cl] = [1 / op, 1 / lo, 1 / hi, 1 / cl]; }
        let k = 1;
        if (usd) { const u = usdOf(o.quote.symbol, t + (daily ? 86399 : 3599)); if (u == null) continue; k = u; }
        const qv = o.baseIs0 ? v1 : v0;
        out.push({ time: t, open: op * k, high: hi * k, low: lo * k, close: cl * k, trades: n, vol: usd ? qv * k : qv, volSym: usd ? "USD" : o.quote.symbol, daily, up: cl >= op });
      }
      return out;
    }
    function draw(fit) {
      const p = pools.find((x) => x.key === ui.pool);
      for (const g of el.querySelectorAll(".pc-g[data-g]")) for (const b of g.querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === ui[g.dataset.g]);
      if (!p) { $(".pc-empty").hidden = false; $(".pc-empty").textContent = "No pools on this network yet."; return; }
      const o = orient(p), usd = ui.unit === "usd", rs = rows();
      shownRows = rs;
      const prec = precisionOf(rs.length ? rs[rs.length - 1].close : null);
      const pf = { type: "price", precision: prec, minMove: 10 ** -prec };
      candleS.applyOptions({ visible: ui.kind === "candle", priceFormat: pf }); lineS.applyOptions({ visible: ui.kind === "line", priceFormat: pf });
      const sig = [ui.pool, ui.range, ui.unit, ui.flip[ui.pool] ? 1 : 0, rs.length, rs.length ? rs[rs.length - 1].time : 0, rs.length ? rs[rs.length - 1].close : 0, rs.reduce((n, r) => n + r.trades, 0)].join("|");
      if (sig !== lastSig) { // the same candles as last time: leave the chart (and its zoom) alone
        lastSig = sig;
        candleS.setData(rs.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
        lineS.setData(rs.map(({ time, close }) => ({ time, value: close })));
        volS.setData(rs.map((r) => ({ time: r.time, value: r.vol, color: r.up ? "rgba(62,207,142,0.35)" : "rgba(239,89,89,0.35)" })));
      }
      if (fit !== false || (!fitted && rs.length)) {
        chart.timeScale().fitContent(); fitted = rs.length > 0;
        if (rs.length && rs.length < 40) chart.timeScale().setVisibleLogicalRange({ from: rs.length - 40, to: rs.length + 2 }); // a few candles stay candle-sized
      }
      const e = $(".pc-empty");
      if (e.hidden !== rs.length > 0) e.hidden = rs.length > 0;
      if (!rs.length) setText(e, !K.pools[p.key] ? (busy ? "Reading trades…" : `No trades in the ${p.label} pool yet.`) : usd ? "No USD price for this range yet." : "No trades in this range. Try a longer one.");
      // the headline: the latest price, its change over 24 hours, and the day's numbers (from hourly candles)
      const c = K.pools[p.key];
      const now = Math.floor(Date.now() / 1000);
      const conv = (x, t) => { let v = o.baseIs0 ? x : 1 / x; if (usd) { const u = usdOf(o.quote.symbol, t); if (u == null) return null; v *= u; } return v; };
      let last = null, ago = null, hi = null, lo = null, vol = 0, n = 0;
      if (c && (c.h.length || c.d.length)) {
        const all = c.h.length ? c.h : c.d, L = all[all.length - 1];
        last = conv(L[4], now);
        const day = all.filter((x) => x[0] >= now - 86400);
        const before = all.filter((x) => x[0] < now - 86400).pop();
        ago = before ? conv(before[4], now - 86400) : day.length ? conv(day[0][1], now - 86400) : null;
        for (const x of day) { const h = conv(o.baseIs0 ? x[2] : x[3], x[0]), l = conv(o.baseIs0 ? x[3] : x[2], x[0]); if (h != null) hi = hi == null ? h : Math.max(hi, h); if (l != null) lo = lo == null ? l : Math.min(lo, l); vol += o.baseIs0 ? x[6] : x[5]; n += x[7]; }
      }
      setText($(".pc-price"), last == null ? "–" : `${fmt(last, usd)}${usd ? "" : " " + o.quote.symbol}`);
      const ch = last != null && ago ? (last / ago - 1) * 100 : null;
      const cls = "pc-chg " + (ch == null ? "" : ch >= 0 ? "pc-up" : "pc-down"); if ($(".pc-chg").className !== cls) $(".pc-chg").className = cls;
      setText($(".pc-chg"), ch == null ? "" : `${ch >= 0 ? "+" : ""}${ch.toFixed(2)}% 24h`);
      setText($(".pc-what"), `Price of 1 ${NAME[o.base.symbol] || o.base.symbol}`);
      setText($(".pc-pair"), `in ${usd ? "US dollars" : NAME[o.quote.symbol] || o.quote.symbol}, from the ${p.label} pool`);
      const qUsd = usd ? usdOf(o.quote.symbol, now) : null;
      setHtml($(".pc-stats"), `<span>24h high <b>${fmt(hi, usd)}</b></span><span>24h low <b>${fmt(lo, usd)}</b></span>
        <span>24h volume <b>${fmtVol(usd && qUsd ? vol * qUsd : vol, usd ? "USD" : o.quote.symbol)}</b></span><span>24h trades <b>${n.toLocaleString()}</b></span>`);
      setText($(".pc-note"), [source, gap, usd && !prices.length ? "USD uses today's ETH price for every candle (no price history from a data host)." : ""].filter(Boolean).join(" · "));
      try { localStorage.setItem("b0x.chart.ui", JSON.stringify({ range: ui.range, unit: ui.unit, kind: ui.kind, flip: ui.flip, pool: ui.pool })); } catch {}
    }
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.hasAttribute("data-flip")) { ui.flip[ui.pool] = !ui.flip[ui.pool]; draw(); return; }
      const g = b.closest(".pc-g[data-g]"); if (!g) return;
      ui[g.dataset.g] = b.dataset.v; draw();
    });

    /* ---------- data ---------- */
    async function getJSON(url, ms = 8000) {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
      try { const r = await fetch(url, { signal: ctl.signal, cache: "no-cache" }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); } finally { clearTimeout(t); }
    }
    function saveLocal() { try { localStorage.setItem(store, JSON.stringify(K)); } catch {} }
    async function load() {
      try { await loadData(); } catch (e) { source = ""; gap = `The saved price history could not be read (${String(e.message || e).slice(0, 60)}).`; }
      if (!source) source = "Trades read from the chain";
      if (opts.ethUsd) opts.ethUsd().then((x) => { if (x) { ethNow = x; draw(false); } }).catch(() => {});
      draw();
      await fill();
      timer = setInterval(() => { if (!dead && document.visibilityState === "visible") fill(); }, 30000);
    }
    /** Candles come from data hosts and browser storage, which this page does not control: keep only numbers, so
     *  nothing in them can ever reach the page as HTML. Rows of any other shape are dropped. */
    function cleanCandles(k) {
      const num = (x) => (typeof x === "number" && isFinite(x) ? x : NaN);
      const rows = (a) => (Array.isArray(a) ? a : []).map((r) => (Array.isArray(r) && r.length >= 8 ? r.slice(0, 8).map(num) : null)).filter((r) => r && r.every((x) => !isNaN(x)));
      const out = { v: 1, to: num(k && k.to) || 0, pools: {} };
      for (const p of pools) { const c = k && k.pools && k.pools[p.key]; if (c) out.pools[p.key] = { h: rows(c.h), d: rows(c.d) }; }
      return out;
    }
    const cleanPrices = (a) => (Array.isArray(a) ? a : []).filter((s) => s && typeof s.t === "number" && typeof s.ethUsd === "number" && isFinite(s.t) && isFinite(s.ethUsd)).map((s) => ({ t: s.t, ethUsd: s.ethUsd }));
    async function loadData() {
      if (opts.prices) prices = cleanPrices(opts.prices);
      if (opts.candles) { K = cleanCandles(opts.candles); source = "Trades from B0xScan's data"; }
      else {
        const bases = [...new Set([...(opts.data || []), ...dataBases(opts.chainId)].map((b) => (b.endsWith("/") ? b : b + "/")))];
        // Only a host indexing these very pools: after a relaunch, an old host's candles would be the old pools'
        const forUs = (m) => m && typeof m.setup === "string" && pools.every((p) => m.setup.includes(p.poolId.toLowerCase()));
        const got = await Promise.all(bases.map(async (b) => {
          try {
            const [k, m] = await Promise.all([getJSON(b + "candles.json"), getJSON(b + "meta.json")]);
            return k && k.v === 1 && forUs(m) ? { b, k } : null;
          } catch { return null; }
        }));
        const best = got.filter(Boolean).sort((x, y) => y.k.to - x.k.to)[0];
        if (best) {
          K = cleanCandles(best.k); source = `Trades from ${new URL(best.b, location.href).host}, then the chain`;
          if (!prices.length) getJSON(best.b + "prices.json").then((p) => { if (Array.isArray(p)) { prices = cleanPrices(p); draw(false); } }).catch(() => {});
        }
      }
      // what this browser read itself last time, if it reaches further
      try { const mine = JSON.parse(localStorage.getItem(store) || "null"); if (mine && mine.v === 1 && mine.to > K.to) { K = cleanCandles(mine); if (!source) source = "Trades saved in this browser, then the chain"; } } catch {}
    }
    const SWAP = ethers.id("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)");
    const coder = ethers.AbiCoder.defaultAbiCoder();
    /* every Swap in our pools since K.to: read in ranges that shrink when an RPC refuses a wide one */
    async function fill() {
      if (busy || !opts.poolManager || !pools.length) return;
      busy = true;
      try {
        const head = Number(await opts.call("eth_blockNumber", []));
        let from = K.to || 0;
        if (!from || head - from > FILL_MAX) { if (from) gap = "The chart skips some older trades: no data host covers them and the RPC reads at most a few weeks."; from = head - (K.to ? FILL_MAX : 7200 * 7); }
        from = Math.max(from, Number(opts.startBlock) || 0); // never before the pools existed
        // the widest range this chain's RPCs took last time: starting there saves the refusals that find it again
        const spanKey = "b0x.logspan." + opts.chainId;
        let span = Math.min(10000, Math.max(100, Number(localStorage.getItem(spanKey)) || 10000)), logs = [];
        while (from <= head) {
          const to = Math.min(head, from + span - 1);
          try {
            const r = await opts.call("eth_getLogs", [{ address: opts.poolManager, topics: [SWAP, pools.map((p) => p.poolId)], fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16) }]);
            logs.push(...r); from = to + 1; try { localStorage.setItem(spanKey, String(span)); } catch {}
          } catch (e) {
            const m = String(e.message || e).toLowerCase();
            if (span > 100) { span = Math.max(100, Math.floor(span / 4)); continue; }
            if (/prun|history|not available|archive|earliest/.test(m)) { gap = K.to ? "Some trades are missing: no data host covered them, and this RPC no longer keeps them." : "Without a data host the chart starts from the trades the RPC still keeps (about a day)."; from = Math.max(from + 1, head - 7200); continue; }
            throw e;
          }
        }
        const blocks = [...new Set(logs.map((l) => Number(l.blockNumber)))];
        // Each trade's time: exact for a few blocks; for many, read every 300th block (an hour) and place the rest
        // between those by block number (blocks come every 12 seconds, so this is off by seconds, not minutes)
        const times = {}, ask = blocks.length <= 12 ? blocks : [...new Set([blocks[0], blocks[blocks.length - 1], ...blocks.map((b) => b - (b % 300))])].sort((x, y) => x - y);
        const at = {};
        for (let k = 0; k < ask.length; k += 10) {
          const part = ask.slice(k, k + 10);
          const got = await Promise.all(part.map((b) => opts.call("eth_getBlockByNumber", ["0x" + b.toString(16), false]).catch(() => null)));
          part.forEach((b, j) => { if (got[j]) at[b] = Number(got[j].timestamp); });
        }
        const known = Object.keys(at).map(Number).sort((x, y) => x - y);
        for (const b of blocks) {
          if (at[b] != null) { times[b] = at[b]; continue; }
          let lo = null, hi = null; for (const x of known) { if (x <= b) lo = x; else { hi = x; break; } }
          if (lo != null && hi != null) times[b] = Math.round(at[lo] + ((at[hi] - at[lo]) * (b - lo)) / (hi - lo));
          else if (lo != null) times[b] = at[lo] + (b - lo) * 12; else if (hi != null) times[b] = at[hi] - (hi - b) * 12;
        }
        logs.sort((x, y) => Number(x.blockNumber) - Number(y.blockNumber) || Number(x.logIndex) - Number(y.logIndex));
        for (const l of logs) {
          if (l.removed) continue;
          const p = pools.find((x) => x.poolId.toLowerCase() === l.topics[1].toLowerCase()); const t = times[Number(l.blockNumber)];
          if (!p || !t) continue;
          const [a0, a1, sqrt] = coder.decode(["int128", "int128", "uint160", "uint128", "int24", "uint24"], l.data);
          foldSwap(K, p, Number(l.blockNumber), Number(l.logIndex), t, a0, a1, sqrt);
        }
        K.to = head + 1;
        saveLocal();
        draw(false); // new trades only extend the chart: never reset the visitor's zoom
      } catch (e) {
        $(".pc-note").textContent = `Could not read the latest trades (${String(e.message || e).slice(0, 80)}). Trying again in 30 seconds.`;
      } finally { busy = false; }
    }
    load();
    return { destroy() { dead = true; clearInterval(timer); chart.remove(); }, select(key) { if (pools.some((p) => p.key === key)) { ui.pool = key; draw(); } }, refresh: fill };
  }
  /** set text or HTML only if it differs, so nothing on the page flickers when nothing changed */
  function setText(el, t) { if (el && el.textContent !== t) el.textContent = t; }
  function setHtml(el, h) { if (el && el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } }
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  /** The data hosts for a chain: one set by hand in this browser (as B0xScan's Data page does) first, then ours */
  function dataBases(chainId) {
    const out = [];
    try { const x = localStorage.getItem("b0xscan.data." + (chainId === 1 ? "mainnet" : chainId === 11155111 ? "sepolia" : chainId)); if (x) out.push(JSON.parse(x)); } catch {}
    return [...new Set([...out, ...(DEFAULT_DATA[chainId] || [])].filter(Boolean).map((b) => (b.endsWith("/") ? b : b + "/")))];
  }
  root.PriceChart = { mount, fmt, priceOf, dataBases };
})(typeof self !== "undefined" ? self : this);
