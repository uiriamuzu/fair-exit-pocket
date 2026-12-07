// Checks the app's chain and data code against live devnet and mainnet from Node.
// Usage: npx tsx scripts/check-lib.ts
import assert from 'node:assert/strict'
import { Connection, PublicKey } from '@solana/web3.js'
import { bidAddress, commitment, decodeBid, decodeLot, fromAtoms, toAtoms } from '../lib/auction'
import { DEVNET_RPC } from '../lib/config'
import { quoteExit, snapshot, holdings } from '../lib/exit'

const devnet = new Connection(DEVNET_RPC, 'confirmed')
const settled = new PublicKey('AbVhUN4Yt9aUqCrsqQ8wGXSTG58RAtsW14JNNWAFDbCc')
const live = new PublicKey(process.argv[2] ?? '8Kvv2PFXdpmtjyV1itgNqPn2R5inRT1toWEmpFAE2S13')

const main = async () => {
  const lot = decodeLot((await devnet.getAccountInfo(live))!.data)
  assert.equal(lot.phase, 'Open')
  assert.equal(fromAtoms(lot.amount, lot.decimals), '10')
  assert.equal(fromAtoms(lot.reservePrice, 6), '0.999')
  console.log(
    'live lot',
    lot.phase,
    'amount',
    fromAtoms(lot.amount, lot.decimals),
    'reserve',
    fromAtoms(lot.reservePrice, 6),
    'commit ends',
    new Date(lot.commitEndTs * 1000).toISOString(),
  )

  const done = decodeLot((await devnet.getAccountInfo(settled))!.data)
  assert.equal(done.phase, 'Settled')
  assert.equal(fromAtoms(done.clearingPrice, 6), '1.1')
  // Every revealed bid on the settled lot must match its stored commitment's owner and lot.
  const bids = await devnet.getProgramAccounts(new PublicKey('E9rRvnxncXEwwd1TZFfYyehHrzN4gAxGqkwpBDuheDnu'), {
    filters: [{ memcmp: { offset: 8, bytes: settled.toBase58() } }],
  })
  assert.ok(bids.length >= 1)
  for (const { pubkey, account } of bids) {
    const b = decodeBid(account.data)
    assert.ok(bidAddress(settled, b.bidder).equals(pubkey), 'bid PDA derivation')
  }
  console.log(
    'settled lot',
    done.phase,
    'clearing',
    fromAtoms(done.clearingPrice, 6),
    'bids',
    bids.length,
    'PDAs match',
  )

  const salt = new Uint8Array(32).fill(7)
  assert.equal(commitment(1n, 2n, salt, settled).length, 32)
  assert.equal(toAtoms('1.5', 6), 1500000n)
  assert.throws(() => toAtoms('1.1234567', 6))

  const snap = await snapshot()
  assert.ok(snap.tokens.length >= 5)
  const bonk = snap.tokens.find((t) => t.symbol === 'BONK')!
  const q = await quoteExit(bonk.mint, 10_000_000_000_00000n)
  console.log('snapshot', snap.tokens.length, 'tokens; 1e10 BONK via Jupiter →', q.usdcOut, 'USDC', q.reason ?? '')
  assert.ok(q.usdcOut! > 0)
  // A public wallet holding many tokens (the Jupiter DAO treasury is not needed: any funded wallet works).
  const owner = new PublicKey(process.argv[3] ?? '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM')
  const h = await holdings(owner)
  console.log('holdings of', owner.toBase58().slice(0, 6), h.length, 'fungible mints')
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
