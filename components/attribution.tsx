import { Linking } from 'react-native'
import { Text } from 'react-native-paper'
import { ATTRIBUTION, COINGECKO_URL } from '@/lib/config'

// CoinGecko attribution wherever CoinGecko-derived numbers are shown.
export function Attribution() {
  return (
    <Text
      variant="labelSmall"
      accessibilityRole="link"
      style={{ textDecorationLine: 'underline', opacity: 0.8 }}
      onPress={() => void Linking.openURL(COINGECKO_URL)}
    >
      {ATTRIBUTION}
    </Text>
  )
}
