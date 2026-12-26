// A browser mining worker: Keccak-256 of the 85-byte B0x V2 message, as fast as plain JavaScript allows, for easy
// vanity addresses (a few characters). Each worker has its own 4-byte nonce prefix, so workers never repeat each other.
//   in:  { template: Uint8Array(85), prefix: Uint8Array(4), mask: Uint8Array(20), pattern: Uint8Array(20), start, targetTop }
//        mask/pattern: an address to look for (all-zero mask: none); targetTop: [hi, lo], the B0x target's top 64 bits as
//        two 32-bit words (leave out: no B0x). Every hash is checked for both: one costs nothing extra.
//   out: { found: { nonce: hex, address: hex } }  and  { hashes: n } about every half second
//        B0x: { solution: { nonce: hex } } for every attempt whose digest's top 64 bits are at most the target's (the
//        page checks the whole digest), and it keeps going
"use strict";
const RC = new Uint32Array([
  0x00000001, 0x00000000, 0x00008082, 0x00000000, 0x0000808a, 0x80000000, 0x80008000, 0x80000000, 0x0000808b, 0x00000000,
  0x80000001, 0x00000000, 0x80008081, 0x80000000, 0x00008009, 0x80000000, 0x0000008a, 0x00000000, 0x00000088, 0x00000000,
  0x80008009, 0x00000000, 0x8000000a, 0x00000000, 0x8000808b, 0x00000000, 0x0000008b, 0x80000000, 0x00008089, 0x80000000,
  0x00008003, 0x80000000, 0x00008002, 0x80000000, 0x00000080, 0x80000000, 0x0000800a, 0x00000000, 0x8000000a, 0x80000000,
  0x80008081, 0x80000000, 0x00008080, 0x80000000, 0x80000001, 0x00000000, 0x80008008, 0x80000000]);
const s = new Uint32Array(50), base = new Uint32Array(50);

// Unrolled by a small generator: every step written out, on 32-bit halves of each 64-bit lane
function permute() {
  let l0 = s[0], h0 = s[1], l1 = s[2], h1 = s[3], l2 = s[4], h2 = s[5], l3 = s[6], h3 = s[7], l4 = s[8], h4 = s[9], l5 = s[10], h5 = s[11], l6 = s[12], h6 = s[13], l7 = s[14], h7 = s[15], l8 = s[16], h8 = s[17], l9 = s[18], h9 = s[19], l10 = s[20], h10 = s[21], l11 = s[22], h11 = s[23], l12 = s[24], h12 = s[25], l13 = s[26], h13 = s[27], l14 = s[28], h14 = s[29], l15 = s[30], h15 = s[31], l16 = s[32], h16 = s[33], l17 = s[34], h17 = s[35], l18 = s[36], h18 = s[37], l19 = s[38], h19 = s[39], l20 = s[40], h20 = s[41], l21 = s[42], h21 = s[43], l22 = s[44], h22 = s[45], l23 = s[46], h23 = s[47], l24 = s[48], h24 = s[49];
  let cl0, ch0, cl1, ch1, cl2, ch2, cl3, ch3, cl4, ch4, dl, dh, bl0, bh0, bl1, bh1, bl2, bh2, bl3, bh3, bl4, bh4, bl5, bh5, bl6, bh6, bl7, bh7, bl8, bh8, bl9, bh9, bl10, bh10, bl11, bh11, bl12, bh12, bl13, bh13, bl14, bh14, bl15, bh15, bl16, bh16, bl17, bh17, bl18, bh18, bl19, bh19, bl20, bh20, bl21, bh21, bl22, bh22, bl23, bh23, bl24, bh24;
  for (let r = 0; r < 48; r += 2) {
    cl0 = l0 ^ l5 ^ l10 ^ l15 ^ l20; ch0 = h0 ^ h5 ^ h10 ^ h15 ^ h20;
    cl1 = l1 ^ l6 ^ l11 ^ l16 ^ l21; ch1 = h1 ^ h6 ^ h11 ^ h16 ^ h21;
    cl2 = l2 ^ l7 ^ l12 ^ l17 ^ l22; ch2 = h2 ^ h7 ^ h12 ^ h17 ^ h22;
    cl3 = l3 ^ l8 ^ l13 ^ l18 ^ l23; ch3 = h3 ^ h8 ^ h13 ^ h18 ^ h23;
    cl4 = l4 ^ l9 ^ l14 ^ l19 ^ l24; ch4 = h4 ^ h9 ^ h14 ^ h19 ^ h24;
    dl = cl4 ^ ((cl1 << 1) | (ch1 >>> 31)); dh = ch4 ^ ((ch1 << 1) | (cl1 >>> 31));
    l0 ^= dl; h0 ^= dh; l5 ^= dl; h5 ^= dh; l10 ^= dl; h10 ^= dh; l15 ^= dl; h15 ^= dh; l20 ^= dl; h20 ^= dh;
    dl = cl0 ^ ((cl2 << 1) | (ch2 >>> 31)); dh = ch0 ^ ((ch2 << 1) | (cl2 >>> 31));
    l1 ^= dl; h1 ^= dh; l6 ^= dl; h6 ^= dh; l11 ^= dl; h11 ^= dh; l16 ^= dl; h16 ^= dh; l21 ^= dl; h21 ^= dh;
    dl = cl1 ^ ((cl3 << 1) | (ch3 >>> 31)); dh = ch1 ^ ((ch3 << 1) | (cl3 >>> 31));
    l2 ^= dl; h2 ^= dh; l7 ^= dl; h7 ^= dh; l12 ^= dl; h12 ^= dh; l17 ^= dl; h17 ^= dh; l22 ^= dl; h22 ^= dh;
    dl = cl2 ^ ((cl4 << 1) | (ch4 >>> 31)); dh = ch2 ^ ((ch4 << 1) | (cl4 >>> 31));
    l3 ^= dl; h3 ^= dh; l8 ^= dl; h8 ^= dh; l13 ^= dl; h13 ^= dh; l18 ^= dl; h18 ^= dh; l23 ^= dl; h23 ^= dh;
    dl = cl3 ^ ((cl0 << 1) | (ch0 >>> 31)); dh = ch3 ^ ((ch0 << 1) | (cl0 >>> 31));
    l4 ^= dl; h4 ^= dh; l9 ^= dl; h9 ^= dh; l14 ^= dl; h14 ^= dh; l19 ^= dl; h19 ^= dh; l24 ^= dl; h24 ^= dh;
    bl0 = l0; bh0 = h0;
    bl16 = (h5 << 4) | (l5 >>> 28); bh16 = (l5 << 4) | (h5 >>> 28);
    bl7 = (l10 << 3) | (h10 >>> 29); bh7 = (h10 << 3) | (l10 >>> 29);
    bl23 = (h15 << 9) | (l15 >>> 23); bh23 = (l15 << 9) | (h15 >>> 23);
    bl14 = (l20 << 18) | (h20 >>> 14); bh14 = (h20 << 18) | (l20 >>> 14);
    bl10 = (l1 << 1) | (h1 >>> 31); bh10 = (h1 << 1) | (l1 >>> 31);
    bl1 = (h6 << 12) | (l6 >>> 20); bh1 = (l6 << 12) | (h6 >>> 20);
    bl17 = (l11 << 10) | (h11 >>> 22); bh17 = (h11 << 10) | (l11 >>> 22);
    bl8 = (h16 << 13) | (l16 >>> 19); bh8 = (l16 << 13) | (h16 >>> 19);
    bl24 = (l21 << 2) | (h21 >>> 30); bh24 = (h21 << 2) | (l21 >>> 30);
    bl20 = (h2 << 30) | (l2 >>> 2); bh20 = (l2 << 30) | (h2 >>> 2);
    bl11 = (l7 << 6) | (h7 >>> 26); bh11 = (h7 << 6) | (l7 >>> 26);
    bl2 = (h12 << 11) | (l12 >>> 21); bh2 = (l12 << 11) | (h12 >>> 21);
    bl18 = (l17 << 15) | (h17 >>> 17); bh18 = (h17 << 15) | (l17 >>> 17);
    bl9 = (h22 << 29) | (l22 >>> 3); bh9 = (l22 << 29) | (h22 >>> 3);
    bl5 = (l3 << 28) | (h3 >>> 4); bh5 = (h3 << 28) | (l3 >>> 4);
    bl21 = (h8 << 23) | (l8 >>> 9); bh21 = (l8 << 23) | (h8 >>> 9);
    bl12 = (l13 << 25) | (h13 >>> 7); bh12 = (h13 << 25) | (l13 >>> 7);
    bl3 = (l18 << 21) | (h18 >>> 11); bh3 = (h18 << 21) | (l18 >>> 11);
    bl19 = (h23 << 24) | (l23 >>> 8); bh19 = (l23 << 24) | (h23 >>> 8);
    bl15 = (l4 << 27) | (h4 >>> 5); bh15 = (h4 << 27) | (l4 >>> 5);
    bl6 = (l9 << 20) | (h9 >>> 12); bh6 = (h9 << 20) | (l9 >>> 12);
    bl22 = (h14 << 7) | (l14 >>> 25); bh22 = (l14 << 7) | (h14 >>> 25);
    bl13 = (l19 << 8) | (h19 >>> 24); bh13 = (h19 << 8) | (l19 >>> 24);
    bl4 = (l24 << 14) | (h24 >>> 18); bh4 = (h24 << 14) | (l24 >>> 18);
    l0 = bl0 ^ (~bl1 & bl2); h0 = bh0 ^ (~bh1 & bh2);
    l1 = bl1 ^ (~bl2 & bl3); h1 = bh1 ^ (~bh2 & bh3);
    l2 = bl2 ^ (~bl3 & bl4); h2 = bh2 ^ (~bh3 & bh4);
    l3 = bl3 ^ (~bl4 & bl0); h3 = bh3 ^ (~bh4 & bh0);
    l4 = bl4 ^ (~bl0 & bl1); h4 = bh4 ^ (~bh0 & bh1);
    l5 = bl5 ^ (~bl6 & bl7); h5 = bh5 ^ (~bh6 & bh7);
    l6 = bl6 ^ (~bl7 & bl8); h6 = bh6 ^ (~bh7 & bh8);
    l7 = bl7 ^ (~bl8 & bl9); h7 = bh7 ^ (~bh8 & bh9);
    l8 = bl8 ^ (~bl9 & bl5); h8 = bh8 ^ (~bh9 & bh5);
    l9 = bl9 ^ (~bl5 & bl6); h9 = bh9 ^ (~bh5 & bh6);
    l10 = bl10 ^ (~bl11 & bl12); h10 = bh10 ^ (~bh11 & bh12);
    l11 = bl11 ^ (~bl12 & bl13); h11 = bh11 ^ (~bh12 & bh13);
    l12 = bl12 ^ (~bl13 & bl14); h12 = bh12 ^ (~bh13 & bh14);
    l13 = bl13 ^ (~bl14 & bl10); h13 = bh13 ^ (~bh14 & bh10);
    l14 = bl14 ^ (~bl10 & bl11); h14 = bh14 ^ (~bh10 & bh11);
    l15 = bl15 ^ (~bl16 & bl17); h15 = bh15 ^ (~bh16 & bh17);
    l16 = bl16 ^ (~bl17 & bl18); h16 = bh16 ^ (~bh17 & bh18);
    l17 = bl17 ^ (~bl18 & bl19); h17 = bh17 ^ (~bh18 & bh19);
    l18 = bl18 ^ (~bl19 & bl15); h18 = bh18 ^ (~bh19 & bh15);
    l19 = bl19 ^ (~bl15 & bl16); h19 = bh19 ^ (~bh15 & bh16);
    l20 = bl20 ^ (~bl21 & bl22); h20 = bh20 ^ (~bh21 & bh22);
    l21 = bl21 ^ (~bl22 & bl23); h21 = bh21 ^ (~bh22 & bh23);
    l22 = bl22 ^ (~bl23 & bl24); h22 = bh22 ^ (~bh23 & bh24);
    l23 = bl23 ^ (~bl24 & bl20); h23 = bh23 ^ (~bh24 & bh20);
    l24 = bl24 ^ (~bl20 & bl21); h24 = bh24 ^ (~bh20 & bh21);
    l0 ^= RC[r]; h0 ^= RC[r + 1];
  }
  s[0] = l0; s[1] = h0; s[2] = l1; s[3] = h1; s[4] = l2; s[5] = h2; s[6] = l3; s[7] = h3; s[8] = l4; s[9] = h4; s[10] = l5; s[11] = h5; s[12] = l6; s[13] = h6; s[14] = l7; s[15] = h7; s[16] = l8; s[17] = h8; s[18] = l9; s[19] = h9; s[20] = l10; s[21] = h10; s[22] = l11; s[23] = h11; s[24] = l12; s[25] = h12; s[26] = l13; s[27] = h13; s[28] = l14; s[29] = h14; s[30] = l15; s[31] = h15; s[32] = l16; s[33] = h16; s[34] = l17; s[35] = h17; s[36] = l18; s[37] = h18; s[38] = l19; s[39] = h19; s[40] = l20; s[41] = h20; s[42] = l21; s[43] = h21; s[44] = l22; s[45] = h22; s[46] = l23; s[47] = h23; s[48] = l24; s[49] = h24;
}


const word = (bytes, at) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

/* ---------- vanity wallets (Safe, Coinbase, Kernel, ERC-6551, CreateX): another factory's address, as B0xRecipes ----------
 * N    = keccak(challenge ++ miner ++ recipeHash ++ counter12), its first prefixBytes bytes then the recipe's prefix
 * salt = keccak(a ++ N ++ b) (flags & 1) else N;  H = keccak(c ++ N ++ d) (flags & 2) else codeHash
 * full = keccak(0xff ++ factory ++ salt ++ H);  CREATE3 (flags & 4): full = keccak(0xd694 ++ full[12:] ++ 0x01)
 * Blocks before N's first free byte never change: absorbed once (a midstate). in: { recipe: {flags, factory, codeHash,
 * a, b, c, d, prefixBytes, prefix, hash}, challenge, miner, prefix (4 bytes, this worker's), mask, pattern, start, hiStart,
 * targetTop (already weight times easier, or none) }. out: { found: { counter, address } }, { solution: { counter } },
 * { hashes: permutations, pos } */
const RATE = 136;
const absorb = (blk) => { for (let w = 0; w < 34; w++) s[w] ^= word(blk, 4 * w); permute(); };
const outBytes = (out, n) => { for (let b = 0; b < n; b++) out[b] = (s[b >> 2] >>> (8 * (b & 3))) & 0xff; return out; };
function pad(msg) {
  const total = (Math.floor(msg.length / RATE) + 1) * RATE, out = new Uint8Array(total);
  out.set(msg); out[msg.length] ^= 0x01; out[total - 1] ^= 0x80; return out;
}
function sponge(before, after, pb, prefix) {
  const msg = new Uint8Array(before.length + 32 + after.length); msg.set(before); msg.set(after, before.length + 32);
  const padded = pad(msg), first = Math.floor((before.length + pb) / RATE), mid = padded.slice();
  for (let j = 0; j < pb; j++) mid[before.length + j] = prefix[j];
  s.fill(0); for (let i = 0; i < first; i++) absorb(mid.subarray(RATE * i, RATE * (i + 1)));
  const tail = padded.slice(RATE * first);
  return { mid: s.slice(), n: tail.length / RATE, tail, off: before.length - RATE * first, buf: new Uint8Array(RATE) };
}
function runSponge(sp, n) {
  s.set(sp.mid);
  for (let i = 0; i < sp.n; i++) {
    const blk = sp.buf; blk.set(sp.tail.subarray(RATE * i, RATE * (i + 1)));
    const o = sp.off - RATE * i;
    for (let j = 0; j < 32; j++) { const p = o + j; if (p >= 0 && p < RATE) blk[p] = n[j]; }
    absorb(blk);
  }
}
function runRecipe(d) {
  const r = d.recipe, pb = r.prefixBytes, wantB0x = !!d.targetTop, want = d.mask.some((x) => x !== 0);
  const tHi = wantB0x ? d.targetTop[0] >>> 0 : 0, tLo = wantB0x ? d.targetTop[1] >>> 0 : 0;
  const nmsg = new Uint8Array(96); nmsg.set(d.challenge); nmsg.set(d.miner, 32); nmsg.set(r.hash, 52); nmsg.set(d.prefix, 84);
  const nblk = pad(nmsg);
  const salt = r.flags & 1 ? sponge(r.a, r.b, pb, r.prefix) : null, code = r.flags & 2 ? sponge(r.c, r.d, pb, r.prefix) : null;
  const ablk = pad(new Uint8Array(85)); ablk[0] = 0xff; ablk.set(r.factory, 1); if (!(r.flags & 2)) ablk.set(r.codeHash, 53);
  const cblk = pad(new Uint8Array(23)); cblk[0] = 0xd6; cblk[1] = 0x94; cblk[22] = 0x01;
  const weight = 2 + (salt ? salt.n : 0) + (code ? code.n : 0) + (r.flags & 4 ? 1 : 0);   // = the contract's weight (permutations)
  const n = new Uint8Array(32), sv = new Uint8Array(32), hv = new Uint8Array(32), full = new Uint8Array(32);
  let counter = d.start >>> 0, hi = d.hiStart >>> 0, done = 0, last = Date.now();
  const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, "0")).join("");
  const ctr = () => { const c = new Uint8Array(12); c.set(d.prefix); c[4] = hi >>> 24; c[5] = hi >>> 16; c[6] = hi >>> 8; c[7] = hi; c[8] = counter >>> 24; c[9] = counter >>> 16; c[10] = counter >>> 8; c[11] = counter; return "0x" + hex(c); };
  for (;;) {
    for (let k = 0; k < 512; k++) {
      nblk[88] = hi >>> 24; nblk[89] = hi >>> 16; nblk[90] = hi >>> 8; nblk[91] = hi;
      nblk[92] = counter >>> 24; nblk[93] = counter >>> 16; nblk[94] = counter >>> 8; nblk[95] = counter;
      s.fill(0); absorb(nblk); outBytes(n, 32);
      for (let j = 0; j < pb; j++) n[j] = r.prefix[j];
      if (salt) { runSponge(salt, n); outBytes(sv, 32); } else sv.set(n);
      if (code) { runSponge(code, n); outBytes(hv, 32); ablk.set(hv, 53); }
      ablk.set(sv, 21); s.fill(0); absorb(ablk); outBytes(full, 32);
      if (r.flags & 4) { cblk.set(full.subarray(12, 32), 2); s.fill(0); absorb(cblk); outBytes(full, 32); }
      const a = full.subarray(12, 32);
      if (wantB0x) {
        const dHi = ((a[0] << 24) | (a[1] << 16) | (a[2] << 8) | a[3]) >>> 0, dLo = ((a[4] << 24) | (a[5] << 16) | (a[6] << 8) | a[7]) >>> 0;
        if (dHi < tHi || (dHi === tHi && dLo <= tLo)) postMessage({ solution: { counter: ctr() } });
      }
      if (want) {
        let m = true; for (let j = 0; j < 20 && m; j++) if ((a[j] & d.mask[j]) !== d.pattern[j]) m = false;
        if (m) postMessage({ found: { counter: ctr(), address: "0x" + hex(a) } });
      }
      counter = (counter + 1) >>> 0; if (counter === 0) hi++;
    }
    done += 512 * weight;
    const now = Date.now(); if (now - last > 500) { postMessage({ hashes: done, pos: [hi, counter], weight }); done = 0; last = now; }
  }
}

onmessage = (e) => {
  if (e.data.recipe) return runRecipe(e.data);
  const { template, prefix, mask = new Uint8Array(20), pattern = new Uint8Array(20), start = 0, hiStart = 0, targetTop } = e.data;
  const b0x = !!targetTop, want = mask.some((x) => x !== 0), tHi = b0x ? targetTop[0] >>> 0 : 0, tLo = b0x ? targetTop[1] >>> 0 : 0;
  const swap = (x) => (((x & 0xff) << 24) | ((x & 0xff00) << 8) | ((x >>> 8) & 0xff00) | (x >>> 24)) >>> 0;
  const block = new Uint8Array(200); block.set(template); block.set(prefix, 41); block[85] = 0x01; block[135] |= 0x80;
  for (let i = 0; i < 50; i++) base[i] = word(block, 4 * i);
  // The address is hash bytes 12-31: words 3 to 7 of the state. Mask and pattern as the same words.
  const m = new Uint32Array(8), p = new Int32Array(8), full = new Uint8Array(32), pfull = new Uint8Array(32); // signed, as & gives
  full.set(mask, 12); pfull.set(pattern, 12);
  for (let i = 3; i < 8; i++) { m[i] = word(full, 4 * i); p[i] = word(pfull, 4 * i); }
  let counter = start >>> 0, hi = hiStart >>> 0, done = 0, last = Date.now();   // start/hiStart: where an earlier run stopped
  // Nonce bytes 45-52 count: the low 32 bits go in bytes 49-52, which are in state words 12 (byte 49-51) and 13 (byte 52)
  for (;;) {
    for (let k = 0; k < 4096; k++) {
      s.set(base);
      // bytes 45-48 (hi counter, big-endian) and 49-52 (counter, big-endian): words 11 (bytes 44-47), 12 (48-51), 13 (52-55)
      const c = counter;
      s[11] = base[11] ^ (((hi >>> 24) & 0xff) << 8 | ((hi >>> 16) & 0xff) << 16 | ((hi >>> 8) & 0xff) << 24);
      s[12] = base[12] ^ ((hi & 0xff) | ((c >>> 24) & 0xff) << 8 | ((c >>> 16) & 0xff) << 16 | ((c >>> 8) & 0xff) << 24);
      s[13] = base[13] ^ (c & 0xff);
      permute();
      if (b0x) { // the digest starts with the address: hash bytes 12-19 are its top 64 bits, big-endian
        const dHi = swap(s[3]), dLo = swap(s[4]);
        if (dHi < tHi || (dHi === tHi && dLo <= tLo)) {
          const nonce = new Uint8Array(12); nonce.set(prefix, 0);
          nonce[4] = (hi >>> 24) & 0xff; nonce[5] = (hi >>> 16) & 0xff; nonce[6] = (hi >>> 8) & 0xff; nonce[7] = hi & 0xff;
          nonce[8] = (c >>> 24) & 0xff; nonce[9] = (c >>> 16) & 0xff; nonce[10] = (c >>> 8) & 0xff; nonce[11] = c & 0xff;
          postMessage({ solution: { nonce: "0x" + Array.from(nonce, (x) => x.toString(16).padStart(2, "0")).join("") } });
        }
      }
      if (want && (s[3] & m[3]) === p[3] && (s[4] & m[4]) === p[4] && (s[5] & m[5]) === p[5] && (s[6] & m[6]) === p[6] && (s[7] & m[7]) === p[7]) {
        const nonce = new Uint8Array(12); nonce.set(prefix, 0);
        nonce[4] = (hi >>> 24) & 0xff; nonce[5] = (hi >>> 16) & 0xff; nonce[6] = (hi >>> 8) & 0xff; nonce[7] = hi & 0xff;
        nonce[8] = (c >>> 24) & 0xff; nonce[9] = (c >>> 16) & 0xff; nonce[10] = (c >>> 8) & 0xff; nonce[11] = c & 0xff;
        const out = new Uint8Array(20); for (let i = 0; i < 20; i++) out[i] = (s[(12 + i) >> 2] >>> (8 * ((12 + i) & 3))) & 0xff;
        const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, "0")).join("");
        postMessage({ found: { nonce: "0x" + hex(nonce), address: "0x" + hex(out) } });
      }
      counter = (counter + 1) >>> 0; if (counter === 0) hi++;
    }
    done += 4096;
    const now = Date.now(); if (now - last > 500) { postMessage({ hashes: done, pos: [hi, counter] }); done = 0; last = now; }
  }
};
