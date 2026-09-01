/**
 * Collapsible — RN port of web src/pages/dashboard/JournalList.jsx's local Collapsible()
 * function (lines 83-100). Web uses this ONE component for all three "Analyse" page sections
 * (Weekly AI Snapshot, Pattern Detection, AI Trading Coach) — only icon/title/accent/preview
 * differ between them. Ported as a shared component here for the same reason, rather than
 * three independently-styled cards.
 */
import React, { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { DISPLAY, MONO, BODY } from "../../src/theme/typography";

export default function Collapsible({ icon, title, preview, defaultOpen = false, accent = "#39FF14", children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={s.card}>
      <TouchableOpacity style={s.header} onPress={() => setOpen((o) => !o)} activeOpacity={0.8}>
        <View style={s.headerLeft}>
          <View style={[s.iconBox, { borderColor: accent + "40", backgroundColor: accent + "1F" }]}>
            <Ionicons name={icon} size={16} color={accent} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.title}>{title}</Text>
            {!open && !!preview && (
              <Text style={s.preview} numberOfLines={1}>{preview}</Text>
            )}
          </View>
        </View>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color="rgba(255,255,255,0.5)" />
      </TouchableOpacity>
      {open && <View style={s.body}>{children}</View>}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(10,10,10,0.8)",
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: 18,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 0 },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: "#fff", fontFamily: MONO.regular, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", fontWeight: "700" },
  preview: { color: "rgba(255,255,255,0.55)", fontFamily: BODY.regular, fontSize: 13, marginTop: 3 },
  body: { paddingHorizontal: 18, paddingBottom: 18, gap: 14 },
});
