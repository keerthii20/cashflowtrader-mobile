import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  StyleSheet,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { journalApi } from "../src/api/journal";
import { tokenService } from "../src/services/tokenService";
import { formatDate, formatMoney, moneyColor } from "../src/utils/format";
import { useAlert } from "../src/context/AlertContext";
import { ChartReviewResult } from "../components/journal/ChartReviewModal";

import { DISPLAY, MONO, BODY } from "../src/theme/typography";

const PRIMARY = "#39FF14";
const GLASS_BG = "rgba(255,255,255,0.03)";
const GLASS_BORDER = "rgba(255,255,255,0.08)";
const AMBER = "#FBBF24";
const RED = "#f87171";
const API_URL = process.env.EXPO_PUBLIC_API_URL;

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function fmtHold(m) {
  if (!m || m <= 0) return "—";
  const total = Math.round(m);
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const mins = total % 60;
  const u = (n, w) => `${n} ${w}${n !== 1 ? "s" : ""}`;
  if (days > 0) return hours ? `${u(days, "day")} ${u(hours, "hour")}` : u(days, "day");
  if (hours > 0) return mins ? `${u(hours, "hour")} ${u(mins, "minute")}` : u(hours, "hour");
  return u(mins, "minute");
}

// ─────────────────────────────────────────────────────────────────────────────
// Small components
// ─────────────────────────────────────────────────────────────────────────────
function SectionLabel({ children }) {
  return (
    <Text style={s.sectionLabel}>{children}</Text>
  );
}

// P15.37 Issue #2 — optional `style` override lets grid4's 2-per-row layout (below) apply a fixed
// width on top of the base detailStat styling, without affecting grid3's 3-per-row usage of the
// same component.
function DetailStat({ label, value, valueColor, style }) {
  return (
    <View style={[s.detailStat, style]}>
      <Text style={s.detailStatLabel}>{label}</Text>
      <Text style={[s.detailStatVal, valueColor && { color: valueColor }]}>{value}</Text>
    </View>
  );
}

function TagRow({ label, items, tagStyle, textStyle }) {
  if (!items?.length) return null;
  return (
    <View style={s.tagRow}>
      <Text style={s.tagRowLabel}>{label}</Text>
      <View style={s.tagRowPills}>
        {items.map((t, i) => (
          <View key={i} style={[s.tagPill, tagStyle]}>
            <Text style={[s.tagPillText, textStyle]}>{t}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function StorageImage({ path, token }) {
  if (!path || !token) return null;
  const url = `${API_URL}/api/files/${path}?auth=${encodeURIComponent(token)}`;
  return (
    <Image
      source={{ uri: url }}
      style={s.chartImage}
      resizeMode="contain"
    />
  );
}

function ChartSlot({ label, accentColor, path, file, onPick, token }) {
  return (
    <View style={s.chartSlot}>
      <Text style={[s.chartSlotLabel, { color: accentColor }]}>{label}</Text>
      {file ? (
        <View style={[s.chartSlotPlaceholder, { borderColor: PRIMARY + "55" }]}>
          <Ionicons name="image-outline" size={20} color={PRIMARY} />
          <Text style={s.chartSlotFileName} numberOfLines={1}>{file.fileName || "Selected"}</Text>
        </View>
      ) : path ? (
        <StorageImage path={path} token={token} />
      ) : (
        <View style={s.chartSlotEmpty}>
          <Text style={s.chartSlotEmptyText}>No {label.toLowerCase()} chart yet</Text>
        </View>
      )}
      <TouchableOpacity style={s.chartSlotBtn} onPress={onPick}>
        <Ionicons name="image-outline" size={14} color="rgba(255,255,255,0.6)" />
        <Text style={s.chartSlotBtnText}>
          {path || file ? `Replace ${label.toLowerCase()}` : `Add ${label.toLowerCase()} chart`}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

// ChartReviewResult is now imported from components/journal/ChartReviewModal.js — that copy is
// the correct, verified port of web's ChartReviewResult (validation match/mismatch copy, "Coach
// Summary", Mistakes/Strengths against the real API schema: verdict/before_match/after_match/
// before_issue/after_issue/summary/mistakes/strengths). This screen previously reimplemented its
// own version using fields ("matches", "recommendation") the API never actually returns.

// ─────────────────────────────────────────────────────────────────────────────
// Screen
// ─────────────────────────────────────────────────────────────────────────────
export default function TradeDetailScreen({ navigation, route }) {
  const { showAlert } = useAlert();
  const { entry } = route.params;

  const [token, setToken] = useState("");
  const [review, setReview] = useState(entry?.chart_review || null);
  const [beforePath, setBeforePath] = useState(entry?.before_screenshot || "");
  const [afterPath, setAfterPath] = useState(entry?.after_screenshot || "");
  const [beforeFile, setBeforeFile] = useState(null);
  const [afterFile, setAfterFile] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [feedback, setFeedback] = useState(entry?.chart_review_feedback || "");
  const [savedFeedback, setSavedFeedback] = useState(entry?.chart_review_feedback || "");
  const [feedbackBusy, setFeedbackBusy] = useState(false);

  useEffect(() => {
    tokenService.get().then((t) => setToken(t || ""));
  }, []);

  const saveFeedback = async () => {
    setFeedbackBusy(true);
    try {
      await journalApi.reviewFeedback(entry.entry_id, feedback);
      setSavedFeedback(feedback);
      showAlert({ type: "success", title: "Saved", message: "Feedback saved to this trade." });
    } catch (e) {
      showAlert({ type: "error", title: "Error", message: e?.response?.data?.detail || "Could not save feedback." });
    } finally {
      setFeedbackBusy(false);
    }
  };

  const result = (entry.result || "").toLowerCase();
  const direction = (entry.direction || "").toLowerCase();
  const isWin = result === "win";
  const isLoss = result === "loss";
  const pnl = parseFloat(entry.pnl ?? 0);

  const pickChart = async (slot) => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      showAlert({ type: "warning", title: "Permission required", message: "Allow photo access in your device Settings." });
      return;
    }
    const result2 = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 0.85,
    });
    if (result2.canceled) return;
    const asset = result2.assets[0];
    if (slot === "before") setBeforeFile(asset);
    else setAfterFile(asset);
  };

  const analyzeCharts = async () => {
    if (!beforeFile && !afterFile && !beforePath && !afterPath) {
      showAlert({ type: "warning", title: "Charts needed", message: "Add a before or after chart to analyze." });
      return;
    }
    setAnalyzing(true);
    try {
      const fd = new FormData();
      if (beforeFile) {
        fd.append("before", {
          uri: beforeFile.uri,
          type: beforeFile.mimeType || "image/jpeg",
          name: beforeFile.fileName || "before.jpg",
        });
      }
      if (afterFile) {
        fd.append("after", {
          uri: afterFile.uri,
          type: afterFile.mimeType || "image/jpeg",
          name: afterFile.fileName || "after.jpg",
        });
      }
      const { data } = await journalApi.chartReview(entry.entry_id, fd);
      setReview(data.chart_review);
      setBeforePath(data.before_screenshot || beforePath);
      setAfterPath(data.after_screenshot || afterPath);
      setBeforeFile(null);
      setAfterFile(null);
      showAlert({ type: "success", title: "Done", message: "AI chart review saved to this trade." });
    } catch (e) {
      showAlert({ type: "error", title: "Error", message: e?.response?.data?.detail || "Could not analyze the charts." });
    } finally {
      setAnalyzing(false);
    }
  };

  const downloadPdf = async () => {
    setDownloading(true);
    try {
      const t = token || (await tokenService.get()) || "";
      const url = `${API_URL}/api/journal/${entry.entry_id}/pdf`;
      const dest = new File(Paths.cache, `trade-${entry.entry_id}.pdf`);
      const downloaded = await File.downloadFileAsync(url, dest, {
        headers: { Authorization: `Bearer ${t}` },
      });
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        showAlert({ type: "success", title: "Downloaded", message: `PDF saved.` });
        return;
      }
      await Sharing.shareAsync(downloaded.uri, {
        mimeType: "application/pdf",
        dialogTitle: `trade-${entry.entry_id}.pdf`,
        UTI: "com.adobe.pdf",
      });
    } catch {
      showAlert({ type: "error", title: "Error", message: "Could not download PDF." });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      {/* ── Sticky header ─────────────────────────────────────────── */}
      <View style={s.stickyHeader}>
        <View style={s.stickyHeaderInner}>
          {/* Badge row */}
          <View style={s.badgeRow}>
            {entry.market ? (
              <View style={s.badge}>
                <Text style={s.badgeText}>{entry.market}</Text>
              </View>
            ) : null}
            {direction ? (
              <View style={[s.badge, { borderColor: (direction === "long" ? PRIMARY : RED) + "55", backgroundColor: (direction === "long" ? PRIMARY : RED) + "1A" }]}>
                <Ionicons
                  name={direction === "long" ? "trending-up-outline" : "trending-down-outline"}
                  size={11}
                  color={direction === "long" ? PRIMARY : RED}
                  style={{ marginRight: 4 }}
                />
                <Text style={[s.badgeText, { color: direction === "long" ? PRIMARY : RED }]}>
                  {direction.toUpperCase()}
                </Text>
              </View>
            ) : null}
            {result ? (
              <View style={[s.badge, { borderColor: (isWin ? PRIMARY : isLoss ? RED : "rgba(255,255,255,0.3)") + "55", backgroundColor: (isWin ? PRIMARY : isLoss ? RED : "rgba(255,255,255,0.1)") + "1A" }]}>
                <Text style={[s.badgeText, { color: isWin ? PRIMARY : isLoss ? RED : "#fff" }]}>
                  {result.toUpperCase()}
                </Text>
              </View>
            ) : null}
            {entry.status && entry.status !== "logged" ? (
              <View style={[s.badge, { borderColor: AMBER + "55", backgroundColor: AMBER + "1A" }]}>
                <Text style={[s.badgeText, { color: AMBER }]}>{entry.status.toUpperCase()}</Text>
              </View>
            ) : null}
          </View>

          {/* Trade name */}
          <Text style={s.tradeName}>{entry.trade_name}</Text>

          {/* Date */}
          <View style={s.dateRow}>
            <Ionicons name="calendar-outline" size={12} color="rgba(255,255,255,0.7)" style={{ marginRight: 4 }} />
            <Text style={s.dateText}>{formatDate(entry.date)}</Text>
          </View>
        </View>

        {/* Back button */}
        <TouchableOpacity
          style={s.closeBtn}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={20} color="rgba(255,255,255,0.7)" />
        </TouchableOpacity>
      </View>

      {/* ── Body ─────────────────────────────────────────────────── */}
      <ScrollView
        style={s.scroll}
        contentContainerStyle={s.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* P&L hero grid — P15.37 Issue #2: fixed 2-per-row (matches web's
            `grid grid-cols-2 sm:grid-cols-4` at mobile width — TradeDetailModal.jsx:241), instead
            of the previous flex:1 + flexWrap layout whose per-row item count varied with each
            stat's own content width. */}
        <View style={s.grid4}>
          <DetailStat
            style={s.detailStatHalf}
            label="P&L"
            value={formatMoney(pnl, "INR", { showSign: true })}
            valueColor={moneyColor(pnl)}
          />
          <DetailStat style={s.detailStatHalf} label="Market" value={entry.market || "—"} />
          <DetailStat style={s.detailStatHalf} label="Direction" value={(entry.direction || "—").toUpperCase()} />
          <DetailStat
            style={s.detailStatHalf}
            label="Result"
            value={result ? result.toUpperCase() : "—"}
            valueColor={isWin ? PRIMARY : isLoss ? RED : "#fff"}
          />
        </View>

        {/* Timing grid (conditional) */}
        {(entry.open_time || entry.close_time || entry.holding_minutes) ? (
          <View style={s.grid3}>
            <DetailStat label="Open Time" value={entry.open_time || "—"} />
            <DetailStat label="Close Time" value={entry.close_time || "—"} />
            <DetailStat label="Holding" value={fmtHold(entry.holding_minutes)} valueColor={PRIMARY} />
          </View>
        ) : null}

        {/* Execution grid (conditional) */}
        {(entry.entry_price || entry.exit_price || entry.lot_size) ? (
          <View style={s.grid3}>
            <DetailStat label="Entry Price" value={String(entry.entry_price || "—")} />
            <DetailStat label="Exit Price" value={String(entry.exit_price || "—")} />
            <DetailStat label="Lot Size" value={String(entry.lot_size || "—")} />
          </View>
        ) : null}

        {/* AI Chart Review */}
        <View style={s.section}>
          <SectionLabel>AI Chart Review</SectionLabel>
          <View style={s.chartGrid}>
            <ChartSlot
              label="Before"
              accentColor={AMBER}
              path={beforePath}
              file={beforeFile}
              onPick={() => pickChart("before")}
              token={token}
            />
            <ChartSlot
              label="After"
              accentColor={PRIMARY}
              path={afterPath}
              file={afterFile}
              onPick={() => pickChart("after")}
              token={token}
            />
          </View>

          {/* Analyze button */}
          <TouchableOpacity
            style={[
              s.analyzeBtn,
              (analyzing || (!beforeFile && !afterFile && !beforePath && !afterPath)) && { opacity: 0.5 },
            ]}
            onPress={analyzeCharts}
            disabled={analyzing || (!beforeFile && !afterFile && !beforePath && !afterPath)}
          >
            <Ionicons
              name={analyzing ? "time-outline" : "sparkles-outline"}
              size={16}
              color="#000"
              style={{ marginRight: 6 }}
            />
            <Text style={s.analyzeBtnText}>
              {analyzing ? "Analyzing…" : review ? "Re-analyze with AI" : "Analyze with AI"}
            </Text>
          </TouchableOpacity>

          {!review ? (
            <Text style={s.analyzeHint}>
              Add your before (setup) &amp; after (outcome) charts — GPT spots the mistakes and strengths.
            </Text>
          ) : (
            <>
              <ChartReviewResult review={review} />
              <View style={s.feedbackWrap}>
                <Text style={s.feedbackLabel}>Your feedback on this analysis</Text>
                <TextInput
                  style={s.feedbackInput}
                  value={feedback}
                  onChangeText={setFeedback}
                  placeholder="Do you agree with the AI? Add your own takeaways, what you'd do differently, or notes for next time..."
                  placeholderTextColor="rgba(255,255,255,0.30)"
                  multiline
                  numberOfLines={3}
                />
                <View style={s.feedbackFooter}>
                  {savedFeedback && feedback === savedFeedback ? (
                    <Text style={s.feedbackSaved}>Saved ✓</Text>
                  ) : null}
                  <TouchableOpacity
                    style={[s.feedbackSaveBtn, (feedbackBusy || feedback === savedFeedback) && { opacity: 0.5 }]}
                    onPress={saveFeedback}
                    disabled={feedbackBusy || feedback === savedFeedback}
                  >
                    <Text style={s.feedbackSaveBtnText}>{feedbackBusy ? "Saving..." : "Save Feedback"}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </>
          )}
        </View>

        {/* Categorization */}
        {(entry.setup_tags?.length || entry.emotions?.length || entry.mistakes?.length) ? (
          <View style={s.section}>
            <SectionLabel>Categorization</SectionLabel>
            <View style={{ gap: 10 }}>
              <TagRow
                label="Setups"
                items={entry.setup_tags}
                tagStyle={s.tagSetup}
                textStyle={s.tagTextSetup}
              />
              <TagRow
                label="Emotions"
                items={entry.emotions}
                tagStyle={s.tagEmotion}
                textStyle={s.tagTextEmotion}
              />
              <TagRow
                label="Mistakes"
                items={entry.mistakes}
                tagStyle={s.tagMistake}
                textStyle={s.tagTextMistake}
              />
            </View>
          </View>
        ) : null}

        {/* Voice Notes */}
        {(entry.before_voice_transcript || entry.after_voice_transcript) ? (
          <View style={s.section}>
            <SectionLabel>Voice Notes</SectionLabel>
            {entry.before_voice_transcript ? (
              <View style={s.voiceCardBefore}>
                <View style={s.voiceHeader}>
                  <Ionicons name="mic-outline" size={15} color={AMBER} />
                  <Text style={[s.voiceLabel, { color: AMBER + "CC" }]}>Before · transcribed</Text>
                </View>
                <Text style={s.voiceText}>&ldquo;{entry.before_voice_transcript}&rdquo;</Text>
              </View>
            ) : null}
            {entry.after_voice_transcript ? (
              <View style={s.voiceCardAfter}>
                <View style={s.voiceHeader}>
                  <Ionicons name="mic-outline" size={15} color={PRIMARY} />
                  <Text style={[s.voiceLabel, { color: PRIMARY }]}>After · transcribed</Text>
                </View>
                <Text style={s.voiceText}>&ldquo;{entry.after_voice_transcript}&rdquo;</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Reflection */}
        {entry.reflection ? (
          <View style={s.section}>
            <SectionLabel>Reflection</SectionLabel>
            <View style={s.reflectionCard}>
              <Text style={s.reflectionText}>&ldquo;{entry.reflection}&rdquo;</Text>
            </View>
          </View>
        ) : null}

        {/* Chart symbol */}
        {entry.chart_symbol ? (
          <View style={s.chartSymbolRow}>
            <Ionicons name="bar-chart-outline" size={14} color="rgba(255,255,255,0.7)" />
            <Text style={s.chartSymbolText}>
              Chart symbol: <Text style={{ color: PRIMARY }}>{entry.chart_symbol}</Text>
            </Text>
          </View>
        ) : null}

        {/* Footer */}
        <View style={s.detailFooter}>
          <Text style={s.loggedText}>
            Logged {(entry.created_at || "").slice(0, 19).replace("T", " ")}
          </Text>
          <TouchableOpacity
            style={[s.pdfBtn, downloading && { opacity: 0.5 }]}
            onPress={downloadPdf}
            disabled={downloading}
          >
            <Ionicons
              name={downloading ? "time-outline" : "download-outline"}
              size={15}
              color="#000"
              style={{ marginRight: 6 }}
            />
            <Text style={s.pdfBtnText}>Download PDF</Text>
          </TouchableOpacity>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#050505" },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 16 },

  // Sticky header
  stickyHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(0,0,0,0.95)",
  },
  stickyHeaderInner: { flex: 1, marginRight: 8 },
  closeBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    borderRadius: 6,
  },
  badgeText: {
    color: "#fff",
    fontFamily: MONO.regular,
    fontSize: 11,
    letterSpacing: 1.5,
    textTransform: "uppercase",
  },
  tradeName: {
    color: "#fff",
    fontFamily: DISPLAY.extraBold,
    fontSize: 24,
    letterSpacing: -0.5,
    lineHeight: 30,
  },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
  },
  dateText: {
    color: "rgba(255,255,255,0.7)",
    fontFamily: MONO.regular,
    fontSize: 12,
  },

  // Detail stat grids
  grid4: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  grid3: {
    flexDirection: "row",
    gap: 10,
  },
  detailStat: {
    flex: 1,
    minWidth: 0,
    backgroundColor: "rgba(255,255,255,0.03)",
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    borderRadius: 8,
    padding: 12,
  },
  // P15.37 Issue #2 — used only by the grid4 (P&L hero) row. Overrides detailStat's flex:1 with a
  // fixed percentage width so exactly 2 fit per row regardless of each stat's own content width —
  // grid3 (Open/Close/Holding, Entry/Exit/Lot Size) is untouched and keeps its flex:1 3-per-row
  // layout, since flex:1 already gives a deterministic 3-per-row result when flexWrap isn't set.
  detailStatHalf: {
    flex: 0,
    // 47.5% (not 48%) matches the same safety-margin convention already used for this app's other
    // proven 2-per-row grids (ChallengeScreen.js's statCard, OverviewScreen.js's stageBox) — leaves
    // enough slack for the row's `gap` on narrow/small phones without the second card wrapping.
    width: "47.5%",
  },
  detailStatLabel: {
    color: "rgba(255,255,255,0.6)",
    fontFamily: MONO.regular,
    fontSize: 10,
    letterSpacing: 2,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  detailStatVal: {
    color: "#fff",
    fontFamily: MONO.bold,
    fontSize: 18,
    lineHeight: 22,
  },

  // Section
  section: { gap: 10 },
  sectionLabel: {
    color: "#fff",
    fontFamily: MONO.regular,
    fontSize: 11,
    letterSpacing: 2.5,
    textTransform: "uppercase",
  },

  // Chart slots
  chartGrid: {
    flexDirection: "row",
    gap: 10,
  },
  chartSlot: { flex: 1, gap: 6 },
  chartSlotLabel: {
    fontFamily: MONO.regular,
    fontSize: 10,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  chartSlotEmpty: {
    height: 100,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(255,255,255,0.15)",
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.02)",
  },
  chartSlotEmptyText: {
    color: "rgba(255,255,255,0.35)",
    fontFamily: BODY.regular,
    fontSize: 12,
    textAlign: "center",
  },
  chartSlotPlaceholder: {
    height: 100,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  chartSlotFileName: {
    color: "rgba(255,255,255,0.7)",
    fontFamily: BODY.regular,
    fontSize: 12,
    paddingHorizontal: 8,
  },
  chartImage: {
    width: "100%",
    height: 140,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
  },
  chartSlotBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 6,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(255,255,255,0.2)",
    borderRadius: 8,
  },
  chartSlotBtnText: {
    color: "rgba(255,255,255,0.6)",
    fontFamily: BODY.regular,
    fontSize: 12,
  },
  analyzeBtn: {
    backgroundColor: PRIMARY,
    borderRadius: 8,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  analyzeBtnText: {
    color: "#000",
    fontFamily: DISPLAY.bold,
    fontSize: 14,
  },
  analyzeHint: {
    color: "rgba(255,255,255,0.35)",
    fontFamily: MONO.regular,
    fontSize: 10,
    letterSpacing: 1,
    textAlign: "center",
  },

  feedbackWrap: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: GLASS_BORDER,
  },
  feedbackLabel: {
    color: "rgba(255,255,255,0.45)",
    fontFamily: MONO.regular,
    fontSize: 10,
    letterSpacing: 2,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  feedbackInput: {
    backgroundColor: "rgba(0,0,0,0.4)",
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#fff",
    fontFamily: BODY.regular,
    fontSize: 13,
    textAlignVertical: "top",
    minHeight: 72,
  },
  feedbackFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 12,
    marginTop: 8,
  },
  feedbackSaved: {
    color: PRIMARY,
    fontFamily: MONO.regular,
    fontSize: 10,
  },
  feedbackSaveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
  },
  feedbackSaveBtnText: {
    color: "rgba(255,255,255,0.85)",
    fontFamily: BODY.regular,
    fontSize: 13,
  },

  // Chart review result
  reviewCard: {
    backgroundColor: GLASS_BG,
    borderWidth: 1,
    borderColor: PRIMARY + "30",
    borderRadius: 10,
    padding: 14,
    gap: 12,
  },
  reviewVerdict: { gap: 4 },
  reviewVerdictLabel: {
    color: PRIMARY,
    fontFamily: MONO.regular,
    fontSize: 10,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  reviewVerdictText: {
    color: "#fff",
    fontFamily: BODY.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  reviewSection: { gap: 6 },
  reviewSectionLabel: {
    color: "rgba(255,255,255,0.5)",
    fontFamily: MONO.regular,
    fontSize: 10,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  reviewBullet: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  reviewDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 7,
  },
  reviewBulletText: {
    flex: 1,
    color: "rgba(255,255,255,0.85)",
    fontFamily: BODY.regular,
    fontSize: 13,
    lineHeight: 20,
  },

  // Tag rows
  tagRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  tagRowLabel: {
    width: 70,
    flexShrink: 0,
    color: "#fff",
    fontFamily: MONO.regular,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: "uppercase",
    marginTop: 4,
  },
  tagRowPills: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  tagPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
  },
  tagPillText: {
    fontFamily: MONO.regular,
    fontSize: 11,
    letterSpacing: 1,
  },
  tagSetup: { borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.05)" },
  tagTextSetup: { color: "#fff" },
  tagEmotion: { borderColor: PRIMARY + "55", backgroundColor: PRIMARY + "14" },
  tagTextEmotion: { color: PRIMARY },
  tagMistake: { borderColor: RED + "66", backgroundColor: RED + "14" },
  tagTextMistake: { color: RED },

  // Voice notes
  voiceCardBefore: {
    padding: 14,
    borderWidth: 1,
    borderColor: AMBER + "50",
    backgroundColor: AMBER + "0A",
    borderRadius: 8,
  },
  voiceCardAfter: {
    padding: 14,
    borderWidth: 1,
    borderColor: PRIMARY + "50",
    backgroundColor: PRIMARY + "0A",
    borderRadius: 8,
  },
  voiceHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  voiceLabel: {
    fontFamily: MONO.regular,
    fontSize: 10,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  voiceText: {
    color: "#fff",
    fontFamily: BODY.regular,
    fontSize: 14,
    fontStyle: "italic",
    lineHeight: 20,
  },

  // Reflection
  reflectionCard: {
    padding: 14,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    backgroundColor: "rgba(255,255,255,0.03)",
    borderRadius: 8,
  },
  reflectionText: {
    color: "#fff",
    fontFamily: BODY.regular,
    fontSize: 14,
    fontStyle: "italic",
    lineHeight: 22,
  },

  // Chart symbol
  chartSymbolRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chartSymbolText: {
    color: "rgba(255,255,255,0.7)",
    fontFamily: MONO.regular,
    fontSize: 12,
  },

  // Footer
  detailFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: GLASS_BORDER,
  },
  loggedText: {
    color: "rgba(255,255,255,0.5)",
    fontFamily: MONO.regular,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: "uppercase",
  },
  pdfBtn: {
    backgroundColor: PRIMARY,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
  },
  pdfBtnText: {
    color: "#000",
    fontFamily: DISPLAY.bold,
    fontSize: 13,
  },
});
