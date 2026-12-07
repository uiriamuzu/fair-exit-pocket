// Sends the app's own claim and commit instructions on devnet with a throwaway wallet,
// then checks the stored commitment and that the reveal instruction decodes.
// Usage: npx tsx scripts/check-devnet.ts <funder-keypair.json>
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import { bidAddress, claimTestQuote, commitBid, commitment, decodeBid, decodeLot, revealBid } from '../lib/auction'
import { DEVNET_RPC } from '../lib/config'

const connection = new Connection(process.env.DEVNET_RPC_URL || DEVNET_RPC, 'confirmed')
const funder = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.argv[2], 'utf8'))))
const live = JSON.parse(readFileSync(process.argv[3] ?? '../fair-exit-desk/apps/web/live.json', 'utf8'))
const lotKey = new PublicKey(live.lot)

async function send(payer: Keypair, ixs: TransactionInstruction[], signers: Keypair[] = [payer]) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash()
  const tx = new VersionedTransaction(
    new TransactionMessage({
      payerKey: payer.publicKey,
      recentBlockhash: blockhash,
      instructions: ixs,
    }).compileToLegacyMessage(),
  )
  tx.sign(signers)
  const sig = await connection.sendTransaction(tx)
  const res = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed')
  assert.equal(res.value.err, null, JSON.stringify(res.value.err))
  return sig
}

const main = async () => {
  const bidder = Keypair.generate()
  console.log('throwaway bidder', bidder.publicKey.toBase58())
  await send(funder, [
    SystemProgram.transfer({
      fromPubkey: funder.publicKey,
      toPubkey: bidder.publicKey,
      lamports: 0.03 * LAMPORTS_PER_SOL,
    }),
  ])
  const lot = decodeLot((await connection.getAccountInfo(lotKey))!.data)
  const claim = claimTestQuote(bidder.publicKey, lot.quoteMint)
  const claimSig = await send(bidder, claim.instructions)
  console.log('claim', claimSig)
  const price = 1_050_000n,
    qty = 2_000_000n
  const salt = Uint8Array.from({ length: 32 }, (_, i) => i)
  const hash = commitment(price, qty, salt, bidder.publicKey)
  const unit = 10n ** BigInt(lot.decimals)
  const commitSig = await send(bidder, [
    commitBid(bidder.publicKey, lotKey, lot, hash, (price * qty + unit - 1n) / unit),
  ])
  console.log('commit', commitSig)
  const bid = decodeBid((await connection.getAccountInfo(bidAddress(lotKey, bidder.publicKey)))!.data)
  assert.deepEqual([...bid.commitment], [...hash], 'stored commitment equals the app hash')
  assert.ok(bid.bidder.equals(bidder.publicKey) && bid.lot.equals(lotKey))
  console.log('bid stored, deposit', bid.deposit.toString(), 'commitment matches')
  // Reveal is only valid after commitments close; a decodable instruction fails on the
  // program's timing rule rather than on deserialization (Anchor error 102).
  const { blockhash } = await connection.getLatestBlockhash()
  const tx = new VersionedTransaction(
    new TransactionMessage({
      payerKey: bidder.publicKey,
      recentBlockhash: blockhash,
      instructions: [revealBid(bidder.publicKey, lotKey, price, qty, salt)],
    }).compileToLegacyMessage(),
  )
  tx.sign([bidder])
  const sim = await connection.simulateTransaction(tx)
  console.log(
    'reveal simulation:',
    JSON.stringify(sim.value.err),
    (sim.value.logs ?? []).filter((l) => /Error|error/.test(l)).join(' | '),
  )
  assert.ok(
    !(sim.value.logs ?? []).some((l) => /InstructionDidNotDeserialize|AccountNotEnoughKeys|ConstraintSeeds/.test(l)),
  )
  console.log('salt for a later reveal:', Buffer.from(salt).toString('hex'), 'secret key saved by caller if needed')
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
