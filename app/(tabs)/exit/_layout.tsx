import { WalletUiDropdown } from '@/components/solana/wallet-ui-dropdown'
import { Stack } from 'expo-router'
import React from 'react'

export default function ExitLayout() {
  return (
    <Stack screenOptions={{ headerTitle: 'Exit check', headerRight: () => <WalletUiDropdown /> }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="[mint]" options={{ headerTitle: 'Exit report', headerRight: () => null }} />
    </Stack>
  )
}
