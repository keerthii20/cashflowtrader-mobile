import React, { useState, useEffect } from "react";
import { TouchableOpacity, Text, ActivityIndicator, StyleSheet, Alert } from "react-native";
import Svg, { Path } from "react-native-svg";
import * as WebBrowser from "expo-web-browser";
import * as Google from "expo-auth-session/providers/google";
import { useAuth } from "../../src/context/AuthContext";
import { BODY } from "../../src/theme/typography";

// Required by expo-auth-session to complete the OAuth session on Android/web.
WebBrowser.maybeCompleteAuthSession();

// P15.28/P15.31 history — do not re-introduce a custom-scheme redirectUri override here.
//
// P15.28 diagnosed "browser lands on google.com instead of returning to the app" as: Android had
// no intent-filter for expo-auth-session's default redirect
// (`com.cashflowuniversity.cashflowtrader:/oauthredirect`, derived from the package name — see
// expo-auth-session/build/providers/Google.js), so the OS had nowhere to route the callback. The
// fix applied then overrode `redirectUri` to reuse the app's own "cashflowtrader" scheme instead.
//
// P15.31 traced the resulting "Error 400: redirect_uri_mismatch" back to that same override: the
// OAuth client actually assigned to EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID is the same client ID
// that also successfully powers the WEB login flow (proven by cross-referencing `.env` across
// phases) — i.e. it is a Web-application-type client. Google's Cloud Console only accepts
// `http(s)://` redirect URIs for Web-type clients, so NEITHER a custom "cashflowtrader://..."
// scheme NOR the package-name scheme could ever be a valid *registered* redirect for it — the
// P15.28 override just swapped which invalid scheme was being sent.
//
// The package-name-based redirect (`<applicationId>:/oauthredirect`) is Google's own documented
// pattern for "Android"-type OAuth clients (redirect scheme == package name); it's exactly why
// expo-auth-session defaults to it. So: leave `redirectUri` unset here (falls back to that
// correct default — verified via the `request.redirectUri` log below), and instead register the
// package name as an intent-filter scheme (see app.config.js's `scheme` array) so Android can
// actually route the callback back into the app. The remaining, non-code requirement is that
// EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID must point at a genuine Android-type client (package
// `com.cashflowuniversity.cashflowtrader` + its signing SHA-1) — see the P15.31 report.

function GoogleIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 48 48" fill="none">
      <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.4 29.3 35.5 24 35.5c-6.4 0-11.5-5.2-11.5-11.5S17.6 12.5 24 12.5c2.9 0 5.6 1.1 7.6 2.9l5.7-5.7C33.8 6.4 29.2 4.5 24 4.5 13.2 4.5 4.5 13.2 4.5 24S13.2 43.5 24 43.5 43.5 34.8 43.5 24c0-1.2-.1-2.3-.3-3.5z" />
      <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.6 16 19 12.5 24 12.5c2.9 0 5.6 1.1 7.6 2.9l5.7-5.7C33.8 6.4 29.2 4.5 24 4.5 16.3 4.5 9.6 8.8 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 43.5c5.1 0 9.7-1.9 13.2-5l-6.1-5c-2 1.4-4.5 2.2-7.1 2.2-5.3 0-9.7-3.1-11.3-7.5l-6.5 5C9.6 39.2 16.3 43.5 24 43.5z" />
      <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.3 4-4.1 5.2l6.1 5C40.4 35.6 43.5 30.2 43.5 24c0-1.2-.1-2.3-.3-3.5z" />
    </Svg>
  );
}

export default function GoogleButton({ style }) {
  const { googleLogin } = useAuth();
  const [loading, setLoading] = useState(false);

  // useIdTokenAuthRequest fetches a Google ID token — via the OAuth implicit flow on web
  // (Platform.OS === "web" inside expo-auth-session's own Google provider), but via an
  // authorization-code + PKCE flow on native (Android/iOS), auto-exchanged for tokens
  // internally by the same hook. Either way, the id_token it returns is structurally identical
  // to the `credential` Google Identity Services delivers on the web — so the same backend
  // endpoint POST /auth/google { credential } works without any changes.
  // P15.31: no `redirectUri` override — see the block comment above. `androidClientId` is what
  // Android actually sends to Google as its OAuth client (expo-auth-session's
  // Platform.select({android: 'androidClientId', ...}) — confirmed in Google.js).
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
      clientId: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID,
      androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
  });

  // Handle the OAuth result. `response` is set by expo-auth-session after the
  // browser session completes. We watch it in an effect because promptAsync()
  // is asynchronous and the hook updates `response` out-of-band.
  // P15.28: every response.type is now explicitly handled and logged — the previous version
  // silently returned on anything but "success" (dismiss/cancel/error), which meant a redirect
  // failure produced zero diagnostic signal and no user feedback.
  useEffect(() => {
    if (!response) return;

    console.log("[Google OAuth] full response object =", JSON.stringify(response, null, 2));
    console.log("[OAuth] response.type:", response.type);
    console.log("[OAuth] response.params:", response.params);
    console.log("[OAuth] response.error:", response.error);

    if (response.type === "dismiss" || response.type === "cancel") {
      // User closed the browser / backed out — not an error, no alert needed.
      setLoading(false);
      return;
    }

    if (response.type === "error") {
      console.error("[OAuth] Google auth session returned an error:", response.error);
      setLoading(false);
      Alert.alert(
        "Sign-in failed",
        response.error?.message || "Google sign-in failed. Please try again.",
      );
      return;
    }

    if (response.type !== "success") {
      // "locked" (a second prompt while one is already in flight) or any future response type
      // expo-auth-session might add — still surfaced instead of silently dropped.
      console.warn("[OAuth] Unhandled response.type:", response.type);
      setLoading(false);
      return;
    }

    const idToken = response.params?.id_token;
    if (!idToken) {
      console.error("[OAuth] id_token missing in response params:", response.params);
      setLoading(false);
      Alert.alert("Sign-in failed", "Google did not return a valid credential. Please try again.");
      return;
    }

    let active = true;
    setLoading(true);

    googleLogin(idToken)
      .catch((e) => {
        if (!active) return;
        console.error("[OAuth] POST /auth/google failed:", e?.message ?? String(e));
        Alert.alert(
          "Sign-in failed",
          e?.response?.data?.detail || "Google sign-in failed. Please try again.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [response, googleLogin]);

  const handlePress = () => {
    // P15.31 Task 9 — log the exact runtime values sent to Google, read directly off the loaded
    // `request` object (not a separately-computed guess) so this reflects reality even if
    // expo-auth-session's own defaulting logic changes.
    console.log("[Google OAuth] redirectUri =", request?.redirectUri);
    console.log("[Google OAuth] clientId (config) =", process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID);
    console.log("[Google OAuth] androidClientId (config) =", process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID);
    console.log("[Google OAuth] request.clientId (actually used) =", request?.clientId);
    setLoading(true);
    promptAsync().catch((e) => {
      console.error("[OAuth] promptAsync() threw:", e?.message ?? String(e));
      setLoading(false);
      Alert.alert("Sign-in failed", "Could not start Google sign-in. Please try again.");
    });
  };

  return (
    <TouchableOpacity
      style={[styles.button, style]}
      onPress={handlePress}
      disabled={loading || !request}
      activeOpacity={0.8}
    >
      {loading ? (
        <ActivityIndicator size="small" color="rgba(255,255,255,0.8)" />
      ) : (
        <>
          <GoogleIcon />
          <Text style={styles.text}>Continue with Google</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    width: "100%",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    borderRadius: 8,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  text: {
    color: "#fff",
    fontFamily: BODY.regular,
    fontSize: 14,
  },
});
