# Fair-Exit Pocket

**Check what dumping your Solana bag would really return, then bid in a sealed exit auction, from your Seeker.**

Fair-Exit Pocket is the native Android companion to [Fair-Exit Desk](https://github.com/uiriamuzu/fair-exit-desk). It is built from the official Solana Mobile template (`npx solana-mobile@latest create --template expo-web3js-paper`) with Expo and React Native, and uses Mobile Wallet Adapter for sign-in and for every transaction.

- **APK:** see the [latest release](https://github.com/uiriamuzu/fair-exit-pocket/releases/latest)
- **Data source:** the Fair-Exit Desk snapshot at https://uiriamuzu.github.io/fair-exit-desk/, refreshed every six hours

## What it does

1. **Exit check (mainnet, read-only).** Connect a wallet with Mobile Wallet Adapter, or type any address. The app reads the wallet's fungible SPL and Token-2022 balances on mainnet. It asks Jupiter for the best route that sells each **exact** balance into USDC, and compares the result with the token's CoinGecko reference price from the desk. The gap is what a full exit costs right now. Tokens the desk has not priced still get the Jupiter quote, labelled as such.
2. **Snapshot and exit reports.** The 15 long-tail tokens the desk prices, ranked by what a $100k sale loses. Each report shows the best executable route at $1k to $1M, how much of it audited pools explain, and a sell plan comparing a dump, 4/12/24 sales over 24 hours (with price risk), and the auction.
3. **Live sealed-bid auction (devnet).** Join the desk's public lot from the phone. Each step is a transaction signed through Mobile Wallet Adapter:
   - claim 100 test USDC once from the demo faucet,
   - commit a sealed bid: only `sha256(price ‖ qty ‖ salt ‖ bidder)` goes onchain, and the salt is stored on the phone,
   - reveal during the reveal window,
   - collect tokens and the refund after clearing.

## How Coingecko API is used

The phone never holds a CoinGecko key. The Fair-Exit Desk prices tokens server-side with the CoinGecko Pro onchain API (`/onchain/networks/solana/tokens/{mint}/pools`, `/pools/{pool}`, `/ohlcv/minute` and `/ohlcv/hour`, `/trades/range`, `/liquidity_events`, `/tokens/{mint}/info`, `/simple/networks/solana/token_price`, `/trending_pools`). It runs as a scheduled GitHub Actions job that keeps the key in a repository secret. The job publishes the results as static JSON, and the app reads that JSON:

- `reports/index.json`: the snapshot list (what $100k and $1M sales lose)
- `reports/<mint>.json`: each token's reference price, depth curve, sell plan and pool audit
- `live.json`: the current devnet auction lot

That snapshot acts as the proxy the Seeker rules ask for. Every screen showing CoinGecko-derived numbers carries "Data provided by CoinGecko" linked to coingecko.com.

## How Solana is used

- **Mobile Wallet Adapter** via `@wallet-ui/react-native-web3js`: Sign in with Solana, then `signAndSendTransaction` for the faucet claim, bid commit, reveal and settlement.
- **Devnet programs** from Fair-Exit Desk: the auction `E9rRvnxncXEwwd1TZFfYyehHrzN4gAxGqkwpBDuheDnu`, the Depth feed `5o62YZXBhizBKaHFKzBtbFdVhZRrqpT2wLUWbwfrE4Kf` (its guard pauses the lot if the pool leaves its band), and the demo pool and faucet `5jEiy6jiQ46J58xA1JM3sE5JrAEKfgpugjMJNTEoHSK6`. [lib/auction.ts](lib/auction.ts) decodes the lot and bid accounts and builds instructions from the program IDL without Anchor.
- **Mainnet reads:** `getParsedTokenAccountsByOwner` for holdings, and Jupiter quotes for exact amounts.

## Run it

Requires Node 20.19+, a JDK 17+ (Android Studio's bundled one works) and the Android SDK. These commands work the same in bash, zsh, PowerShell and cmd:

```sh
git clone https://github.com/uiriamuzu/fair-exit-pocket.git
cd fair-exit-pocket
npm install
npx solana-mobile@latest device install fakewallet   # a Mobile Wallet Adapter test wallet, for emulators
npm run android                                      # build, install and start on a device or emulator
```

To build a release APK: `npx expo prebuild -p android`, then run `gradlew assembleRelease` in the `android` folder. The APK is written to `android/app/build/outputs/apk/release/`.

There is nothing to configure: the app uses only public endpoints (the desk's static reports, public Solana RPC and Jupiter quotes). `.env.example` is intentionally empty.

## Checks

```sh
npx tsc --noEmit                                  # strict TypeScript
npx tsx scripts/check-lib.ts                      # decodes live devnet lots and bids, reads the snapshot, quotes Jupiter, reads mainnet holdings
npx tsx scripts/check-devnet.ts <funded-keypair>  # sends the app's own claim and commit instructions on devnet and checks the stored commitment
```

`check-devnet.ts` was run on 7 December 2026. A throwaway bidder claimed test USDC ([tx](https://explorer.solana.com/tx/5ZyLZxuRZ9Vjwiqdn1P8mehrqiQ4tCWN21gH14YqHxrCXhKBJSyi2FbuioTefft7M133fVLAT4yXtNQDVNN1LiXd?cluster=devnet)) and committed a sealed bid ([tx](https://explorer.solana.com/tx/3XGNptPWSLkxNWPb1zXUpHPWT1phr663aKBFCJR6SkcA51sbNkqiizpo7ZhLoW9HKR34fZzVNPe9GKu5gDrro8tY?cluster=devnet)) whose stored commitment matched the app's hash byte for byte. The reveal instruction decoded and was rejected only by the program's phase rule (6002), because commitments were still open.

The release APK from CI was also run on an Android 16 emulator (Pixel 9a image) with the Mobile Wallet Adapter test wallet (`npx solana-mobile@latest device install fakewallet`), on 7 December 2026. Sign in with Solana, the exit check of a mainnet wallet, the exit report, and two devnet transactions signed and sent through Mobile Wallet Adapter all worked: the test USDC claim and a sealed-bid commit, which raised the live lot's bidder count. That run found three bugs, now fixed: a crash after sign-in, a crash on the Auction tab after a restart, and wallet sends failing with "Blockhash not found".

## Limits

- Exit reports exist for the tokens in the desk snapshot (a watchlist plus today's trending tokens). Other holdings get the Jupiter quote only.
- Jupiter quotes are USDC amounts. The reference comparison treats 1 USDC as $1.
- The auction runs on devnet with test tokens, so no real funds move.
- The bid salt lives in app storage on the phone that committed. Reveal from the same phone.
- React Native 0.88 has an Android rendering race that can crash the app with "Unable to find parentView" ([react-native#60018](https://github.com/react/react-native/issues/60018)). Until a release carries the upstream fix, [plugins/with-disable-view-preallocation.js](plugins/with-disable-view-preallocation.js) turns on React Native's documented workaround flag at startup.

## Licence

Apache-2.0 (from the Solana Mobile template). Data provided by CoinGecko.
