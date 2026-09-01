import { useEffect } from "react";
import { useAuth } from "./useAuth";

/**
 * useChallengeGate — the requireChallengeUnlocked gate, mirroring web's ProtectedRoute.jsx exactly:
 *
 *   accessLapsed = access_status === "expired" || access_status === "blocked"
 *   canAccess    = (challenge_unlocked && !accessLapsed) || is_admin || is_staff
 *
 * On denial, redirects to Overview — mirrors web's <Navigate to="/dashboard" replace/> — rather
 * than rendering a locked-state UI (web has no such screen for these routes either).
 *
 * First proven inline in JournalScreen.js (P15.9). Extracted here in P15.16 so the identical
 * logic isn't duplicated across every /trading/* + /journal/new + /auto-journal equivalent
 * screen (OneClickAnalysisScreen, ChartAnalyzeScreen, TradePlanScreen, JournalNewScreen,
 * JournalScreen) — same formula, same redirect target, same admin/staff/access_status handling,
 * no new gate invented.
 *
 * Usage — as the very first lines inside the screen component, before any other hooks (matching
 * JournalScreen.js's existing placement exactly):
 *
 *   const canAccess = useChallengeGate(navigation);
 *   if (!canAccess) return null;
 */
export function useChallengeGate(navigation) {
  const { user } = useAuth();
  const accessLapsed = user?.access_status === "expired" || user?.access_status === "blocked";
  const canAccess = (!!user?.challenge_unlocked && !accessLapsed) || !!user?.is_admin || !!user?.is_staff;
  useEffect(() => {
    if (!canAccess) {
      navigation.navigate("OverviewScreen");
    }
  }, [canAccess, navigation]);
  return canAccess;
}
