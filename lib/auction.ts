// Fair-Exit auction (devnet): account decoding and instruction building without Anchor.
// Layouts and discriminators come from the program IDL in the fair-exit-desk repository.
import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js'
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token'
import { createAssociatedTokenAccountIdempotentInstruction } from '@solana/spl-token'
import { sha256 } from '@noble/hashes/sha256'
import { Buffer } from 'buffer'
import { PROGRAMS } from './config'

const AUCTION = new PublicKey(PROGRAMS.auction)
const DEMO_POOL = new PublicKey(PROGRAMS.demoPool)
const DISC = {
  lot: [2, 198, 93, 153, 205, 31, 101, 252],
  bid: [143, 246, 48, 245, 42, 145, 180, 88],
  commitBid: [149, 237, 198, 113, 53, 66, 70, 76],
  revealBid: [48, 73, 28, 255, 202, 126, 236, 196],
  settleBid: [39, 141, 108, 215, 181, 98, 229, 171],
  claimTestQuote: [168, 53, 14, 104, 71, 39, 50, 28],
}
export const PHASES = ['Open', 'Revealing', 'Paused', 'Cleared', 'Settled', 'Cancelled'] as const
export type Phase = (typeof PHASES)[number]

class Reader {
  constructor(
    private bytes: Uint8Array,
    public at = 8,
  ) {}
  private view = () => new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength)
  key() {
    const k = new PublicKey(this.bytes.slice(this.at, this.at + 32))
    this.at += 32
    return k
  }
  u8() {
    return this.bytes[this.at++]
  }
  u16() {
    const v = this.view().getUint16(this.at, true)
    this.at += 2
    return v
  }
  u64() {
    const v = this.view().getBigUint64(this.at, true)
    this.at += 8
    return v
  }
  i64() {
    const v = this.view().getBigInt64(this.at, true)
    this.at += 8
    return v
  }
  bytes32() {
    const v = this.bytes.slice(this.at, this.at + 32)
    this.at += 32
    return v
  }
}
const same = (a: Uint8Array, b: number[]) => b.every((x, i) => a[i] === x)

export function decodeLot(raw: ArrayLike<number>) {
  const data = Uint8Array.from(raw)
  if (!same(data, DISC.lot)) throw Error('Not a Fair-Exit lot account')
  const r = new Reader(data)
  const lot = {
    seller: r.key(),
    mint: r.key(),
    quoteMint: r.key(),
    nonce: r.u64(),
    amount: r.u64(),
    decimals: r.u8(),
    escrow: r.key(),
    quoteVault: r.key(),
    reservePrice: r.u64(),
    dumpValueHint: r.u64(),
    feedInputsHash: r.bytes32(),
    commitEndTs: Number(r.i64()),
    revealEndTs: Number(r.i64()),
    phase: PHASES[r.u8()] as Phase,
    pauseCount: r.u16(),
    pausedAt: Number(r.i64()),
    bidCount: r.u8(),
    clearingPrice: r.u64(),
    filledAmount: r.u64(),
    sellerQuote: r.u64(),
    forfeitBps: r.u16(),
  }
  return lot
}
export type Lot = ReturnType<typeof decodeLot>

export function decodeBid(raw: ArrayLike<number>) {
  const data = Uint8Array.from(raw)
  if (!same(data, DISC.bid)) throw Error('Not a Fair-Exit bid account')
  const r = new Reader(data)
  return {
    lot: r.key(),
    bidder: r.key(),
    commitment: r.bytes32(),
    deposit: r.u64(),
    index: r.u8(),
    revealedPrice: r.u64(),
    revealedQty: r.u64(),
    revealed: r.u8() === 1,
    filledQty: r.u64(),
    charged: r.u64(),
    settled: r.u8() === 1,
  }
}
export type Bid = ReturnType<typeof decodeBid>

const seed = (s: string) => Buffer.from(s)
export const bidAddress = (lot: PublicKey, bidder: PublicKey) =>
  PublicKey.findProgramAddressSync([seed('bid'), lot.toBuffer(), bidder.toBuffer()], AUCTION)[0]

export function le64(v: bigint) {
  const b = new Uint8Array(8)
  new DataView(b.buffer).setBigUint64(0, v, true)
  return b
}
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) out.set(p, (at += p.length) - p.length)
  return out
}
// The commitment the program checks at reveal: sha256(price_le || qty_le || salt || bidder).
export const commitment = (price: bigint, qty: bigint, salt: Uint8Array, bidder: PublicKey) =>
  sha256(concat(le64(price), le64(qty), salt, bidder.toBytes()))

const ix = (programId: PublicKey, keys: [PublicKey, boolean, boolean][], data: Uint8Array) =>
  new TransactionInstruction({
    programId,
    keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })),
    data: Buffer.from(data),
  })

// Demo-pool faucet: 100 test USDC once per wallet for a mint that opted in.
export function claimTestQuote(wallet: PublicKey, quoteMint: PublicKey) {
  const destination = getAssociatedTokenAddressSync(quoteMint, wallet)
  const pda = (tag: string, ...keys: PublicKey[]) =>
    PublicKey.findProgramAddressSync([seed(tag), ...keys.map((k) => k.toBuffer())], DEMO_POOL)[0]
  return {
    receipt: pda('claim', quoteMint, wallet),
    instructions: [
      createAssociatedTokenAccountIdempotentInstruction(wallet, destination, wallet, quoteMint),
      ix(
        DEMO_POOL,
        [
          [wallet, true, true],
          [quoteMint, false, true],
          [pda('faucet', quoteMint), false, false],
          [pda('claim', quoteMint, wallet), false, true],
          [destination, false, true],
          [TOKEN_PROGRAM_ID, false, false],
          [SystemProgram.programId, false, false],
        ],
        Uint8Array.from(DISC.claimTestQuote),
      ),
    ],
  }
}

export function commitBid(wallet: PublicKey, lotKey: PublicKey, lot: Lot, hash: Uint8Array, deposit: bigint) {
  return ix(
    AUCTION,
    [
      [wallet, true, true],
      [lotKey, false, true],
      [bidAddress(lotKey, wallet), false, true],
      [lot.quoteVault, false, true],
      [getAssociatedTokenAddressSync(lot.quoteMint, wallet), false, true],
      [TOKEN_PROGRAM_ID, false, false],
      [SystemProgram.programId, false, false],
    ],
    concat(Uint8Array.from(DISC.commitBid), hash, le64(deposit)),
  )
}

export function revealBid(wallet: PublicKey, lotKey: PublicKey, price: bigint, qty: bigint, salt: Uint8Array) {
  return ix(
    AUCTION,
    [
      [wallet, true, false],
      [lotKey, false, true],
      [bidAddress(lotKey, wallet), false, true],
    ],
    concat(Uint8Array.from(DISC.revealBid), le64(price), le64(qty), salt),
  )
}

export function settleBid(wallet: PublicKey, lotKey: PublicKey, lot: Lot) {
  const baseDest = getAssociatedTokenAddressSync(lot.mint, wallet)
  const quoteDest = getAssociatedTokenAddressSync(lot.quoteMint, wallet)
  return [
    createAssociatedTokenAccountIdempotentInstruction(wallet, baseDest, wallet, lot.mint),
    createAssociatedTokenAccountIdempotentInstruction(wallet, quoteDest, wallet, lot.quoteMint),
    ix(
      AUCTION,
      [
        [lotKey, false, false],
        [bidAddress(lotKey, wallet), false, true],
        [lot.escrow, false, true],
        [lot.quoteVault, false, true],
        [baseDest, false, true],
        [quoteDest, false, true],
        [TOKEN_PROGRAM_ID, false, false],
      ],
      Uint8Array.from(DISC.settleBid),
    ),
  ]
}
export { ASSOCIATED_TOKEN_PROGRAM_ID }

// Decimal string <-> integer atoms, validated like the web desk.
export function toAtoms(s: string, decimals: number) {
  const t = s.trim()
  if (!/^\d+(\.\d+)?$/.test(t)) throw Error('Enter a positive decimal amount')
  const [whole, frac = ''] = t.split('.')
  if (frac.length > decimals) throw Error(`At most ${decimals} decimal places`)
  const n = BigInt(whole + frac.padEnd(decimals, '0'))
  if (n <= 0n || n > 18446744073709551615n) throw Error('Amount outside token range')
  return n
}
export function fromAtoms(v: bigint, decimals: number) {
  const p = 10n ** BigInt(decimals)
  const frac = (v % p).toString().padStart(decimals, '0').replace(/0+$/, '')
  return (v / p).toString() + (frac ? '.' + frac : '')
}
