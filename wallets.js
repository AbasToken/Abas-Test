/* Vanity wallets: orders for an address of another factory (see src/B0xRecipes.sol).
 *
 * Each wallet type says how its factory makes an address (the recipe the miner hashes), what the order keeps so the
 * wallet can be deployed later on any chain (`extra`, published with the order), and how to deploy it. Every type
 * here was checked against its real factory on a mainnet copy (test/Recipes.t.sol). */
"use strict";

const WALLET_CODER = ethers.AbiCoder.defaultAbiCoder();
const RECIPE_TUPLE = "tuple(uint8,address,bytes32,bytes,bytes,bytes,bytes,uint8,bytes32)";
const RECIPE_FLAGS = { salt: 1, code: 2, create3: 4 };

const SAFE_141 = { factory: "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67", l1: "0x41675C099F32341bf84BFc5382aF534df5C7461a",
  l2: "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762", fallback: "0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99" };
const SAFE_130 = { factory: "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2", l1: "0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552",
  l2: "0x3E5c63644E683549055b9Be8653de26E0B4CD36E", fallback: "0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4" };
const SAFE_150 = { factory: "0x14F2982D601c9458F93bd70B218933A6f8165e7b", l1: "0xFf51A5898e281Db6DfC7855790607438dF2ca44b",
  l2: "0xEdd160fEBBD92E350D4D398fb636302fccd67C7e", fallback: "0x3EfCBb83A4A7AfcB4F68D501E2c2203a38be77f4" };
const SAFE_VERSIONS = {
  "150l2": { ...SAFE_150, singleton: SAFE_150.l2, name: "Safe 1.5.0 L2" }, "150": { ...SAFE_150, singleton: SAFE_150.l1, name: "Safe 1.5.0" },
  "141l2": { ...SAFE_141, singleton: SAFE_141.l2, name: "Safe 1.4.1 L2" }, "141": { ...SAFE_141, singleton: SAFE_141.l1, name: "Safe 1.4.1" },
  "130l2": { ...SAFE_130, singleton: SAFE_130.l2, name: "Safe 1.3.0 L2" }, "130": { ...SAFE_130, singleton: SAFE_130.l1, name: "Safe 1.3.0" },
};
const COINBASE_FACTORY = "0x0BA5ED0c6AA8c49038F819E587E2633c4A9F428a";
const KERNEL_FACTORY = "0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419", KERNEL_ECDSA = "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57";
const REGISTRY_6551 = "0x000000006551c19487814612e58FE06813775758", TOKENBOUND_V3 = "0x41C8f39463A868d3A88af00cd0fe7102F30E44eC";
const CREATEX = "0xba5Ed099633D3B313e4D5F7bdc1305d3c28ba5Ed", CREATE3_PROXY_HASH = ethers.keccak256("0x67363d3d37363d34f03d5260086018f3");

const WALLET_ABI = {
  safe: ["function proxyCreationCode() view returns (bytes)", "function createProxyWithNonce(address,bytes,uint256) returns (address)"],
  coinbase: ["function initCodeHash() view returns (bytes32)", "function createAccount(bytes[],uint256) payable returns (address)"],
  kernel: ["function implementation() view returns (address)", "function createAccount(bytes,bytes32) payable returns (address)"],
  nft: ["function createAccount(address,bytes32,uint256,address,uint256) returns (address)"],
  createx: ["function deployCreate3(bytes32,bytes) payable returns (address)"],
};

/** Keccak permutations per try, as B0xRecipes counts them: the miner's work, and so the price, scales with it */
function recipeWeight(flags, a, b, c, d, prefixBytes) {
  const blocks = (x, y) => Math.floor((x + 32 + y) / 136) + 1 - Math.floor((x + prefixBytes) / 136);
  let w = 2;
  if (flags & RECIPE_FLAGS.salt) w += blocks(ethers.dataLength(a), ethers.dataLength(b));
  if (flags & RECIPE_FLAGS.code) w += blocks(ethers.dataLength(c), ethers.dataLength(d));
  if (flags & RECIPE_FLAGS.create3) w += 1;
  return w;
}
/** The weight of a recipe as it is stored on chain (the RecipeOrdered event's bytes), or 1 if it cannot be read */
function weightOfRecipe(raw) {
  try { const [flags, , , a, b, c, d, prefixBytes] = WALLET_CODER.decode([RECIPE_TUPLE], raw)[0]; return recipeWeight(Number(flags), a, b, c, d, Number(prefixBytes)); } catch { return 1; }
}
function makeRecipe(flags, factory, codeHash, a = "0x", b = "0x", c = "0x", d = "0x", prefixBytes = 0, prefix = ethers.ZeroHash) {
  const recipe = WALLET_CODER.encode([RECIPE_TUPLE], [[flags, factory, codeHash, a, b, c, d, prefixBytes, prefix]]);
  return { recipe, hash: ethers.keccak256(recipe), weight: recipeWeight(flags, a, b, c, d, prefixBytes) };
}

/** Factory facts read from the chain once: the Safe proxy's code, Coinbase's code hash, Kernel's implementation */
const WalletChain = { cache: new Map() };
async function walletFact(provider, key, fn) {
  if (!WalletChain.cache.has(key)) WalletChain.cache.set(key, fn().catch((e) => { WalletChain.cache.delete(key); throw e; }));
  return WalletChain.cache.get(key);
}
const hasCode = async (provider, a) => (await provider.getCode(a)) !== "0x";

function checkOwners(list, what = "owner") {
  const owners = list.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  if (!owners.length) return { error: `Name the ${what}s.` };
  const bad = owners.find((x) => !ethers.isAddress(x) || BigInt(x) === 0n);
  if (bad) return { error: ethers.isAddress(bad.toLowerCase()) ? `"${bad}" has a typo: its capital letters do not match the address. Check it, or paste it in lower case.` : `"${bad}" is not a wallet address.` };
  if (new Set(owners.map((x) => x.toLowerCase())).size !== owners.length) return { error: `An ${what} is named twice.` };
  return { owners: owners.map((x) => ethers.getAddress(x)) };
}
function checkOne(text, what) {
  const r = checkOwners(text, what);
  if (r.error) return r;
  return r.owners.length === 1 ? { owner: r.owners[0] } : { error: `Name one ${what}.` };
}

/* ---------- the wallet types ---------- */
// Each: name, factory (to check it is on a chain), build(form, provider) -> { recipe, hash, weight, extra, label }.
// extra starts with a kind number, which `walletFromExtra` reads back. Kind 1 is the first vanity Safe format.
const WALLETS = {
  safe: {
    name: "Safe (multisig)", factory: SAFE_141.factory,
    async build(f, provider) {
      const v = SAFE_VERSIONS[f.version] || SAFE_VERSIONS["141l2"];
      const r = checkOwners(f.owners); if (r.error) return r;
      const t = Number(f.threshold);
      if (!Number.isInteger(t) || t < 1 || t > r.owners.length) return { error: `Signatures needed must be 1 to ${r.owners.length}.` };
      if (!(await hasCode(provider, v.factory)) || !(await hasCode(provider, v.singleton))) return { error: `${v.name} is not on this chain. Choose another version.` };
      const proxy = await walletFact(provider, "safeproxy" + v.factory, () => new ethers.Contract(v.factory, WALLET_ABI.safe, provider).proxyCreationCode());
      const init = new ethers.Interface(["function setup(address[],uint256,address,bytes,address,address,uint256,address)"])
        .encodeFunctionData("setup", [r.owners, t, ethers.ZeroAddress, "0x", v.fallback, ethers.ZeroAddress, 0, ethers.ZeroAddress]);
      const codeHash = ethers.keccak256(ethers.concat([proxy, ethers.zeroPadValue(v.singleton, 32)]));
      const extra = v.factory === SAFE_141.factory ? WALLET_CODER.encode(["uint8", "address", "bytes"], [1, v.singleton, init])
        : WALLET_CODER.encode(["uint8", "address", "address", "bytes"], [2, v.factory, v.singleton, init]);
      return { ...makeRecipe(RECIPE_FLAGS.salt, v.factory, codeHash, ethers.keccak256(init)), extra, label: `${v.name}, ${t} of ${r.owners.length} owner${r.owners.length > 1 ? "s" : ""}`,
        backup: { factory: v.factory, singleton: v.singleton, setupCall: init, deploy: "createProxyWithNonce(singleton, setupCall, N)" } };
    },
  },
  coinbase: {
    name: "Coinbase Smart Wallet", factory: COINBASE_FACTORY,
    async build(f, provider) {
      const r = checkOwners(f.owners); if (r.error) return r;
      const owners = r.owners.map((a) => WALLET_CODER.encode(["address"], [a]));
      const codeHash = await walletFact(provider, "cbhash", () => new ethers.Contract(COINBASE_FACTORY, WALLET_ABI.coinbase, provider).initCodeHash());
      const enc = WALLET_CODER.encode(["bytes[]", "uint256"], [owners, 0]); // the nonce is the second word: N goes there
      return { ...makeRecipe(RECIPE_FLAGS.salt, COINBASE_FACTORY, codeHash, ethers.dataSlice(enc, 0, 32), ethers.dataSlice(enc, 64)),
        extra: WALLET_CODER.encode(["uint8", "bytes[]"], [3, owners]), label: `Coinbase Smart Wallet, ${r.owners.length} owner${r.owners.length > 1 ? "s" : ""}`,
        backup: { factory: COINBASE_FACTORY, owners, deploy: "createAccount(owners, N)" } };
    },
  },
  kernel: {
    name: "ZeroDev Kernel", factory: KERNEL_FACTORY,
    async build(f, provider) {
      const r = checkOne(f.owner, "owner"); if (r.error) return r;
      const impl = await walletFact(provider, "kernelimpl", () => new ethers.Contract(KERNEL_FACTORY, WALLET_ABI.kernel, provider).implementation());
      // Kernel 3.1 with ZeroDev's ECDSA validator as its root, owned by this wallet: what ZeroDev's own SDK makes
      const data = new ethers.Interface(["function initialize(bytes21,address,bytes,bytes,bytes[])"])
        .encodeFunctionData("initialize", [ethers.concat(["0x01", KERNEL_ECDSA]), ethers.ZeroAddress, r.owner, "0x", []]);
      const codeHash = ethers.keccak256(ethers.concat(["0x603d3d8160223d3973", impl,
        "0x60095155f3363d3d373d3d363d7f360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc545af43d6000803e6038573d6000fd5b3d6000f3"]));
      return { ...makeRecipe(RECIPE_FLAGS.salt, KERNEL_FACTORY, codeHash, data), extra: WALLET_CODER.encode(["uint8", "address", "bytes"], [4, KERNEL_FACTORY, data]),
        label: `ZeroDev Kernel 3.1, owner ${r.owner.slice(0, 8)}...`, backup: { factory: KERNEL_FACTORY, data, deploy: "createAccount(data, N)" } };
    },
  },
  nft: {
    name: "NFT account (ERC-6551)", factory: REGISTRY_6551,
    async build(f, provider) {
      if (!ethers.isAddress(f.token || "")) return { error: "Enter the NFT's contract address." };
      let id; try { id = BigInt(String(f.tokenId).trim()); } catch { return { error: "Enter the NFT's token ID, a whole number." }; }
      if (id < 0n || String(f.tokenId).trim() === "") return { error: "Enter the NFT's token ID, a whole number." };
      const chainId = BigInt(String(f.chainId).trim() || "0"); if (chainId <= 0n) return { error: "Enter the chain ID the NFT lives on." };
      const impl = (f.impl || "").trim() || TOKENBOUND_V3; if (!ethers.isAddress(impl)) return { error: "The account implementation is not an address." };
      const token = ethers.getAddress(f.token.toLowerCase()), implA = ethers.getAddress(impl.toLowerCase());
      const c = ethers.concat(["0x3d60ad80600a3d3981f3363d3d373d3d3d363d73", implA, "0x5af43d82803e903d91602b57fd5bf3"]);
      const d = WALLET_CODER.encode(["uint256", "address", "uint256"], [chainId, token, id]);
      return { ...makeRecipe(RECIPE_FLAGS.code, REGISTRY_6551, ethers.ZeroHash, "0x", "0x", c, d),
        extra: WALLET_CODER.encode(["uint8", "address", "uint256", "address", "uint256"], [5, implA, chainId, token, id]),
        label: `NFT account for token ${id} of ${token.slice(0, 8)}...`, backup: { registry: REGISTRY_6551, implementation: implA, chainId: chainId.toString(), tokenContract: token, tokenId: id.toString(), deploy: "createAccount(implementation, N, chainId, tokenContract, tokenId)" } };
    },
  },
  createx: {
    name: "CreateX: any contract, later (CREATE3)", factory: CREATEX,
    async build(f) {
      const r = checkOne(f.deployer, "deployer wallet"); if (r.error) return r;
      // Protected for this wallet: the salt starts with it and a 0 flag, and CreateX hashes in the sender, so only this
      // wallet can ever deploy there, any code it likes
      const prefix = ethers.zeroPadBytes(ethers.concat([r.owner, "0x00"]), 32);
      return { ...makeRecipe(RECIPE_FLAGS.salt | RECIPE_FLAGS.create3, CREATEX, CREATE3_PROXY_HASH, WALLET_CODER.encode(["address"], [r.owner]), "0x", "0x", "0x", 21, prefix),
        extra: WALLET_CODER.encode(["uint8", "address"], [6, r.owner]), label: `CreateX address for ${r.owner.slice(0, 8)}...`,
        backup: { createX: CREATEX, deployer: r.owner, deploy: "deployCreate3(N, yourCreationCode), sent from the deployer" } };
    },
  },
};

/** What an order's `extra` says to deploy: { kind, name, factory, needs (addresses that must have code), deploy(signer, n, code?) } */
function walletFromExtra(extra) {
  let kind; try { kind = Number(WALLET_CODER.decode(["uint8"], extra)[0]); } catch { return null; }
  const n32 = (n) => ethers.toBeHex(BigInt(n), 32);
  if (kind === 1 || kind === 2) {
    const [, factory, singleton, init] = kind === 1 ? [0, SAFE_141.factory, ...WALLET_CODER.decode(["uint8", "address", "bytes"], extra).slice(1)]
      : WALLET_CODER.decode(["uint8", "address", "address", "bytes"], extra);
    const v = Object.values(SAFE_VERSIONS).find((x) => x.singleton.toLowerCase() === singleton.toLowerCase());
    return { kind, name: v ? v.name : "Safe", type: "safe", factory, needs: [factory, singleton],
      call: (signer, n) => { const f = new ethers.Contract(factory, WALLET_ABI.safe, signer); return [f.createProxyWithNonce, [singleton, init, BigInt(n)]]; } };
  }
  if (kind === 3) {
    const [, owners] = WALLET_CODER.decode(["uint8", "bytes[]"], extra);
    return { kind, name: "Coinbase Smart Wallet", type: "coinbase", factory: COINBASE_FACTORY, needs: [COINBASE_FACTORY],
      call: (signer, n) => [new ethers.Contract(COINBASE_FACTORY, WALLET_ABI.coinbase, signer).createAccount, [[...owners], BigInt(n)]] };
  }
  if (kind === 4) {
    const [, factory, data] = WALLET_CODER.decode(["uint8", "address", "bytes"], extra);
    return { kind, name: "ZeroDev Kernel", type: "kernel", factory, needs: [factory, KERNEL_ECDSA],
      call: (signer, n) => [new ethers.Contract(factory, WALLET_ABI.kernel, signer).createAccount, [data, n32(n)]] };
  }
  if (kind === 5) {
    const [, impl, chainId, token, id] = WALLET_CODER.decode(["uint8", "address", "uint256", "address", "uint256"], extra);
    return { kind, name: "NFT account (ERC-6551)", type: "nft", factory: REGISTRY_6551, needs: [REGISTRY_6551, impl], nft: { chainId, token, id },
      call: (signer, n) => [new ethers.Contract(REGISTRY_6551, WALLET_ABI.nft, signer).createAccount, [impl, n32(n), chainId, token, id]] };
  }
  if (kind === 6) {
    const [, deployer] = WALLET_CODER.decode(["uint8", "address"], extra);
    return { kind, name: "CreateX address", type: "createx", factory: CREATEX, needs: [CREATEX], deployer, needsCode: true,
      call: (signer, n, code) => [new ethers.Contract(CREATEX, WALLET_ABI.createx, signer).deployCreate3, [n32(n), code]] };
  }
  return null;
}

/** Deploys the wallet at `mined`, checking first that the factory would put it exactly there. Returns the tx promise. */
async function deployWallet(w, signer, n, mined, code) {
  const [fn, args] = w.call(signer, n, code);
  const at = await fn.staticCall(...args);
  if (at.toLowerCase() !== mined.toLowerCase()) throw new Error(`${w.name}'s factory would deploy at ${at}, not ${mined}: nothing was sent.`);
  return fn(...args);
}

/** Which wallet types this chain has the factories for */
async function walletsHere(provider) {
  const out = {};
  await Promise.all(Object.entries(WALLETS).map(async ([k, w]) => { try { out[k] = await hasCode(provider, w.factory); } catch { out[k] = false; } }));
  return out;
}
