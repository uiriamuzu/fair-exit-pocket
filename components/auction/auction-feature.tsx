import React, { useState } from 'react'
import { Linking, RefreshControl, ScrollView } from 'react-native'
import { ActivityIndicator, Button, Card, Divider, Text, TextInput } from 'react-native-paper'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  LAMPORTS_PER_SOL,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import { getAssociatedTokenAddressSync } from '@solana/spl-token'
import { Buffer } from 'buffer'
import { useAppTheme } from '@/components/app-theme'
import {
  bidAddress,
  claimTestQuote,
  commitBid,
  commitment,
  decodeBid,
  decodeLot,
  fromAtoms,
  revealBid,
  settleBid,
  toAtoms,
} from '@/lib/auction'
import { explorer } from '@/lib/config'
import { liveLot } from '@/lib/exit'

interface Backup {
  version: 1
  lot: string
  bidder: string
  price: string
  qty: string
  salt: string
}
const backupKey = (lot: string, bidder: string) => `fair-exit:devnet:${lot}:${bidder}`
const when = (ts: number) => new Date(ts * 1000).toUTCString()

export function AuctionFeature() {
  const { account, connection, signAndSendTransaction } = useMobileWallet()
  const { spacing } = useAppTheme()
  const client = useQueryClient()
  const me = account?.publicKey
  const state = useQuery({
    queryKey: ['auction', me?.toBase58()],
    refetchInterval: 20_000,
    queryFn: async () => {
      const live = await liveLot()
      const lotKey = new PublicKey(live.lot)
      const [info, slot] = await Promise.all([connection.getAccountInfo(lotKey), connection.getSlot('confirmed')])
      if (!info) throw Error('The live lot account was not found on devnet')
      const lot = decodeLot(info.data)
      const now = (await connection.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000)
      let sol = 0,
        usdc = 0n,
        claimed = false,
        bid = null as ReturnType<typeof decodeBid> | null,
        backup = null as Backup | null
      if (me) {
        const ata = getAssociatedTokenAddressSync(lot.quoteMint, me)
        const [lamports, tokenInfo, receipt, bidInfo, saved] = await Promise.all([
          connection.getBalance(me),
          connection.getTokenAccountBalance(ata).catch(() => null),
          connection.getAccountInfo(claimTestQuote(me, lot.quoteMint).receipt),
          connection.getAccountInfo(bidAddress(lotKey, me)),
          AsyncStorage.getItem(backupKey(live.lot, me.toBase58())),
        ])
        sol = lamports / LAMPORTS_PER_SOL
        usdc = BigInt(tokenInfo?.value.amount ?? '0')
        claimed = !!receipt
        bid = bidInfo ? decodeBid(bidInfo.data) : null
        backup = saved ? (JSON.parse(saved) as Backup) : null
      }
      return { live, lotKey, lot, now, sol, usdc, claimed, bid, backup }
    },
  })
  const [price, setPrice] = useState('1.05')
  const [qty, setQty] = useState('2')
  const [lastSig, setLastSig] = useState<{ label: string; sig: string } | null>(null)

  async function send(label: string, instructions: TransactionInstruction[]) {
    if (!me) throw Error('Connect a wallet first')
    const {
      context: { slot: minContextSlot },
      value: latest,
      // Finalized: wallets often simulate at finalized commitment before sending, and a
      // blockhash from a newer confirmed block is "not found" there.
    } = await connection.getLatestBlockhashAndContext('finalized')
    const message = new TransactionMessage({
      payerKey: me,
      recentBlockhash: latest.blockhash,
      instructions,
    }).compileToLegacyMessage()
    const sig = await signAndSendTransaction(new VersionedTransaction(message), minContextSlot)
    const result = await connection.confirmTransaction({ signature: sig, ...latest }, 'confirmed')
    if (result.value.err) throw Error(`${label} failed onchain: ${JSON.stringify(result.value.err)}`)
    setLastSig({ label, sig })
    await client.invalidateQueries({ queryKey: ['auction'] })
    return sig
  }
  const claim = useMutation({
    mutationFn: async () => {
      const s = state.data!
      return send('Test USDC claim', claimTestQuote(me!, s.lot.quoteMint).instructions)
    },
  })
  const commit = useMutation({
    mutationFn: async () => {
      const s = state.data!
      const p = toAtoms(price, 6),
        q = toAtoms(qty, s.lot.decimals)
      if (q > s.lot.amount) throw Error(`The lot only has ${fromAtoms(s.lot.amount, s.lot.decimals)} tokens`)
      if (p < s.lot.reservePrice)
        throw Error(`Bids below the reserve (${fromAtoms(s.lot.reservePrice, 6)}) cannot fill`)
      const unit = 10n ** BigInt(s.lot.decimals)
      const deposit = (p * q + unit - 1n) / unit
      if (deposit > s.usdc)
        throw Error(`Deposit ${fromAtoms(deposit, 6)} exceeds your ${fromAtoms(s.usdc, 6)} test USDC`)
      const key = backupKey(s.live.lot, me!.toBase58())
      // Keep the salt before signing: without it the bid cannot be revealed.
      const salt = crypto.getRandomValues(new Uint8Array(32))
      const backup: Backup = {
        version: 1,
        lot: s.live.lot,
        bidder: me!.toBase58(),
        price: p.toString(),
        qty: q.toString(),
        salt: Buffer.from(salt).toString('hex'),
      }
      await AsyncStorage.setItem(key, JSON.stringify(backup))
      return send('Sealed bid', [commitBid(me!, s.lotKey, s.lot, commitment(p, q, salt, me!), deposit)])
    },
  })
  const reveal = useMutation({
    mutationFn: async () => {
      const s = state.data!
      const b = s.backup
      if (!b) throw Error('No bid backup on this phone for this wallet')
      return send('Reveal', [
        revealBid(me!, s.lotKey, BigInt(b.price), BigInt(b.qty), Uint8Array.from(Buffer.from(b.salt, 'hex'))),
      ])
    },
  })
  const settle = useMutation({
    mutationFn: async () => send('Settle', settleBid(me!, state.data!.lotKey, state.data!.lot)),
  })
  const busy = claim.isPending || commit.isPending || reveal.isPending || settle.isPending
  const error = [claim, commit, reveal, settle].find((m) => m.isError)?.error

  if (state.isLoading) return <ActivityIndicator style={{ marginTop: 48 }} />
  if (state.isError || !state.data)
    return (
      <Text style={{ padding: spacing.md, color: '#b3261e' }}>Could not read the live lot: {state.error?.message}</Text>
    )
  const s = state.data
  const committing = s.lot.phase === 'Open' && s.now < s.lot.commitEndTs
  const revealing =
    s.now >= s.lot.commitEndTs && s.now < s.lot.revealEndTs && ['Open', 'Revealing'].includes(s.lot.phase)
  const settled = ['Cleared', 'Settled'].includes(s.lot.phase)
  return (
    <ScrollView
      contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
      refreshControl={<RefreshControl refreshing={state.isFetching} onRefresh={() => void state.refetch()} />}
    >
      <Card mode="outlined">
        <Card.Title title="Sealed-bid exit auction" subtitle={`Lot ${s.live.lot.slice(0, 8)}… · ${s.lot.phase}`} />
        <Card.Content style={{ gap: spacing.xs }}>
          <Text>
            A seller is auctioning {fromAtoms(s.lot.amount, s.lot.decimals)} test tokens instead of dumping them. The
            reserve is {fromAtoms(s.lot.reservePrice, 6)} test USDC per token, set from the pool&apos;s dump value. Bids
            stay hidden until the reveal window; everyone who fills pays the same clearing price.
          </Text>
          <Text>Commitments close {when(s.lot.commitEndTs)}</Text>
          <Text>Reveals close {when(s.lot.revealEndTs)}</Text>
          <Text>
            Bidders {s.lot.bidCount} / 22 · guard pauses so far {s.lot.pauseCount}
          </Text>
          {settled && (
            <Text>
              Clearing price {fromAtoms(s.lot.clearingPrice, 6)} · filled{' '}
              {fromAtoms(s.lot.filledAmount, s.lot.decimals)}
            </Text>
          )}
          <Button compact onPress={() => void Linking.openURL(explorer('address', s.live.lot))}>
            View the lot on Solana Explorer
          </Button>
        </Card.Content>
      </Card>
      {!me ? (
        <Text>Connect a wallet to take part.</Text>
      ) : (
        <Card mode="outlined">
          <Card.Title
            title="Your bid"
            subtitle={`${s.sol.toFixed(3)} devnet SOL · ${fromAtoms(s.usdc, 6)} test USDC`}
          />
          <Card.Content style={{ gap: spacing.sm }}>
            {error && <Text style={{ color: '#b3261e' }}>{error.message}</Text>}
            {lastSig && (
              <Button compact onPress={() => void Linking.openURL(explorer('tx', lastSig.sig))}>
                {lastSig.label} confirmed · view transaction
              </Button>
            )}
            {s.sol < 0.01 && (
              <Text>
                You need a little devnet SOL for fees. Use Wallet → Airdrop, or{' '}
                <Text
                  style={{ textDecorationLine: 'underline' }}
                  onPress={() => void Linking.openURL('https://faucet.solana.com')}
                >
                  faucet.solana.com
                </Text>
                .
              </Text>
            )}
            <Text variant="titleSmall">1 · Get test USDC</Text>
            <Button mode="contained-tonal" disabled={busy || s.claimed} onPress={() => claim.mutate()}>
              {s.claimed
                ? 'Test USDC already claimed'
                : claim.isPending
                  ? 'Approve in your wallet…'
                  : 'Claim 100 test USDC'}
            </Button>
            <Divider />
            <Text variant="titleSmall">2 · Commit a sealed bid</Text>
            {s.bid ? (
              <Text>
                Committed with a {fromAtoms(s.bid.deposit, 6)} test USDC deposit.{' '}
                {s.backup
                  ? 'Your reveal backup is stored on this phone.'
                  : 'No reveal backup on this phone: reveal from the device that committed.'}
              </Text>
            ) : committing ? (
              <>
                <TextInput
                  mode="outlined"
                  dense
                  label="Price per token (test USDC)"
                  keyboardType="decimal-pad"
                  value={price}
                  onChangeText={setPrice}
                />
                <TextInput
                  mode="outlined"
                  dense
                  label="Tokens wanted"
                  keyboardType="decimal-pad"
                  value={qty}
                  onChangeText={setQty}
                />
                <Button mode="contained" disabled={busy} onPress={() => commit.mutate()}>
                  {commit.isPending ? 'Approve in your wallet…' : 'Commit sealed bid'}
                </Button>
                <Text variant="bodySmall">
                  Only a hash of your price, quantity and a random salt goes onchain. The salt stays on this phone for
                  the reveal.
                </Text>
              </>
            ) : (
              <Text>Commitments are closed.</Text>
            )}
            <Divider />
            <Text variant="titleSmall">3 · Reveal, then settle</Text>
            {s.bid?.revealed ? (
              <Text>
                Revealed {fromAtoms(s.bid.revealedQty, s.lot.decimals)} at {fromAtoms(s.bid.revealedPrice, 6)}.
              </Text>
            ) : (
              <Button mode="contained-tonal" disabled={busy || !s.bid || !revealing} onPress={() => reveal.mutate()}>
                {revealing
                  ? reveal.isPending
                    ? 'Approve in your wallet…'
                    : 'Reveal my bid'
                  : `Reveal opens ${when(s.lot.commitEndTs)}`}
              </Button>
            )}
            {settled && s.bid && !s.bid.settled && (
              <Button mode="contained" disabled={busy} onPress={() => settle.mutate()}>
                Collect tokens and refund
              </Button>
            )}
            {s.bid?.settled && (
              <Text>
                Settled: filled {fromAtoms(s.bid.filledQty, s.lot.decimals)} tokens, charged{' '}
                {fromAtoms(s.bid.charged, 6)} test USDC.
              </Text>
            )}
          </Card.Content>
        </Card>
      )}
    </ScrollView>
  )
}
