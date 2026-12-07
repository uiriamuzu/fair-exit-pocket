# Superteam submission answers (Seeker track)

Ready to paste. Links: APK https://github.com/uiriamuzu/fair-exit-pocket/releases/latest · source https://github.com/uiriamuzu/fair-exit-pocket · companion desk https://uiriamuzu.github.io/fair-exit-desk/

## Project name and one-line pitch

**Fair-Exit Pocket**: see what dumping your Solana bag would really return, then bid in a sealed exit auction from your Seeker.

## What does it do?

Long-tail tokens look liquid until you sell. On 7 December 2026, selling $1M of ANSEM through the best route returned about $246,000, and selling $100k of GIGA lost nearly 18% (desk snapshot, 00:51 UTC). Pocket shows holders that gap for their own wallet. It quotes each exact balance through Jupiter and compares it with the CoinGecko reference price from Fair-Exit Desk. It then gives them an alternative to dumping: a sealed-bid auction on Solana devnet that they can join from the phone with Mobile Wallet Adapter.

## What role does CoinGecko API play?

CoinGecko onchain data decides the reference price, which pools are trustworthy, the depth curve and the sell plan's price risk. Fair-Exit Desk computes these server-side with the CoinGecko Pro API: token pools, pool data, minute and hour OHLCV, trades, liquidity events, token info, simple token price and trending pools. It runs in a scheduled GitHub Actions job that holds the key as a repository secret, and publishes static JSON every six hours. The APK reads only that JSON, so no API key ships in the app. Every screen with CoinGecko-derived numbers shows "Data provided by CoinGecko".

## How does your project use Solana?

- Mobile Wallet Adapter (`@wallet-ui/react-native-web3js`) for Sign in with Solana and `signAndSendTransaction`.
- Four devnet transactions from the phone against Fair-Exit Desk's deployed Anchor programs: claim test USDC (demo pool faucet `5jEiy6jiQ46J58xA1JM3sE5JrAEKfgpugjMJNTEoHSK6`), commit a sealed bid, reveal it, and settle (auction `E9rRvnxncXEwwd1TZFfYyehHrzN4gAxGqkwpBDuheDnu`). The lot is protected by the Depth feed guard `5o62YZXBhizBKaHFKzBtbFdVhZRrqpT2wLUWbwfrE4Kf`.
- Mainnet reads: the wallet's SPL and Token-2022 balances, and Jupiter quotes for the exact amounts.

## Built with

Official Solana Mobile template `expo-web3js-paper` (`npx solana-mobile@latest create`), Expo, React Native, React Native Paper, @solana/web3.js and Mobile Wallet Adapter. Native Android, no web wrapper.
