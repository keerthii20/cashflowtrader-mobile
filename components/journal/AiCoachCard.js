/**
 * AiCoachCard — RN port of web src/pages/dashboard/AiCoach.jsx (embedded=true mode) wrapped in a
 * Collapsible matching web's JournalList.jsx (`<Collapsible icon={Bot} title="AI Trading Coach"
 * accent="#39FF14" ...><AiCoach embedded /></Collapsible>`).
 *
 * P15.12: this is a real, reachable, server-gated feature web has and mobile was missing entirely
 * — confirmed backend-enforced via CurrentUser.requireChallengeUnlocked() on all 3 endpoints
 * (AiController.java generateReport/getReport/downloadReport), the same gate mobile already
 * respects everywhere else (challenge_unlocked). Response fields (exists/generated_at/
 * report_markdown/tilt_warning/stats.totals.{trades,win_rate_pct,net_pnl,risk_reward_ratio})
 * verified against CoachReportService.java.
 *
 * P15.14: web's two sibling Collapsibles on that same page — Weekly AI Snapshot and Pattern
 * Detection — are now implemented too (WeeklySnapshotCard.js, PatternDetectionCard.js), and this
 * file was refactored to use the same shared Collapsible component they use, instead of its own
 * inline accordion header — matching web's actual structure of one Collapsible component reused
 * 3 times, not three independently-built cards.
 */
import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { journalApi } from "../../src/api/journal";
import { tokenService } from "../../src/services/tokenService";
import { formatMoney } from "../../src/utils/format";
import { useAlert } from "../../src/context/AlertContext";
import { DISPLAY, MONO, BODY } from "../../src/theme/typography";
import Collapsible from "../common/Collapsible";

const PRIMARY = "#39FF14";
const AMBER = "#FBBF24";
const RED = "#f87171";
const API_URL = process.env.EXPO_PUBLIC_API_URL;

const PERIODS = [
  { days: 7, label: "7D" },
  { days: 30, label: "30D" },
  { days: 60, label: "60D" },
  { days: 90, label: "90D" },
];

// ── Tiny markdown renderer — same block grammar as web's MarkdownBlock (##, **bold**, -/*, 1.) ──
function parseMarkdownBlocks(text) {
  const lines = (text || "").split(/\r?\n/);
  const out = [];
  let bullets = [];
  let ordered = [];
  const flushBullets = () => { if (bullets.length) { out.push({ type: "ul", items: bullets }); bullets = []; } };
  const flushOrdered = () => { if (ordered.length) { out.push({ type: "ol", items: ordered }); ordered = []; } };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushBullets(); flushOrdered(); continue; }
    if (line.startsWith("## ")) { flushBullets(); flushOrdered(); out.push({ type: "h2", text: line.slice(3).trim() }); }
    else if (line.startsWith("# ")) { flushBullets(); flushOrdered(); out.push({ type: "h2", text: line.slice(2).trim() }); }
    else if (line.startsWith("- ") || line.startsWith("* ")) { flushOrdered(); bullets.push(line.slice(2)); }
    else if (/^\d+\.\s/.test(line)) { flushBullets(); ordered.push(line.replace(/^\d+\.\s/, "")); }
    else { flushBullets(); flushOrdered(); out.push({ type: "p", text: line }); }
  }
  flushBullets();
  flushOrdered();
  return out;
}

// Renders "**bold**" segments within a line as alternating plain/bold <Text> spans.
function InlineText({ text, style }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <Text style={style}>
      {parts.map((part, i) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <Text key={i} style={md.bold}>{part.slice(2, -2)}</Text>
        ) : (
          <Text key={i}>{part}</Text>
        )
      )}
    </Text>
  );
}

function MarkdownBlock({ text }) {
  const blocks = useMemo(() => parseMarkdownBlocks(text), [text]);
  return (
    <View style={{ gap: 12 }}>
      {blocks.map((b, i) => {
        if (b.type === "h2") return <Text key={i} style={md.h2}>{b.text}</Text>;
        if (b.type === "ul") {
          return (
            <View key={i} style={{ gap: 8 }}>
              {b.items.map((it, j) => (
                <View key={j} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                  <View style={md.bulletDot} />
                  <InlineText text={it} style={md.itemText} />
                </View>
              ))}
            </View>
          );
        }
        if (b.type === "ol") {
          return (
            <View key={i} style={{ gap: 8 }}>
              {b.items.map((it, j) => (
                <View key={j} style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                  <Text style={md.olIndex}>{String(j + 1).padStart(2, "0")}</Text>
                  <InlineText text={it} style={md.itemText} />
                </View>
              ))}
            </View>
          );
        }
        return <InlineText key={i} text={b.text} style={md.paragraph} />;
      })}
    </View>
  );
}

const md = StyleSheet.create({
  h2: { color: PRIMARY, fontFamily: DISPLAY.extraBold, fontSize: 15, textTransform: "uppercase", letterSpacing: -0.2 },
  bulletDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: PRIMARY, marginTop: 7 },
  olIndex: { color: PRIMARY, fontFamily: MONO.regular, fontSize: 11, width: 18, marginTop: 1 },
  itemText: { flex: 1, color: "rgba(255,255,255,0.85)", fontFamily: BODY.regular, fontSize: 13, lineHeight: 19 },
  paragraph: { color: "rgba(255,255,255,0.80)", fontFamily: BODY.regular, fontSize: 13, lineHeight: 19 },
  bold: { color: "#fff", fontFamily: BODY.medium, fontWeight: "700" },
});

function StatPill({ label, value, accent, bad }) {
  return (
    <View style={[sp.pill, bad ? sp.pillBad : accent ? sp.pillAccent : sp.pillPlain]}>
      <Text style={sp.label}>{label}</Text>
      <Text style={[sp.value, { color: bad ? RED : accent ? PRIMARY : "#fff" }]}>{value}</Text>
    </View>
  );
}
const sp = StyleSheet.create({
  pill: { flex: 1, minWidth: "45%", borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8 },
  pillPlain: { borderColor: "rgba(255,255,255,0.1)", backgroundColor: "rgba(255,255,255,0.02)" },
  pillAccent: { borderColor: PRIMARY + "4D", backgroundColor: PRIMARY + "0D" },
  pillBad: { borderColor: RED + "4D", backgroundColor: RED + "0D" },
  label: { color: "rgba(255,255,255,0.45)", fontFamily: MONO.regular, fontSize: 9, letterSpacing: 1.5, textTransform: "uppercase" },
  value: { fontFamily: DISPLAY.bold, fontSize: 15, marginTop: 2 },
});

export default function AiCoachCard() {
  const { showAlert } = useAlert();
  const [period, setPeriod] = useState(30);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [report, setReport] = useState(null);
  const [downloading, setDownloading] = useState(null); // "md" | "pdf" | null

  const loadCached = async (days) => {
    setLoading(true);
    try {
      const { data } = await journalApi.aiCoachReport(days);
      setReport(data?.exists ? data : null);
    } catch {
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  // Matches web AiCoach.jsx:153-156 exactly (unconditional effect on period change). The shared
  // Collapsible wrapper only mounts `children` while open (same as web's `{open && <div>{children}
  // </div>}`), so this component itself is only ever mounted once the section has been expanded —
  // no separate "is this open" gate is needed here.
  useEffect(() => {
    loadCached(period);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);

  const generate = async () => {
    setGenerating(true);
    try {
      const { data } = await journalApi.generateAiCoachReport(period);
      setReport({ exists: true, ...data });
      showAlert({ type: "success", title: "Report Ready", message: `Fresh AI report generated for last ${period} days` });
    } catch (e) {
      showAlert({ type: "error", title: "Error", message: e?.response?.data?.detail || "AI coach is unavailable right now." });
    } finally {
      setGenerating(false);
    }
  };

  const download = async (fmt) => {
    setDownloading(fmt);
    try {
      const token = await tokenService.get();
      const url = `${API_URL}/api/journal/ai/download?period_days=${period}&format=${fmt}`;
      const dest = new File(Paths.cache, `cashflow-coach-${period}d.${fmt}`);
      const downloaded = await File.downloadFileAsync(url, dest, {
        headers: { Authorization: `Bearer ${token || ""}` },
      });
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        showAlert({ type: "success", title: "Downloaded", message: `${fmt.toUpperCase()} saved.` });
        return;
      }
      await Sharing.shareAsync(downloaded.uri, {
        mimeType: fmt === "pdf" ? "application/pdf" : "text/markdown",
        dialogTitle: `cashflow-coach-${period}d.${fmt}`,
        UTI: fmt === "pdf" ? "com.adobe.pdf" : "public.plain-text",
      });
    } catch {
      showAlert({ type: "error", title: "Error", message: "Download failed" });
    } finally {
      setDownloading(null);
    }
  };

  const totals = report?.stats?.totals;
  const generatedLabel = report?.generated_at
    ? new Date(report.generated_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <Collapsible
      icon="hardware-chip-outline"
      title="AI Trading Coach"
      accent={PRIMARY}
      preview="GPT deep-dive on 7d / 30d / 60d / 90d performance"
    >
      <Text style={s.blurb}>
        Pick a window and generate a deep-dive on what's leaking, what's working, and the exact rules to follow next.
      </Text>

          {/* Period picker */}
          <View style={s.periodPicker}>
            {PERIODS.map((p) => (
              <TouchableOpacity
                key={p.days}
                onPress={() => setPeriod(p.days)}
                style={[s.periodChip, period === p.days && s.periodChipActive]}
              >
                <Text style={[s.periodChipText, period === p.days && s.periodChipTextActive]}>{p.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Action bar */}
          <View style={s.actionRow}>
            <TouchableOpacity
              onPress={generate}
              disabled={generating}
              style={[s.generateBtn, generating && { opacity: 0.6 }]}
            >
              {generating ? (
                <>
                  <ActivityIndicator size="small" color="#000" />
                  <Text style={s.generateBtnText}>Coach is thinking...</Text>
                </>
              ) : report?.exists ? (
                <>
                  <Ionicons name="refresh" size={15} color="#000" />
                  <Text style={s.generateBtnText}>Regenerate Report</Text>
                </>
              ) : (
                <>
                  <Ionicons name="sparkles" size={15} color="#000" />
                  <Text style={s.generateBtnText}>Generate AI Report</Text>
                </>
              )}
            </TouchableOpacity>

            {report?.exists && (
              <>
                <TouchableOpacity onPress={() => download("md")} disabled={!!downloading} style={s.downloadBtn}>
                  {downloading === "md" ? <ActivityIndicator size="small" color={PRIMARY} /> : <Ionicons name="document-text-outline" size={14} color={PRIMARY} />}
                  <Text style={s.downloadBtnText}>Markdown</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => download("pdf")} disabled={!!downloading} style={s.downloadBtn}>
                  {downloading === "pdf" ? <ActivityIndicator size="small" color={PRIMARY} /> : <Ionicons name="download-outline" size={14} color={PRIMARY} />}
                  <Text style={s.downloadBtnText}>PDF</Text>
                </TouchableOpacity>
              </>
            )}
          </View>

          {/* Tilt warning */}
          {!!report?.tilt_warning && (
            <View style={s.tiltBox}>
              <Ionicons name="warning-outline" size={18} color={AMBER} style={{ marginTop: 1 }} />
              <View style={{ flex: 1 }}>
                <Text style={s.tiltLabel}>Tilt Watch</Text>
                <Text style={s.tiltText}>{report.tilt_warning}</Text>
              </View>
            </View>
          )}

          {/* Body */}
          {loading ? (
            <Text style={s.loadingText}>Loading...</Text>
          ) : !report?.exists ? (
            <View style={s.emptyBox}>
              <Ionicons name="bulb-outline" size={26} color={PRIMARY + "B3"} />
              <Text style={s.emptyTitle}>No report yet for last {period} days.</Text>
              <Text style={s.emptyBody}>
                Tap Generate AI Report and your coach will analyze every trade, every emotion, every mistake — then ship a plan for next week.
              </Text>
            </View>
          ) : (
            <>
              {!!totals && totals.trades > 0 && (
                <View style={s.statStrip}>
                  <StatPill label="Trades" value={totals.trades} />
                  <StatPill label="Win Rate" value={`${totals.win_rate_pct}%`} accent />
                  <StatPill label="Net P&L" value={formatMoney(totals.net_pnl, "INR", { showSign: true })} accent={totals.net_pnl >= 0} bad={totals.net_pnl < 0} />
                  <StatPill label="R:R" value={totals.risk_reward_ratio || "—"} />
                </View>
              )}

              <MarkdownBlock text={report.report_markdown} />

              <View style={s.footerRow}>
                <Text style={s.footerText}>Generated {generatedLabel}</Text>
                <Text style={s.footerText}>Model: GPT-5.2</Text>
              </View>
            </>
          )}
    </Collapsible>
  );
}

const s = StyleSheet.create({
  blurb: { color: "rgba(255,255,255,0.55)", fontFamily: BODY.regular, fontSize: 13, lineHeight: 19 },

  periodPicker: {
    flexDirection: "row",
    backgroundColor: "rgba(0,0,0,0.4)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    borderRadius: 8,
    padding: 4,
    alignSelf: "flex-start",
  },
  periodChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 6 },
  periodChipActive: { backgroundColor: PRIMARY },
  periodChipText: { color: "rgba(255,255,255,0.55)", fontFamily: MONO.regular, fontSize: 11, letterSpacing: 1 },
  periodChipTextActive: { color: "#000", fontWeight: "700" },

  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  generateBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: PRIMARY,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexGrow: 1,
  },
  generateBtnText: { color: "#000", fontFamily: DISPLAY.bold, fontSize: 13 },
  downloadBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: PRIMARY + "50",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  downloadBtnText: { color: PRIMARY, fontFamily: BODY.regular, fontSize: 11 },

  tiltBox: {
    flexDirection: "row",
    gap: 10,
    borderWidth: 1,
    borderColor: AMBER + "60",
    backgroundColor: AMBER + "0D",
    borderRadius: 8,
    padding: 12,
  },
  tiltLabel: { color: AMBER + "CC", fontFamily: MONO.regular, fontSize: 9, letterSpacing: 2, textTransform: "uppercase" },
  tiltText: { color: "#fde9c0", fontFamily: BODY.regular, fontSize: 13, marginTop: 4, lineHeight: 18 },

  loadingText: { color: "rgba(255,255,255,0.4)", fontFamily: MONO.regular, fontSize: 11, textTransform: "uppercase", letterSpacing: 2, paddingVertical: 16 },

  emptyBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(255,255,255,0.1)",
    borderRadius: 8,
    padding: 22,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: { color: "#fff", fontFamily: DISPLAY.bold, fontSize: 15, textAlign: "center" },
  emptyBody: { color: "rgba(255,255,255,0.5)", fontFamily: BODY.regular, fontSize: 12.5, textAlign: "center", lineHeight: 18 },

  statStrip: { flexDirection: "row", flexWrap: "wrap", gap: 8 },

  footerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.06)",
  },
  footerText: { color: "rgba(255,255,255,0.35)", fontFamily: MONO.regular, fontSize: 9, letterSpacing: 1.5, textTransform: "uppercase" },
});
