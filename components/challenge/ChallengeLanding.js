import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Animated, Image, ActivityIndicator, Modal,
} from "react-native";
import { WebView } from "react-native-webview";
import { Ionicons } from "@expo/vector-icons";
import RazorpayCheckout from "react-native-razorpay";
import { PRIMARY } from "../auth/AuthStyles";
import { DISPLAY, MONO, BODY } from "../../src/theme/typography";
import { useAuth } from "../../src/hooks/useAuth";
import { useAlert } from "../../src/context/AlertContext";
import { challengeApi } from "../../src/api/challenge";

// Web equivalent: ChallengeLanding.jsx
// Rendered by ChallengeScreen when data.unlocked === false.

// Same Vimeo embed web's VslContent.jsx/ChallengeLanding.jsx hardcode — "Paste your real VSL link
// here (YouTube/Vimeo embed URL or an .mp4)." Kept in sync manually with that source of truth.
const VSL_VIDEO_URL = "https://player.vimeo.com/video/1207635619?title=0&byline=0&portrait=0&dnt=1&muted=0";
const VSL_POSTER = require("../../assets/vsl-poster.png");

// P15.12: re-read ChallengeLanding.jsx:12-17 fresh — these 4 labels/icons were previously
// invented wording that didn't match web at all. Fixed to web's exact BENEFITS array
// (Crosshair/ShieldCheck/Smile/TrendingUp -> nearest Ionicons equivalents).
const BENEFITS = [
  { icon: "locate-outline",           a: "Clear",       b: "Strategy" },
  { icon: "shield-checkmark-outline", a: "Consistent",  b: "Results"  },
  { icon: "happy-outline",            a: "Less Stress", b: "More Freedom" },
  { icon: "trending-up-outline",      a: "Steady",      b: "Income"   },
];

// Same-technology WebView embed as SecureVideoPlayer, without the lesson-video watermark/Mux
// path — the VSL is public marketing content, not paid lesson content, matching web's plain
// VideoModal/inline iframe with no watermark.
function VslPlayer({ onClose }) {
  const [loading, setLoading] = useState(true);
  const [errored, setErrored] = useState(false);
  const html = useMemo(() => `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
    <style>html,body{margin:0;padding:0;background:#000;width:100%;height:100%;overflow:hidden}</style></head>
    <body><iframe src="${VSL_VIDEO_URL}${VSL_VIDEO_URL.includes("?") ? "&" : "?"}autoplay=1" style="width:100%;height:100%;border:0"
      allow="autoplay; fullscreen; encrypted-media" allowfullscreen></iframe></body></html>`, []);

  return (
    <View style={styles.vslPlayerWrap}>
      <WebView
        source={{ html }}
        style={styles.vslWebview}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        onLoadEnd={() => setLoading(false)}
        onError={() => { setErrored(true); setLoading(false); }}
      />
      {loading && !errored && (
        <View style={styles.vslOverlay}>
          <ActivityIndicator size="large" color={PRIMARY} />
        </View>
      )}
      {errored && (
        <View style={styles.vslOverlay}>
          <Ionicons name="alert-circle-outline" size={26} color="rgba(255,255,255,0.6)" />
          <Text style={styles.vslErrorText}>Couldn't load the video.</Text>
        </View>
      )}
      <TouchableOpacity onPress={onClose} style={styles.vslCloseBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
        <Ionicons name="close" size={20} color="#fff" />
      </TouchableOpacity>
    </View>
  );
}

export default function ChallengeLanding({ data, onPurchased }) {
  const { user, checkAuth } = useAuth();
  const { showAlert } = useAlert();
  const [busy, setBusy] = useState(false);
  const [playingVsl, setPlayingVsl] = useState(false);

  // P15.12: the price+coupon card here was a confirmed invented-UX bug. Fresh re-read of
  // ChallengeLanding.jsx's own handleUnlock (the actual source of truth for THIS screen) shows
  // an already-authenticated user's click goes straight to Razorpay with zero price/coupon UI —
  // that combo only exists on the separate Checkout.jsx page, reached by anonymous visitors via
  // `if (!user) navigate("/checkout/...")`, which a logged-in mobile user structurally can never
  // hit. Removed the price/coupon state, the fetch, and the card entirely — not ported from a
  // screen this one doesn't actually correspond to. challengeApi.getChallengePrice/validateCoupon
  // are now unused by this file as a result (left in src/api/challenge.js, undeleted).

  // Pulsing badge dot (matches web `animate-pulse`)
  const pulseAnim = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1,   duration: 900, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 0.4, duration: 900, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim]);

  // VSL — plays in a full-screen modal (native equivalent of web's requestFullscreen + inline
  // iframe swap — RN has no direct fullscreen-a-DOM-node API, so the practical equivalent is
  // presenting the same player full-screen instead).
  const watchVsl = () => setPlayingVsl(true);

  // Payment / unlock — mirrors web ChallengeLanding.jsx's authenticated-user handleUnlock branch
  // exactly (Landing.jsx:65-133): no coupon code is passed, matching payment.createChallengeOrder()
  // taking no arguments there.
  const handleUnlock = async () => {
    setBusy(true);
    try {
      const order = await challengeApi.createOrder().then((r) => r.data);

      // Mock mode (test/dev environment) — skip checkout, verify directly
      if (order.mock) {
        await challengeApi.verifyPayment(
          order.order_id,
          `pay_mock_${Date.now()}`,
          "mock_signature"
        );
        showAlert({
          type: "success",
          title: "Challenge Unlocked",
          message: "Payment successful (test mode). Challenge unlocked.",
        });
        await checkAuth();
        onPurchased?.();
        return;
      }

      // Real Razorpay native checkout (mirrors web new Razorpay({...}).open())
      // prefill includes `contact` (user's mobile) matching web's prefill:{name,email,contact}
      // exactly — previously omitted here.
      const paymentData = await RazorpayCheckout.open({
        name: "Cashflow Trader",
        description: "21-Day Discipline Challenge",
        order_id: order.order_id,
        key: order.key_id,
        amount: order.amount,
        currency: order.currency,
        prefill: {
          name: user?.name || "",
          email: user?.email || "",
          contact: user?.mobile || "",
        },
        theme: { color: "#39FF14" },
      });

      // Verify signature on server. Mirrors web's handler-specific try/catch exactly: web shows
      // the distinct "Payment verification failed" message here (not the generic order/checkout
      // failure message below) when a charge succeeded but the signature check failed.
      try {
        await challengeApi.verifyPayment(
          paymentData.razorpay_order_id,
          paymentData.razorpay_payment_id,
          paymentData.razorpay_signature
        );
        showAlert({
          type: "success",
          title: "Challenge Unlocked",
          message: "Challenge unlocked. Let's go.",
        });
        await checkAuth();
        onPurchased?.();
      } catch {
        showAlert({
          type: "error",
          title: "Payment Failed",
          message: "Payment verification failed",
        });
      }
    } catch (e) {
      // code 0 = user dismissed/cancelled the checkout sheet — mirrors web's
      // modal.ondismiss: () => toast("Payment cancelled"), which does show neutral feedback
      // (previously this branch here returned silently with no feedback at all).
      if (e?.code === 0) {
        showAlert({ type: "info", title: "Payment Cancelled" });
        return;
      }
      showAlert({
        type: "error",
        title: "Payment Failed",
        message: e?.response?.data?.detail || e?.description || "Could not start payment",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Badge — "21-Day Trading Transformation" with pulsing neon dot */}
      <View style={styles.badgeWrap}>
        <Animated.View style={[styles.badgeDot, { opacity: pulseAnim }]} />
        <Text style={styles.badgeText}>21-Day Trading Transformation</Text>
      </View>

      {/* Hero h1 — matches web text-[6.4vw] sm:text-6xl */}
      <Text style={styles.heroH1}>
        {"To Become A "}
        <Text style={styles.neonText}>Profitable Trader</Text>
      </Text>

      {/* Hero p — matches web text-[4vw] sm:text-4xl */}
      <Text style={styles.heroP}>
        {"Take Action Now – "}
        <Text style={styles.neonText}>Start Your 21 Days Challenge</Text>
      </Text>

      {/* Sub headline — P15.12: was invented wording, fixed to ChallengeLanding.jsx:198-200 exactly */}
      <Text style={styles.heroSub}>
        21 days to more confidence, clarity, and consistent monthly income from the markets.
      </Text>

      {/* Benefits — 4 columns in one row (matches web grid-cols-4 gap-2) */}
      <View style={styles.benefitsGrid}>
        {BENEFITS.map(({ icon, a, b }, i) => (
          <View key={i} style={styles.benefitCard}>
            <Ionicons name={icon} size={22} color={PRIMARY} />
            <Text style={styles.benefitText}>{a}{"\n"}{b}</Text>
          </View>
        ))}
      </View>

      {/* VSL thumbnail — aspect-video, neon-border, real poster image, tap → watchVsl */}
      <TouchableOpacity
        onPress={watchVsl}
        style={styles.vslThumb}
        activeOpacity={0.9}
      >
        {/* P15.21 Task 1: web's poster uses object-contain (ChallengeLanding.jsx:245), not
            object-cover — "cover" was cropping/zooming the poster. */}
        <Image source={VSL_POSTER} style={styles.vslPosterImg} resizeMode="contain" />
        <View style={styles.vslPosterScrim} />
        <View style={styles.playCircle}>
          <Ionicons name="play" size={32} color="#000" style={{ marginLeft: 3 }} />
        </View>
      </TouchableOpacity>

      <Modal visible={playingVsl} animationType="fade" onRequestClose={() => setPlayingVsl(false)} supportedOrientations={["portrait", "landscape"]}>
        <VslPlayer onClose={() => setPlayingVsl(false)} />
      </Modal>

      {/* Primary CTA — P15.12: web has exactly ONE CTA here (ChallengeLanding.jsx:252-270), and it
          IS the payment trigger directly, not a "watch intro" button. The VSL thumbnail above is
          the only play-video trigger, matching web's separate vsl-player div. Removed the old
          "Watch The 4-Minute Introduction" button, the lock microcopy row, and the price/coupon
          card (all either invented or belonging to a different, unreachable-from-here screen). */}
      <TouchableOpacity onPress={handleUnlock} disabled={busy} style={styles.primaryCta} activeOpacity={0.9}>
        <View style={styles.ctaIconCircle}>
          {busy ? (
            <ActivityIndicator size="small" color={PRIMARY} />
          ) : (
            <Ionicons name="trophy" size={26} color={PRIMARY} />
          )}
        </View>
        <View style={{ alignItems: "flex-start" }}>
          <Text style={styles.primaryCtaText}>
            {busy ? "Processing…" : "Join 21 Days Challenge"}
          </Text>
          {!busy && (
            <Text style={styles.primaryCtaSubtext}>
              Transform Your Trading. Transform Your Life.
            </Text>
          )}
        </View>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: "#050505" },
  content: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 56,
    alignItems: "stretch",
  },

  // Badge — web: px-3.5 py-1.5, tracking-[0.16em]×9.5px=1.52, mt-4 below
  badgeWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "center",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.75)",
    backgroundColor: "rgba(57,255,20,0.08)",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 16,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#39FF14",
  },
  badgeText: {
    color: "#39FF14",
    fontFamily: MONO.regular,
    fontSize: 9.5,
    letterSpacing: 1.5,
    textTransform: "uppercase",
  },

  // Hero H1 — web: text-[6.4vw]=24px@375px, leading-[0.95]=22.8px, tracking-[-0.035em]
  heroH1: {
    fontFamily: DISPLAY.extraBold,
    fontSize: 22,
    lineHeight: 26,
    letterSpacing: -0.8,
    color: "#fff",
    marginBottom: 4,
  },
  // Hero P — web: text-[4vw]=15px@375px, leading-[0.98]=14.7px, tracking-[-0.025em]
  heroP: {
    fontFamily: DISPLAY.extraBold,
    fontSize: 15,
    lineHeight: 18,
    letterSpacing: -0.4,
    color: "#fff",
    marginBottom: 12,
  },
  neonText: { color: "#39FF14" },
  // Sub — web: text-[12.5px], leading-snug, mt-3=12px above, mt-7=28px below
  heroSub: {
    color: "rgba(255,255,255,0.50)",
    fontFamily: BODY.regular,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    marginBottom: 28,
  },

  // Benefits grid — web: grid-cols-4 gap-2 (4 cards in ONE row), mt-7=28px below
  benefitsGrid: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 28,
  },
  // Each card: flex:1 so 4 fill the row equally; web py-4=16px px-1=4px rounded-2xl
  benefitCard: {
    flex: 1,
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.35)",
    backgroundColor: "rgba(57,255,20,0.04)",
    paddingVertical: 14,
    paddingHorizontal: 4,
    shadowColor: "#39FF14",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.10,
    shadowRadius: 8,
  },
  // web: text-[10.5px] leading-tight font-bold
  benefitText: {
    color: "#fff",
    fontFamily: MONO.regular,
    fontSize: 10,
    textAlign: "center",
    lineHeight: 14,
  },

  // VSL thumbnail — P15.37 Issue #6: re-verified against web's actual source
  // (cashflowtrader-frontend/src/pages/ChallengeLanding.jsx:217,245), which uses a 16:9
  // `aspect-video` container with `object-contain` around this same 1536×1024 (3:2) poster —
  // i.e. web itself deliberately pillarboxes the poster inside a wider 16:9 frame; it does not
  // resize the frame to the image's own ratio. P15.24 had changed this container to match the
  // poster's native 3:2 ratio instead (removing the pillarboxing, but making mobile's card a
  // different, taller shape than web's). Reverted to 16:9 to match web exactly, per this phase's
  // explicit "match web appearance" requirement — resizeMode="contain" below still guarantees
  // zero crop/stretch/distortion regardless of the ratio mismatch, exactly as it does on web.
  vslThumb: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(57,255,20,0.50)",
    backgroundColor: "#0a0a0a",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 24,
    shadowColor: "#39FF14",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
  },
  playCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#39FF14",
    justifyContent: "center",
    alignItems: "center",
  },
  vslPosterImg: {
    ...StyleSheet.absoluteFillObject,
  },
  vslPosterScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.25)",
  },

  // Fullscreen VSL player modal
  vslPlayerWrap: { flex: 1, backgroundColor: "#000" },
  vslWebview: { flex: 1, backgroundColor: "#000" },
  vslOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#000",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  vslErrorText: { color: "rgba(255,255,255,0.6)", fontFamily: BODY.regular, fontSize: 13 },
  vslCloseBtn: {
    position: "absolute",
    top: 44,
    right: 16,
    padding: 8,
    borderRadius: 8,
    backgroundColor: "rgba(0,0,0,0.5)",
  },

  // Primary CTA — matches web's single button exactly (ChallengeLanding.jsx:252-270): a black
  // icon circle (Trophy / spinner) on the left, "Join 21 Days Challenge" + subtext stacked right.
  // web: py-4 sm:py-5, rounded-2xl, gap-3 sm:gap-4, w-11 h-11 sm:w-14 sm:h-14 icon circle.
  primaryCta: {
    width: "100%",
    backgroundColor: "#39FF14",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingVertical: 18,
    paddingHorizontal: 16,
    borderRadius: 16,
    shadowColor: "#39FF14",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 20,
    // P15.24 optional polish — shadowColor/Opacity/Radius above only render on iOS; without an
    // explicit `elevation`, Android showed this CTA completely flat (no glow, no lift) despite the
    // same style object. Same size/typography/spacing/functionality, just a premium-reading lift
    // that now actually shows up cross-platform.
    elevation: 8,
  },
  ctaIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#000",
    justifyContent: "center",
    alignItems: "center",
    flexShrink: 0,
  },
  // web: font-badge text-2xl sm:text-3xl uppercase
  primaryCtaText: {
    color: "#000",
    fontFamily: DISPLAY.extraBold,
    fontSize: 22,
    textTransform: "uppercase",
    letterSpacing: 0.2,
  },
  // web: font-badge text-xs sm:text-sm tracking-wide text-black/70 uppercase
  primaryCtaSubtext: {
    color: "rgba(0,0,0,0.70)",
    fontFamily: DISPLAY.bold,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.3,
    marginTop: 2,
  },
});
