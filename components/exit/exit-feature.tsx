import React, { useState } from 'react'
import { RefreshControl, ScrollView, View } from 'react-native'
import { ActivityIndicator, Button, Card, Chip, DataTable, Text, TextInput } from 'react-native-paper'
import { useQuery, useMutation } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { PublicKey } from '@solana/web3.js'
import { router } from 'expo-router'
import { Attribution } from '@/components/attribution'
import { exitCheck, pct, snapshot, usd, type ExitRow } from '@/lib/exit'
import { useAppTheme } from '@/components/app-theme'
import { ellipsify } from '@/utils/ellipsify'

const lossColor = (p: number | null) => (p == null ? undefined : p >= 25 ? '#b3261e' : p >= 10 ? '#b26a00' : '#2e7d32')

export function ExitFeature() {
  const { account } = useMobileWallet()
  const { spacing } = useAppTheme()
  const snap = useQuery({ queryKey: ['snapshot'], queryFn: snapshot, staleTime: 10 * 60_000 })
  const [address, setAddress] = useState('')
  const check = useMutation({
    mutationFn: async () => {
      const owner = new PublicKey((address.trim() || account?.address.toString()) ?? '')
      if (!snap.data) throw Error('Snapshot not loaded yet')
      return exitCheck(owner, snap.data)
    },
  })
  const ranked = [...(snap.data?.tokens ?? [])].sort(
    (a, b) => (b.lostPct['100000'] ?? -1) - (a.lostPct['100000'] ?? -1),
  )
  return (
    <ScrollView
      contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
      refreshControl={<RefreshControl refreshing={snap.isFetching} onRefresh={() => void snap.refetch()} />}
    >
      <Card mode="outlined">
        <Card.Title title="What would dumping your bag return?" subtitle="Mainnet holdings · read-only" />
        <Card.Content style={{ gap: spacing.sm }}>
          <Text variant="bodyMedium">
            Fair-Exit quotes the exact amount you hold through Jupiter&apos;s best route and compares it with the
            CoinGecko reference price the Fair-Exit Desk publishes. The gap is what a full exit costs you right now.
          </Text>
          <TextInput
            mode="outlined"
            dense
            label="Wallet to check"
            placeholder={account ? ellipsify(account.address.toString(), 8) : 'Solana address'}
            value={address}
            onChangeText={setAddress}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Button mode="contained" onPress={() => check.mutate()} disabled={check.isPending || !snap.data}>
            {check.isPending ? 'Quoting every holding…' : address ? 'Check this wallet' : 'Check my connected wallet'}
          </Button>
          {check.isError && <Text style={{ color: '#b3261e' }}>{check.error.message}</Text>}
          {check.data && check.data.length === 0 && <Text>No fungible tokens in this wallet on mainnet.</Text>}
        </Card.Content>
      </Card>
      {check.data?.map((row) => (
        <HoldingCard key={row.mint} row={row} />
      ))}
      <Card mode="outlined">
        <Card.Title
          title="What a $100k sale loses right now"
          subtitle={
            snap.data ? `Desk snapshot · ${new Date(snap.data.generatedAt * 1000).toUTCString()}` : 'Loading snapshot…'
          }
        />
        <Card.Content>
          {snap.isLoading && <ActivityIndicator />}
          {snap.isError && (
            <Text style={{ color: '#b3261e' }}>Could not load the desk snapshot: {snap.error.message}</Text>
          )}
          {snap.data && (
            <DataTable>
              <DataTable.Header>
                <DataTable.Title>Token</DataTable.Title>
                <DataTable.Title numeric>$100k</DataTable.Title>
                <DataTable.Title numeric>$1M</DataTable.Title>
              </DataTable.Header>
              {ranked.map((t) => (
                <DataTable.Row
                  key={t.mint}
                  onPress={() => router.push({ pathname: '/(tabs)/exit/[mint]', params: { mint: t.mint } })}
                  accessibilityLabel={`Open the ${t.symbol} exit report`}
                >
                  <DataTable.Cell>
                    {t.symbol}
                    {t.source === 'trending' ? ' ·  trending' : ''}
                  </DataTable.Cell>
                  <DataTable.Cell numeric textStyle={{ color: lossColor(t.lostPct['100000']) }}>
                    {t.noRoute?.includes(100000) ? 'No route' : pct(t.lostPct['100000'])}
                  </DataTable.Cell>
                  <DataTable.Cell numeric textStyle={{ color: lossColor(t.lostPct['1000000']) }}>
                    {t.noRoute?.includes(1000000) ? 'No route' : pct(t.lostPct['1000000'])}
                  </DataTable.Cell>
                </DataTable.Row>
              ))}
            </DataTable>
          )}
          <View style={{ marginTop: spacing.sm }}>
            <Attribution />
          </View>
        </Card.Content>
      </Card>
    </ScrollView>
  )
}

function HoldingCard({ row }: { row: ExitRow }) {
  const { spacing } = useAppTheme()
  const name = row.token?.symbol ?? ellipsify(row.mint, 4)
  return (
    <Card
      mode="elevated"
      onPress={
        row.token ? () => router.push({ pathname: '/(tabs)/exit/[mint]', params: { mint: row.mint } }) : undefined
      }
    >
      <Card.Title
        title={`${name} · ${row.amount.toLocaleString('en-US', { maximumFractionDigits: 4 })}`}
        subtitle={row.token ? 'Full exit report available · tap' : 'Not in the desk snapshot: Jupiter quote only'}
      />
      <Card.Content style={{ gap: spacing.xs }}>
        <Text variant="bodyLarge">
          Dump it all now: {row.quote.usdcOut == null ? row.quote.reason : usd(row.quote.usdcOut) + ' USDC'}
        </Text>
        {row.marketUsd != null && <Text>Market value at the CoinGecko reference: {usd(row.marketUsd)}</Text>}
        {row.lostPct != null && (
          <Chip compact style={{ alignSelf: 'flex-start' }} textStyle={{ color: lossColor(row.lostPct) }}>
            {row.lostPct >= 0
              ? `Lost to slippage: ${pct(row.lostPct)}`
              : `Route beats the reference by ${pct(-row.lostPct)}`}
          </Chip>
        )}
        {row.token && <Attribution />}
      </Card.Content>
    </Card>
  )
}
