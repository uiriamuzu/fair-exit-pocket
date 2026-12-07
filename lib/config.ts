// Public endpoints only: the app never holds a CoinGecko key. CoinGecko data reaches
// the phone through reports that the Fair-Exit Desk prices server-side (a scheduled
// GitHub Actions job holding the key as a secret) and publishes as static JSON.
export const DESK_URL = 'https://uiriamuzu.github.io/fair-exit-desk'
export const MAINNET_RPC = 'https://api.mainnet-beta.solana.com'
export const DEVNET_RPC = 'https://api.devnet.solana.com'
export const JUPITER_QUOTE = 'https://api.jup.ag/swap/v1/quote'
export const USDC_MAINNET = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const PROGRAMS = {
  auction: 'E9rRvnxncXEwwd1TZFfYyehHrzN4gAxGqkwpBDuheDnu',
  depthFeed: '5o62YZXBhizBKaHFKzBtbFdVhZRrqpT2wLUWbwfrE4Kf',
  demoPool: '5jEiy6jiQ46J58xA1JM3sE5JrAEKfgpugjMJNTEoHSK6',
}
export const ATTRIBUTION = 'Data provided by CoinGecko'
export const COINGECKO_URL = 'https://www.coingecko.com/en/api'
export const explorer = (kind: 'tx' | 'address', id: string) =>
  `https://explorer.solana.com/${kind}/${id}?cluster=devnet`
