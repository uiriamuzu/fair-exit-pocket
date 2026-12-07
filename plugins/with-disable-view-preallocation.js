// Works around a React Native 0.88 Android race that crashes the app with
// "IllegalStateException: Unable to find parentView for tag NN" in
// SurfaceMountingManager.removeViewAt (react/react-native#60018, fixed upstream in
// #60019 but not released for 0.88). We hit it after sign-in and on tab switches.
//
// The upstream workaround is the `disableViewPreallocationAndroid` feature flag.
// React Native applies its stable flag defaults inside loadReactNative(), so this
// replaces them right after with the same defaults plus that one flag.
const { withMainApplication } = require('expo/config-plugins')

const IMPORTS = [
  'import com.facebook.react.internal.featureflags.ReactNativeFeatureFlags',
  'import com.facebook.react.internal.featureflags.ReactNativeNewArchitectureFeatureFlagsDefaults',
]
const MARKER = 'disableViewPreallocationAndroid'
const OVERRIDE = `
    // Workaround for react/react-native#60018 (see plugins/with-disable-view-preallocation.js).
    ReactNativeFeatureFlags.dangerouslyForceOverride(object : ReactNativeNewArchitectureFeatureFlagsDefaults() {
      override fun ${MARKER}(): Boolean = true
    })`

module.exports = function withDisableViewPreallocation(config) {
  return withMainApplication(config, (mod) => {
    let src = mod.modResults.contents
    if (mod.modResults.language !== 'kt') throw new Error('with-disable-view-preallocation expects a Kotlin MainApplication')
    if (src.includes(MARKER)) return mod
    const anchor = 'loadReactNative(this)'
    if (!src.includes(anchor)) throw new Error(`with-disable-view-preallocation: "${anchor}" not found in MainApplication.kt`)
    src = src.replace(anchor, anchor + OVERRIDE)
    src = src.replace(/^(import com\.facebook\.react\.ReactHost\s*$)/m, `$1\n${IMPORTS.join('\n')}`)
    if (!IMPORTS.every((i) => src.includes(i))) throw new Error('with-disable-view-preallocation: could not add imports')
    mod.modResults.contents = src
    return mod
  })
}
