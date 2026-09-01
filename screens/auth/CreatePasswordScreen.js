import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  KeyboardAvoidingView,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { PRIMARY, authBaseStyles } from "../../components/auth/AuthStyles";
import AuthBackground from "../../components/auth/AuthBackground";
import AuthHeader from "../../components/auth/AuthHeader";
import AuthInput from "../../components/auth/AuthInput";
import PrimaryButton from "../../components/auth/PrimaryButton";
import { DISPLAY, MONO, BODY } from "../../src/theme/typography";
import { profileApi } from "../../src/api/profile";
import { useAuth } from "../../src/hooks/useAuth";
import { useAlert } from "../../src/context/AlertContext";
import { extractApiError } from "../../src/utils/apiError";

// Web flow (PasswordFlowModal.jsx) — unified for both modes, mirrored here the same way:
//   mode="create" (needs:"none"): on mount -> POST /profile/password/create/start {} -> step "set"
//   mode="change" (needs:"current"): step "request" (current password) ->
//     POST /profile/password/change/start {current_password} -> step "set" ->
//     POST /profile/password/change/verify {code, new_password} -> forced re-auth
// Both finish the same way: web's own comment (PasswordFlowModal.jsx:69-77) confirms both
// "change" and "create" invalidate every session and force a fresh sign-in — same as this
// screen already did for create. No "resend code" link — web only shows that for mode="forgot".
// P15.21 Task 8: extended from create-only to also handle "change", reusing the exact same
// OTP+set-password step rather than building a second, parallel screen.
export default function CreatePasswordScreen({ navigation, route }) {
  const mode = route?.params?.mode === "change" ? "change" : "create";

  const [step, setStep] = useState(mode === "create" ? "loading" : "request");
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [pw1, setPw1] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [devOtp, setDevOtp] = useState("");

  const { logout } = useAuth();
  const { showAlert } = useAlert();

  useEffect(() => {
    if (mode !== "create") return;
    let active = true;
    (async () => {
      try {
        const { data } = await profileApi.createPasswordStart();
        if (!active) return;
        setSentTo(data.sent_to || "");
        setDevOtp(data.dev_otp || "");
        setStep("set");
      } catch (e) {
        if (!active) return;
        // Matches web: if the initial send fails, there's nothing to do on this screen — back out.
        showAlert({ type: "error", title: "Error", message: extractApiError(e) || "Could not send code." });
        navigation.goBack();
      }
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // mode="change" only — matches web's startReq() for mode==="change" (PasswordFlowModal.jsx:53-56).
  const startChange = async () => {
    if (!current) {
      setError("Enter your current password.");
      return;
    }
    setBusy(true);
    try {
      const { data } = await profileApi.changePasswordStart(current);
      setSentTo(data.sent_to || "");
      setDevOtp(data.dev_otp || "");
      setCode("");
      setError("");
      setStep("set");
    } catch (e) {
      setError(extractApiError(e) || "Could not send code.");
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (code.length !== 6) {
      setError("Enter the 6-digit code.");
      return;
    }
    if (pw1.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (pw1 !== pw2) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "change") {
        await profileApi.changePasswordVerify(code, pw1);
      } else {
        await profileApi.createPasswordVerify(code, pw1);
      }
      // Setting/changing a password invalidates every active session for this account, including
      // this one (backend bumps session_version) — sign back in with the new password rather than
      // let this device's next request fail later with a misleading error, matching web's forced
      // re-auth + "Please sign in again" copy exactly (PasswordFlowModal.jsx:69-77).
      await logout();
      showAlert({
        type: "success",
        title: mode === "change" ? "Password Changed" : "Password Created",
        message: "Password updated. Please sign in again.",
      });
    } catch (e) {
      setError(extractApiError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <AuthBackground />
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <AuthHeader rightText="Cancel" onRightPress={() => navigation.goBack()} />

            <View style={styles.card}>
              <View style={styles.chip}>
                <Text style={styles.chipText}>{mode === "change" ? "Change Password" : "Create Password"}</Text>
              </View>

              {mode === "create" ? (
                <Text style={styles.title}>Set a password to{"\n"}
                  <Text style={{ color: PRIMARY }}>also sign in with email.</Text>
                </Text>
              ) : (
                // Matches web's DialogDescription for non-create modes exactly
                // (PasswordFlowModal.jsx:94-96): "Secured with an email verification code."
                <Text style={styles.title}>Secured with an{"\n"}
                  <Text style={{ color: PRIMARY }}>email verification code.</Text>
                </Text>
              )}

              {step === "request" ? (
                <>
                  <Text style={authBaseStyles.label}>CURRENT PASSWORD</Text>
                  <AuthInput
                    value={current}
                    onChangeText={(v) => { setCurrent(v); setError(""); }}
                    placeholder="Current password"
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    leftIcon="lock-closed-outline"
                  />
                  <PrimaryButton onPress={startChange} loading={busy} disabled={busy} style={{ marginTop: 8 }}>
                    Send Verification Code
                  </PrimaryButton>
                </>
              ) : step === "loading" ? (
                <View style={styles.loadingWrap}>
                  <ActivityIndicator size="small" color={PRIMARY} />
                </View>
              ) : (
                <>
                  <Text style={styles.subtitle}>
                    Enter the 6-digit code sent to{" "}
                    <Text style={{ color: PRIMARY }}>{sentTo}</Text>, then set your new password.
                  </Text>

                  <Text style={authBaseStyles.label}>VERIFICATION CODE</Text>
                  <AuthInput
                    value={code}
                    onChangeText={(v) => { setCode(v.replace(/[^0-9]/g, "").slice(0, 6)); setError(""); }}
                    placeholder="6-digit code"
                    keyboardType="number-pad"
                    maxLength={6}
                    leftIcon="shield-checkmark-outline"
                  />

                  {!!devOtp && (
                    <Text style={styles.devOtpText}>
                      DEV CODE: {devOtp} — email provider not configured yet
                    </Text>
                  )}

                  <Text style={authBaseStyles.label}>NEW PASSWORD</Text>
                  <AuthInput
                    value={pw1}
                    onChangeText={(v) => { setPw1(v); setError(""); }}
                    placeholder="Min 6 characters"
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    leftIcon="lock-closed-outline"
                  />

                  <Text style={authBaseStyles.label}>CONFIRM NEW PASSWORD</Text>
                  <AuthInput
                    value={pw2}
                    onChangeText={(v) => { setPw2(v); setError(""); }}
                    placeholder="Re-enter new password"
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    leftIcon="lock-closed-outline"
                  />

                  <PrimaryButton onPress={finish} loading={busy} disabled={busy} style={{ marginTop: 8 }}>
                    Save Password
                  </PrimaryButton>
                </>
              )}

              {!!error && <Text style={styles.errorText}>{error}</Text>}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#000",
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingBottom: 40,
  },

  card: {
    backgroundColor: "rgba(10,10,10,0.8)",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    padding: 28,
    marginTop: 16,
  },

  chip: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.3)",
    backgroundColor: "rgba(57,255,20,0.08)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 20,
  },
  chipText: {
    color: PRIMARY,
    fontFamily: MONO.regular,
    fontSize: 11,
    letterSpacing: 2,
    textTransform: "uppercase",
  },

  title: {
    color: "#fff",
    fontFamily: DISPLAY.extraBold,
    fontSize: 26,
    letterSpacing: -0.6,
    lineHeight: 32,
  },
  subtitle: {
    color: "rgba(255,255,255,0.55)",
    fontFamily: BODY.regular,
    fontSize: 14,
    marginTop: 10,
    marginBottom: 20,
    lineHeight: 20,
  },

  loadingWrap: {
    paddingVertical: 32,
    alignItems: "center",
  },

  devOtpText: {
    color: "#FBBF24",
    fontFamily: MONO.regular,
    fontSize: 11,
    textAlign: "center",
    marginTop: -4,
    marginBottom: 12,
  },

  errorText: {
    color: "#f87171",
    fontFamily: BODY.regular,
    fontSize: 13,
    textAlign: "center",
    marginTop: 16,
  },
});
