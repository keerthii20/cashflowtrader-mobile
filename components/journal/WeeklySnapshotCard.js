/**
 * WeeklySnapshotCard — RN port of web JournalList.jsx's "Weekly AI Snapshot" Collapsible
 * (lines 38-48). Receives the same `stats` object the parent screen fetches from
 * GET /journal/analytics/dashboard (JournalService.java:581-590 — stats.weekly.{trades,
 * net_pnl, win_rate, most_common_setup, most_common_emotion, most_common_mistake,
 * biggest_improvement_area, report}), same as web's JournalList does for both this card and
 * PatternDetectionCard.
 */
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import Collapsible from "../common/Collapsible";
import { formatMoney, moneyColor } from "../../src/utils/format";
import { DISPLAY, MONO, BODY } from "../../src/theme/typography";

const PRIMARY = "#39FF14";

function Mini({ label, value, color = "#fff" }) {
  return (
    <View style={m.cell}>
      <Text style={m.label}>{label}</Text>
      <Text style={[m.value, { color }]}>{value}</Text>
    </View>
  );
}
const m = StyleSheet.create({
  cell: { flex: 1, borderRadius: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.15)", backgroundColor: "rgba(255,255,255,0.03)", padding: 10 },
  label: { color: "#fff", fontFamily: MONO.regular, fontSize: 9, letterSpacing: 1.5, textTransform: "uppercase", fontWeight: "700" },
  value: { fontFamily: DISPLAY.bold, fontSize: 16, marginTop: 4 },
});

export default function WeeklySnapshotCard({ stats }) {
  const weekly = stats?.weekly;
  // Matches web's preview prop exactly: stats.weekly?.report || "Log more trades to unlock".
  const preview = weekly?.report || "Log more trades to unlock";

  return (
    <Collapsible icon="sparkles-outline" title="Weekly AI Snapshot" accent={PRIMARY} preview={preview}>
      {/* Matches web's body text exactly — note: a DIFFERENT fallback string than the preview
          above ("...unlock your weekly snapshot." vs preview's "...unlock"), same as web. */}
      <Text style={s.report}>
        {weekly?.report || "Log more trades to unlock your weekly snapshot."}
      </Text>

      {!!weekly?.trades && weekly.trades > 0 && (
        <View style={s.grid}>
          <Mini label="Trades" value={weekly.trades} />
          <Mini label="Win Rate" value={`${weekly.win_rate}%`} color={weekly.win_rate >= 50 ? PRIMARY : "#fff"} />
          <Mini
            label="Net P&L"
            value={formatMoney(weekly.net_pnl, "INR", { showSign: true })}
            color={moneyColor(weekly.net_pnl)}
          />
        </View>
      )}

      <Text style={s.hint}>For 7d / 30d / 60d / 90d reports → open AI Trading Coach below</Text>
    </Collapsible>
  );
}

const s = StyleSheet.create({
  report: { color: "#fff", fontFamily: BODY.regular, fontSize: 15, lineHeight: 22 },
  grid: { flexDirection: "row", gap: 10 },
  hint: { color: "rgba(255,255,255,0.60)", fontFamily: MONO.regular, fontSize: 9, letterSpacing: 2, textTransform: "uppercase" },
});
