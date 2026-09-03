import React, {
  useState, useEffect, useRef, useCallback,
} from "react";
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  Animated, RefreshControl,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";

import ScreenLayout from "../components/common/ScreenLayout";
import { PRIMARY } from "../components/auth/AuthStyles";
import { DISPLAY, MONO, BODY } from "../src/theme/typography";
import { useAuth } from "../src/hooks/useAuth";
import { challengeApi } from "../src/api/challenge";
import { useAlert } from "../src/context/AlertContext";
import ChallengeLanding from "../components/challenge/ChallengeLanding";
import GenericProgramUnlock from "../components/challenge/GenericProgramUnlock";
import ExpiryWarningBanner from "../components/challenge/ExpiryWarningBanner";
import {
  ProgramExpired,
  AccessBlocked,
  ChallengeMaintenance,
} from "../components/challenge/ChallengeAccessState";
import PushFormModal from "../components/challenge/PushFormModal";
import AmbientGlow from "../components/common/AmbientGlow";
import { APP_ROUTES } from "../src/constants/routes";

// ─── Constants ────────────────────────────────────────────────────────────────

const AMBER = "#F5B43C";
const DONE_STATUSES = ["completed", "verified", "pending"];

// Exactly matches web DAY_META
const DAY_META = {
  1:  { skills: ["Market Structure Reading"], hook: "Where it all begins — read the market before you touch it." },
  2:  { skills: ["Edge Definition"], hook: "The one setup that separates specialists from generalists." },
  3:  { skills: ["Risk Sizing", "Stop-Loss Discipline"], hook: "Why position size — not the market — decides if you survive." },
  4:  { skills: ["Trade Planning"], hook: "The 1-page plan that ends impulsive trading." },
  5:  { skills: ["Pre-Market Routine"], hook: "The 30-minute ritual champions run before every open." },
  6:  { skills: ["Journaling Discipline"], hook: "The habit 90% of traders skip — and regret." },
  7:  { skills: ["Self-Review"], hook: "Week 1 verdict: find the leak quietly draining your account." },
  8:  { skills: ["Setup Selection"], hook: "How waiting for A+ setups silently doubles your edge." },
  9:  { skills: ["Cutting Losers Fast"], hook: "Why 'hope' is the most expensive word in trading." },
  10: { skills: ["Letting Winners Run"], hook: "The mistake that wipes out 80% of beginners' gains." },
  11: { skills: ["Loss Psychology", "Risk Discipline"], hook: "Prove your risk discipline — your first live checkpoint." },
  12: { skills: ["Position Sizing Mastery"], hook: "Right size = calm. Wrong size = panic exits." },
  13: { skills: ["Revenge-Trade Control"], hook: "The urge after a loss that destroys accounts overnight." },
  14: { skills: ["Discipline Auditing"], hook: "Audit your discipline, not just your P&L." },
  15: { skills: ["Conviction Building"], hook: "Where real conviction comes from — and it isn't hope." },
  16: { skills: ["Reactive Execution"], hook: "Stop predicting. Start reacting to what's actually there." },
  17: { skills: ["Trading Mindfulness"], hook: "Calm trader, calm equity curve." },
  18: { skills: ["Consistency Habit"], hook: "The boring habit that compounds into unstoppable consistency." },
  19: { skills: ["Stats Analysis"], hook: "The numbers that don't lie about your real edge." },
  20: { skills: ["Mindful Scaling"], hook: "Earn the right to size up — and the rules to do it safely." },
  21: { skills: ["Trader Identity", "90-Day Vision"], hook: "Meet the trader you've become — and go live." },
};
const SKILLS_TOTAL = Object.values(DAY_META).reduce((n, m) => n + (m.skills?.length || 0), 0);

// ─── Count-up hook (matches web useCountUp) ───────────────────────────────────
function useCountUp(target, duration = 1100) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    const to = Number(target) || 0;
    let id;
    const start = Date.now();
    const tick = () => {
      const p = Math.min(1, (Date.now() - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(to * eased));
      if (p < 1) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [target, duration]);
  return val;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isMilestoneDay(lesson) {
  return (lesson.items || []).some((it) => it.type === "milestone");
}
function milestoneTitle(lesson) {
  return (lesson.items || []).find((it) => it.type === "milestone")?.title || `Day ${lesson.day} milestone`;
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function ChallengeScreen({ navigation, route }) {
  const { user, checkAuth, hasChallengeAccess, setUser } = useAuth();
  const { showAlert, showConfirm } = useAlert();
  const [refreshing, setRefreshing] = useState(false);

  // Route has no programId param for the default (bottom-tab) entry — defaults to the legacy
  // 21-Day Challenge, same as every existing nav target already points at. A drawer "other active
  // program" link (see AppDrawer.js's extraPrograms) passes { programId } to reuse this exact same
  // screen, mirroring web's /dashboard/programs/:programId reusing the same <Challenge/> route.
  const programId = route?.params?.programId || "21-day-challenge";
  const isLegacyChallenge = programId === "21-day-challenge";
  // Web's NavLink highlights a drawer/sidebar link by comparing the current URL path
  // (/dashboard/challenge vs /dashboard/programs/:id) — mobile has no URL, so this composite key
  // (plain "ChallengeScreen" for the legacy program, "ChallengeScreen:<id>" for any other) lets
  // AppDrawer.js tell which exact program link is active, matching web's route-aware highlighting
  // without changing navigation or the drawer's visuals.
  const screenIdentity = isLegacyChallenge ? "ChallengeScreen" : `ChallengeScreen:${programId}`;

  // Pulse animation for current day card
  const pulseAnim = useRef(new Animated.Value(0.7)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 1000, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 0.7, duration: 1000, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["challengeLessons", programId],
    queryFn: () => challengeApi.lessons(programId).then((r) => r.data),
  });

  // Caches this program's access_status onto the shared user object so OverviewScreen and
  // JournalScreen can react to an expired/blocked default-program grant without a fetch of their
  // own — mirrors web's Challenge.jsx:180-181 exactly, including the same "only the default
  // program" scope (other programs don't share a single global "challenge_unlocked"-style flag to
  // attach to). This is a client-side cache populated opportunistically by visiting this screen,
  // not a fresh per-request check — same caveat web's own ProtectedRoute.jsx documents.
  useEffect(() => {
    if (isLegacyChallenge && data?.access_status) {
      setUser((prev) => (prev ? { ...prev, access_status: data.access_status } : prev));
    }
  }, [isLegacyChallenge, data?.access_status, setUser]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  }, [refetch]);

  // P15.23 Task 3A/3D — was setActiveLesson(lesson), opening the old Modal-based DayModal; now
  // pushes a real full-screen navigation route instead (registered in AppStack.js). Only the
  // small, serializable {programId, day} pair is passed — ChallengeLessonScreen re-reads the
  // lesson itself from the shared react-query cache (queryKey: ["challengeLessons", programId]).
  // Wrapped in useCallback (and declared here, above every early return, to satisfy the rules of
  // hooks) so it's a stable reference — passed down to the now React.memo'd DayCard below as
  // `onOpen`, it must not change identity every render or it would defeat that memoization.
  const openLesson = useCallback((lesson, lockReason) => {
    if (lockReason) {
      showAlert({ type: "warning", title: "Locked", message: lockReason });
      return;
    }
    navigation.navigate(APP_ROUTES.CHALLENGE_LESSON, { programId, day: lesson.day });
  }, [showAlert, navigation, programId]);

  // ── Loading ───────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <ScreenLayout screenName={screenIdentity} navigation={navigation}>
        <SafeAreaView style={styles.loadingBox}>
          <Text style={styles.loadingText}>Loading...</Text>
        </SafeAreaView>
      </ScreenLayout>
    );
  }

  if (!data) return null;

  // Mirrors web Challenge.jsx exactly: maintenance short-circuits before any access-status check,
  // since a maintenance response has no unlocked/days/etc. fields at all — checking it after would
  // misread the missing `unlocked` as "never purchased."
  if (data.maintenance) {
    return (
      <ScreenLayout screenName={screenIdentity} navigation={navigation}>
        <ChallengeMaintenance reason={data.reason} />
      </ScreenLayout>
    );
  }

  // Mirror web: access_status distinguishes *why* it's not accessible. Absent entirely means
  // never purchased (buy screen below); "expired"/"blocked" mean it WAS unlocked and has since
  // lapsed, which needs a different screen than "here's the price."
  if (!data.unlocked) {
    if (data.access_status === "expired") {
      return (
        <ScreenLayout screenName={screenIdentity} navigation={navigation}>
          <ProgramExpired programName={data.program_name} navigation={navigation} />
        </ScreenLayout>
      );
    }
    if (data.access_status === "blocked") {
      return (
        <ScreenLayout screenName={screenIdentity} navigation={navigation}>
          <AccessBlocked
            selfRenewalAllowed={data.self_renewal_allowed !== false}
            navigation={navigation}
          />
        </ScreenLayout>
      );
    }
    // Never purchased. The legacy Challenge has its own dedicated VSL landing screen — mobile shows
    // it directly rather than a router redirect (no public-web route concept to redirect to). Any
    // other program (Mentorship Program, future courses) has no such landing yet, so it gets a
    // generic unlock/checkout screen instead — matches web's GenericProgramUnlock exactly.
    if (isLegacyChallenge) {
      return (
        <ScreenLayout screenName={screenIdentity} navigation={navigation}>
          <ChallengeLanding
            data={data}
            onPurchased={async () => { await checkAuth(); await refetch(); }}
          />
        </ScreenLayout>
      );
    }
    return (
      <ScreenLayout screenName={screenIdentity} navigation={navigation}>
        <GenericProgramUnlock
          data={data}
          programId={programId}
          onPurchased={async () => { await checkAuth(); await refetch(); }}
        />
      </ScreenLayout>
    );
  }

  // ── Derived values (mirrors web exactly) ──────────────────────────────────
  const ip = data.item_progress || {};

  const total        = data.total_days || data.lessons?.length || 21;
  const pct          = data.progress_percent || 0;
  const completedDays = new Set(data.completed_days || []);
  const lockedSet    = new Set(data.locked_days || []);
  const currentDay   = data.unlocked
    ? data.lessons?.find((l) => !lockedSet.has(l.day) && !completedDays.has(l.day))?.day ?? null
    : null;
  const previewDay   = currentDay ? data.lessons?.find((l) => l.day === currentDay + 1) : null;
  const currentLesson = currentDay ? data.lessons?.find((l) => l.day === currentDay) : null;
  const doneCount    = data.completed_days?.length || 0;
  const skillsUnlocked = (data.lessons || []).reduce(
    (acc, l) => acc + (completedDays.has(l.day) ? (DAY_META[l.day]?.skills?.length || 0) : 0),
    0
  );
  const milestoneDays = (data.lessons || [])
    .filter(isMilestoneDay)
    .map((l) => ({ day: l.day, title: milestoneTitle(l) }));

  const stageText =
    pct < 33
      ? "The first week breaks most people. Don't be most people."
      : pct < 75
      ? "You've outlasted the quitters. Most never get this far."
      : "You're closer to your first withdrawal than 90% of traders ever get.";

  const momentumText = data.unlocked
    ? doneCount === 0
      ? "Day one starts now. Every trader you admire started exactly here."
      : `Day ${doneCount} down. Quitters quit before this point — you're still standing.`
    : "You've lost money before. The next 21 days decide: a lesson, or a pattern.";

  // ── Render ────────────────────────────────────────────────────────────────
  // P15.23 Task 3B — was a ScrollView with a plain `.map()` day list nested inside it (only
  // low-impact at ~21 rows per P15.22's findings, but the phase explicitly asks for "one parent
  // scroll controller, preferred FlatList" wherever a scroll container remains). Converted to a
  // single FlatList: everything above the day list (hero, today's-move card, stats, transformation
  // bar, certificate banners) now renders once via ListHeaderComponent, and each day card is a
  // memoized DayCard rendered via renderItem — the only list here that ever needed virtualization.
  return (
    <ScreenLayout screenName={screenIdentity} navigation={navigation}>
      <FlatList
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={PRIMARY} colors={[PRIMARY]} />
        }
        data={data.lessons || []}
        keyExtractor={(lesson) => String(lesson.day)}
        renderItem={renderDayItem}
        ItemSeparatorComponent={DaySeparator}
        ListHeaderComponent={
        <View style={styles.listHeaderWrap}>

        <ExpiryWarningBanner
          cutoffAt={data.cutoff_at}
          cutoffReason={data.cutoff_reason}
          accessStatus={data.access_status}
          warningDays={data.expiry_warning_days}
        />

        {/* ══════════════════════════════════════════════════════════════════
            HERO — LEFT: emotional copy
        ════════════════════════════════════════════════════════════════== */}
        <View style={styles.heroLeft}>
          {/* Zap chip — Challenge-specific stake line, only for the legacy Challenge (matches web) */}
          {isLegacyChallenge && (
            <View style={styles.row}>
              <Ionicons name="flash-outline" size={13} color={PRIMARY} />
              <Text style={styles.heroStake}>
                Most people blow their account in week one.{"\n"}You won't be most people.
              </Text>
            </View>
          )}

          {/* H1 — matches web text-4xl sm:text-5xl; other programs show their own name instead */}
          {isLegacyChallenge ? (
            <Text style={styles.heroH1}>
              <Text style={styles.heroH1Green}>21 days </Text>
              <Text style={styles.heroH1White}>that decide your future.</Text>
            </Text>
          ) : (
            <Text style={styles.heroH1}>
              <Text style={styles.heroH1White}>{data.program_name || programId}</Text>
            </Text>
          )}
          {!isLegacyChallenge && !!data.program_description && (
            <Text style={styles.heroProof}>{data.program_description}</Text>
          )}

          {/* Momentum badge (Flame icon + contextual text) */}
          <View style={styles.momentumBadge}>
            <Ionicons name="flame" size={16} color={PRIMARY} />
            <Text style={styles.momentumText}>{momentumText}</Text>
          </View>

          {/* Proof strip — only when unlocked */}
          {data.unlocked && (
            <Text style={styles.heroProof}>
              {data.streak || 0} days you showed up{"  ·  "}{isLegacyChallenge ? `${pct}% to your first withdrawal` : `${pct}% complete`}
            </Text>
          )}
        </View>

        {/* ══════════════════════════════════════════════════════════════════
            HERO — RIGHT: action anchor (3 states)
        ════════════════════════════════════════════════════════════════== */}

        {/* STATE A: Today's move */}
        {data.unlocked && currentLesson && (
          <Animated.View style={[styles.todayCard, { opacity: pulseAnim }]}>
            {/* Ambient glow — SVG radial gradient from top-right corner, matching web blur-3xl orb */}
            <AmbientGlow position="topRight" size={180} opacity={0.08} color={PRIMARY} />
            {/* Chip */}
            <View style={styles.row}>
              <Ionicons name="flash-outline" size={11} color={PRIMARY} />
              <Text style={styles.todayChip}>Your move today</Text>
            </View>
            {/* Day number */}
            <View style={[styles.row, { alignItems: "flex-end", marginTop: 8, marginBottom: 4 }]}>
              <Text style={styles.todayDayNum}>{String(currentDay).padStart(2, "0")}</Text>
              <Text style={styles.todayDayOf}> / {total}</Text>
            </View>
            {/* Lesson title */}
            <Text style={styles.todayTitle}>{currentLesson.title}</Text>
            {/* Streak copy */}
            <Text style={styles.todayCopy}>
              {doneCount === 0
                ? "The version of you that quits never even starts. Begin."
                : `${doneCount} days straight. Don't break the chain.`}
            </Text>
            {/* CTA */}
            <TouchableOpacity
              style={styles.neonBtn}
              onPress={() => openLesson(currentLesson, null)}
            >
              <Text style={styles.neonBtnText}>Continue Day {currentDay}</Text>
              <Ionicons name="arrow-forward" size={17} color="#000" />
            </TouchableOpacity>
            {/* Next-day lock preview */}
            {previewDay && (
              <View style={[styles.row, { marginTop: 10, gap: 6, alignItems: "flex-start" }]}>
                <Ionicons name="lock-closed-outline" size={13} color="rgba(255,255,255,0.45)" style={{ marginTop: 2 }} />
                <Text style={styles.nextLockText}>
                  Day {previewDay.day} stays locked until you finish today.{" "}
                  {isLegacyChallenge ? DAY_META[previewDay.day]?.hook : ""}
                </Text>
              </View>
            )}
          </Animated.View>
        )}

        {/* STATE B: All done */}
        {data.unlocked && !currentLesson && (
          <View style={styles.glassDark}>
            <Ionicons name="trophy" size={36} color={PRIMARY} />
            <Text style={[styles.todayTitle, { marginTop: 12 }]}>You finished what 90% quit.</Text>
            <Text style={styles.todayCopy}>
              The discipline is yours now — nobody can take it back. Keep logging. Keep withdrawing.
            </Text>
          </View>
        )}


        {/* ══════════════════════════════════════════════════════════════════
            STATS STRIP [if unlocked] — 2×2 grid matching web grid-cols-4
        ════════════════════════════════════════════════════════════════== */}
        {data.unlocked && (
          <View style={styles.statsGrid}>
            <StatCard icon="flame" label="Days You Showed Up" value={data.streak || 0} />
            <StatCard
              icon="sparkles"
              label={isLegacyChallenge ? "Discipline Points" : "Points Earned"}
              sub={isLegacyChallenge ? "Most quit by day 5. You're earning what they didn't." : ""}
              value={data.earned_points || 0}
            />
            <StatCard icon="trophy" label={isLegacyChallenge ? "Proof You're Different" : "Days Completed"} value={doneCount} suffix={`/${total}`} />
            {isLegacyChallenge && (
              <StatCard icon="medal" label="Edge You've Built" value={skillsUnlocked} suffix={` of ${SKILLS_TOTAL}`} accent="amber" />
            )}
          </View>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TRANSFORMATION BAR [if unlocked]
        ════════════════════════════════════════════════════════════════== */}
        {data.unlocked && (
          <View style={styles.glassCard}>
            {/* Header */}
            <View style={styles.rowBetween}>
              <Text style={styles.barLabel}>Your Transformation</Text>
              <Text style={styles.barPct}>{pct}%</Text>
            </View>

            {/* Progress bar with milestone markers */}
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { width: `${Math.max(pct, 1.5)}%` }]} />
              {milestoneDays.map((m) => {
                const leftPct = Math.min(96, Math.max(2, (m.day / total) * 100));
                const reached = completedDays.has(m.day);
                return (
                  <View key={m.day} style={[styles.milestoneMarker, { left: `${leftPct}%` }]}>
                    <View style={[styles.milestoneCircle, reached && styles.milestoneCircleReached]}>
                      <Ionicons name="flag" size={10} color={reached ? "#000" : AMBER} />
                    </View>
                  </View>
                );
              })}
            </View>

            {/* Stage copy */}
            <Text style={styles.barStageCopy}>{stageText}</Text>
            <View style={[styles.row, { marginTop: 6 }]}>
              <Ionicons name="flag" size={12} color={`${AMBER}bb`} />
              <Text style={styles.barHint}> Tap a flag — that's a checkpoint most never reach</Text>
            </View>
          </View>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            CERTIFICATE BANNER [if certificate.ready]
        ════════════════════════════════════════════════════════════════== */}
        {data.unlocked && data.certificate?.ready && (
          <View style={[styles.glassCard, { borderColor: "rgba(57,255,20,0.40)" }]}>
            <View style={styles.row}>
              <Ionicons name="trophy" size={28} color={PRIMARY} />
              <View style={{ marginLeft: 12 }}>
                <Text style={styles.certTitle}>
                  {isLegacyChallenge ? "Challenge Complete 🎉" : `${data.program_name || "Program"} Complete 🎉`}
                </Text>
                <Text style={styles.certCopy}>
                  Every required item & milestone is verified.{isLegacyChallenge ? " You finished the 21-Day Transformation." : ""}
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* CERTIFICATE PENDING */}
        {data.unlocked && !data.certificate?.ready &&
          (data.certificate?.outstanding?.length || 0) > 0 &&
          doneCount >= total && (
          <View style={[styles.glassCard, { borderColor: "rgba(245,180,60,0.25)" }]}>
            <Text style={styles.certPendingChip}>Almost there</Text>
            <Text style={styles.certCopy}>
              Your certificate unlocks once these are verified:{" "}
              {data.certificate.outstanding.map((o) => `Day ${o.day} · ${o.item}`).join(" · ")}
            </Text>
          </View>
        )}

        </View>
        }
      />

      {/* PushFormModal — global overlay equivalent (web: DashboardLayout) */}
      <PushFormModal />

    </ScreenLayout>
  );

  // ── Day list renderItem — extracted below the JSX return for readability, but it's really
  // just this closure: DayCard itself does the heavy lifting and is React.memo'd. ──────────────
  function renderDayItem({ item: lesson }) {
    const dayLocked = (data.locked_days || []).includes(lesson.day);
    const locked = !data.unlocked || dayLocked;
    const lockReason = !data.unlocked
      ? "Purchase challenge to unlock"
      : dayLocked
      ? `Finish the required tasks on Day ${lesson.day - 1} to unlock`
      : "";
    return (
      <DayCard
        lesson={lesson}
        isLegacyChallenge={isLegacyChallenge}
        locked={locked}
        lockReason={lockReason}
        done={completedDays.has(lesson.day)}
        isCurrent={lesson.day === currentDay}
        itemProgressForDay={ip[String(lesson.day)] || {}}
        onOpen={openLesson}
      />
    );
  }
}

function DaySeparator() {
  return <View style={{ height: 8 }} />;
}

// ─── DayCard ──────────────────────────────────────────────────────────────────
// P15.23 Task 3D — React.memo so pull-to-refresh / a same-screen re-render (e.g. `refreshing`
// state toggling) doesn't re-render every day card: react-query's default structural sharing
// keeps each unaffected lesson's object reference (and its item_progress sub-object) identical
// across a refetch, so only the day whose progress actually changed re-renders.
const DayCard = React.memo(function DayCard({
  lesson, isLegacyChallenge, locked, lockReason, done, isCurrent, itemProgressForDay, onOpen,
}) {
  const milestone   = isMilestoneDay(lesson);
  const meta        = isLegacyChallenge ? (DAY_META[lesson.day] || {}) : {};
  const skill       = meta.skills?.[0];
  const totalItems  = (lesson.items || []).length;
  const doneItems   = (lesson.items || []).filter((it) =>
    DONE_STATUSES.includes(itemProgressForDay[it.id]?.status)
  ).length;
  const accentColor = milestone ? AMBER : PRIMARY;

  // Card border/bg (matches web 4 states)
  let cardStyle;
  if (isCurrent) {
    cardStyle = milestone
      ? [styles.dayCard, styles.dayCardCurrentAmber]
      : [styles.dayCard, styles.dayCardCurrentGreen];
  } else if (done) {
    cardStyle = milestone
      ? [styles.dayCard, styles.dayCardDoneAmber]
      : [styles.dayCard, styles.dayCardDoneGreen];
  } else if (locked) {
    cardStyle = milestone
      ? [styles.dayCard, styles.dayCardLockedAmber]
      : [styles.dayCard, styles.dayCardLocked];
  } else {
    cardStyle = milestone
      ? [styles.dayCard, styles.dayCardOpenAmber]
      : [styles.dayCard, styles.dayCardOpen];
  }

  return (
    <TouchableOpacity
      onPress={() => onOpen(lesson, lockReason)}
      activeOpacity={locked ? 1 : 0.82}
      style={cardStyle}
    >
      {/* LEFT: Day number box */}
      <View style={[
        styles.dayNumBox,
        (done || isCurrent) && { borderColor: `${accentColor}55`, backgroundColor: `${accentColor}10` },
        !(done || isCurrent) && milestone && { borderColor: `${AMBER}33` },
      ]}>
        {/* Milestone trophy badge overlay */}
        {milestone && (
          <View style={styles.milestoneBadge}>
            <Ionicons name="trophy" size={12} color={AMBER} />
          </View>
        )}
        <Text style={styles.dayLabel}>DAY</Text>
        <Text style={[styles.dayNum, { color: (done || isCurrent || milestone) ? accentColor : "#fff" }]}>
          {String(lesson.day).padStart(2, "0")}
        </Text>
      </View>

      {/* CENTER: badge row + title + description */}
      <View style={styles.dayCenter}>
        {/* Badge row — matches web flex-wrap exactly */}
        <View style={styles.dayBadgeRow}>
          {milestone ? (
            <View style={[styles.badge, { borderColor: `${AMBER}44`, backgroundColor: `${AMBER}18` }]}>
              <Ionicons name="flag" size={9} color={AMBER} />
              <Text style={[styles.badgeText, { color: AMBER }]}>Milestone</Text>
            </View>
          ) : (
            <Text style={styles.itemCountText}>
              {totalItems} item{totalItems === 1 ? "" : "s"}
            </Text>
          )}
          {isCurrent && (
            <View style={[styles.badge, { borderColor: `${accentColor}55`, backgroundColor: `${accentColor}18` }]}>
              <Ionicons name="flash-outline" size={9} color={accentColor} />
              <Text style={[styles.badgeText, { color: accentColor }]}>Start now</Text>
            </View>
          )}
          {done && (
            <View style={[styles.badge, { borderColor: `${accentColor}44`, backgroundColor: `${accentColor}18` }]}>
              <Text style={[styles.badgeText, { color: accentColor }]}>Completed</Text>
            </View>
          )}
          {done && skill && (
            <View style={styles.skillChip}>
              <Ionicons name="medal-outline" size={9} color={AMBER} />
              <Text style={styles.skillChipText}>+ {skill}</Text>
            </View>
          )}
          {locked && !isCurrent && (
            <View style={styles.lockedChip}>
              <Ionicons name="lock-closed-outline" size={9} color="#888" />
              <Text style={styles.lockedChipText}>Locked</Text>
            </View>
          )}
          {!locked && !done && !isCurrent && doneItems > 0 && (
            <View style={styles.lockedChip}>
              <Text style={styles.lockedChipText}>{doneItems}/{totalItems} done</Text>
            </View>
          )}
        </View>

        {/* Title */}
        <Text style={[styles.dayTitle, locked && !milestone && { color: "rgba(255,255,255,0.70)" }]}>
          {lesson.title}
        </Text>

        {/* Description / locked hook */}
        {locked ? (
          <Text style={styles.lockedHook}>
            {meta.hook || `Unlocks after Day ${lesson.day - 1}.`}
            {lesson.day > 1 && (
              <Text style={{ color: "rgba(255,255,255,0.35)" }}> · Unlocks after Day {lesson.day - 1}</Text>
            )}
          </Text>
        ) : (
          lesson.description ? (
            <Text style={styles.dayDesc} numberOfLines={2}>{lesson.description}</Text>
          ) : null
        )}
      </View>

      {/* RIGHT: status indicator */}
      <View style={styles.dayRight}>
        {done ? (
          <Ionicons name="checkmark-circle" size={28} color={accentColor} />
        ) : isCurrent ? (
          <View style={styles.row}>
            <Text style={[styles.dayRightText, { color: accentColor }]}>Start</Text>
            <Ionicons name="arrow-forward" size={14} color={accentColor} />
          </View>
        ) : locked ? (
          <Ionicons name="lock-closed-outline" size={22} color="#555" />
        ) : (
          <View style={styles.row}>
            <Text style={styles.dayRightText}>Open</Text>
            <Ionicons name="chevron-forward" size={14} color="#fff" />
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
});

// ─── StatCard (matches web StatCard with count-up) ────────────────────────────

function StatCard({ icon, label, value, suffix = "", sub = "", accent = "green" }) {
  const n = useCountUp(value);
  const accentColor = accent === "amber" ? AMBER : PRIMARY;
  return (
    <View style={styles.statCard}>
      <View style={{ flex: 1 }}>
        <View style={styles.row}>
          <Text style={[styles.statValue, { color: accent === "amber" ? AMBER : "#fff" }]}>{n}</Text>
          {!!suffix && <Text style={styles.statSuffix}>{suffix}</Text>}
        </View>
        <Text style={styles.statLabel}>{label}</Text>
        {!!sub && <Text style={styles.statSub}>{sub}</Text>}
      </View>
      <View style={styles.statIconWrap}>
        <View style={[styles.statIconGlow, { backgroundColor: accentColor }]} />
        <Ionicons name={icon} size={32} color={accentColor} />
      </View>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const GLASS_BG    = "#0d0d0d";
const GLASS_BORDER = "#1c1c1c";
const HIGHLIGHT   = "rgba(255,255,255,0.08)";

const styles = StyleSheet.create({
  scroll:      { flex: 1, backgroundColor: "#050505" },
  // P15.23 Task 3B — no `gap` here anymore: the old ScrollView's contentContainerStyle used
  // gap:16 to space its top-level sections apart, but those sections are now all one single
  // ListHeaderComponent element (see listHeaderWrap below, which owns that gap itself) followed
  // by FlatList-rendered day-card items (spaced via DaySeparator) — putting gap here too would
  // double up the spacing between the header and the first day card.
  content:     { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 48 },
  // Wraps every pre-day-list section (hero, today's-move card, stats, transformation bar,
  // certificate banners) inside ListHeaderComponent. gap:16 reproduces the old ScrollView's
  // inter-section spacing; paddingBottom:16 reproduces the old spacing between that last section
  // and the first day card (day-to-day spacing itself now comes from DaySeparator, 8px).
  listHeaderWrap: { gap: 16, paddingBottom: 16 },
  loadingBox:  { flex: 1, justifyContent: "center", alignItems: "center" },
  loadingText: { color: "rgba(255,255,255,0.60)", fontFamily: MONO.regular, fontSize: 11, letterSpacing: 3 },

  row:         { flexDirection: "row", alignItems: "center", gap: 6 },
  rowBetween:  { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },

  // ── Hero left ─────────────────────────────────────────────────────────────
  heroLeft:      { gap: 14 },
  heroStake:     { color: "rgba(57,255,20,0.85)", fontFamily: MONO.regular, fontSize: 10, letterSpacing: 2, lineHeight: 18, flex: 1 },
  heroH1:        { fontFamily: DISPLAY.extraBold, fontSize: 34, lineHeight: 40, letterSpacing: -0.5 },
  heroH1Green:   { color: PRIMARY, textShadowColor: "rgba(57,255,20,0.45)", textShadowRadius: 11 },
  heroH1White:   { color: "#fff", textShadowColor: "rgba(255,255,255,0.32)", textShadowRadius: 11 },
  momentumBadge: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderWidth: 1, borderColor: "rgba(57,255,20,0.30)", backgroundColor: "rgba(57,255,20,0.06)", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12 },
  momentumText:  { color: "rgba(255,255,255,0.85)", fontFamily: BODY.regular, fontSize: 13, lineHeight: 21, flex: 1 },
  heroProof:     { color: "rgba(255,255,255,0.40)", fontFamily: MONO.regular, fontSize: 10, letterSpacing: 2 },

  // ── Today's move card ─────────────────────────────────────────────────────
  todayCard: {
    backgroundColor: GLASS_BG,
    borderWidth: 1.5,
    borderColor: "rgba(57,255,20,0.60)",
    borderRadius: 18,
    padding: 20,
    overflow: "hidden",
  },
  todayChip:     { color: PRIMARY, fontFamily: MONO.regular, fontSize: 10, letterSpacing: 2 },
  // P15.21 Task 2: web's mobile-breakpoint size is text-5xl (48px), not the desktop
  // sm:text-6xl this 58px was likely matched against. Weight/shadow/spacing left unchanged.
  todayDayNum:   { color: PRIMARY, fontFamily: MONO.bold, fontSize: 48, lineHeight: 62, textShadowColor: "rgba(57,255,20,0.45)", textShadowRadius: 12 },
  todayDayOf:    { color: "rgba(255,255,255,0.35)", fontFamily: DISPLAY.regular, fontSize: 16, marginBottom: 8 },
  todayTitle:    { color: "#fff", fontFamily: DISPLAY.extraBold, fontSize: 20, lineHeight: 26, marginTop: 6 },
  todayCopy:     { color: "rgba(255,255,255,0.60)", fontFamily: BODY.regular, fontSize: 13, lineHeight: 21, marginTop: 6 },
  nextLockText:  { color: "rgba(255,255,255,0.45)", fontFamily: BODY.regular, fontSize: 12, lineHeight: 19, flex: 1 },

  // ── Glass card (all states that aren't today's move) ─────────────────────
  glassDark: {
    backgroundColor: GLASS_BG,
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.30)",
    borderRadius: 18,
    padding: 20,
    overflow: "hidden",
  },
  glassCard: {
    backgroundColor: GLASS_BG,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    borderTopColor: HIGHLIGHT,
    borderRadius: 18,
    padding: 18,
  },

  // ── Neon button (primary CTA) ─────────────────────────────────────────────
  neonBtn:     { backgroundColor: PRIMARY, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14, paddingHorizontal: 20, borderRadius: 10, marginTop: 14 },
  neonBtnText: { color: "#000", fontFamily: DISPLAY.bold, fontSize: 14, letterSpacing: 0.5 },

  // ── Stats strip ───────────────────────────────────────────────────────────
  statsGrid:    { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  statCard:     { width: "47.5%", backgroundColor: GLASS_BG, borderWidth: 1, borderColor: GLASS_BORDER, borderTopColor: HIGHLIGHT, borderRadius: 16, padding: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  statValue:    { fontFamily: MONO.bold, fontSize: 36, lineHeight: 40, color: "#fff" },
  statSuffix:   { color: "rgba(255,255,255,0.30)", fontFamily: MONO.bold, fontSize: 16, marginLeft: 2, marginBottom: 4, alignSelf: "flex-end" },
  statLabel:    { color: "rgba(255,255,255,0.55)", fontFamily: MONO.regular, fontSize: 8, letterSpacing: 2, marginTop: 6, lineHeight: 13 },
  statSub:      { color: "rgba(255,255,255,0.40)", fontFamily: BODY.regular, fontSize: 9, lineHeight: 14, marginTop: 4 },
  statIconWrap: { position: "relative", alignItems: "center", justifyContent: "center" },
  statIconGlow: { position: "absolute", width: 60, height: 60, borderRadius: 30, opacity: 0.25 },

  // ── Transformation bar ────────────────────────────────────────────────────
  barLabel:     { color: "rgba(255,255,255,0.50)", fontFamily: MONO.regular, fontSize: 10, letterSpacing: 2 },
  barPct:       { color: PRIMARY, fontFamily: MONO.bold, fontSize: 22 },
  barTrack:     { height: 24, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.06)", borderWidth: 1, borderColor: "rgba(255,255,255,0.10)", overflow: "visible", marginVertical: 10, position: "relative" },
  barFill:      { position: "absolute", top: 0, bottom: 0, left: 0, borderRadius: 12, background: "linear-gradient(90deg, #2bd40f, #39FF14)", backgroundColor: PRIMARY, shadowColor: PRIMARY, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.55, shadowRadius: 10 },
  milestoneMarker: { position: "absolute", top: "50%", marginTop: -12, marginLeft: -12, zIndex: 10 },
  milestoneCircle: { width: 24, height: 24, borderRadius: 12, backgroundColor: "#000", borderWidth: 2, borderColor: `${AMBER}aa`, justifyContent: "center", alignItems: "center", shadowColor: AMBER, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 6 },
  milestoneCircleReached: { backgroundColor: AMBER, borderColor: AMBER },
  barStageCopy: { color: "rgba(255,255,255,0.55)", fontFamily: BODY.regular, fontSize: 12, lineHeight: 20, marginTop: 4 },
  barHint:      { color: "rgba(255,255,255,0.35)", fontFamily: MONO.regular, fontSize: 10, letterSpacing: 1, marginLeft: 2 },

  // ── Certificate ───────────────────────────────────────────────────────────
  certTitle:     { color: "#fff", fontFamily: DISPLAY.extraBold, fontSize: 18, marginBottom: 4 },
  certCopy:      { color: "rgba(255,255,255,0.60)", fontFamily: BODY.regular, fontSize: 13, lineHeight: 21 },
  certPendingChip: { color: AMBER, fontFamily: MONO.regular, fontSize: 9, letterSpacing: 2, marginBottom: 6 },

  // ── Day list ──────────────────────────────────────────────────────────────
  dayCard:  { borderRadius: 14, borderWidth: 1, borderColor: GLASS_BORDER, backgroundColor: "#070707", padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  dayCardCurrentGreen: { borderColor: "rgba(57,255,20,0.60)", backgroundColor: "rgba(57,255,20,0.06)", shadowColor: PRIMARY, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.15, shadowRadius: 24 },
  dayCardCurrentAmber: { borderColor: "rgba(245,180,60,0.60)", backgroundColor: "rgba(245,180,60,0.06)", shadowColor: AMBER, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.15, shadowRadius: 24 },
  dayCardDoneGreen:    { borderColor: "rgba(57,255,20,0.25)", backgroundColor: "rgba(57,255,20,0.03)" },
  dayCardDoneAmber:    { borderColor: "rgba(245,180,60,0.30)", backgroundColor: "rgba(245,180,60,0.04)" },
  dayCardLocked:       { borderColor: "rgba(255,255,255,0.05)", backgroundColor: "#0a0a0a", opacity: 0.60 },
  dayCardLockedAmber:  { borderColor: "rgba(245,180,60,0.15)", backgroundColor: "#0a0a0a", opacity: 0.70 },
  dayCardOpen:         { borderColor: "rgba(255,255,255,0.10)", backgroundColor: "rgba(255,255,255,0.02)" },
  dayCardOpenAmber:    { borderColor: "rgba(245,180,60,0.25)", backgroundColor: "rgba(255,255,255,0.02)" },

  // Day number box
  dayNumBox:     { width: 58, height: 58, borderRadius: 10, borderWidth: 1, borderColor: "#262626", justifyContent: "center", alignItems: "center", backgroundColor: "#0d0d0d", flexShrink: 0 },
  milestoneBadge:{ position: "absolute", top: -8, right: -8, backgroundColor: "#050505", borderRadius: 10, padding: 1, shadowColor: AMBER, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.60, shadowRadius: 4 },
  dayLabel:      { color: "#8a8a8a", fontFamily: MONO.regular, fontSize: 9, letterSpacing: 2, marginBottom: 2 },
  dayNum:        { color: "#fff", fontFamily: MONO.bold, fontSize: 20, lineHeight: 24 },

  // Day center content
  dayCenter:     { flex: 1 },
  dayBadgeRow:   { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5, marginBottom: 5 },
  badge:         { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  badgeText:     { fontFamily: MONO.regular, fontSize: 9, letterSpacing: 1.5 },
  itemCountText: { color: "rgba(255,255,255,0.70)", fontFamily: MONO.regular, fontSize: 10, letterSpacing: 2 },
  skillChip:     { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,255,255,0.15)", backgroundColor: "rgba(255,255,255,0.05)" },
  skillChipText: { color: "rgba(255,255,255,0.70)", fontFamily: MONO.regular, fontSize: 9, letterSpacing: 1.2 },
  lockedChip:    { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,255,255,0.20)", backgroundColor: "rgba(255,255,255,0.08)" },
  lockedChipText:{ color: "rgba(255,255,255,0.70)", fontFamily: MONO.regular, fontSize: 9, letterSpacing: 1.5 },
  dayTitle:      { color: "#fff", fontFamily: DISPLAY.extraBold, fontSize: 15, lineHeight: 21, marginBottom: 3 },
  lockedHook:    { color: "rgba(255,255,255,0.55)", fontFamily: BODY.regular, fontSize: 12, lineHeight: 19 },
  dayDesc:       { color: "rgba(255,255,255,0.70)", fontFamily: BODY.regular, fontSize: 12, lineHeight: 19 },

  // Day right indicator
  dayRight:      { flexShrink: 0, alignItems: "center", justifyContent: "center" },
  dayRightText:  { fontFamily: MONO.regular, fontSize: 11, letterSpacing: 1.5, color: "#fff" },
});
