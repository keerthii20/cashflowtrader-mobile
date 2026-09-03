import React from "react";
import { TouchableOpacity, Text, ActivityIndicator, StyleSheet } from "react-native";
import { PRIMARY } from "./AuthStyles";
import { DISPLAY } from "../../src/theme/typography";

export default function PrimaryButton({
  children,
  onPress,
  style,
  labelStyle,
  loading = false,
  disabled = false,
}) {
  return (
    <TouchableOpacity
      style={[s.btn, (loading || disabled) && s.btnDisabled, style]}
      onPress={onPress}
      disabled={loading || disabled}
      activeOpacity={0.85}
    >
      {loading ? (
        <ActivityIndicator size="small" color="#000" />
      ) : (
        // P15.37 Issue #4 — includeFontPadding={false} + textAlignVertical="center" is the
        // standard Android fix for a custom font's own internal line-height metrics (here
        // CabinetGrotesk-Bold, a display typeface) getting clipped inside a tightly-padded
        // container: Android's Text widget normally reserves extra vertical padding above/below
        // based on the font's ascent/descent, which can push glyphs outside a fixed-height button
        // when no explicit lineHeight is set. Both props are Android-only and harmlessly ignored
        // on iOS.
        <Text
          style={[s.label, labelStyle]}
          includeFontPadding={false}
          textAlignVertical="center"
        >
          {children}
        </Text>
      )}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  btn: {
    backgroundColor: PRIMARY,
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    marginTop: 8,
  },
  btnDisabled: { opacity: 0.6 },
  label: {
    color: "#000",
    fontFamily: DISPLAY.bold,
    fontSize: 15,
    // P15.37 Issue #4 — explicit lineHeight (was unset, so Android computed it purely from the
    // custom font's own metrics, which for a display typeface can exceed the visible line box and
    // clip the tops/bottoms of glyphs inside this button's fixed paddingVertical:14).
    lineHeight: 20,
  },
});
