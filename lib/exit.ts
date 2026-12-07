// Exit check: what would dumping a holding return right now?
// CoinGecko-derived numbers come from the desk's published reports; Jupiter quotes the
// holder's exact amount. Everything here is a public, keyless read.
import { Connection, PublicKey } from '@solana/web3.js'
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { DESK_URL, JUPITER_QUOTE, MAINNET_RPC, USDC_MAINNET } from './config'

export interface SnapshotToken {
  mint: string
  symbol: string
  name: string
  source: 'watchlist' | 'trending'
  referenceUsd: number | null
  admitted: number
  poolsScanned: number
  lostPct: Record<string, number | null>
  noRoute?: number[]
  stale?: boolean
}
export interface Snapshot {
  generatedAt: number
  attribution: string
  tokens: SnapshotToken[]
}
interface Route {
  usd: number | null
  source: 'jupiter' | 'vetted pools' | null
  vettedSharePct: number | null
}
export interface Report {
  mint: string
  asOf: number
  attribution: string
  coverage: string
  referenceUsd: number | null
  referenceMethod: 'twap' | 'pool price' | null
  health: string | null
  flags: string[]
  curve: {
    sizeUsd: number
    best: Route | null
    jupiter: { reason: string | null } | null
    quote: { usdOut: number } | null
  }[]
  reserve: { tokenAmount: number | null; best: Route | null; suggestedUsd: number | null }
  plan: {
    lotUsd: number
    hourlyVolatilityPct: number | null
    hourlyVolumeUsd: number | null
    rows: {
      chunks: number
      hours: number
      chunkUsd: number
      proceedsUsd: number | null
      vsDumpPct: number | null
      priceRiskPct: number | null
      hourlyVolumeSharePct: number | null
    }[]
  } | null
  howWePricedThis: { poolsFound: number; inputsHash: string; pools: { reasons: string[] }[] }
}

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url)
  if (!r.ok) throw Error(`HTTP ${r.status} for ${url.replace(/\?.*/, '')}`)
  return (await r.json()) as T
}
export const snapshot = () => json<Snapshot>(`${DESK_URL}/reports/index.json`)
export const report = (mint: string) => json<Report>(`${DESK_URL}/reports/${mint}.json`)
export const liveLot = () =>
  json<{ lot: string; mint: string; quoteMint: string; pool: string; commitEnd: number; revealEnd: number }>(
    `${DESK_URL}/live.json`,
  )

export interface Holding {
  mint: string
  atoms: bigint
  decimals: number
  amount: number
}
// Fungible SPL and Token-2022 balances of a wallet on mainnet (NFTs and dust skipped).
export async function holdings(owner: PublicKey, connection = new Connection(MAINNET_RPC, 'confirmed')) {
  const all = await Promise.all(
    [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map((programId) =>
      connection.getParsedTokenAccountsByOwner(owner, { programId }),
    ),
  )
  const byMint = new Map<string, Holding>()
  for (const { value } of all)
    for (const { account } of value) {
      const info = account.data.parsed?.info
      const t = info?.tokenAmount
      if (!t || t.amount === '0' || t.decimals === 0) continue
      const prev = byMint.get(info.mint)
      const atoms = BigInt(t.amount) + (prev?.atoms ?? 0n)
      byMint.set(info.mint, { mint: info.mint, atoms, decimals: t.decimals, amount: Number(atoms) / 10 ** t.decimals })
    }
  return [...byMint.values()]
}

export interface Quote {
  usdcOut: number | null
  priceImpactPct: number | null
  reason: string | null
}
// Jupiter's best route for selling the exact amount into USDC.
export async function quoteExit(mint: string, atoms: bigint): Promise<Quote> {
  if (mint === USDC_MAINNET) return { usdcOut: Number(atoms) / 1e6, priceImpactPct: 0, reason: null }
  const url = `${JUPITER_QUOTE}?inputMint=${mint}&outputMint=${USDC_MAINNET}&amount=${atoms}&slippageBps=50`
  try {
    const r = await fetch(url)
    const body = await r.json().catch(() => null)
    if (!r.ok)
      return {
        usdcOut: null,
        priceImpactPct: null,
        reason:
          body?.errorCode === 'NO_ROUTES_FOUND' || body?.errorCode === 'COULD_NOT_FIND_ANY_ROUTE'
            ? 'No route can fill this amount'
            : `Jupiter HTTP ${r.status}`,
      }
    if (body.inAmount !== atoms.toString() || !/^\d+$/.test(body.outAmount)) throw Error('Invalid Jupiter quote')
    return { usdcOut: Number(body.outAmount) / 1e6, priceImpactPct: Number(body.priceImpactPct) * 100, reason: null }
  } catch (e) {
    return { usdcOut: null, priceImpactPct: null, reason: e instanceof Error ? e.message : 'Jupiter unavailable' }
  }
}

export interface ExitRow extends Holding {
  token?: SnapshotToken
  quote: Quote
  marketUsd: number | null
  lostPct: number | null
}
// Price every holding: market value at the CoinGecko reference (when the desk has a
// report), the best route for the full amount, and the gap between the two.
export async function exitCheck(owner: PublicKey, snap: Snapshot, limit = 25): Promise<ExitRow[]> {
  const known = new Map(snap.tokens.map((t) => [t.mint, t]))
  const list = (await holdings(owner))
    .sort((a, b) => Number(known.has(b.mint)) - Number(known.has(a.mint)) || b.amount - a.amount)
    .slice(0, limit)
  const rows: ExitRow[] = []
  for (const h of list) {
    const token = known.get(h.mint)
    const quote = await quoteExit(h.mint, h.atoms)
    const marketUsd = token?.referenceUsd ? h.amount * token.referenceUsd : null
    rows.push({
      ...h,
      token,
      quote,
      marketUsd,
      lostPct: marketUsd && quote.usdcOut !== null ? 100 * (1 - quote.usdcOut / marketUsd) : null,
    })
  }
  return rows.sort((a, b) => (b.marketUsd ?? b.quote.usdcOut ?? 0) - (a.marketUsd ?? a.quote.usdcOut ?? 0))
}

export const usd = (n: number | null | undefined, digits = 2) =>
  n == null
    ? 'Missing'
    : '$' +
      n.toLocaleString('en-US', {
        minimumFractionDigits: n < 1 ? 2 : digits,
        maximumFractionDigits: n < 1 ? 6 : digits,
      })
export const pct = (n: number | null | undefined) => (n == null ? 'Missing' : n.toFixed(1) + '%')
