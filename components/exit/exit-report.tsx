import React from 'react'
import { Linking, ScrollView, View } from 'react-native'
import { ActivityIndicator, Button, Card, DataTable, Text } from 'react-native-paper'
import { useQuery } from '@tanstack/react-query'
import { Attribution } from '@/components/attribution'
import { useAppTheme } from '@/components/app-theme'
import { DESK_URL } from '@/lib/config'
import { pct, report, usd } from '@/lib/exit'

const short = (n: number) => (n >= 1e6 ? `$${n / 1e6}M` : n >= 1e3 ? `$${n / 1e3}k` : `$${n}`)

export function ExitReport({ mint }: { mint: string }) {
  const { spacing } = useAppTheme()
  const q = useQuery({ queryKey: ['report', mint], queryFn: () => report(mint) })
  if (q.isLoading) return <ActivityIndicator style={{ marginTop: 48 }} />
  if (q.isError || !q.data)
    return <Text style={{ padding: spacing.md, color: '#b3261e' }}>Could not load the report: {q.error?.message}</Text>
  const r = q.data
  const best = r.reserve.best
  const nominal = r.reserve.tokenAmount && r.referenceUsd ? r.reserve.tokenAmount * r.referenceUsd : null
  const admitted = r.howWePricedThis.pools.filter((p) => !p.reasons.length).length
  return (
    <ScrollView contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}>
      <Card mode="outlined">
        <Card.Title
          title={`Selling ${nominal ? short(nominal) : 'the lot'} right now`}
          subtitle={`Priced ${new Date(r.asOf * 1000).toUTCString()}`}
        />
        <Card.Content style={{ gap: spacing.xs }}>
          <Text variant="displaySmall">{usd(best?.usd)}</Text>
          <Text>
            {best?.source === 'jupiter' ? 'Best route via Jupiter' : 'Vetted pools'}
            {nominal && best?.usd != null ? ` · ${pct(100 * (1 - best.usd / nominal))} below market value` : ''}
          </Text>
          <Text>
            Reference {usd(r.referenceUsd)} per token ·{' '}
            {r.referenceMethod === 'pool price' ? 'latest pool price (quiet token)' : '30-minute average price'}
          </Text>
          <Text>Auction reserve (beat the best route): {usd(r.reserve.suggestedUsd)}</Text>
        </Card.Content>
      </Card>
      {r.plan && (
        <Card mode="outlined">
          <Card.Title
            title="Dump, spread it out, or auction?"
            subtitle={`Selling ${short(r.plan.lotUsd)} of this token`}
          />
          <Card.Content>
            <DataTable>
              <DataTable.Header>
                <DataTable.Title>Plan</DataTable.Title>
                <DataTable.Title numeric>Proceeds</DataTable.Title>
                <DataTable.Title numeric>Risk ±1σ</DataTable.Title>
              </DataTable.Header>
              {r.plan.rows.map((row) => (
                <DataTable.Row key={row.chunks}>
                  <DataTable.Cell>
                    {row.chunks === 1 ? 'Dump now' : `${row.chunks} sales / ${row.hours}h`}
                  </DataTable.Cell>
                  <DataTable.Cell numeric>{usd(row.proceedsUsd, 0)}</DataTable.Cell>
                  <DataTable.Cell numeric>
                    {row.priceRiskPct == null ? 'Missing' : '±' + row.priceRiskPct.toFixed(1) + '%'}
                  </DataTable.Cell>
                </DataTable.Row>
              ))}
              <DataTable.Row>
                <DataTable.Cell>Sealed-bid auction</DataTable.Cell>
                <DataTable.Cell numeric>≥ {usd(r.reserve.suggestedUsd, 0)}</DataTable.Cell>
                <DataTable.Cell numeric>Fixed bids</DataTable.Cell>
              </DataTable.Row>
            </DataTable>
            <Text variant="bodySmall" style={{ marginTop: spacing.sm }}>
              Each chunk is quoted at today&apos;s best route for its size and assumes pools refill between sales
              {r.plan.hourlyVolumeUsd
                ? ` (an hour's onchain DEX volume is about ${usd(r.plan.hourlyVolumeUsd, 0)})`
                : ''}
              . Spreading the sale leaves unsold tokens exposed to price moves, from CoinGecko hourly candles. The
              auction sells the whole block at once, never below the dump price.
            </Text>
          </Card.Content>
        </Card>
      )}
      <Card mode="outlined">
        <Card.Title
          title="Depth curve"
          subtitle={`${r.coverage} · ${admitted} of ${r.howWePricedThis.poolsFound} pools admitted`}
        />
        <Card.Content>
          <DataTable>
            <DataTable.Header>
              <DataTable.Title>Sell</DataTable.Title>
              <DataTable.Title numeric>Best route</DataTable.Title>
              <DataTable.Title numeric>Lost</DataTable.Title>
              <DataTable.Title numeric>Vetted</DataTable.Title>
            </DataTable.Header>
            {r.curve.map((row) => (
              <DataTable.Row key={row.sizeUsd}>
                <DataTable.Cell>{short(row.sizeUsd)}</DataTable.Cell>
                <DataTable.Cell numeric>
                  {row.best?.usd == null ? (row.jupiter?.reason ?? 'Missing') : usd(row.best.usd, 0)}
                </DataTable.Cell>
                <DataTable.Cell numeric>
                  {row.best?.usd == null ? '–' : pct(100 * (1 - row.best.usd / row.sizeUsd))}
                </DataTable.Cell>
                <DataTable.Cell numeric>
                  {row.best?.vettedSharePct == null ? '–' : row.best.vettedSharePct.toFixed(0) + '%'}
                </DataTable.Cell>
              </DataTable.Row>
            ))}
          </DataTable>
          <Text variant="bodySmall" style={{ marginTop: spacing.sm }}>
            Best route is the better of Jupiter and the desk&apos;s vetted-pool model for the same token amount. Vetted
            is the share of it explained by pools that passed the desk&apos;s risk checks. Health{' '}
            {r.health ?? 'missing'} · flags {r.flags.length ? r.flags.join(', ') : 'none reported'}.
          </Text>
          <Text variant="labelSmall" selectable style={{ marginTop: spacing.sm }}>
            Inputs SHA-256 {r.howWePricedThis.inputsHash}
          </Text>
          <View style={{ marginTop: spacing.sm }}>
            <Attribution />
          </View>
        </Card.Content>
      </Card>
      <Button mode="outlined" onPress={() => void Linking.openURL(`${DESK_URL}/?mint=${mint}`)}>
        Open the full audit trail on the desk
      </Button>
    </ScrollView>
  )
}
