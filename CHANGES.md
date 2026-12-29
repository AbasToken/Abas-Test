# webNew: what changed from web/

webNew is a copy of web/ with improvements to the address pages: Orders, Shop, another chain, a new My addresses page,
and the Contracts page. Stake, Swap and Admin only gained the new tab. web/ is untouched.

- Tests: `WEB_DIR=webNew test/e2e/pages_local.sh orders_new elsewhere_new shop_new` (its own copies of the browser tests,
  with checks for everything below). `web/` keeps its tests: `test/e2e/pages_local.sh`.
- On Sepolia: `sepolia-v2-contracts/sync_from_v2.py` copies webNew too, with Sepolia's settings. Serve
  `sepolia-v2-contracts/webNew` (running at http://127.0.0.1:8601, next to the current site on 8600).

## Orders (orderWork.html)
Another factory's address (2026-12-26)
- A new kind, "Another factory's address: a deployer contest like Uniswap v4's": the factory, the salt's first 20 bytes
  (your wallet by default, with a warning otherwise), the init code or its hash, and a note. Shown only where the orders
  contract has `orderExternal`, and only if the page's own CREATE2 check gives Uniswap's v4 PoolManager address.
- Its card names the factory and says miners earn no B0x on it; once found it shows the full salt with a copy button,
  and "Live" once something is deployed there. No launcher buttons or other-chain link for it.
- "Submit a nonce by hand" fills these too: commit with a secret (kept in the browser until revealed), wait a block,
  reveal. No challenge needed. Test: `outside_new_e2e.js`.

Placing an order
- "How it works" at the top (folded), pointing to the shop for an address right away.
- The form is three numbered steps: the address, the contract, the payment.
- Pattern presets (8 zeros, 0000...0000, ...b0c, c0ffee, dead...beef, 1111111) fill in the pattern with one click.
- A made-up example address shows what a result can look like.
- Payment guidance from real orders on the same chain: a suggested payment from what found orders paid per hour of work
  (the middle of them, once there are 3), with "use it"; and up to three orders of about the same difficulty, with what
  they paid or offer and whether they were found.
- A summary before paying: address, contract, payment, what happens if nobody finds it, where it works. While something
  is missing it says what.
- Own contract: "Load a compiled contract" reads Foundry's or Hardhat's output file (or hex). With the ABI in the file, the
  page shows a box for each constructor argument, by name and type, fills in your wallet for owner-like addresses, and
  keeps the code box filled with the code plus the encoded arguments.
- "Any contract" says up front how publishing its source works (Sourcify directly; Etherscan through a normal copy).
- orderWork.html?pattern=c0ffee starts the form with that pattern (the shop links here when it has nothing like it).

The list
- Opens on what matters to you: your orders, else your finds, else open orders, else all. A filter you choose stays.
- Search by order number, found address, or pattern. Sort by newest, or by best pay for miners.
- A notice names your orders that need you: found and ready to launch, or ready to pay back.
- Each order shows how far it got: placed, found (or miners searching / being handed over / being cancelled), launched.
- Other people's finished orders are one line each.
- "Copy link" on each order; orderWork.html?order=N opens on it, highlighted.
- "Order this pattern again" on your cancelled or launched orders.
- Optional browser notification when a miner finds one of your orders, while the page is open (computers only).

For miners
- Each open order says roughly what it pays per hour of GPU work; one line names the best-paying open order.
- A Copy button on the GPU mining command.

## Shop (shop.html)
- "How it works" at the top (folded), pointing to Orders for an exact pattern or the same address on every chain.
- Opens on what matters: your addresses, else what is for sale, else all unused, else launched.
- When nothing matches, it points to ordering exactly that address.
- After buying, the address shows with its launch form already open.
- The launch form's own contract can be loaded from a compiled file too, with a box per constructor argument.
- "Copy link" on each address; shop.html?address=0x...&chain=N opens on it, highlighted.
- Selling finds: one price for every chosen address (or all of them, when none are chosen yet). Copy button on the
  mining command.

## Another chain (elsewhere.html)
- With a wallet connected, your found orders are buttons: one click picks one, instead of typing its number.
- A line of steps shows where the chain is up to: public deployer, our launcher, proof it is yours, launched.
- "Where is it live?" looks for your address on every chain the site knows, 8 at a time, and lists where it is live
  (each a link to use it there). On Sepolia's 173 test chains it took about 30 seconds.

## My addresses (mine.html, new: the "Mine" tab)
- Your orders on every chain that takes orders, with their state; found ones first, with "Launch it" and "Use it on
  another chain".
- Found by you, as a miner: every order the wallet filled, and what it was paid on each chain.
- Shop addresses you own, in the shops of the chains the site uses (one button looks in every chain's shop).
- Contracts launched from this browser, on any chain: the "Publish its source code" box for this chain's, and the
  Sourcify status with a link for the others.
- Order code saved in this browser, each with a Download button.
- Works for any wallet without connecting: type it, or mine.html?wallet=0x...

## Contracts (links.html)
- The address launcher (same on every chain), the orders contract on each chain that takes orders, and a look-up for any
  chain's own shop: its official address and whether it is live yet, with a link to open or set it up.

## Everywhere on the address pages
- No pop-ups in normal use. Amounts, prices, yes/no questions, which contract to verify, and a new chain's RPC address are
  asked inside the page, with OK and Cancel. Some wallets' built-in browsers block prompt() and confirm().
- Connection problems show under the Connect button ("no wallet found" links to Rabby and MetaMask).
- The wallet panel shows your balance on the page's chain, in red when it is empty ("nothing for gas"), updated after
  each transaction.
- Fewer requests to the chain: orders are read in batches through Multicall3 where the chain has it (one by one where it
  does not). Loading Sepolia's 14 orders took 24 reads instead of 49, and the saving grows with every order.
- Publishing your own code's source: with one contract in the file nothing is asked; otherwise a list to pick from,
  abstract contracts left out. Tested on Sepolia: HelloB0x at 0x00000012...38eA (an "Any contract" order, which
  Etherscan cannot check directly) is now an exact match on Sourcify, published through this flow.
- Right after a launch, its "Publish its source code" box opens by itself (Orders, Shop, another chain, My addresses).
  For this site's ready-made contracts (simple token, upgradeable proxy), whose source is public already, the page sends
  the source to Sourcify at once; someone's own code is only sent when they press the button. Tested on Sepolia: the
  token at 0x00000022016D...146A became an exact match on Sourcify this way.
- Screen readers: the search boxes, pattern presets, wallet look-up and the in-page questions have labels.
- The Etherscan key box looks like the other inputs. Tabs are a little narrower, so seven fit on one row on a laptop.

## Private orders (needs the new AddressOrders, 2026-12-20)
- Step 3 of the order form, "Who can find it": any miner, or only miners you name (up to 5, one wallet per line; a typo
  in an address's capital letters is caught). The summary says who.
- A private order is tagged Private and lists its miners. Its customer can name another miner (never take one off:
  that keeps miners safe while they work) or open it to every miner.
- For miners: pay per hour, best pay and the best-order line count only orders you may fill; others say "private".
  Filling by hand stops before anything is sent if the order does not name your wallet.
- script/mine_orders.py skips private orders that do not name its wallet.

## History (history.html, new: the "History" tab)
- Every transaction made on the site (Orders, Shop, another chain, Stake, Swap, Admin) is noted when it is sent, then
  marked done or failed: what it was, the address and order it was about, a short detail (pattern, contract, price), the
  transaction link, the chain, the wallet, and the page. Signatures (handing an address over, letting the shop sell) and
  sources published on Sourcify are noted too.
- Search by address, order number, action or transaction; filter by wallet and chain, or only what failed. "only this
  address" on any entry shows that address's history; history.html?address=0x... or ?order=N opens on one.
- Orders and shop cards have a "History" link when there is history for them.
- Kept only in this browser (localStorage), never sent anywhere: 180 days by default (30 days to ten years), and at most
  500 entries, newest kept. It can be downloaded as a file, or cleared.

## Upload your contract (.sol files compiled in the browser)
- "Upload your contract" (order form, launch form) takes the contract's .sol file. It is compiled in the browser with
  the official compiler from binaries.soliditylang.org (about 9 MB, downloaded once, in a background worker): the
  newest Solidity version its pragma allows, optimizer 200 runs, EVM paris (runs on every chain), changeable under
  "Compiler settings". Imports of npm packages (@openzeppelin/contracts and others) are fetched from cdn.jsdelivr.net
  (OpenZeppelin 5 for Solidity 0.8.20 and newer, 4.9 before). The person's own imported files are chosen with it.
  With several contracts in it, a list asks which one. The JSON a compiler wrote (Foundry, Hardhat) still works.
- The exact source and settings are kept with the order code, the launch, and the backup file, so "Publish its source
  code" sends them in one click with nothing to upload. Tested on Sepolia: HelloB0x at 0x333333334129...3B24 verified on
  Sourcify this way.

## Launch backups
- Every launch (Orders, Shop, another chain) saves a backup file to the computer at once:
  B0x-launch_<contract>_<address>_<chain>.json, with the chain, address, time, transaction, what was launched, its
  creation code and constructor arguments, and what verifying needs that the page knows (the full Standard-JSON input,
  compiler version and contract name, for a .sol compiled here or this site's own contracts).
- My addresses: "Download its backup" on each launch from this browser, for another copy any time.
- An uploaded contract is labelled by its own name (HelloB0xV2), not "Your own contract".

## No more mixed old and new files
- A launch that went through can no longer show an error afterwards: the backup download and other extras after a
  launch fail quietly instead.
- Every page loads its own scripts and styles with a fingerprint of their contents (app.js?v=1a2b3c4d), so a browser can
  never use an old cached script with a new page (the cause of "downloadLaunch is not defined"). After changing any file
  in web/ or webNew/, run `script/stamp_web.py web webNew`; sepolia-v2-contracts/sync_from_v2.py does it for its copies.
- Uploading a .sol: a progress bar shows the Solidity compiler downloading ("Downloading the Solidity 0.8.28 compiler,
  once: 3.8 of about 9.2 MB"). Before it runs, its SHA-256 is checked against the one soliditylang.org publishes
  (built into solcVersions.js by script/write_solc_versions.py); if they differ, nothing is compiled. It downloads once
  per visit.

## Navigation
- Top tabs: Stake, Swap, Vanity Address Mining, History, Contracts, Admin. Vanity Address Mining opens Orders; its own row
  below offers Orders, Shop and Mine (the page for another chain sits under Orders). History stays at the top: it
  covers the whole site. On phones the top tabs sit three to a row.

## Sepolia: test tokens and gas (both web/ and webNew/, Sepolia only)
- A bar under the tabs on every page: "Get 1,000 test 0xBitcoin" claims from the test token (up to 1,000 at a time,
  100,000 held at most), connecting and switching the wallet to Sepolia first; and links to free Sepolia ETH faucets
  (Google Cloud, pk910's browser-mining faucet that needs no account, Chainlink, Alchemy). Hidden on every other chain,
  so never on mainnet.

## Stake: pay the WETH side with ETH (web/ and webNew/)
- In the 0xBTC/WETH pool, "Pay with: WETH / ETH" under the WETH amount. With ETH, the balance shown is ETH, MAX keeps
  0.005 ETH back for gas, and Deposit first wraps exactly that amount into WETH (WETH's own deposit, one more
  transaction, noted in History), then approves and deposits as usual. Anything unused comes back as WETH.
  Tested on a local copy of mainnet (test/e2e/weth_e2e.js): the ETH paid matched the WETH side, and none of the wallet's
  own WETH was used.
- History: an entry still marked "sent" (the page closed or reloaded before its confirmation came) is looked up on its
  own chain whenever a page opens, and again after 20 and 60 seconds, then marked done or failed. Public RPCs share
  the work between servers and some do not keep older receipts, so each look asks up to five times.

## Mining (Mine page, and the new miner in miner/)
- Mine page, "Mine B0x and addresses": a download of B0x Miner (Python) for Windows and Ubuntu, with its B0xToken.conf
  already filled in for the site's chain (script/build_miner.py; the Sepolia sync builds a Sepolia one), and short steps.
- "Mine a simple address here": mining in the browser, on half the processor cores by default (Web Workers running an
  unrolled keccak, about 300,000 tries a second per core). Your wallet is in every address, so what it finds is yours:
  it is checked with ethers' keccak, kept in this browser (with a download, and an import of the miner's
  my-finds.jsonl), and "Launch a contract here" launches any contract there from the same wallet. Longer patterns point
  to the download.
- The Sepolia bar: no 0xBitcoin button on the Orders, Shop and Mine pages (the Sepolia ETH links stay), and a link to
  mine test B0x on the Mine page.

## Against spam (orders contract, not deployed yet)
- Every order pays at least `minPayment` (owner-set per chain, starts at 0.0001), all of it to the miner.
- Cancelling keeps 10% of the payment (CANCEL_FEE_BPS = 1000); filled orders pay nothing extra. The owner sends the
  kept fees on with sendFees(to), and cannot touch open orders.
- Orders page: shows the minimum and the fee under the payment, refuses a payment below the minimum before sending,
  says what you get back when you start cancelling, and the refund button says the amount ("Take 0.009 ETH back").

## R0xBTC on the Swap page (also in web/)
- A "Convert 0xBTC" panel: 3 0xBTC -> 3 R0xBTC + 1 B0x in one transaction (0xBTC's approveAndCall; approve then
  convert if a token lacks it), and back, showing exactly what is received and burned, the conversion limit, and MAX.
- R0xBTC is in the token lists where the B0x/R0xBTC pool exists. Trades with it go through that pool, plus B0x's
  usual route for any other token (one route, quoted as a whole by the router), with that pool's fee shown.
- Test: test/e2e/rights_e2e.js (run like swap_e2e.js).

## Mining B0x in the browser (Mine page)
- "Mine B0x here": choose how many solutions, see the difficulty, the time each takes at this computer's speed, the B0x
  and ETH reward, mining's ETH fee and the gas, all read from the mining contract; mine on the CPU (cores to choose);
  then send them from the wallet (multi_MintTo, with 4x the fee: the rest comes back). Solutions go stale when someone
  else mints: the page notices, says so and mines on the new challenge. Test: test/e2e/mine_b0x_e2e.js.
- Vanity Safes: "A vanity Safe" on Orders, "Deploy your Safe" once found, and on "Use on another chain".

## Vanity wallets
- "A vanity wallet" on Orders: Safe (1.4.1 L2, 1.4.1, 1.3.0 L2, 1.3.0), Coinbase Smart Wallet, ZeroDev Kernel 3.1,
  NFT accounts (ERC-6551, Tokenbound AccountV3) and CreateX CREATE3 (an address only one wallet can deploy any code to).
- One shared file, wallets.js: each type's recipe, what the order keeps (`extra`), and its deploy call, checked
  with a static call before sending. Used by Orders and "Use on another chain".
- Only types whose factory is on the chain are offered. The hashes-per-try (weight) is shown and matches B0xRecipes.
- Tests: test/e2e/wallets_fork.js (every type against the real factories on a mainnet fork) and
  test/e2e/wallets_sepolia_fork_e2e.js (order, fill and deploy from the order card in the browser).

## Mine B0x and a simple address (one panel)
- The Mine page's two browser miners are one: "Mine B0x and a simple address". Same options (starts with, ends with,
  B0x solutions to find, cores), one Start. Every try is an address of yours, so the worker checks each hash against
  the pattern and B0x's target at once (no extra cost). Either part is optional; it stops when both are done.
- Test: test/e2e/mine_b0x_e2e.js (any chain with mining open; e.g. a Sepolia fork).
- Mine panel: "B0x Solutions to Find", live "B0x Solutions Total Solved" and "Est. Time to Solve"; an Effort bar (tries
  done against the tries expected: 100% = the average time, amber past it).
- Kept in the browser, per chain and wallet: where each core stopped (a new run goes on from there, never repeating a
  try; a new challenge starts afresh), and unsent B0x solutions (back after a reload; removed, with a note, once the
  challenge changes). Address finds were kept already and stay whatever the challenge.
- Web Miner: "What will you mine?" My own address, or a vanity wallet (Safe 1.4.1/1.3.0, Coinbase Smart Wallet, Kernel,
  NFT account, CreateX), with the Orders page's wallet forms. The worker runs the recipe (N, salt/code sponges with
  midstates, address, CREATE3); every find is recomputed with ethers before it is kept. B0x solutions found this way
  are sent with mintWithRecipe (target x weight, as mining weighs them). A wallet find's card deploys it (its N kept),
  and "Use on another chain" deploys it elsewhere. Tests: test/e2e/mine_wallet_e2e.js (Sepolia fork).
- Use on another chain for self-mined finds: elsewhere.html?find=ADDRESS (no proof needed: the wallet mined it), from
  a link on each find. Test: test/e2e/elsewhere_find_new_e2e.js (pages_local.sh).
- The ETH price (Chainlink) is kept in the browser and read at most every 4 minutes.
- "What will you launch here?" can launch a Safe (multisig) at an address of yours: src/web/SafeAtAddress.sol leaves
  Safe's official proxy code, set up with your owners in the same transaction (test/SafeAtAddress.t.sol, mainnet fork;
  test/e2e/launch_safe_e2e.js). Vanity wallets mined in the Web Miner stay separate, and deploy on any chain with their
  own factory (test/e2e/wallet_elsewhere_e2e.js: mined on Sepolia, deployed on Base Sepolia).
- "Use on another chain" on the Mine page's finds is a button now (it was a link, purple on the dark background).
- "What will you launch here?" offers every smart wallet: a Safe, a Coinbase Smart Wallet, a Kernel account and an NFT
  account (ERC-6551), at an address of yours. One creation code (src/web/ProxyAtAddress.sol, replacing SafeAtAddress)
  stores the implementation where each wallet's proxy looks, runs its own set-up call in the same transaction, and
  leaves the exact code its own factory leaves (test/ProxyAtAddress.t.sol, mainnet fork; test/e2e/launch_safe_e2e.js).
- Burning a self-mined address, so a leaked mining key can never launch there: "Burn it here" on the Mine page's finds,
  "Burn it on <chain>" next to Launch on "Use on another chain", and "Burn it on several chains" (a checklist of the
  main chains plus chain IDs; the page goes through them one by one, switching the wallet, putting the public deployer
  and our launcher where missing, skipping chains where the address is taken). A burn is a 1-byte INVALID contract
  (BURN_CODE), per chain. Test: test/e2e/burn_new_e2e.js (pages_local.sh).

## Stats page (stats.html, new "Stats" tab)
- Prices (B0x, 0xBTC, R0xBTC from our pools; ETH from Chainlink), each staking pool's contents, value, rewards streaming
  now and APR, mining (era, epochs, difficulty and next, hashes per solution, network hashrate, average reward time
  and reward, reward if solved now, ETH fee, until readjustment, emergency adjustment, last difficulty block/time,
  target time, mining's ETH, the token jar), and supply (era left, mined, era max, inflation, circulating, total, max, market cap).
- Mining calculator: share of the network; this difficulty period's solutions and B0x at the pace with you mining
  (what a solution pays is asked of mining at that pace); B0x and ETH a day once the difficulty has adjusted; optional electricity and profit.
- Swap page: a price chart of every trade in our three pools (B0x/0xBTC, 0xBTC/WETH, B0x/R0xBTC): candles or line,
  1D to All, in the pair or in US dollars, ⇄ for the other token, 24h change, high, low, volume and trades.
  pricechart.js (the same file as B0xScan's) with TradingView's Lightweight Charts in vendor/ (Apache-2.0). It starts
  from B0xScan's candles.json (data.bzerox.org), or what this browser saved, then reads only newer Swap events of our
  pool ids from the chain, every 30 seconds; with no data host, from what the RPC keeps.
- Stake page: "Returns" (the pool's value in USD, the reward APR its streams pay now, what each stream pays a day and
  for how many more days, and the APR's history from B0xScan's samples) and the pool's price chart.
- test/e2e/pages_smoke_e2e.js: every page of the site and of B0xScan on a desktop and a phone (no page errors,
  nothing wider than the screen, a screenshot of each).
- rpc.js on every page: reads go through a list of RPCs (yours first, the site's, known public ones, then chainlist.org),
  moving on by itself when one is down, slow, rate-limited or wants a key; learns free plans' batch limits.
- Settings page: the RPCs per chain (check, add your own, reorder, remove, more from chainlist.org) and the price-data
  host for the charts.
- sw.js: the site's own files are kept in the browser (always asking the host first), so a returning visitor can still
  open every page when the site's host is down. B0xScan has the same.

## 2026-12-26: pages no longer flash or reload over and over
- Every page: wallet "chain changed" / "accounts changed" events reload the page only for a wallet connected on
  that page, only on a real change, and at most once every 15 seconds. Browsers with several wallet extensions
  sent these every couple of seconds, which reloaded the page each time (23 reloads in 46 s in a test).
- Orders: the 30-second refresh redraws only when an order, a total or the minimum changed. A public RPC failing
  once no longer shows an error over the orders; it says so only after 3 failures in a row.

## 2026-12-27: deploy a filled outside-factory order from its card
- A filled outside-factory order now has a "Deploy it" button. It sends the salt and the creation code to the factory,
  after checking the code's hash, that the salt gives the ordered address, and that the factory accepts the call.
- Known factories pick the call themselves: the public CREATE2 factory (salt then code) and ImmutableCreate2Factory
  (safeCreate2, Uniswap v4's contest; only the wallet the salt starts with). Others: choose the call from a list.
- The code is kept in the browser when the order is placed, and written into the order's backup file, so deploying
  later needs nothing pasted. Without it, paste the code or pick the backup file.
- Outside-factory orders now show on Sepolia too (the page's self-check had been broken by the Sepolia address swap).
- Outside-factory backup files: the page's instructions and your note no longer overwrite each other (your note is
  `yourNote`), a second copy with the order number is saved once the order is placed, and a filled order's card has
  "Download a backup with the salt": the full salt, the address, the code and the ready-made call to the factory.

## 2026-12-27: Safe 1.5.0
- Vanity Safes (orders, the Mine page, "launch a contract here") offer Safe 1.5.0 and 1.5.0 L2, Safe's official
  contracts (factory 0x14F2982D…, the same address on every chain). 1.5.0 L2 is the new default; 1.4.1 and 1.3.0 stay.
- Tested on the real factory (test/Recipes.t.sol, test_Safe150AndSafe150L2) and on a Sepolia fork (launch_safe_e2e.js).

## 2026-12-27: admin page sends through the owner Safe
- Connection panel: "Send as". It finds every Safe among the contracts' owners that the connected wallet owns, and
  picks it. Roles, Simulate and Send then act as the Safe.
- 1 signature needed: Send is one transaction from your wallet to the Safe (execTransaction with the owner's own
  approval as its signature), checked first. More signatures: nothing is sent; a file for Safe's Transaction Builder
  is downloaded, with the exact call, for the owners to sign in the Safe app.
- The same code is in web/admin.js, which the private hook admin page uses. Test: test/e2e/admin_safe_fork_e2e.js.

## 2026-12-27: launched Safes link to the Safe app
- Wherever a Safe is live at one of your addresses (an order's card, the Mine page's finds, another chain's page),
  it shows "Manage it in the Safe app: owners and signatures" (app.safe.global/settings/setup?safe=<chain>:<address>)
  and its home page. The page checks the address really is a Safe first. Chains the Safe app runs on only.

## 2026-12-27: verify by hand shows every value whole
- Constructor arguments (and any other long value) are shown in full in their own box, never shortened with "…",
  so what you see is what Copy copies. The note says how many characters there are.

## 2026-12-27: Orders cards say why; outside orders on other chains; backups bring back the source
- Order cards: "Publish its source code" for every launched contract (not only your own orders; it works from your
  backup file too), and outside-factory orders once deployed. Someone else's order says who placed it and that only that
  wallet can use it on another chain; other people's finished orders, shown as one line, have "Show everything".
- Another chain's page, for an outside-factory order: no proof step (there is no launcher signature). It checks the
  factory is on that chain and deploys with the same salt and code, which land at the same address.
- Verify box: "Load my backup file" reads this site's launch backup or order file, takes the Standard-JSON input,
  contract name and compiler from it, downloads the Standard-JSON file, and remembers it, so Sourcify and Etherscan
  become one click. A backup of another address or chain is refused.
- Another factory's address: the init code box has "Upload your contract" too (a .sol compiled here, Foundry or
  Hardhat JSON, a hex file, or this site's launch backup), with boxes for the constructor arguments. A .sol's source
  is kept with the order and in its backup file, so publishing it after deploying needs nothing more.
- Outside-factory orders get "Use this address on another chain" too, now that that page deploys them through the
  same factory there.
- Fixed: an outside-factory contract compiled here and deployed with "Deploy it" lost its source on the way, so the
  verify box asked for a Standard-JSON file. Deploying now keeps the source, and launches recorded without it take it
  from the saved order.
- Outside-factory wording: says plainly that a factory anyone can call (the public CREATE2 factory) lets anyone with
  the salt and code deploy the same contract on any chain, what that can and cannot do, and that only factories that
  check the sender (ImmutableCreate2Factory) stop it.

## 2026-12-27: outside-factory orders, a factory choice
- "Who may deploy it once it is found?": Only me (the protected factory, ImmutableCreate2Factory, default), Anyone (the public CREATE2 factory), or a contest's own factory (address box). Each explained in plain words; warns if the chosen factory is not on this chain.
- Launching "any contract" (launchAny) code that contains SELFDESTRUCT on a chain without EIP-6780 now asks first: there the address does not depend on the code, so after a self-destruct the wallet could relaunch different code at the same address. EIP-6780 is tested on the chain itself (a TLOAD call), not guessed.
- Shop: a launched address that is a Safe shows the Safe app links (settings and home), like the Orders and Mine pages.
- Shop: shows the chosen chain's shop address, with a Copy button and where it goes in the miner (vanity.shopAddress, or --shop).
- "Publish its source code" on a Safe now says there is nothing to publish (explorers match SafeProxy by themselves) instead of asking for a backup file.

## 2026-12-28: bug review
- Price chart: candles and prices from a data host or this browser's storage are cleaned to plain numbers before use, so a
  hostile data host can no longer put HTML (and script) into the chart's tooltip or stats.
- Price chart: a data host is only used if its meta.json says it indexes these very pools, and the browser's saved candles
  are kept per set of pools, so after a relaunch the old pools' prices never show.
- Token approvals are for the exact amount of each trade or deposit, never unlimited.
- The in-browser compiler fetches libraries at exact versions (OpenZeppelin 5.7.0, or 4.9.6 for compilers before
  0.8.20; any other package at its newest version, looked up once), and the backup file records them.
