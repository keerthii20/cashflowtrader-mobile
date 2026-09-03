import React from "react";
import { View, Text, TouchableOpacity, Image, StyleSheet } from "react-native";
import { PRIMARY } from "./AuthStyles";
import { DISPLAY } from "../../src/theme/typography";

/**
 * Logo row shared by every auth screen (SignUp, Forgot Password, Create/Change Password).
 * rightText / onRightPress differ per screen (Create account vs Sign In).
 * Pass style to adjust marginTop or width for the screen-specific header.
 * Pass rightTextStyle to adjust fontWeight on the right link.
 *
 * P15.23 Task 1: previously referenced authBaseStyles.logoBox/.logoLetter/.brandText, none of
 * which were ever defined in AuthStyles.js — the whole branding row rendered unstyled. Rebuilt
 * using the exact same working pattern already proven in SignInScreen.js:63-75 (the same
 * adaptive-icon1.png shield/trident image, the same neon glow shadow, the same "Cashflow Trader"
 * typography) instead of inventing a new logo treatment.
 */
export default function AuthHeader({
  rightText,
  onRightPress,
  style,
  rightTextStyle,
}) {
  return (
    <View style={[styles.header, style]}>
      <View style={styles.logoContainer}>
        <View style={styles.logoGlow}>
          <Image
            source={require("../../assets/adaptive-icon1.png")}
            style={styles.logoImg}
            resizeMode="contain"
          />
        </View>

        <Text style={styles.brandText}>
          Cashflow{" "}
          <Text style={{ color: PRIMARY }}>Trader</Text>
        </Text>
      </View>

      <TouchableOpacity onPress={onRightPress}>
        <Text style={[styles.rightLink, rightTextStyle]}>
          {rightText}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },

  logoContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },

  // Matches SignInScreen.js's logoGlow/logoImg exactly (drop-shadow-[0_0_18px_rgba(57,255,20,0.45)]
  // on web's Login.jsx), just sized down for this row's smaller nav-bar-style presentation.
  logoGlow: {
    shadowColor: "#39FF14",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 6,
  },
  logoImg: {
    width: 32,
    height: 32,
    borderRadius: 8,
  },
  brandText: {
    color: "#fff",
    fontFamily: DISPLAY.extraBold,
    fontSize: 18,
    letterSpacing: -0.3,
  },

  rightLink: {
    color: "#fff",
    fontSize: 13,
  },
});
