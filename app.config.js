// Dynamic Expo config — takes precedence over app.json when both exist.
// Read environment variables via process.env.EXPO_PUBLIC_* at build time.
export default {
  expo: {
    name: "cashflowtrader",
    slug: "cashflowtrader",
    version: "1.0.0",
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "dark",
    newArchEnabled: false,

    // Deep link URL scheme(s) — required for OAuth callback.
    // P15.31: added "com.cashflowuniversity.cashflowtrader" (the Android package name) alongside
    // the app's own "cashflowtrader" scheme. expo-auth-session's Google provider's DEFAULT native
    // redirect URI on Android is `${applicationId}:/oauthredirect` — i.e. exactly
    // "com.cashflowuniversity.cashflowtrader:/oauthredirect" — this is Google's own documented
    // pattern for "Android"-type OAuth clients (redirect scheme = package name), which is why
    // expo-auth-session defaults to it rather than an arbitrary app scheme. That default redirect
    // was landing nowhere because Android had no intent-filter for this scheme at all (only
    // "cashflowtrader" was registered). Expo's own Scheme config-plugin (@expo/config-plugins/
    // android/Scheme.js) accepts `scheme` as an array and registers a separate, unrestricted
    // intent-filter <data> entry per value — so this array form registers BOTH schemes without
    // touching the existing "cashflowtrader://auth/callback" deep link (src/constants/linking.js)
    // used by an unrelated feature.
    scheme: ["cashflowtrader", "com.cashflowuniversity.cashflowtrader"],

    splash: {
      image: "./assets/splash-icon.png",
      resizeMode: "contain",
      backgroundColor: "#050505",
    },

    ios: {
      supportsTablet: true,
      bundleIdentifier: "com.cashflowuniversity.cashflowtrader",
    },

    android: {
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: "#ffffff",
      },
      edgeToEdgeEnabled: true,
      package: "com.cashflowuniversity.cashflowtrader",
      intentFilters: [
        {
          action: "VIEW",
          autoVerify: true,
          data: [
            {
              scheme: "cashflowtrader",
              host: "auth",
              pathPrefix: "/callback",
            },
          ],
          category: ["BROWSABLE", "DEFAULT"],
        },
      ],
    },

    web: {
      favicon: "./assets/favicon.png",
    },

    plugins: [
      "expo-font",
      "expo-web-browser",
      "@react-native-community/datetimepicker",
      "expo-asset",
      // P15.23 Task 4B — lets the Challenge lesson video player force landscape while fullscreen
      // (and restore portrait after) despite the app-wide orientation:"portrait" lock above; the
      // config plugin only needs to run so EAS Build's prebuild wires up the native module
      // correctly — no initialOrientation override is needed here.
      "expo-screen-orientation",
      [
        "expo-audio",
        {
          microphonePermission: "Allow Cashflow Trader to access your microphone to record voice notes for your trades.",
        },
      ],
      // Android 9+ (API 28+) blocks plaintext HTTP by default (usesCleartextTraffic defaults to
      // false). EXPO_PUBLIC_API_URL points at a plain-http LAN backend during local/device dev
      // (see .env) — without this, every API call from a physical device or emulator would fail
      // at the OS network layer before ever reaching the app's own code. HTTPS traffic (production
      // API, TradingView/legal WebViews) is unaffected either way — this only stops the platform
      // from blocking cleartext, it doesn't disable TLS anywhere.
      [
        "expo-build-properties",
        {
          android: {
            usesCleartextTraffic: true,
          },
        },
      ],
    ],

    extra: {
      // Expose API URL for expo-constants access (fallback for bare workflow)
      apiUrl: process.env.EXPO_PUBLIC_API_URL,
      eas: {
        projectId: "059d4356-dc60-408a-8bad-102d81581325",
      },
    },
  },
};
