import React, {
  useState, useEffect, useContext, createContext, useCallback, useMemo,
} from "react";
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  TextInput, Linking, KeyboardAvoidingView, ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { useQuery } from "@tanstack/react-query";

import { PRIMARY } from "../components/auth/AuthStyles";
import { DISPLAY, MONO, BODY } from "../src/theme/typography";
import { challengeApi } from "../src/api/challenge";
import { uploadApi } from "../src/api/upload";
import { useAlert } from "../src/context/AlertContext";
import SecureVideoPlayer from "../components/challenge/SecureVideoPlayer";
import { QuestionInput } from "../components/challenge/PushFormModal";
import { formsApi } from "../src/api/forms";
import { visibleQuestions, pruneHiddenAnswers } from "../src/lib/formVisibility";

// P15.23 Task 3A — dedicated full-screen challenge lesson page. Replaces ChallengeScreen.js's
// old DayModal (a <Modal>-based popup): moving a JSX subtree into/out of a Modal is a native
// portal-like boundary that forces React to unmount+remount everything inside it, which is
// exactly what caused the gesture conflicts, nested-scroll fighting, and "stuck feeling" reported
// against the old architecture (a ScrollView living inside a Modal, itself inside the app's own
// screen, with WebView/TextInput/Touchable children all competing for the same drag gesture). A
// real pushed navigation screen has none of that: one native screen, one FlatList as the sole
// scroll controller, no nested ScrollView, no backdrop TouchableOpacity intercepting touches.
//
// Data: reuses the exact same react-query cache entry as ChallengeScreen.js
// (queryKey: ["challengeLessons", programId]) instead of receiving the (large, non-serializable)
// lesson object as a navigation param. React Query serves the already-cached data instantly
// (staleTime 5min — src/api/queryClient.js) with no extra network round-trip, and because both
// screens share one cache entry, calling refetch() here (via onChanged, after a quiz/checklist/
// upload submission) updates ChallengeScreen's day list the moment the user navigates back —
// no manual state-sync plumbing needed between the two screens.
const AMBER = "#F5B43C";
const DONE_STATUSES = ["completed", "verified", "pending"];

// Carries the active programId down to the item-completion/doubt handlers without prop-drilling
// it through every intermediate ItemBody/QuizItem/etc. layer — same pattern as (and originally
// ported from) ChallengeScreen.js's own ProgramContext.
const ProgramContext = createContext("21-day-challenge");

// Shuffles option *display* order without touching the underlying index-based grading — matches
// web Challenge.jsx's shuffleIndices exactly.
function shuffleIndices(n) {
  const arr = Array.from({ length: n }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function ChallengeLessonScreen({ navigation, route }) {
  const programId = route?.params?.programId || "21-day-challenge";
  const day = route?.params?.day;

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["challengeLessons", programId],
    queryFn: () => challengeApi.lessons(programId).then((r) => r.data),
  });

  const lesson = useMemo(
    () => (data?.lessons || []).find((l) => l.day === day),
    [data, day]
  );
  const itemProgress = data?.item_progress?.[String(day)] || {};

  // P15.23 Task 3D — a single stable callback reference handed to every memoized item below,
  // instead of a fresh inline arrow function per render, so passing it as a prop never by itself
  // defeats React.memo on ItemCard/QuizItem/VideoItem/etc.
  const onChanged = useCallback(() => { refetch(); }, [refetch]);

  const renderItem = useCallback(
    ({ item }) => (
      <ItemCard
        day={lesson.day}
        item={item}
        progress={itemProgress[item.id]}
        onChanged={onChanged}
      />
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lesson?.day, itemProgress, onChanged]
  );
  const keyExtractor = useCallback((item) => String(item.id), []);

  if (isLoading || !data) {
    return (
      <View style={s.root}>
        <SafeAreaView style={s.flex}>
          <View style={s.loadingBox}>
            <ActivityIndicator color={PRIMARY} size="large" />
          </View>
        </SafeAreaView>
      </View>
    );
  }

  // Data refetched (or a stale deep link) and this day no longer resolves — back out gracefully
  // rather than crash on lesson.items below.
  if (!lesson) {
    return (
      <View style={s.root}>
        <SafeAreaView style={s.flex}>
          <View style={s.loadingBox}>
            <Text style={s.emptyText}>This day is unavailable.</Text>
            <TouchableOpacity onPress={() => navigation.goBack()} style={[s.neonBtn, { marginTop: 16 }]}>
              <Text style={s.neonBtnText}>Go Back</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <ProgramContext.Provider value={programId}>
      <View style={s.root}>
        <SafeAreaView style={s.flex} edges={["top", "left", "right"]}>
          <KeyboardAvoidingView style={s.flex} behavior="padding">
            {/* Header — replaces the modal's header row + close (✕) button with a real nav bar */}
            <View style={s.header}>
              <TouchableOpacity onPress={() => navigation.goBack()} style={s.backBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="arrow-back" size={20} color="#fff" />
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <Text style={s.headerChip}>Day {String(lesson.day).padStart(2, "0")}</Text>
                <Text style={s.headerTitle} numberOfLines={1}>{lesson.title}</Text>
              </View>
            </View>

            {/* P15.23 Task 3B/3C — the ONE parent scroll controller for this screen (FlatList,
                preferred over ScrollView per the phase's explicit instruction). No nested
                ScrollView exists anywhere below this: SecureVideoPlayer's WebView already sets
                scrollEnabled={false} (P15.21), and every quiz/checklist/upload item below renders
                plain Touchable/TextInput controls with no scroll container of their own — so a
                drag starting anywhere in the list, including directly over a video/quiz/checkbox/
                upload area, is free to scroll immediately with no gesture-stealing dead zone. */}
            <FlatList
              data={lesson.items || []}
              keyExtractor={keyExtractor}
              renderItem={renderItem}
              ItemSeparatorComponent={ItemSeparator}
              ListHeaderComponent={
                lesson.description ? <Text style={s.headerDesc}>{lesson.description}</Text> : null
              }
              ListEmptyComponent={<Text style={s.emptyText}>No content configured for this day.</Text>}
              ListFooterComponent={<DoubtBox day={lesson.day} />}
              contentContainerStyle={s.listContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              removeClippedSubviews={false}
            />
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    </ProgramContext.Provider>
  );
}

function ItemSeparator() {
  return <View style={{ height: 12 }} />;
}

// ─── ItemCard ─────────────────────────────────────────────────────────────────

const TYPE_ICON_MAP = {
  video:         "film-outline",
  pdf:           "document-text-outline",
  ebook:         "book-outline",
  text:          "document-text-outline",
  checklist:     "list-outline",
  submission:    "cloud-upload-outline",
  quiz:          "help-circle-outline",
  multi_quiz:    "checkbox-outline",
  single_choice: "radio-button-on-outline",
  milestone:     "trophy-outline",
  live_session:  "radio-outline",
  external_link: "open-outline",
  form:          "clipboard-outline",
};

function StatusBadge({ status, type }) {
  if (status === "verified" || status === "completed")
    return <ItemBadge tone="green">{type === "milestone" ? "Verified" : "Done"}</ItemBadge>;
  if (status === "pending")  return <ItemBadge tone="amber">Under review</ItemBadge>;
  if (status === "rejected") return <ItemBadge tone="red">Re-upload needed</ItemBadge>;
  if (status === "attempted") return <ItemBadge tone="amber">Retry quiz</ItemBadge>;
  return null;
}

function ItemBadge({ tone, children }) {
  const colors = {
    green: { bg: "rgba(57,255,20,0.12)", border: "rgba(57,255,20,0.25)", text: PRIMARY },
    amber: { bg: "rgba(245,180,60,0.10)", border: "rgba(245,180,60,0.30)", text: "#fbbf24" },
    red:   { bg: "rgba(239,68,68,0.10)", border: "rgba(239,68,68,0.30)", text: "#fca5a5" },
  };
  const c = colors[tone] || colors.green;
  return (
    <View style={[s.itemBadge, { backgroundColor: c.bg, borderColor: c.border }]}>
      <Text style={[s.itemBadgeText, { color: c.text }]}>{children}</Text>
    </View>
  );
}

// P15.23 Task 3D — React.memo so a quiz/checklist/upload submission on one day's item (which
// bumps the shared react-query cache and therefore this screen's `data`) only re-renders the
// specific ItemCard whose own `item`/`progress` object actually changed. React Query's default
// structural sharing keeps every *unaffected* item's object reference identical across a
// refetch, so React.memo's shallow prop comparison naturally skips re-rendering every sibling —
// not just the entire lesson screen, but every other item on the same day too.
const ItemCard = React.memo(function ItemCard({ day, item, progress, onChanged }) {
  const icon = TYPE_ICON_MAP[item.type] || "list-outline";
  const status = progress?.status;
  const done = DONE_STATUSES.includes(status);
  return (
    <View style={[s.itemCard, done && s.itemCardDone]}>
      <View style={s.rowBetween}>
        <View style={[s.row, { flex: 1 }]}>
          <Ionicons name={icon} size={16} color={done ? PRIMARY : "rgba(255,255,255,0.70)"} />
          <Text style={[s.itemTitle, { marginLeft: 8 }]} numberOfLines={2}>{item.title}</Text>
          {item.required && <Text style={s.reqMarker}>·req</Text>}
        </View>
        <View style={s.row}>
          {item.points ? <Text style={s.itemPoints}>{item.points} pts</Text> : null}
          <StatusBadge status={status} type={item.type} />
        </View>
      </View>
      <ItemBody day={day} item={item} progress={progress} done={done} onChanged={onChanged} />
    </View>
  );
});

// ─── ItemBody (all type-specific content) ────────────────────────────────────

function ItemBody({ day, item, progress, done, onChanged }) {
  switch (item.type) {
    case "video":        return <VideoItem   day={day} item={item} done={done} onChanged={onChanged} />;
    case "checklist":   return <ChecklistItem day={day} item={item} done={done} onChanged={onChanged} />;
    case "quiz":        return <QuizItem     day={day} item={item} progress={progress} onChanged={onChanged} />;
    case "multi_quiz":  return <MultiQuizItem day={day} item={item} progress={progress} onChanged={onChanged} />;
    case "single_choice": return <SingleChoiceItem day={day} item={item} progress={progress} onChanged={onChanged} />;
    case "submission":  return <SubmissionItem day={day} item={item} done={done} onChanged={onChanged} />;
    case "milestone":   return <MilestoneItem  day={day} item={item} progress={progress} onChanged={onChanged} />;
    case "form":        return <FormItem       day={day} item={item} done={done} onChanged={onChanged} />;
    case "text":
      return (
        <View style={{ marginTop: 10 }}>
          <Text style={s.itemBodyText}>{item.body || "No content."}</Text>
          <MarkDone day={day} item={item} done={done} onChanged={onChanged} />
        </View>
      );
    case "pdf":
    case "ebook":
      return (
        <View style={{ marginTop: 10 }}>
          {item.url ? (
            <TouchableOpacity onPress={() => Linking.openURL(item.url)} style={s.row}>
              <Ionicons name="download-outline" size={14} color={PRIMARY} />
              <Text style={[s.neonLink, { marginLeft: 4 }]}>{item.filename || "Open file"}</Text>
            </TouchableOpacity>
          ) : (
            <Text style={s.pendingText}>File URL pending.</Text>
          )}
          <MarkDone day={day} item={item} done={done} onChanged={onChanged} />
        </View>
      );
    case "live_session":
      return (
        <View style={{ marginTop: 10 }}>
          {item.join_url ? (
            <TouchableOpacity onPress={() => Linking.openURL(item.join_url)} style={[s.neonBtn, s.neonBtnSm]}>
              <Text style={s.neonBtnText}>Join Live</Text>
              <Ionicons name="open-outline" size={14} color="#000" />
            </TouchableOpacity>
          ) : (
            <Text style={s.pendingText}>Join URL pending.</Text>
          )}
          <MarkDone day={day} item={item} done={done} onChanged={onChanged} />
        </View>
      );
    case "external_link":
      return (
        <View style={{ marginTop: 10 }}>
          {item.url ? (
            <TouchableOpacity onPress={() => Linking.openURL(item.url)} style={[s.neonBtn, s.neonBtnSm]}>
              <Text style={s.neonBtnText}>{item.label || "Open Resource"}</Text>
              <Ionicons name="open-outline" size={14} color="#000" />
            </TouchableOpacity>
          ) : (
            <Text style={s.pendingText}>URL pending.</Text>
          )}
          <MarkDone day={day} item={item} done={done} onChanged={onChanged} />
        </View>
      );
    default:
      return <Text style={s.pendingText}>Unsupported item.</Text>;
  }
}

// ─── MarkDone ─────────────────────────────────────────────────────────────────

async function completeItem(day, item, programId, onChanged, showAlert, label = "Marked complete") {
  try {
    await challengeApi.completeItem(day, item.id, programId);
    showAlert({ type: "success", title: "Done", message: label });
    onChanged?.();
  } catch (e) {
    showAlert({ type: "error", title: "Error", message: e?.response?.data?.detail || "Could not save" });
  }
}

function MarkDone({ day, item, done, onChanged, disabled, label = "Mark complete" }) {
  const { showAlert } = useAlert();
  const programId = useContext(ProgramContext);
  if (done) {
    return (
      <View style={[s.row, { marginTop: 10 }]}>
        <Ionicons name="checkmark-circle" size={16} color={PRIMARY} />
        <Text style={[s.doneText, { marginLeft: 4 }]}>Complete</Text>
      </View>
    );
  }
  return (
    <TouchableOpacity
      onPress={() => completeItem(day, item, programId, onChanged, showAlert)}
      disabled={disabled}
      style={[s.neonBtn, s.neonBtnSm, { marginTop: 10, opacity: disabled ? 0.5 : 1 }]}
    >
      <Text style={s.neonBtnText}>{label}</Text>
      <Ionicons name="checkmark-circle" size={14} color="#000" />
    </TouchableOpacity>
  );
}

// ─── VideoItem ────────────────────────────────────────────────────────────────
// Renders the same secure embed web's VideoItem does (YouTube/Vimeo/Mux + watermark) — see
// components/challenge/SecureVideoPlayer.js. P15.23 Task 3D: memoized so this (the heaviest —
// WebView-backed — item type) never re-mounts/re-renders from an unrelated sibling's submission.

const VideoItem = React.memo(function VideoItem({ day, item, done, onChanged }) {
  const url = item.video_url || item.url;
  return (
    <View style={{ marginTop: 10 }}>
      <SecureVideoPlayer url={url} day={day} />
      <MarkDone day={day} item={item} done={done} onChanged={onChanged} label="Mark watched" />
    </View>
  );
});

// ─── ChecklistItem ────────────────────────────────────────────────────────────

const ChecklistItem = React.memo(function ChecklistItem({ day, item, done, onChanged }) {
  const list = item.checklist || [];
  const [checked, setChecked] = useState(() => list.map(() => false));
  const requiredIdxs = list.map((t, i) => (typeof t === "object" && t.required ? i : null)).filter((i) => i !== null);
  const allReqDone = requiredIdxs.every((i) => checked[i]);

  return (
    <View style={{ marginTop: 10 }}>
      {list.map((t, i) => {
        const text = typeof t === "string" ? t : t.text;
        const req  = typeof t === "object" && t.required;
        return (
          <TouchableOpacity
            key={i}
            onPress={() => !done && setChecked((c) => c.map((v, idx) => idx === i ? !v : v))}
            style={[s.row, s.checkRow]}
            activeOpacity={done ? 1 : 0.7}
          >
            <View style={[s.checkbox, (done || checked[i]) && s.checkboxChecked]}>
              {(done || checked[i]) && <Ionicons name="checkmark" size={11} color="#000" />}
            </View>
            <Text style={s.checkText}>
              {text}
              {req ? <Text style={{ color: PRIMARY }}> ·required</Text> : null}
            </Text>
          </TouchableOpacity>
        );
      })}
      {!list.length && <Text style={s.pendingText}>No tasks configured.</Text>}
      <MarkDone day={day} item={item} done={done} onChanged={onChanged} disabled={!allReqDone} />
    </View>
  );
});

// ─── QuizItem ─────────────────────────────────────────────────────────────────

const QuizItem = React.memo(function QuizItem({ day, item, progress, onChanged }) {
  const { showAlert } = useAlert();
  const programId = useContext(ProgramContext);
  const qs = item.questions || [];
  const [answers, setAnswers] = useState(() => qs.map(() => null));
  const [order] = useState(() => qs.map((q) => shuffleIndices((q.options || []).length)));
  const [busy, setBusy] = useState(false);
  const passed = progress?.status === "completed" || progress?.status === "verified";

  if (passed) {
    return (
      <View style={[s.row, { marginTop: 10 }]}>
        <Ionicons name="checkmark-circle" size={16} color={PRIMARY} />
        <Text style={[s.doneText, { marginLeft: 4 }]}>Passed</Text>
      </View>
    );
  }

  const submit = async () => {
    if (answers.some((a) => a === null)) {
      showAlert({ type: "warning", title: "Incomplete", message: "Answer every question first" });
      return;
    }
    setBusy(true);
    try {
      const r = await challengeApi.submitQuiz(day, item.id, answers, programId);
      if (r.data.passed) {
        showAlert({ type: "success", title: "Passed", message: `All correct! ${r.data.score} pts earned.` });
      } else {
        showAlert({ type: "warning", title: "Try Again", message: `${r.data.correct}/${r.data.total} correct — keep trying.` });
      }
      onChanged?.();
    } catch (e) {
      showAlert({ type: "error", title: "Error", message: e?.response?.data?.detail || "Could not submit" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: 10, gap: 14 }}>
      {qs.map((q, qi) => (
        <View key={qi}>
          <Text style={s.quizQuestion}>{qi + 1}. {q.q}</Text>
          <View style={{ gap: 6, marginTop: 6 }}>
            {(order[qi] || []).map((oi) => (
              <TouchableOpacity
                key={oi}
                onPress={() => setAnswers((a) => a.map((v, idx) => idx === qi ? oi : v))}
                style={[
                  s.quizOption,
                  answers[qi] === oi && s.quizOptionSelected,
                ]}
              >
                <View style={[s.radioOuter, answers[qi] === oi && s.radioOuterSelected]}>
                  {answers[qi] === oi && <View style={s.radioInner} />}
                </View>
                <Text style={s.quizOptionText}>{q.options[oi]}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ))}
      <TouchableOpacity
        onPress={submit}
        disabled={busy}
        style={[s.neonBtn, s.neonBtnSm, { opacity: busy ? 0.6 : 1 }]}
      >
        <Text style={s.neonBtnText}>{busy ? "Checking..." : "Submit Answers"}</Text>
      </TouchableOpacity>
    </View>
  );
});

// ─── MultiQuizItem (select-all-that-apply, graded) ────────────────────────────

const MultiQuizItem = React.memo(function MultiQuizItem({ day, item, progress, onChanged }) {
  const { showAlert } = useAlert();
  const programId = useContext(ProgramContext);
  const qs = item.questions || [];
  const [answers, setAnswers] = useState(() => qs.map(() => new Set()));
  const [order] = useState(() => qs.map((q) => shuffleIndices((q.options || []).length)));
  const [busy, setBusy] = useState(false);
  const passed = progress?.status === "completed" || progress?.status === "verified";

  const toggleOption = (qi, oi) => setAnswers((a) => a.map((set, idx) => {
    if (idx !== qi) return set;
    const next = new Set(set);
    next.has(oi) ? next.delete(oi) : next.add(oi);
    return next;
  }));

  if (passed) {
    return (
      <View style={[s.row, { marginTop: 10 }]}>
        <Ionicons name="checkmark-circle" size={16} color={PRIMARY} />
        <Text style={[s.doneText, { marginLeft: 4 }]}>Answered</Text>
      </View>
    );
  }

  const submit = async () => {
    if (answers.some((a) => a.size === 0)) {
      showAlert({ type: "warning", title: "Incomplete", message: "Answer every question first" });
      return;
    }
    setBusy(true);
    try {
      const r = await challengeApi.submitMultiQuiz(day, item.id, answers.map((set) => [...set]), programId);
      showAlert({ type: "success", title: "Recorded", message: `${r.data.correct}/${r.data.total} correct.` });
      onChanged?.();
    } catch (e) {
      showAlert({ type: "error", title: "Error", message: e?.response?.data?.detail || "Could not submit" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: 10, gap: 14 }}>
      {qs.map((q, qi) => (
        <View key={qi}>
          <Text style={s.quizQuestion}>{qi + 1}. {q.q} <Text style={{ color: "rgba(255,255,255,0.40)", fontSize: 11 }}>(select all that apply)</Text></Text>
          <View style={{ gap: 6, marginTop: 6 }}>
            {(order[qi] || []).map((oi) => {
              const selected = answers[qi].has(oi);
              return (
                <TouchableOpacity
                  key={oi}
                  onPress={() => toggleOption(qi, oi)}
                  style={[s.quizOption, selected && s.quizOptionSelected]}
                >
                  <View style={[s.checkbox, selected && s.checkboxChecked]}>
                    {selected && <Ionicons name="checkmark" size={11} color="#000" />}
                  </View>
                  <Text style={s.quizOptionText}>{q.options[oi]}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ))}
      <TouchableOpacity
        onPress={submit}
        disabled={busy}
        style={[s.neonBtn, s.neonBtnSm, { opacity: busy ? 0.6 : 1 }]}
      >
        <Text style={s.neonBtnText}>{busy ? "Checking..." : "Submit Answers"}</Text>
      </TouchableOpacity>
    </View>
  );
});

// ─── SingleChoiceItem (ungraded — any pick completes it) ──────────────────────

const SingleChoiceItem = React.memo(function SingleChoiceItem({ day, item, progress, onChanged }) {
  const { showAlert } = useAlert();
  const programId = useContext(ProgramContext);
  const opts = item.options || [];
  const [order] = useState(() => shuffleIndices(opts.length));
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const done = progress?.status === "completed" || progress?.status === "verified";

  if (done) {
    return (
      <View style={[s.row, { marginTop: 10 }]}>
        <Ionicons name="checkmark-circle" size={16} color={PRIMARY} />
        <Text style={[s.doneText, { marginLeft: 4 }]}>Done</Text>
      </View>
    );
  }

  const submit = async () => {
    if (selected === null) {
      showAlert({ type: "warning", title: "Incomplete", message: "Pick an option first" });
      return;
    }
    setBusy(true);
    try {
      await challengeApi.submitSingleChoice(day, item.id, selected, programId);
      showAlert({ type: "success", title: "Recorded", message: "Answer recorded." });
      onChanged?.();
    } catch (e) {
      showAlert({ type: "error", title: "Error", message: e?.response?.data?.detail || "Could not submit" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: 10, gap: 10 }}>
      {!!item.question && <Text style={s.quizQuestion}>{item.question}</Text>}
      <View style={{ gap: 6 }}>
        {order.map((oi) => (
          <TouchableOpacity
            key={oi}
            onPress={() => setSelected(oi)}
            style={[s.quizOption, selected === oi && s.quizOptionSelected]}
          >
            <View style={[s.radioOuter, selected === oi && s.radioOuterSelected]}>
              {selected === oi && <View style={s.radioInner} />}
            </View>
            <Text style={s.quizOptionText}>{opts[oi]}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <TouchableOpacity
        onPress={submit}
        disabled={busy}
        style={[s.neonBtn, s.neonBtnSm, { opacity: busy ? 0.6 : 1 }]}
      >
        <Text style={s.neonBtnText}>{busy ? "Saving..." : "Submit Answer"}</Text>
      </TouchableOpacity>
    </View>
  );
});

// ─── SubmissionItem ───────────────────────────────────────────────────────────

const SubmissionItem = React.memo(function SubmissionItem({ day, item, done, onChanged }) {
  const { showAlert } = useAlert();
  const programId = useContext(ProgramContext);
  const [text, setText] = useState("");
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);

  if (done) {
    return (
      <View style={[s.row, { marginTop: 10 }]}>
        <Ionicons name="checkmark-circle" size={16} color={PRIMARY} />
        <Text style={[s.doneText, { marginLeft: 4 }]}>Submitted</Text>
      </View>
    );
  }

  const pickFile = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      allowsEditing: false,
      quality: 0.85,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    const formData = new FormData();
    formData.append("files", {
      uri: asset.uri,
      type: asset.mimeType || "image/jpeg",
      name: asset.fileName || "upload.jpg",
    });
    try {
      const r = await uploadApi.upload(formData);
      setFiles((cur) => [...cur, ...(r.data.files || [])]);
    } catch {
      showAlert({ type: "error", title: "Upload failed", message: "Could not upload file" });
    }
  };

  const submit = async () => {
    if (!text.trim() && !files.length) {
      showAlert({ type: "warning", title: "Empty", message: "Add a response or upload a file" });
      return;
    }
    setBusy(true);
    try {
      await challengeApi.submitText(day, item.id, text, files.map((f) => f.path), programId);
      showAlert({ type: "success", title: "Submitted", message: "Your submission is under review." });
      onChanged?.();
    } catch (e) {
      showAlert({ type: "error", title: "Error", message: e?.response?.data?.detail || "Submission failed" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: 10 }}>
      {item.prompt && <Text style={s.itemBodyText}>{item.prompt}</Text>}
      {item.allow_text !== false && (
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Type your response..."
          placeholderTextColor="rgba(255,255,255,0.30)"
          multiline
          numberOfLines={4}
          style={s.textArea}
        />
      )}
      {item.allow_files && (
        <View style={{ marginVertical: 8 }}>
          {files.map((f, i) => (
            <Text key={i} style={s.fileChip}>{f.filename || f.path}</Text>
          ))}
          <TouchableOpacity onPress={pickFile} style={s.uploadBtn}>
            <Ionicons name="cloud-upload-outline" size={14} color="#888" />
            <Text style={s.uploadBtnText}>Add Files</Text>
          </TouchableOpacity>
        </View>
      )}
      <TouchableOpacity
        onPress={submit}
        disabled={busy}
        style={[s.neonBtn, s.neonBtnSm, { opacity: busy ? 0.6 : 1 }]}
      >
        <Text style={s.neonBtnText}>{busy ? "Submitting..." : "Submit"}</Text>
        <Ionicons name="checkmark-circle" size={14} color="#000" />
      </TouchableOpacity>
    </View>
  );
});

// ─── MilestoneItem ────────────────────────────────────────────────────────────

const MilestoneItem = React.memo(function MilestoneItem({ day, item, progress, onChanged }) {
  const { showAlert } = useAlert();
  const programId = useContext(ProgramContext);
  const [busy, setBusy] = useState(false);
  const status = progress?.status;

  const pickAndUpload = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      quality: 0.85,
    });
    if (result.canceled) return;
    setBusy(true);
    const asset = result.assets[0];
    const formData = new FormData();
    formData.append("files", {
      uri: asset.uri,
      type: asset.mimeType || "image/jpeg",
      name: asset.fileName || "proof.jpg",
    });
    try {
      const up = await uploadApi.upload(formData);
      const path = up.data.files?.[0]?.path;
      await challengeApi.submitMilestone(day, item.id, path, programId);
      showAlert({ type: "success", title: "Submitted", message: "Proof submitted — under review." });
      onChanged?.();
    } catch (err) {
      showAlert({ type: "error", title: "Error", message: err?.response?.data?.detail || "Could not submit proof" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: 10 }}>
      {item.instructions && <Text style={s.itemBodyText}>{item.instructions}</Text>}
      {status === "verified" ? (
        <View style={[s.row, { marginTop: 4 }]}>
          <Ionicons name="checkmark-circle" size={16} color={PRIMARY} />
          <Text style={[s.doneText, { marginLeft: 4 }]}>Verified · {item.points} pts</Text>
        </View>
      ) : status === "pending" ? (
        <View style={{ gap: 4, marginTop: 4 }}>
          <Text style={{ color: AMBER, fontFamily: MONO.regular, fontSize: 11, letterSpacing: 1 }}>
            ⏳ Proof under review
          </Text>
          <Text style={s.pendingText}>
            You can keep moving — this never blocks your progress. Points unlock when a mentor verifies it.
          </Text>
          <TouchableOpacity
            onPress={pickAndUpload}
            disabled={busy}
            style={[s.row, { marginTop: 4, opacity: busy ? 0.6 : 1 }]}
          >
            <Ionicons name="cloud-upload-outline" size={13} color={PRIMARY} style={{ marginRight: 5 }} />
            <Text style={s.neonLink}>{busy ? "Uploading..." : "Replace proof"}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {status === "rejected" && (
            <Text style={[s.pendingText, { color: "#fca5a5", marginBottom: 8 }]}>
              Your last proof was rejected. Please re-upload a clearer screenshot.
            </Text>
          )}
          <TouchableOpacity
            onPress={pickAndUpload}
            disabled={busy}
            style={[s.neonBtn, s.neonBtnSm, { opacity: busy ? 0.6 : 1 }]}
          >
            <Ionicons name="cloud-upload-outline" size={14} color="#000" />
            <Text style={s.neonBtnText}>{busy ? "Uploading..." : "Upload Proof"}</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
});

// ─── FormItem ─────────────────────────────────────────────────────────────────
// Pins a Forms-module Challenge Form — answers go to forms-service, not here; this item just
// fires the generic completion call afterward, same as text/pdf/external_link. Matches web
// Challenge.jsx's FormItem exactly, including reusing the shared visibleQuestions/
// pruneHiddenAnswers branching logic and QuestionInput renderer (PushFormModal.js) rather than
// a parallel implementation.

const FormItem = React.memo(function FormItem({ day, item, done, onChanged }) {
  const { showAlert } = useAlert();
  const programId = useContext(ProgramContext);
  const [form, setForm] = useState(undefined); // undefined = loading, null = failed
  const [values, setValues] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (done || !item.form_id) return;
    formsApi.get(item.form_id).then((r) => setForm(r.data)).catch(() => setForm(null));
  }, [item.form_id, done]);

  if (done) {
    return (
      <View style={[s.row, { marginTop: 10 }]}>
        <Ionicons name="checkmark-circle" size={16} color={PRIMARY} />
        <Text style={[s.doneText, { marginLeft: 4 }]}>Complete</Text>
      </View>
    );
  }
  if (!item.form_id) return <Text style={s.pendingText}>Form pending.</Text>;
  if (form === undefined) return <Text style={s.pendingText}>Loading form…</Text>;
  if (form === null) return <Text style={s.pendingText}>This form isn't available right now.</Text>;

  const shown = visibleQuestions(form.questions, values);

  const submit = async () => {
    for (const q of shown) {
      if (q.required && !values[q.id]) {
        showAlert({ type: "warning", title: "Required", message: `${q.label || "This question"} is required` });
        return;
      }
    }
    setSubmitting(true);
    try {
      await formsApi.respond(item.form_id, pruneHiddenAnswers(form.questions, values));
      await completeItem(day, item, programId, onChanged, showAlert, "Form submitted");
    } catch (e) {
      showAlert({ type: "error", title: "Error", message: e?.response?.data?.detail || "Could not submit" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={{ marginTop: 10, gap: 12 }}>
      {shown.map((q) => (
        <View key={q.id}>
          <Text style={s.quizQuestion}>
            {q.label}{q.required ? <Text style={{ color: PRIMARY }}> *</Text> : null}
          </Text>
          <View style={{ marginTop: 8 }}>
            <QuestionInput q={q} value={values[q.id]} onChange={(v) => setValues((x) => ({ ...x, [q.id]: v }))} />
          </View>
        </View>
      ))}
      <TouchableOpacity
        onPress={submit}
        disabled={submitting}
        style={[s.neonBtn, s.neonBtnSm, { opacity: submitting ? 0.6 : 1 }]}
      >
        <Text style={s.neonBtnText}>{submitting ? "Submitting..." : "Submit"}</Text>
      </TouchableOpacity>
    </View>
  );
});

// ─── DoubtBox ─────────────────────────────────────────────────────────────────

function DoubtBox({ day }) {
  const { showAlert } = useAlert();
  const programId = useContext(ProgramContext);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState(null);

  const ask = async () => {
    if (!q.trim()) {
      showAlert({ type: "warning", title: "Empty", message: "Type your question" });
      return;
    }
    setBusy(true);
    setReply(null);
    try {
      const r = await challengeApi.askDoubt(day, q, programId);
      if (r.data.resolved) {
        setReply({ resolved: true, answer: r.data.answer, video_url: r.data.video_url });
      } else {
        setReply({ resolved: false, message: r.data.message });
        setQ("");
      }
    } catch (e) {
      showAlert({ type: "error", title: "Error", message: e?.response?.data?.detail || "Could not submit" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={s.doubtBox}>
      <TouchableOpacity onPress={() => setOpen((o) => !o)} style={s.row}>
        <Ionicons name="help-circle-outline" size={16} color="rgba(255,255,255,0.70)" />
        <Text style={s.doubtToggle}>Stuck? Ask a doubt</Text>
      </TouchableOpacity>
      {open && (
        <View style={{ marginTop: 12, gap: 10 }}>
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Ask anything about this day or the challenge..."
            placeholderTextColor="rgba(255,255,255,0.30)"
            multiline
            numberOfLines={3}
            style={s.textArea}
          />
          <TouchableOpacity
            onPress={ask}
            disabled={busy}
            style={[s.neonBtn, s.neonBtnSm, { opacity: busy ? 0.6 : 1 }]}
          >
            <Text style={s.neonBtnText}>{busy ? "Sending..." : "Submit Doubt"}</Text>
          </TouchableOpacity>
          {reply && (
            <View style={[s.doubtReply, reply.resolved && s.doubtReplyResolved]}>
              {reply.resolved ? (
                <>
                  <Text style={s.doubtReplyChip}>Instant Answer</Text>
                  <Text style={s.doubtReplyText}>{reply.answer}</Text>
                  {reply.video_url && (
                    <TouchableOpacity onPress={() => Linking.openURL(reply.video_url)} style={[s.row, { marginTop: 8 }]}>
                      <Text style={s.neonLink}>Watch explainer</Text>
                      <Ionicons name="open-outline" size={12} color={PRIMARY} style={{ marginLeft: 4 }} />
                    </TouchableOpacity>
                  )}
                </>
              ) : (
                <Text style={s.doubtReplyText}>{reply.message}</Text>
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const GLASS_BORDER = "#1c1c1c";

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#050505" },
  flex: { flex: 1 },
  loadingBox: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },

  row:        { flexDirection: "row", alignItems: "center", gap: 6 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },

  // ── Header (replaces the old modal's header row + ✕ close button) ─────────
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: GLASS_BORDER,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.05)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  headerChip:  { color: PRIMARY, fontFamily: MONO.regular, fontSize: 10, letterSpacing: 2, marginBottom: 2 },
  headerTitle: { color: "#fff", fontFamily: DISPLAY.extraBold, fontSize: 18, lineHeight: 23 },
  headerDesc:  { color: "rgba(255,255,255,0.65)", fontFamily: BODY.regular, fontSize: 14, lineHeight: 22, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 4 },

  listContent: { paddingHorizontal: 18, paddingBottom: 48, paddingTop: 4 },
  emptyText:   { color: "rgba(255,255,255,0.50)", fontFamily: BODY.regular, fontSize: 13 },

  // ── Neon button ────────────────────────────────────────────────────────────
  neonBtn:     { backgroundColor: PRIMARY, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14, paddingHorizontal: 20, borderRadius: 10, marginTop: 14 },
  neonBtnSm:   { paddingVertical: 10, paddingHorizontal: 14, marginTop: 0, borderRadius: 8, gap: 6 },
  neonBtnText: { color: "#000", fontFamily: DISPLAY.bold, fontSize: 14, letterSpacing: 0.5 },

  // ── Item card ─────────────────────────────────────────────────────────────
  itemCard:      { borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.10)", backgroundColor: "rgba(255,255,255,0.02)", padding: 14 },
  itemCardDone:  { borderColor: "rgba(57,255,20,0.25)", backgroundColor: "rgba(57,255,20,0.03)" },
  itemTitle:     { color: "#fff", fontFamily: DISPLAY.bold, fontSize: 14, flex: 1 },
  reqMarker:     { color: "rgba(57,255,20,0.70)", fontFamily: MONO.regular, fontSize: 10, marginLeft: 4 },
  itemPoints:    { color: "rgba(255,255,255,0.40)", fontFamily: MONO.regular, fontSize: 10, marginRight: 6 },
  itemBadge:     { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  itemBadgeText: { fontFamily: MONO.regular, fontSize: 9, letterSpacing: 1.5 },
  itemBodyText:  { color: "rgba(255,255,255,0.85)", fontFamily: BODY.regular, fontSize: 13, lineHeight: 22, marginBottom: 10 },
  doneText:      { color: "rgba(57,255,20,0.70)", fontFamily: MONO.regular, fontSize: 11, letterSpacing: 1.5 },
  pendingText:   { color: "rgba(255,255,255,0.50)", fontFamily: BODY.regular, fontSize: 13 },
  neonLink:      { color: PRIMARY, fontFamily: MONO.regular, fontSize: 12, letterSpacing: 1.5 },

  // ── Checklist ─────────────────────────────────────────────────────────────
  checkRow:    { paddingVertical: 6, gap: 10 },
  checkbox:    { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: "#333", justifyContent: "center", alignItems: "center", flexShrink: 0 },
  checkboxChecked: { backgroundColor: PRIMARY, borderColor: PRIMARY },
  checkText:   { color: "rgba(255,255,255,0.85)", fontFamily: BODY.regular, fontSize: 13, flex: 1 },

  // ── Quiz ──────────────────────────────────────────────────────────────────
  quizQuestion:    { color: "rgba(255,255,255,0.90)", fontFamily: BODY.regular, fontSize: 13, lineHeight: 21 },
  quizOption:      { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.10)", backgroundColor: "rgba(0,0,0,0.30)" },
  quizOptionSelected: { borderColor: "rgba(57,255,20,0.50)", backgroundColor: "rgba(57,255,20,0.05)" },
  radioOuter:      { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: "#555", justifyContent: "center", alignItems: "center" },
  radioOuterSelected: { borderColor: PRIMARY },
  radioInner:      { width: 9, height: 9, borderRadius: 5, backgroundColor: PRIMARY },
  quizOptionText:  { color: "rgba(255,255,255,0.85)", fontFamily: BODY.regular, fontSize: 13 },

  // ── Submission / text area ────────────────────────────────────────────────
  textArea:    { backgroundColor: "rgba(0,0,0,0.40)", borderWidth: 1, borderColor: "rgba(255,255,255,0.10)", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: "#fff", fontFamily: BODY.regular, fontSize: 13, minHeight: 90, textAlignVertical: "top", marginBottom: 8 },
  fileChip:    { color: "rgba(255,255,255,0.70)", fontFamily: MONO.regular, fontSize: 10, backgroundColor: "rgba(255,255,255,0.05)", borderWidth: 1, borderColor: "rgba(255,255,255,0.10)", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, marginBottom: 4 },
  uploadBtn:   { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.20)", borderStyle: "dashed", alignSelf: "flex-start" },
  uploadBtnText: { color: "#888", fontFamily: MONO.regular, fontSize: 11, letterSpacing: 1.5 },

  // ── Doubt box ─────────────────────────────────────────────────────────────
  doubtBox:          { marginTop: 8, paddingTop: 16, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.10)" },
  doubtToggle:       { color: "rgba(255,255,255,0.70)", fontFamily: MONO.regular, fontSize: 11, letterSpacing: 2, marginLeft: 6 },
  doubtReply:        { borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.10)", backgroundColor: "rgba(255,255,255,0.02)", padding: 12 },
  doubtReplyResolved:{ borderColor: "rgba(57,255,20,0.25)", backgroundColor: "rgba(57,255,20,0.04)" },
  doubtReplyChip:    { color: PRIMARY, fontFamily: MONO.regular, fontSize: 9, letterSpacing: 2, marginBottom: 6 },
  doubtReplyText:    { color: "rgba(255,255,255,0.85)", fontFamily: BODY.regular, fontSize: 13, lineHeight: 21 },
});
