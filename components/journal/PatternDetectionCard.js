/**
 * PatternDetectionCard — RN port of web JournalList.jsx's "Pattern Detection" Collapsible
 * (lines 50-71). `stats.patterns` items are `{type, message}` (JournalService.java:1014-1054),
 * `stats.recommendations` is a plain string[] (JournalService.java:543-593).
 */
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import Collapsible from "../common/Collapsible";
import { BODY, MONO } from "../../src/theme/typography";

const BLUE = "#60A5FA";
const PRIMARY = "#39FF14";

export default function PatternDetectionCard({ stats }) {
  const patterns = stats?.patterns || [];
  const recommendations = stats?.recommendations || [];
  // Matches web's preview prop exactly (JournalList.jsx:50).
  const preview = patterns.length
    ? `${patterns.length} pattern${patterns.length > 1 ? "s" : ""} detected`
    : "Patterns emerge after 3+ trades";

  return (
    <Collapsible icon="bulb-outline" title="Pattern Detection" accent={BLUE} preview={preview}>
      {patterns.length === 0 ? (
        // Note: deliberately different wording from the preview above ("...3+ trades with shared
        // tags." vs preview's "...3+ trades") — matches web's own inconsistency exactly.
        <Text style={s.emptyText}>Patterns emerge after 3+ trades with shared tags.</Text>
      ) : (
        <View style={{ gap: 8 }}>
          {patterns.map((p, i) => (
            <View key={i} style={s.row}>
              {/* Bullet stays neon-green even inside the blue-accented section — matches web
                  exactly (JournalList.jsx:57: bg-neon, not the section's #60A5FA accent). */}
              <View style={s.dot} />
              <Text style={s.itemText}>{p.message}</Text>
            </View>
          ))}
        </View>
      )}

      {recommendations.length > 0 && (
        <View>
          <Text style={s.recHeading}>Recommendations</Text>
          <View style={{ gap: 4 }}>
            {recommendations.map((r, i) => (
              <Text key={i} style={s.itemText}>{"· " + r}</Text>
            ))}
          </View>
        </View>
      )}
    </Collapsible>
  );
}

const s = StyleSheet.create({
  emptyText: { color: "#fff", fontFamily: BODY.regular, fontSize: 13 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: PRIMARY, marginTop: 6, flexShrink: 0 },
  itemText: { flex: 1, color: "#fff", fontFamily: BODY.regular, fontSize: 13, lineHeight: 19 },
  recHeading: { color: "#fff", fontFamily: MONO.regular, fontSize: 9, letterSpacing: 2, textTransform: "uppercase", fontWeight: "700", marginBottom: 6 },
});
