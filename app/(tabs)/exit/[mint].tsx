import React from 'react'
import { useLocalSearchParams } from 'expo-router'
import { ExitReport } from '@/components/exit/exit-report'

export default function ExitReportScreen() {
  const { mint } = useLocalSearchParams<{ mint: string }>()
  return <ExitReport mint={mint} />
}
