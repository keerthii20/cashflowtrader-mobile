/**
 * SecureVideoPlayer — RN port of the VideoItem() video-rendering block inside web
 * src/pages/dashboard/Challenge.jsx ("secure embed").
 *
 * Web supports three lesson-video sources: YouTube (iframe), Vimeo (iframe), and Mux (a
 * <mux-player> custom element with a server-minted signed playback token). Reproducing all three
 * natively (a separate native Mux SDK, a native YouTube/Vimeo SDK) would be inventing a parallel
 * implementation web doesn't have — instead this renders the *exact same* embed technology web
 * uses (the same iframe URLs, the same @mux/mux-player custom element loaded from the same CDN)
 * inside a WebView, the same technique screens/MarketScreen.js already uses for the TradingView
 * widget. The anti-piracy watermark is a sibling RN overlay (absolute-positioned, repositioning
 * every 8s), matching web's watermark div being a sibling of the iframe rather than inside it.
 *
 * ─── P15.23 Task 4 — full rewrite ──────────────────────────────────────────────────────────────
 * The previous version always mounted TWO independent <PlayerBody> instances (one inline, one
 * inside the fullscreen <Modal>) — react-native's <Modal> renders its children regardless of its
 * own `visible` prop, so both WebViews were alive and playing simultaneously the whole time,
 * fullscreen just toggled which one was visually on top. That caused every reported symptom:
 * fullscreen "restarting" playback (it was actually a *second*, freshly-mounted player that had
 * never played anything), no landscape lock, and no single-active-video guarantee.
 *
 * The fix keeps exactly ONE <PlayerBody> mounted at a time — never both — using conditional
 * rendering gated on {fullscreen, screen-focus, app-foreground}. Since moving a live WebView's
 * JSX from one parent (the inline frame) into another (inside a <Modal>) is an unavoidable
 * React-tree-position change — and RN's <Modal> is the only reliable way to escape ScrollView/
 * FlatList clipping and cover the full screen — the WebView itself necessarily remounts on that
 * transition. What survives the remount is *playback position*, not the WebView instance:
 * each PlayerBody reports its live currentTime via a small postMessage bridge injected into the
 * page (Mux: native `timeupdate` DOM event on the <mux-player> element; YouTube/Vimeo: their own
 * documented, cross-origin-safe postMessage Player API protocols), and the parent captures that
 * into a ref, then passes it back in as `startTime` to whichever instance mounts next — Mux via
 * its `start-time` attribute, YouTube via `&start=`, Vimeo via `#t=Ns`. The same "exactly one
 * instance mounted" discipline that makes this timestamp hand-off simple also directly satisfies
 * 4C (a second video starting elsewhere unmounts nothing here, but the shared registry below
 * pauses this one) and 4D (screen blur / app background unmounts the live instance outright —
 * the most reliable way to guarantee no hidden audio, stronger than firing an imperative pause
 * command that a suspended WebView's JS may never get to run).
 */
import React, {
  forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState,
} from "react";
import {
  View, Text, TouchableOpacity, ActivityIndicator, StyleSheet, Modal, AppState,
} from "react-native";
import { WebView } from "react-native-webview";
import { Ionicons } from "@expo/vector-icons";
import { useIsFocused } from "@react-navigation/native";
import * as ScreenOrientation from "expo-screen-orientation";
import { MONO } from "../../src/theme/typography";
import { challengeApi } from "../../src/api/challenge";
import { useAuth } from "../../src/hooks/useAuth";
import { registerPlayer, notifyPlaying } from "../../src/lib/videoPlayerRegistry";

const PRIMARY = "#39FF14";

function youtubeEmbed(url) {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{11})/);
  if (m) return `https://www.youtube.com/embed/${m[1]}`;
  const v = url.match(/[?&]v=([\w-]{11})/);
  return v ? `https://www.youtube.com/embed/${v[1]}` : null;
}

function vimeoEmbed(url) {
  if (!url) return null;
  const m = url.match(/vimeo\.com\/(?:video\/)?(\d+)(?:\/([a-z0-9]+))?/i);
  if (!m) return null;
  const [, id, pathHash] = m;
  const queryHash = url.match(/[?&]h=([a-z0-9]+)/i)?.[1];
  const hash = pathHash || queryHash;
  return `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ""}`;
}

function muxPlaybackId(url) {
  if (!url) return null;
  const m = url.match(/(?:stream|player)\.mux\.com\/([\w-]+)/i);
  return m ? m[1] : null;
}

// P15.37 Issue #5 — shared CSS for the custom, YouTube-style control overlay used by ALL THREE
// source types (Mux/YouTube/Vimeo). Native controls are disabled per-source (Mux: its shadow-dom
// control bar hidden via ::part(); YouTube: &controls=0&fs=0; Vimeo: &controls=false) so this
// overlay is the ONLY control surface anywhere — no stock player chrome is left visible.
// Layout: a full-bleed 3-way tap zone (left/center/right) for double-tap ±10s / center play-pause,
// plus a bottom bar (play · time · progress · duration · speed · volume) — duration/volume/speed
// never render center, matching the explicit "only play/pause overlay may appear center" rule, in
// both portrait and landscape (fullscreen just makes the same bar wider, no separate layout).
const CONTROLS_CSS = `
  mux-player::part(control-bar), mux-player::part(center-controls),
  mux-player::part(play-button), mux-player::part(top) { display: none !important; }
  #cf-controls { position:absolute; inset:0; z-index:20; }
  #cf-tap-row { position:absolute; inset:0; display:flex; }
  .cf-tap-zone { flex:1; }
  #cf-flash-left, #cf-flash-right {
    position:absolute; top:50%; margin-top:-16px; width:64px; height:32px; line-height:32px;
    text-align:center; color:#fff; font:700 13px sans-serif; background:rgba(0,0,0,0.45);
    border-radius:16px; opacity:0; pointer-events:none; transition:opacity .2s;
  }
  #cf-flash-left { left:8%; } #cf-flash-right { right:8%; }
  #cf-flash-left.show, #cf-flash-right.show { opacity:1; }
  #cf-center-play {
    position:absolute; top:50%; left:50%; width:56px; height:56px; margin:-28px 0 0 -28px;
    border-radius:28px; background:rgba(0,0,0,0.45); color:#fff; font-size:24px; text-align:center;
    line-height:56px; pointer-events:none; opacity:0; transition:opacity .2s;
  }
  #cf-center-play.show { opacity:1; }
  #cf-bottom-bar {
    position:absolute; left:0; right:0; bottom:0; display:flex; align-items:center; gap:8px;
    padding:6px 10px; background:linear-gradient(rgba(0,0,0,0), rgba(0,0,0,0.75));
    transition:opacity .2s; opacity:1;
  }
  #cf-controls.cf-hidden #cf-bottom-bar { opacity:0; pointer-events:none; }
  .cf-btn {
    background:transparent; border:0; color:#fff; font-size:15px; padding:4px 6px; line-height:1;
    -webkit-tap-highlight-color:transparent;
  }
  .cf-time { color:#fff; font:600 10px monospace; min-width:34px; text-align:center; }
  #cf-progress-track {
    flex:1; height:20px; display:flex; align-items:center; position:relative;
    -webkit-tap-highlight-color:transparent;
  }
  #cf-progress-track::before {
    content:""; position:absolute; left:0; right:0; height:3px; background:rgba(255,255,255,0.3);
    border-radius:2px;
  }
  #cf-progress-fill {
    position:absolute; left:0; height:3px; width:0%; background:#39FF14; border-radius:2px;
  }
  #cf-progress-thumb {
    position:absolute; left:0%; width:11px; height:11px; margin-left:-5.5px; border-radius:6px;
    background:#39FF14; box-shadow:0 0 4px rgba(57,255,20,0.8);
  }
  #cf-speed { font:700 11px sans-serif; min-width:30px; }
`;

const CONTROLS_HTML = `
  <div id="cf-controls">
    <div id="cf-tap-row">
      <div class="cf-tap-zone" id="cf-zone-left"></div>
      <div class="cf-tap-zone" id="cf-zone-center"></div>
      <div class="cf-tap-zone" id="cf-zone-right"></div>
    </div>
    <div id="cf-flash-left">-10</div>
    <div id="cf-flash-right">+10</div>
    <div id="cf-center-play">&#9654;</div>
    <div id="cf-bottom-bar">
      <button class="cf-btn" id="cf-playpause">&#9654;</button>
      <span class="cf-time" id="cf-current">0:00</span>
      <div id="cf-progress-track"><div id="cf-progress-fill"></div><div id="cf-progress-thumb"></div></div>
      <span class="cf-time" id="cf-duration">0:00</span>
      <button class="cf-btn" id="cf-speed">1x</button>
      <button class="cf-btn" id="cf-volume">&#128266;</button>
    </div>
  </div>
`;

// Shared control logic — adapter functions (ctrlPlay/ctrlPause/ctrlSeek/ctrlSetSpeed/
// ctrlSetMuted) dispatch differently per source type (direct DOM calls for Mux, since <mux-player>
// lives in this same document; postMessage commands for YouTube/Vimeo, since those are
// cross-origin iframes — the exact same command protocols already used for the existing
// pause()/currentTime bridge). UI state (currentTime/duration/playing) is fed by small hooks
// (window.__cfTime/__cfDuration/__cfPlaying) that each source's own bridge script below calls
// into, alongside the pre-existing post({type:...}) calls to RN (kept exactly as before — Task
// 4A/4C's timestamp hand-off and single-active-video coordination are unaffected by this change).
function buildControlsScript({ isMux, isYouTube, isVimeo }) {
  return `
    (function(){
      var SPEEDS = [1, 1.25, 1.5, 2, 0.75];
      var speedIdx = 0;
      var duration = 0, current = 0, playing = false, muted = false;
      var hideTimer = null;

      function $(id){ return document.getElementById(id); }
      function fmt(s){
        s = Math.max(0, Math.floor(s || 0));
        var m = Math.floor(s / 60), sec = s % 60;
        return m + ':' + (sec < 10 ? '0' : '') + sec;
      }
      function post(msg){ if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
      function frame(){ return document.getElementById('player'); }

      function ctrlPlay(){
        ${isMux ? "var p=frame(); if(p&&p.play) p.play();" : ""}
        ${isYouTube ? "try{ frame().contentWindow.postMessage(JSON.stringify({event:'command',func:'playVideo',args:''}),'*'); }catch(e){}" : ""}
        ${isVimeo ? "try{ frame().contentWindow.postMessage(JSON.stringify({method:'play'}),'*'); }catch(e){}" : ""}
      }
      function ctrlPause(){
        ${isMux ? "var p=frame(); if(p&&p.pause) p.pause();" : ""}
        ${isYouTube ? "try{ frame().contentWindow.postMessage(JSON.stringify({event:'command',func:'pauseVideo',args:''}),'*'); }catch(e){}" : ""}
        ${isVimeo ? "try{ frame().contentWindow.postMessage(JSON.stringify({method:'pause'}),'*'); }catch(e){}" : ""}
      }
      function ctrlSeek(t){
        t = Math.max(0, Math.min(duration || t, t));
        ${isMux ? "var p=frame(); if(p) p.currentTime = t;" : ""}
        ${isYouTube ? "try{ frame().contentWindow.postMessage(JSON.stringify({event:'command',func:'seekTo',args:[t,true]}),'*'); }catch(e){}" : ""}
        ${isVimeo ? "try{ frame().contentWindow.postMessage(JSON.stringify({method:'setCurrentTime',value:t}),'*'); }catch(e){}" : ""}
        current = t;
        updateProgressUi();
      }
      function ctrlSetSpeed(rate){
        ${isMux ? "var p=frame(); if(p) p.playbackRate = rate;" : ""}
        ${isYouTube ? "try{ frame().contentWindow.postMessage(JSON.stringify({event:'command',func:'setPlaybackRate',args:[rate]}),'*'); }catch(e){}" : ""}
        ${isVimeo ? "try{ frame().contentWindow.postMessage(JSON.stringify({method:'setPlaybackRate',value:rate}),'*'); }catch(e){}" : ""}
      }
      function ctrlSetMuted(m){
        ${isMux ? "var p=frame(); if(p) p.muted = m;" : ""}
        ${isYouTube ? "try{ frame().contentWindow.postMessage(JSON.stringify({event:'command',func:m?'mute':'unMute',args:''}),'*'); }catch(e){}" : ""}
        ${isVimeo ? "try{ frame().contentWindow.postMessage(JSON.stringify({method:'setVolume',value:m?0:1}),'*'); }catch(e){}" : ""}
      }

      function updateProgressUi(){
        $('cf-current').textContent = fmt(current);
        $('cf-duration').textContent = fmt(duration);
        var pct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
        $('cf-progress-fill').style.width = pct + '%';
        $('cf-progress-thumb').style.left = pct + '%';
      }
      function updatePlayIcon(){
        var icon = playing ? '&#10074;&#10074;' : '&#9654;';
        $('cf-playpause').innerHTML = icon;
        $('cf-center-play').innerHTML = '&#9654;';
        $('cf-center-play').className = playing ? '' : 'show';
      }
      function showControls(){
        $('cf-controls').className = '';
        clearTimeout(hideTimer);
        hideTimer = setTimeout(function(){ $('cf-controls').className = 'cf-hidden'; }, 3000);
      }

      // Called by each source-type's own bridge script (below) as new data arrives.
      window.__cfTime = function(t){ current = t; updateProgressUi(); };
      window.__cfDuration = function(d){ if (d && isFinite(d)) { duration = d; updateProgressUi(); } };
      window.__cfPlaying = function(p){ playing = p; updatePlayIcon(); };

      $('cf-zone-center').addEventListener('click', function(){
        if (playing) ctrlPause(); else ctrlPlay();
        showControls();
      });
      // Real double-tap detection (YouTube's own behavior) — a single tap on the left/right zone
      // only reveals the controls (same as tapping anywhere else); a SECOND tap within 300ms
      // seeks ±10s and flashes the indicator. Without this, every single tap-to-reveal-controls
      // would also seek, which is not what "double tap to seek" means.
      var lastTapLeft = 0, lastTapRight = 0;
      $('cf-zone-left').addEventListener('click', function(){
        var now = Date.now();
        if (now - lastTapLeft < 300) {
          ctrlSeek(Math.max(0, current - 10));
          var f = $('cf-flash-left'); f.className = 'show'; setTimeout(function(){ f.className = ''; }, 500);
          lastTapLeft = 0;
        } else {
          lastTapLeft = now;
        }
        showControls();
      });
      $('cf-zone-right').addEventListener('click', function(){
        var now = Date.now();
        if (now - lastTapRight < 300) {
          ctrlSeek(current + 10);
          var f = $('cf-flash-right'); f.className = 'show'; setTimeout(function(){ f.className = ''; }, 500);
          lastTapRight = 0;
        } else {
          lastTapRight = now;
        }
        showControls();
      });
      $('cf-playpause').addEventListener('click', function(){
        if (playing) ctrlPause(); else ctrlPlay();
        showControls();
      });
      $('cf-speed').addEventListener('click', function(){
        speedIdx = (speedIdx + 1) % SPEEDS.length;
        var rate = SPEEDS[speedIdx];
        ctrlSetSpeed(rate);
        $('cf-speed').textContent = rate + 'x';
        showControls();
      });
      $('cf-volume').addEventListener('click', function(){
        muted = !muted;
        ctrlSetMuted(muted);
        $('cf-volume').innerHTML = muted ? '&#128263;' : '&#128266;';
        showControls();
      });
      function seekFromEvent(e){
        var track = $('cf-progress-track');
        var rect = track.getBoundingClientRect();
        var x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
        var pct = Math.max(0, Math.min(1, x / rect.width));
        ctrlSeek(pct * (duration || 0));
      }
      $('cf-progress-track').addEventListener('click', function(e){ seekFromEvent(e); showControls(); });
      $('cf-progress-track').addEventListener('touchstart', function(e){ seekFromEvent(e); showControls(); }, { passive: true });
      $('cf-progress-track').addEventListener('touchmove', function(e){ seekFromEvent(e); }, { passive: true });

      updateProgressUi();
      updatePlayIcon();
      showControls();
    })();
  `;
}

// Builds the inline HTML page loaded into the WebView, plus (for a non-zero startTime) the
// source-specific seek param/attribute, plus a small postMessage bridge script so RN can learn
// this instance's live currentTime and know the moment it starts playing (see file header), and
// (P15.37) the shared custom-controls overlay above.
function buildHtml({ embed, muxId, muxToken, isYouTube, isVimeo, startTime }) {
  const start = Math.max(0, Math.floor(startTime || 0));
  let body;
  let bridgeScript;
  const controlsScript = buildControlsScript({ isMux: !!muxId, isYouTube, isVimeo });

  if (muxId) {
    // P15.37 — dropped `--controls:block`; CONTROLS_CSS's ::part() rules hide Mux Player's own
    // shadow-dom control bar/center-play button, leaving the custom overlay as the only surface.
    body = `<script type="module" src="https://cdn.jsdelivr.net/npm/@mux/mux-player@3/dist/mux-player.js"></script>
       <mux-player id="player" playback-id="${muxId}" ${muxToken ? `playback-token="${muxToken}"` : ""} ${start > 0 ? `start-time="${start}"` : ""} stream-type="on-demand" style="width:100%;height:100%;"></mux-player>`;
    bridgeScript = `
      function post(msg){ if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
      (function bind(){
        var el = document.getElementById('player');
        if (!el) { setTimeout(bind, 200); return; }
        el.addEventListener('play', function(){ post({type:'play'}); window.__cfPlaying && window.__cfPlaying(true); });
        el.addEventListener('pause', function(){ window.__cfPlaying && window.__cfPlaying(false); });
        el.addEventListener('loadedmetadata', function(){ window.__cfDuration && window.__cfDuration(el.duration); });
        el.addEventListener('timeupdate', function(){
          post({type:'currentTime', value: el.currentTime || 0});
          window.__cfTime && window.__cfTime(el.currentTime || 0);
          window.__cfDuration && window.__cfDuration(el.duration);
        });
      })();
    `;
  } else if (isYouTube) {
    // P15.37 — &controls=0&fs=0 disables YouTube's own native control bar and fullscreen button
    // (documented embed params) so the custom overlay is the only control surface.
    const sep = embed.includes("?") ? "&" : "?";
    const src = `${embed}${sep}rel=0&modestbranding=1&showinfo=0&iv_load_policy=3&disablekb=1&playsinline=1&enablejsapi=1&controls=0&fs=0${start > 0 ? `&start=${start}` : ""}`;
    body = `<iframe id="player" src="${src}"
        style="width:100%;height:100%;border:0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation"></iframe>`;
    // YouTube's documented IFrame postMessage protocol (the same one @youtube/iframe_api wraps):
    // send {event:"listening"} to the embed's contentWindow and it starts broadcasting periodic
    // {event:"infoDelivery", info:{currentTime, duration, playerState}} messages back. Retried on
    // an interval (not just once on load) since the internal player may not be bootstrapped yet
    // the first time — a dropped handshake would otherwise silently mean no currentTime ever arrives.
    bridgeScript = `
      function post(msg){ if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
      (function(){
        var frame = document.getElementById('player');
        var heard = false;
        var wasPlaying = false;
        function listen(){
          if (heard) return;
          try { frame.contentWindow.postMessage(JSON.stringify({event:'listening', id:'player'}), '*'); } catch(e) {}
        }
        var tries = 0;
        var iv = setInterval(function(){
          tries++;
          if (heard || tries > 20) { clearInterval(iv); return; }
          listen();
        }, 300);
        frame.addEventListener('load', listen);
        window.addEventListener('message', function(e){
          var data;
          try { data = JSON.parse(e.data); } catch(err) { return; }
          if (data.event === 'infoDelivery' && data.info) {
            heard = true;
            if (typeof data.info.currentTime === 'number') {
              post({type:'currentTime', value: data.info.currentTime});
              window.__cfTime && window.__cfTime(data.info.currentTime);
            }
            if (typeof data.info.duration === 'number') window.__cfDuration && window.__cfDuration(data.info.duration);
            var isPlaying = data.info.playerState === 1;
            window.__cfPlaying && window.__cfPlaying(isPlaying);
            if (isPlaying && !wasPlaying) { wasPlaying = true; post({type:'play'}); }
            else if (!isPlaying) { wasPlaying = false; }
          }
        });
      })();
    `;
  } else if (isVimeo) {
    // P15.37 — &controls=false disables Vimeo's own native control bar (documented embed param).
    const sep = embed.includes("?") ? "&" : "?";
    const src = `${embed}${sep}playsinline=1&controls=false${start > 0 ? `#t=${start}s` : ""}`;
    body = `<iframe id="player" src="${src}"
        style="width:100%;height:100%;border:0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation"></iframe>`;
    // Vimeo's Player API postMessage protocol — subscribe to "timeupdate"/"play"/"pause" events
    // once the iframe has loaded; it then pushes {event:"timeupdate", data:{seconds,duration}} /
    // {event:"play"} / {event:"pause"} messages on its own, no request/response round-trip needed.
    bridgeScript = `
      function post(msg){ if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
      (function(){
        var frame = document.getElementById('player');
        function subscribe(){
          try {
            frame.contentWindow.postMessage(JSON.stringify({method:'addEventListener', value:'timeupdate'}), '*');
            frame.contentWindow.postMessage(JSON.stringify({method:'addEventListener', value:'play'}), '*');
            frame.contentWindow.postMessage(JSON.stringify({method:'addEventListener', value:'pause'}), '*');
          } catch(e) {}
        }
        frame.addEventListener('load', subscribe);
        window.addEventListener('message', function(e){
          var data;
          try { data = JSON.parse(e.data); } catch(err) { return; }
          if (data.event === 'timeupdate' && data.data && typeof data.data.seconds === 'number') {
            post({type:'currentTime', value: data.data.seconds});
            window.__cfTime && window.__cfTime(data.data.seconds);
            if (typeof data.data.duration === 'number') window.__cfDuration && window.__cfDuration(data.data.duration);
          } else if (data.event === 'play') {
            post({type:'play'});
            window.__cfPlaying && window.__cfPlaying(true);
          } else if (data.event === 'pause') {
            window.__cfPlaying && window.__cfPlaying(false);
          }
        });
      })();
    `;
    // No allowfullscreen — matches web's lesson-video iframe exactly (Challenge.jsx's VideoItem).
    // Web deliberately omits it: its own comment explains the custom fullscreen button (not the
    // iframe's native one) is the only reliable way to keep the watermark visible in fullscreen,
    // since Vimeo/YouTube's built-in fullscreen control would bypass it.
  } else {
    body = "";
    bridgeScript = "";
  }

  const overlay = (muxId || isYouTube || isVimeo) ? CONTROLS_HTML : "";
  const overlayScript = (muxId || isYouTube || isVimeo) ? controlsScript : "";

  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
    <style>html,body{margin:0;padding:0;background:#000;width:100%;height:100%;overflow:hidden}
    body{position:relative}${CONTROLS_CSS}</style></head>
    <body>${body}${overlay}<script>${bridgeScript}${overlayScript}</script></body></html>`;
}

function Watermark({ text }) {
  const [pos, setPos] = useState({ x: 12, y: 12 });
  useEffect(() => {
    const t = setInterval(() => {
      // Matches web's exact random range (Challenge.jsx's wmPos updater): x in [6,76), y in [6,86).
      setPos({ x: 6 + Math.floor(Math.random() * 70), y: 6 + Math.floor(Math.random() * 80) });
    }, 8000);
    return () => clearInterval(t);
  }, []);
  return (
    <View pointerEvents="none" style={[s.watermark, { left: `${pos.x}%`, top: `${pos.y}%` }]}>
      <Text style={s.watermarkText}>{text}</Text>
    </View>
  );
}

// One live WebView-backed player. Exposes an imperative `.pause()` (used by the shared registry
// when another SecureVideoPlayer elsewhere on the page starts playing — Task 4C) via ref.
const PlayerBody = forwardRef(function PlayerBody(
  { url, day, startTime, onTimeUpdate, onPlay },
  ref
) {
  const { user } = useAuth();
  const embed = useMemo(() => youtubeEmbed(url) || vimeoEmbed(url), [url]);
  const isYouTube = useMemo(() => !!youtubeEmbed(url), [url]);
  const isVimeo = useMemo(() => !isYouTube && !!vimeoEmbed(url), [url, isYouTube]);
  const muxId = useMemo(() => (!embed ? muxPlaybackId(url) : null), [embed, url]);
  const [muxToken, setMuxToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errored, setErrored] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const webRef = useRef(null);

  useEffect(() => {
    if (!muxId) return;
    let cancelled = false;
    challengeApi.getMuxToken(muxId).then((r) => {
      if (!cancelled && r.data?.configured) setMuxToken(r.data.token);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [muxId]);

  const watermarkText = `${user?.email || "trader"} · day ${day} · ${new Date().toLocaleDateString()}`;

  // Deliberately excludes startTime/isYouTube/isVimeo from deps: startTime is a one-shot seek
  // applied only when this instance is first built, not a live prop — including it (or the
  // source-type flags, which only ever change alongside `embed`/`muxId` anyway) would rebuild the
  // HTML and reload the WebView — jumping the video back to startTime — on every subsequent
  // render this instance goes through (e.g. the loading/errored state updates below).
  const html = useMemo(
    () => buildHtml({ embed, muxId, muxToken, isYouTube, isVimeo, startTime }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [embed, muxId, muxToken]
  );

  const retry = () => {
    setErrored(false);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  useImperativeHandle(ref, () => ({
    pause: () => {
      const w = webRef.current;
      if (!w) return;
      if (muxId) {
        w.injectJavaScript("var _p=document.getElementById('player'); if(_p&&_p.pause){_p.pause();} true;");
      } else if (isYouTube) {
        w.injectJavaScript(
          "var _f=document.getElementById('player'); if(_f&&_f.contentWindow){_f.contentWindow.postMessage(JSON.stringify({event:'command',func:'pauseVideo',args:''}),'*');} true;"
        );
      } else if (isVimeo) {
        w.injectJavaScript(
          "var _f=document.getElementById('player'); if(_f&&_f.contentWindow){_f.contentWindow.postMessage(JSON.stringify({method:'pause'}),'*');} true;"
        );
      }
    },
  }), [muxId, isYouTube, isVimeo]);

  const onMessage = (e) => {
    let data;
    try { data = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (data.type === "currentTime" && typeof data.value === "number") onTimeUpdate?.(data.value);
    else if (data.type === "play") onPlay?.();
  };

  if (!embed && !muxId) {
    return <Text style={s.pendingText}>Video URL pending.</Text>;
  }

  return (
    <View style={s.playerWrap}>
      <WebView
        key={reloadKey}
        ref={webRef}
        source={{ html }}
        style={s.webview}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        // P15.21 Task 5: the embedded HTML always fills the WebView's own bounds exactly
        // (overflow:hidden in buildHtml's inline <style>) — there is never anything to scroll
        // inside it. Without this, the WebView still claims vertical drag gestures on Android,
        // fighting the parent day-content scroll for the gesture. Video playback, fullscreen,
        // controls, and the watermark are all unaffected — none of them depend on WebView-internal
        // scrolling.
        scrollEnabled={false}
        onMessage={onMessage}
        onLoadStart={() => setLoading(true)}
        onLoadEnd={() => setLoading(false)}
        onError={() => { setErrored(true); setLoading(false); }}
      />
      <Watermark text={watermarkText} />
      {loading && !errored && (
        <View style={s.overlay}>
          <ActivityIndicator size="large" color={PRIMARY} />
        </View>
      )}
      {errored && (
        <View style={s.overlay}>
          <Ionicons name="alert-circle-outline" size={28} color="rgba(255,255,255,0.6)" />
          <Text style={s.errorText}>Couldn't load video.</Text>
          <TouchableOpacity onPress={retry} style={s.retryBtn}>
            <Text style={s.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
});

export default function SecureVideoPlayer({ url, day }) {
  const [fullscreen, setFullscreen] = useState(false);
  const [inlineStartTime, setInlineStartTime] = useState(0);
  const [fsStartTime, setFsStartTime] = useState(0);

  // Task 4D — stop playback the moment this lesson screen loses focus (navigated away from, or
  // covered by another screen) or the app is backgrounded. Unmounting the live WebView (below) is
  // used rather than an imperative pause command, since a backgrounded/suspended WebView's JS
  // thread is not guaranteed to still run in time to execute one — unmounting is unconditional.
  const isFocused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setAppActive(state === "active"));
    return () => sub.remove();
  }, []);
  const shouldRender = isFocused && appActive;

  // If the screen loses focus while fullscreen is open, drop out of fullscreen too — otherwise
  // coming back to this screen later would reopen straight into a stale fullscreen Modal, and the
  // landscape lock below would never get released.
  useEffect(() => {
    if (!isFocused && fullscreen) setFullscreen(false);
  }, [isFocused, fullscreen]);

  // Task 4B — landscape lock on fullscreen open, restore portrait on close. Exactly like YouTube's
  // own fullscreen behavior.
  useEffect(() => {
    const lock = fullscreen ? ScreenOrientation.OrientationLock.LANDSCAPE : ScreenOrientation.OrientationLock.PORTRAIT_UP;
    ScreenOrientation.lockAsync(lock).catch(() => {});
  }, [fullscreen]);
  useEffect(() => () => {
    // Defensive: don't leave the rest of the app stuck in a forced landscape lock if this
    // component unmounts while still fullscreen (e.g. the screen is popped without the user
    // tapping the exit-fullscreen button first).
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);

  // Task 4C — register with the shared single-active-video coordinator so a video starting
  // elsewhere on the page pauses whichever instance (inline or fullscreen) is currently playing.
  const id = useRef(`video-${Math.random().toString(36).slice(2)}`).current;
  const inlineRef = useRef(null);
  const fsRef = useRef(null);
  useEffect(
    () => registerPlayer(id, () => {
      inlineRef.current?.pause();
      fsRef.current?.pause();
    }),
    [id]
  );

  // Task 4A — captures whichever instance is currently live's playback position, so opening/
  // closing fullscreen hands it to the newly-mounted instance as its startTime instead of
  // restarting from 0:00. Same callback for both instances since at most one is ever mounted.
  const currentTimeRef = useRef(0);
  const handleTimeUpdate = (t) => { currentTimeRef.current = t; };
  const handlePlay = () => notifyPlaying(id);

  const openFullscreen = () => {
    setFsStartTime(currentTimeRef.current);
    setFullscreen(true);
  };
  const closeFullscreen = () => {
    setInlineStartTime(currentTimeRef.current);
    setFullscreen(false);
  };

  return (
    <View>
      <View style={s.frame}>
        {!fullscreen && shouldRender ? (
          <PlayerBody
            ref={inlineRef}
            url={url}
            day={day}
            startTime={inlineStartTime}
            onTimeUpdate={handleTimeUpdate}
            onPlay={handlePlay}
          />
        ) : (
          <View style={[s.playerWrap, s.pausedPlaceholder]}>
            <Ionicons
              name={!shouldRender ? "pause-circle-outline" : "expand-outline"}
              size={28}
              color="rgba(255,255,255,0.35)"
            />
          </View>
        )}
        <TouchableOpacity
          onPress={openFullscreen}
          style={s.fullscreenBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="expand" size={16} color="rgba(255,255,255,0.85)" />
        </TouchableOpacity>
      </View>

      <Modal
        visible={fullscreen}
        animationType="fade"
        onRequestClose={closeFullscreen}
        supportedOrientations={["portrait", "landscape"]}
      >
        <View style={s.fullscreenModal}>
          {/* Conditionally rendered (not just conditionally visible) — Modal renders its children
              regardless of `visible`, so without this guard a second live WebView would exist
              here even while the Modal itself is hidden. */}
          {fullscreen && shouldRender && (
            <PlayerBody
              ref={fsRef}
              url={url}
              day={day}
              startTime={fsStartTime}
              onTimeUpdate={handleTimeUpdate}
              onPlay={handlePlay}
            />
          )}
          <TouchableOpacity
            onPress={closeFullscreen}
            style={s.exitFullscreenBtn}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="contract" size={18} color="#fff" />
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  frame: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 8,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    backgroundColor: "#000",
  },
  playerWrap: { flex: 1 },
  pausedPlaceholder: { alignItems: "center", justifyContent: "center" },
  webview: { flex: 1, backgroundColor: "#000" },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#000",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  pendingText: { color: "rgba(255,255,255,0.50)", fontFamily: MONO.regular, fontSize: 12, padding: 12 },
  errorText: { color: "rgba(255,255,255,0.6)", fontFamily: MONO.regular, fontSize: 12 },
  retryBtn: {
    marginTop: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: PRIMARY,
  },
  retryBtnText: { color: "#000", fontFamily: MONO.regular, fontWeight: "700", fontSize: 12 },
  watermark: {
    position: "absolute",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: "rgba(0,0,0,0.3)",
  },
  watermarkText: {
    color: "rgba(255,255,255,0.55)",
    fontFamily: MONO.regular,
    fontSize: 10,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  fullscreenBtn: {
    position: "absolute",
    top: 8,
    right: 8,
    padding: 6,
    borderRadius: 6,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  fullscreenModal: {
    flex: 1,
    backgroundColor: "#000",
  },
  exitFullscreenBtn: {
    position: "absolute",
    top: 40,
    right: 16,
    padding: 8,
    borderRadius: 8,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
});
