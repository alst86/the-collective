import React, { useState, useEffect, useRef, useMemo } from 'react';

// ==========================================
// FIREBASE SETUP
// ==========================================
import { db, auth } from './firebase'; 
import { ref, onValue, set, get, onDisconnect, remove } from 'firebase/database';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';

const DEFAULT_REDIRECT_URL = 'https://instagram.com/andrewleemagic';
const DEFAULT_FEEDBACK_URL = 'https://andrewleemagic.com/feedback';
const DEFAULT_INJECT_PUSH_URL = 'https://i.alst.app/s';
const APP_QR_URL = 'https://app.andrewleemagic.com';
const FEEDBACK_DELAY_MS = 30 * 1000; // 30 seconds

const EMOTIONAL_TUNING_PROMPTS = [
  "BREATHE IN UNISON...",
  "A LOVED ONE IS BEING HELD IN MIND",
  "FEEL THEIR PRESENCE IN THE ROOM",
  "EVERY HEARTBEAT TELLS A STORY"
];

// Curated 2 Neon-Blue Holographic Themes
const REVEAL_THEMES = [
  { id: 'RIPPLE_WAVE', label: '🧠 Option 1: Neural Matrix', short: 'NEURAL' },
  { id: 'APERTURE_VORTEX', label: '◎ Option 2: Focus Aperture', short: 'APERTURE' }
];

// =========================================================
// SAMSUNG ULTRA & UNIVERSAL HARDWARE TORCH ENGINE
// =========================================================
async function acquireTorchCapableRearStream(videoEl) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;

  const isAppleDevice =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  // iOS PATH: Exact original working iOS camera initialization (no 640x480 override, no delays)
  if (isAppleDevice) {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' }
      }
    });
    const videoTrack = stream.getVideoTracks()[0];
    if (videoEl) {
      videoEl.srcObject = stream;
      videoEl.muted = true;
      videoEl.setAttribute('playsinline', 'true');
      videoEl.setAttribute('webkit-playsinline', 'true');
      videoEl.play().catch(() => {});
    }
    return { stream, track: videoTrack };
  }

  // ANDROID PATH: Supports standard Android + Samsung Galaxy Ultra multi-lens rear cameras
  const bindVideoAndPlay = async (stream) => {
    if (!videoEl) return;
    try {
      videoEl.srcObject = stream;
      videoEl.muted = true;
      videoEl.setAttribute('playsinline', 'true');
      videoEl.setAttribute('webkit-playsinline', 'true');
      await videoEl.play().catch(() => {});
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 150));
  };

  const testTorchDirectly = async (track) => {
    if (!track || track.readyState === 'ended') return false;
    try {
      if (track.getCapabilities) {
        const caps = track.getCapabilities();
        if (caps && (caps.torch === true || 'torch' in caps)) return true;
      }
      await track.applyConstraints({ advanced: [{ torch: false }] });
      return true;
    } catch (e) {
      return false;
    }
  };

  let activeStream = null;
  try {
    activeStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' } }
    });
  } catch (e) {
    try {
      activeStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    } catch (e2) {
      return null;
    }
  }

  await bindVideoAndPlay(activeStream);
  let activeTrack = activeStream.getVideoTracks()[0];
  if (!activeTrack) return null;

  if (await testTorchDirectly(activeTrack)) {
    return { stream: activeStream, track: activeTrack };
  }

  // Samsung Ultra Multi-Lens Probe (Android only)
  if (navigator.mediaDevices.enumerateDevices) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter((d) => d.kind === 'videoinput');
      const currentId = activeTrack.getSettings ? activeTrack.getSettings().deviceId : null;

      const backDevices = videoDevices.filter((d) => {
        const lbl = (d.label || '').toLowerCase();
        return !lbl.includes('front') && !lbl.includes('user') && !lbl.includes('selfie');
      });

      const candidateList = backDevices.length > 0 ? backDevices : videoDevices;

      for (const dev of candidateList) {
        if (!dev.deviceId || dev.deviceId === currentId) continue;
        try {
          const candidateStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { deviceId: { exact: dev.deviceId } }
          });
          await bindVideoAndPlay(candidateStream);
          const candidateTrack = candidateStream.getVideoTracks()[0];

          if (candidateTrack && (await testTorchDirectly(candidateTrack))) {
            try { activeTrack.stop(); } catch (e) {}
            try { activeStream.getTracks().forEach((t) => t.stop()); } catch (e) {}
            return { stream: candidateStream, track: candidateTrack };
          } else {
            try { candidateTrack.stop(); } catch (e) {}
            try { candidateStream.getTracks().forEach((t) => t.stop()); } catch (e) {}
          }
        } catch (errDev) {}
      }
    } catch (enumErr) {}
  }

  return { stream: activeStream, track: activeTrack };
}

function createTorchController(trackRef) {
  let busy = false;
  let pendingCommand = null;

  const applyRawHardwareTorch = async (track, flag, clampedIntensity = 1) => {
    if (!track || track.readyState === 'ended') return false;
    const effectiveFlag = Boolean(flag) && clampedIntensity > 0;

    try {
      await track.applyConstraints({ advanced: [{ torch: effectiveFlag }] });
    } catch (e1) {
      try {
        await track.applyConstraints({ torch: effectiveFlag });
      } catch (e2) {
        try {
          await track.applyConstraints({
            advanced: [{ torch: effectiveFlag, fillLightMode: effectiveFlag ? 'flash' : 'off' }]
          });
        } catch (e3) {}
      }
    }

    // Smooth hardware LED dimming on devices whose camera driver exposes variable torchLevel
    if (effectiveFlag && track.getCapabilities) {
      try {
        const caps = track.getCapabilities();
        if (caps && typeof caps.torchLevel === 'object' && caps.torchLevel !== null) {
          const minLvl = Number(caps.torchLevel.min ?? 1);
          const maxLvl = Number(caps.torchLevel.max ?? 1);
          if (maxLvl > minLvl) {
            const targetLvl = Math.max(minLvl, Math.round(minLvl + (maxLvl - minLvl) * clampedIntensity));
            await track.applyConstraints({ advanced: [{ torch: true, torchLevel: targetLvl }] });
            return true;
          }
        }
      } catch (eLvl) {}
    }
    return false;
  };

  return (desiredActive, intensity = 1) => {
    const clampedIntensity = Math.max(0, Math.min(1, Number(intensity ?? 1)));
    const effectiveActive = Boolean(desiredActive) && clampedIntensity > 0;

    pendingCommand = { flag: effectiveActive, intensity: clampedIntensity };
    if (busy) return;
    busy = true;

    (async () => {
      while (pendingCommand !== null) {
        const nextCmd = pendingCommand;
        pendingCommand = null;
        if (trackRef.current) {
          await applyRawHardwareTorch(trackRef.current, nextCmd.flag, nextCmd.intensity);
        }
      }
      busy = false;
    })();
  };
}

// =========================================================
// SHARED DUAL THEME-AWARE PROCEDURAL WEB AUDIO SYNTHESIZER
// Option 1 (Neural Matrix): Digital Code Reveal SFX
// Option 2 (Focus Aperture): Unlocking Pandora's Box SFX
// =========================================================
function createRevealSynth({ getContext, activeNodesRef, isAllowed }) {
  const canPlay = () => (typeof isAllowed === 'function' ? isAllowed() : true);

  const stopActiveNodes = () => {
    const ctx = getContext();
    activeNodesRef.current.forEach((item) => {
      try {
        if (item.timerId) clearTimeout(item.timerId);
        if (item.gain && ctx) {
          const now = ctx.currentTime;
          item.gain.gain.cancelScheduledValues(now);
          item.gain.gain.setValueAtTime(Math.max(item.gain.gain.value || 0.0001, 0.0001), now);
          item.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
        }
        if (item.osc) {
          setTimeout(() => {
            try { item.osc.stop(); } catch (e) {}
          }, 75);
        }
        if (item.src) {
          setTimeout(() => {
            try { item.src.stop(); } catch (e) {}
          }, 75);
        }
      } catch (e) {}
    });
    activeNodesRef.current = [];
  };

  // Smooth Pink-Weighted Noise Buffer (silky cinema air instead of harsh white-noise static)
  const createPinkNoiseBuffer = (ctx, durationSec = 1.5) => {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[i] = Math.max(-1, Math.min(1, pink));
    }
    return buffer;
  };

  // Helper: Crisp Tactile UI Text-Ticker Click (matches modern motion-graphics text counter SFX)
  // Uses an ultra-short filtered noise burst + subtle damped micro-body click (no arcade beeps!)
  const triggerTextTickerClick = (ctx, startTime, {
    toneHz = 2800,
    noiseHz = 4200,
    peak = 0.22,
    dur = 0.014,
    isAccent = false
  } = {}) => {
    try {
      // 1. Ultra-dry papery/digital micro-transient (filtered noise snap)
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = createPinkNoiseBuffer(ctx, 0.045);
      const bp = ctx.createBiquadFilter();
      const nGain = ctx.createGain();

      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(noiseHz, startTime);
      bp.Q.setValueAtTime(isAccent ? 2.4 : 3.2, startTime);

      nGain.gain.setValueAtTime(0.0001, startTime);
      nGain.gain.linearRampToValueAtTime(peak * (isAccent ? 1.45 : 1.0), startTime + 0.0015);
      nGain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

      noiseSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(ctx.destination);
      noiseSrc.start(startTime);
      noiseSrc.stop(startTime + dur + 0.01);

      // 2. Subtle damped tactile body click (gives crisp "pop/tick" definition without sounding like a beep)
      const osc = ctx.createOscillator();
      const oGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(toneHz, startTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(180, toneHz * 0.38), startTime + dur * 0.9);

      oGain.gain.setValueAtTime(0.0001, startTime);
      oGain.gain.linearRampToValueAtTime(peak * (isAccent ? 0.55 : 0.34), startTime + 0.0012);
      oGain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur * 0.95);

      osc.connect(oGain);
      oGain.connect(ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + dur + 0.01);

      activeNodesRef.current.push(
        { src: noiseSrc, gain: nGain },
        { osc, gain: oGain }
      );
    } catch (e) {}
  };

  // Helper: Silky Cinema Air Whoosh / Swish (used for transitions and text lock-in air)
  const triggerAirWhoosh = (ctx, startTime, {
    duration = 0.42,
    startFreq = 350,
    endFreq = 2600,
    peak = 0.28,
    q = 1.6
  } = {}) => {
    try {
      const src = ctx.createBufferSource();
      src.buffer = createPinkNoiseBuffer(ctx, duration + 0.08);
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(startFreq, startTime);
      filter.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration * 0.72);
      filter.frequency.exponentialRampToValueAtTime(Math.max(240, endFreq * 0.45), startTime + duration);
      filter.Q.setValueAtTime(q, startTime);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(peak, startTime + duration * 0.42);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(startTime);
      src.stop(startTime + duration + 0.03);
      activeNodesRef.current.push({ src, gain });
    } catch (e) {}
  };

  // Helper: Metallic Vault Tumbler Click (Stage 1 Option 2 — Pandora's Box)
  const triggerVaultTumbler = (ctx, startTime, pitch = 1.0, intensity = 1.0) => {
    try {
      const oscBody = ctx.createOscillator();
      const gainBody = ctx.createGain();
      oscBody.type = 'triangle';
      oscBody.frequency.setValueAtTime(210 * pitch, startTime);
      oscBody.frequency.exponentialRampToValueAtTime(58 * pitch, startTime + 0.085);

      gainBody.gain.setValueAtTime(0.0001, startTime);
      gainBody.gain.linearRampToValueAtTime(0.38 * intensity, startTime + 0.004);
      gainBody.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.095);

      oscBody.connect(gainBody);
      gainBody.connect(ctx.destination);
      oscBody.start(startTime);
      oscBody.stop(startTime + 0.11);

      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = createPinkNoiseBuffer(ctx, 0.06);
      const bp = ctx.createBiquadFilter();
      const gainNoise = ctx.createGain();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2600 * pitch, startTime);
      bp.Q.setValueAtTime(3.6, startTime);

      gainNoise.gain.setValueAtTime(0.0001, startTime);
      gainNoise.gain.linearRampToValueAtTime(0.24 * intensity, startTime + 0.003);
      gainNoise.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);

      noiseSrc.connect(bp);
      bp.connect(gainNoise);
      gainNoise.connect(ctx.destination);
      noiseSrc.start(startTime);
      noiseSrc.stop(startTime + 0.055);

      activeNodesRef.current.push(
        { osc: oscBody, gain: gainBody },
        { src: noiseSrc, gain: gainNoise }
      );
    } catch (e) {}
  };

  // STAGE 1 (0.0s - 4.4s)
  const playRevealSubDrone = (themeId = 'RIPPLE_WAVE') => {
    if (!canPlay()) return;
    try {
      const ctx = getContext();
      if (!ctx) return;
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume().catch(() => {});

      const now = ctx.currentTime;
      const isPandora = themeId === 'APERTURE_VORTEX';

      if (isPandora) {
        // Warm low relic hum + heavy mechanical iris alignment clicks
        const relicFreqs = [65.41, 98.0, 155.56];
        const relicFilter = ctx.createBiquadFilter();
        const relicGain = ctx.createGain();

        relicFilter.type = 'lowpass';
        relicFilter.frequency.setValueAtTime(140, now);
        relicFilter.frequency.linearRampToValueAtTime(310, now + 2.4);
        relicFilter.frequency.exponentialRampToValueAtTime(720, now + 3.6);
        relicFilter.Q.setValueAtTime(2.4, now);

        relicGain.gain.setValueAtTime(0.0001, now);
        relicGain.gain.linearRampToValueAtTime(0.26, now + 0.6);
        relicGain.gain.setValueAtTime(0.28, now + 3.6);
        relicGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.35);

        relicFilter.connect(relicGain);
        relicGain.connect(ctx.destination);

        relicFreqs.forEach((f, i) => {
          const osc = ctx.createOscillator();
          const vGain = ctx.createGain();
          osc.type = i === 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(f, now);
          vGain.gain.setValueAtTime(i === 0 ? 0.58 : i === 1 ? 0.30 : 0.14, now);
          osc.connect(vGain);
          vGain.connect(relicFilter);
          osc.start(now);
          osc.stop(now + 4.4);
          activeNodesRef.current.push({ osc, gain: relicGain });
        });

        [
          { t: 0.45, p: 0.85, i: 0.72 },
          { t: 1.15, p: 0.96, i: 0.82 },
          { t: 1.90, p: 1.08, i: 0.95 },
          { t: 2.52, p: 1.22, i: 1.0 },
          { t: 2.86, p: 1.38, i: 1.05 }
        ].forEach(({ t, p, i }) => triggerVaultTumbler(ctx, now + t, p, i));
      } else {
        // Warm steady sub-bass bed + soft glassy sonar ripples + subtle awakening tactile ticks
        const oscSub = ctx.createOscillator();
        const gainSub = ctx.createGain();
        oscSub.type = 'sine';
        oscSub.frequency.setValueAtTime(60.0, now);

        gainSub.gain.setValueAtTime(0.0001, now);
        gainSub.gain.linearRampToValueAtTime(0.26, now + 0.55);
        gainSub.gain.setValueAtTime(0.24, now + 3.7);
        gainSub.gain.exponentialRampToValueAtTime(0.0001, now + 4.35);

        oscSub.connect(gainSub);
        gainSub.connect(ctx.destination);
        oscSub.start(now);
        oscSub.stop(now + 4.4);
        activeNodesRef.current.push({ osc: oscSub, gain: gainSub });

        [0.18, 1.18, 2.18, 3.05].forEach((offset, idx) => {
          const t = now + offset;
          const oscPing = ctx.createOscillator();
          const gainPing = ctx.createGain();
          oscPing.type = 'sine';
          const base = 528 + idx * 55;
          oscPing.frequency.setValueAtTime(base, t);

          gainPing.gain.setValueAtTime(0.0001, t);
          gainPing.gain.linearRampToValueAtTime(0.11 + idx * 0.015, t + 0.015);
          gainPing.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);

          oscPing.connect(gainPing);
          gainPing.connect(ctx.destination);
          oscPing.start(t);
          oscPing.stop(t + 0.7);
          activeNodesRef.current.push({ osc: oscPing, gain: gainPing });
        });

        for (let i = 0; i < 12; i++) {
          const t = now + 2.0 + i * 0.17;
          triggerTextTickerClick(ctx, t, {
            toneHz: 2100 + (i % 4) * 320,
            noiseHz: 3400 + (i % 3) * 600,
            peak: 0.07 + (i / 12) * 0.08,
            dur: 0.012
          });
        }
      }
    } catch (e) {}
  };

  // 3.1s TRANSITION ACCENT (Silky Air Whoosh + Iris Unseal)
  const playApertureCyberSweep = (themeId = 'RIPPLE_WAVE') => {
    if (!canPlay()) return;
    try {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const isPandora = themeId === 'APERTURE_VORTEX';

      if (isPandora) {
        triggerVaultTumbler(ctx, now, 1.5, 1.15);
        triggerAirWhoosh(ctx, now + 0.03, {
          duration: 0.95,
          startFreq: 2400,
          endFreq: 480,
          peak: 0.34,
          q: 1.8
        });
      } else {
        triggerAirWhoosh(ctx, now, {
          duration: 0.68,
          startFreq: 420,
          endFreq: 2800,
          peak: 0.28,
          q: 1.7
        });
      }
    } catch (e) {}
  };

  // STAGE 2 (4.4s - 9.0s): CINEMATIC AIR SWELL + TACTILE TICK-FLUTTER RISER
  // Clean motion-graphics tension build — zero cheesy sirens or arcade notes!
  const playRevealTensionRiser = (themeId = 'RIPPLE_WAVE') => {
    if (!canPlay()) return;
    try {
      const ctx = getContext();
      if (!ctx) return;
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume().catch(() => {});

      const now = ctx.currentTime;
      const duration = 4.55;
      const isPandora = themeId === 'APERTURE_VORTEX';

      // 1. Deep, steady cinematic sub-bass swell (builds chest tension cleanly with NO pitch siren)
      const oscSub = ctx.createOscillator();
      const gainSub = ctx.createGain();
      oscSub.type = 'sine';
      oscSub.frequency.setValueAtTime(isPandora ? 49.0 : 55.0, now);

      gainSub.gain.setValueAtTime(0.0001, now);
      gainSub.gain.linearRampToValueAtTime(0.16, now + 0.7);
      gainSub.gain.exponentialRampToValueAtTime(0.55, now + duration - 0.14);
      gainSub.gain.linearRampToValueAtTime(0.0001, now + duration);

      oscSub.connect(gainSub);
      gainSub.connect(ctx.destination);
      oscSub.start(now);
      oscSub.stop(now + duration + 0.05);
      activeNodesRef.current.push({ osc: oscSub, gain: gainSub });

      // 2. Silky Cinema Pink-Noise Air Swell (smoothly opens filter into the climax breath)
      const airSrc = ctx.createBufferSource();
      airSrc.buffer = createPinkNoiseBuffer(ctx, duration + 0.1);
      const airFilter = ctx.createBiquadFilter();
      const airGain = ctx.createGain();

      airFilter.type = 'bandpass';
      airFilter.frequency.setValueAtTime(isPandora ? 220 : 280, now);
      airFilter.frequency.exponentialRampToValueAtTime(isPandora ? 1850 : 2600, now + duration - 0.08);
      airFilter.Q.setValueAtTime(isPandora ? 1.5 : 1.3, now);

      airGain.gain.setValueAtTime(0.0001, now);
      airGain.gain.linearRampToValueAtTime(0.12, now + 0.8);
      airGain.gain.exponentialRampToValueAtTime(0.58, now + duration - 0.10);
      airGain.gain.linearRampToValueAtTime(0.0001, now + duration);

      airSrc.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(ctx.destination);
      airSrc.start(now);
      airSrc.stop(now + duration + 0.05);
      activeNodesRef.current.push({ src: airSrc, gain: airGain });

      // 3. Tactile Accelerating Motion-Graphics Micro-Ticks (dry mechanical/UI texture)
      let tCursor = 0.12;
      let step = isPandora ? 0.28 : 0.21;
      let n = 0;
      while (tCursor < duration - 0.12) {
        const progress = tCursor / duration;
        if (isPandora) {
          triggerTextTickerClick(ctx, now + tCursor, {
            toneHz: 1150 + progress * 950 + (n % 3) * 140,
            noiseHz: 1900 + progress * 1800,
            peak: 0.11 + progress * 0.20,
            dur: 0.015,
            isAccent: n % 4 === 0
          });
          step = Math.max(0.072, step * 0.925);
        } else {
          triggerTextTickerClick(ctx, now + tCursor, {
            toneHz: 1900 + progress * 1400 + (n % 4) * 180,
            noiseHz: 3200 + progress * 2400,
            peak: 0.08 + progress * 0.18,
            dur: 0.011,
            isAccent: n % 5 === 0
          });
          step = Math.max(0.056, step * 0.945);
        }
        tCursor += step;
        n += 1;
        if (n > 58) break;
      }
    } catch (e) {}
  };

  // 9.0s: Tight Reverse-Air Suction Cut into 600ms Dead Silence (NO laser power-down!)
  const playVacuumPowerDown = (themeId = 'RIPPLE_WAVE') => {
    if (!canPlay()) return;
    try {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const src = ctx.createBufferSource();
      src.buffer = createPinkNoiseBuffer(ctx, 0.24);
      const bp = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900, now);
      bp.frequency.exponentialRampToValueAtTime(260, now + 0.18);
      bp.Q.setValueAtTime(1.5, now);

      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.21);
      activeNodesRef.current.push({ src, gain });
    } catch (e) {}
  };

  // STAGE 3 (9.6s - 10.9s+): PREMIUM TEXT-COUNTER SCRAMBLE + CRISP CINEMA LOCK-IN POP
  // Designed to match the crisp, tactile modern text-reveal SFX reference
  const playRevealConvergenceImpact = (themeId = 'RIPPLE_WAVE', nonSpaceCount = 6, withHaptics = true) => {
    if (!canPlay()) return;
    try {
      const ctx = getContext();
      if (!ctx) return;
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume().catch(() => {});

      const now = ctx.currentTime;
      const isPandora = themeId === 'APERTURE_VORTEX';
      const safeCount = Math.max(1, Math.min(20, Number(nonSpaceCount || 6)));

      // 1. Sleek silky air swish as the text materializes (0.00s - 0.34s)
      triggerAirWhoosh(ctx, now, {
        duration: 0.34,
        startFreq: 700,
        endFreq: 3800,
        peak: 0.26,
        q: 1.5
      });

      // 2. Rapid tactile text-counter flutter clicks during scramble (0.02s - 1.08s)
      for (let i = 0; i < 23; i++) {
        const t = now + 0.02 + i * 0.046;
        const progress = i / 23;
        triggerTextTickerClick(ctx, t, {
          toneHz: (isPandora ? 1850 : 2350) + ((i * 211) % 900) + progress * 450,
          noiseHz: (isPandora ? 3100 : 4200) + ((i * 313) % 1400),
          peak: 0.14 + progress * 0.06,
          dur: 0.010,
          isAccent: false
        });
      }

      // 3. Crisp per-character detent lock clicks synced 1:1 to NeonScrambleReveal (280ms -> 1140ms)
      for (let idx = 0; idx < safeCount; idx++) {
        const lockOffsetSec = (280 + (idx / safeCount) * 860) / 1000;
        const lockTime = now + lockOffsetSec;
        const ratio = idx / safeCount;
        triggerTextTickerClick(ctx, lockTime, {
          toneHz: (isPandora ? 1500 : 2100) + ratio * 1100,
          noiseHz: (isPandora ? 3400 : 4800) + ratio * 1200,
          peak: 0.26,
          dur: 0.015,
          isAccent: true
        });
      }

      // 4. Final Premium Text Lock-In Impact (~1.16s):
      //    Tight warm soft-sub pop + crisp glassy air snap + subtle airy harmonic shimmer
      const finalTime = now + 1.16;

      // 4a. Clean, punchy soft-sub pop (feels luxurious and tight, never distorted)
      const oscPop = ctx.createOscillator();
      const gainPop = ctx.createGain();
      oscPop.type = 'sine';
      oscPop.frequency.setValueAtTime(isPandora ? 112 : 124, finalTime);
      oscPop.frequency.exponentialRampToValueAtTime(isPandora ? 38 : 44, finalTime + 0.19);

      gainPop.gain.setValueAtTime(0.0001, finalTime);
      gainPop.gain.linearRampToValueAtTime(0.88, finalTime + 0.008);
      gainPop.gain.exponentialRampToValueAtTime(0.0001, finalTime + 0.34);

      oscPop.connect(gainPop);
      gainPop.connect(ctx.destination);
      oscPop.start(finalTime);
      oscPop.stop(finalTime + 0.38);
      activeNodesRef.current.push({ osc: oscPop, gain: gainPop });

      // 4b. Crisp tactile final snap + silky micro-air bloom
      triggerTextTickerClick(ctx, finalTime, {
        toneHz: 3200,
        noiseHz: 5600,
        peak: 0.36,
        dur: 0.018,
        isAccent: true
      });
      triggerAirWhoosh(ctx, finalTime, {
        duration: 0.28,
        startFreq: 3200,
        endFreq: 1200,
        peak: 0.24,
        q: 1.2
      });

      // 4c. Subtle, ultra-clean modern UI shimmer tail (soft sine fifth + octave, fast graceful fade)
      const shimmerFreqs = isPandora
        ? [523.25, 783.99, 1567.98] // C5, G5, G6 (warm luminous)
        : [783.99, 1174.66, 1567.98]; // G5, D6, G6 (crisp crystalline)

      shimmerFreqs.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, finalTime);

        const peak = i === 0 ? 0.11 : i === 1 ? 0.085 : 0.055;
        gain.gain.setValueAtTime(0.0001, finalTime);
        gain.gain.linearRampToValueAtTime(peak, finalTime + 0.01 + i * 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, finalTime + (isPandora ? 1.55 : 1.25));

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(finalTime);
        osc.stop(finalTime + 1.65);
        activeNodesRef.current.push({ osc, gain });
      });

      if (withHaptics && navigator.vibrate) navigator.vibrate([30, 40, 85]);
    } catch (e) {}
  };

  return {
    stopActiveNodes,
    playRevealSubDrone,
    playApertureCyberSweep,
    playRevealTensionRiser,
    playVacuumPowerDown,
    playRevealConvergenceImpact
  };
}

// Exact Custom AL Geometric Monogram Logo (Supports Dark & Light Modes)
function BrandLogoSVG({ className = "w-14 h-14", variant = "darkOnLight" }) {
  const clipId = useMemo(() => 'alClip_' + Math.random().toString(36).slice(2, 8), []);
  const isLightOnDark = variant === "lightOnDark";
  const strokeColor = isLightOnDark ? "#e0faff" : "#020617";

  return (
    <svg viewBox="0 0 200 200" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <clipPath id={clipId}>
          <circle cx="100" cy="100" r="84" />
        </clipPath>
        <filter id={"cyanBloom_" + clipId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <circle
        cx="100"
        cy="100"
        r="84"
        stroke={strokeColor}
        strokeWidth="17"
        filter={isLightOnDark ? ("url(#cyanBloom_" + clipId + ")") : undefined}
      />
      <g clipPath={"url(#" + clipId + ")"}>
        <path
          d="M 20 115 L 109 26 L 109 152 L 178 152 L 178 169 L 92 169 L 92 67 L 26 133 Z"
          fill={strokeColor}
          filter={isLightOnDark ? ("url(#cyanBloom_" + clipId + ")") : undefined}
        />
      </g>
    </svg>
  );
}

// ==========================================
// OPTION 1 (STAGE 1): THE COLLECTIVE SIGNAL — NEURAL SONAR RIPPLES (0:00 - 0:04.4)
// ==========================================
const ExpandedResonanceRippleStage1 = React.memo(function ExpandedResonanceRippleStage1({ subStage }) {
  const isDiving = subStage === 'RIPPLE_LETTERS' || subStage === 'RIPPLE_HORIZON';
  const isPortalSurge = subStage === 'RIPPLE_HORIZON';

  const sonarRings = useMemo(() => Array.from({ length: 12 }).map((_, i) => ({
    id: i,
    delay: `${(i * 0.28).toFixed(2)}s`,
    isHeartbeatPeak: i % 3 === 0
  })), []);

  const peripheralNodes = useMemo(() => {
    return Array.from({ length: 28 }).map((_, i) => {
      const angle = (i / 28) * Math.PI * 2 + (i % 3) * 0.18;
      const radiusVmin = 18 + (i % 4) * 8.5;
      return {
        id: i,
        x: (Math.cos(angle) * radiusVmin).toFixed(1),
        y: (Math.sin(angle) * radiusVmin).toFixed(1),
        size: 2.5 + (i % 3) * 1.4,
        delay: `${(i % 7) * 0.16}s`
      };
    });
  }, []);

  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden bg-black select-none">
      {/* Ambient Deep Cyan Neural Core Aura */}
      <div
        className="absolute w-[115vmin] h-[115vmin] rounded-full pointer-events-none transition-all duration-1000"
        style={{
          background: isPortalSurge
            ? 'radial-gradient(circle at center, rgba(224,250,255,0.55) 0%, rgba(0,240,255,0.34) 28%, rgba(0,110,220,0.14) 55%, transparent 76%)'
            : 'radial-gradient(circle at center, rgba(0,240,255,0.26) 0%, rgba(0,140,255,0.12) 40%, transparent 72%)',
          transform: isPortalSurge ? 'scale(1.28)' : isDiving ? 'scale(1.1)' : 'scale(0.96)'
        }}
      />

      {/* Outward Heartbeat / Sonar Pulse Rings */}
      {sonarRings.map((r) => (
        <div
          key={r.id}
          className="absolute w-24 h-24 rounded-full pointer-events-none will-change-transform"
          style={{
            border: r.isHeartbeatPeak
              ? '2.5px solid rgba(210, 252, 255, 0.88)'
              : '1.5px solid rgba(0, 235, 255, 0.52)',
            boxShadow: r.isHeartbeatPeak
              ? '0 0 24px rgba(0, 240, 255, 0.8), inset 0 0 16px rgba(0, 240, 255, 0.45)'
              : '0 0 12px rgba(0, 190, 255, 0.4)',
            animation: `moldedRippleExpand ${isDiving ? '2.6s' : '3.36s'} cubic-bezier(0.16, 0.85, 0.35, 1) infinite`,
            animationDelay: r.delay,
            opacity: 0
          }}
        />
      ))}

      {/* Awakening Audience Nodes Lighting Up Around the Room */}
      <div
        className={`absolute inset-0 flex items-center justify-center transition-all duration-1000 ${
          isDiving ? 'opacity-100 scale-110' : 'opacity-45 scale-95'
        }`}
      >
        {peripheralNodes.map((n) => (
          <span
            key={n.id}
            style={{
              transform: `translate(${n.x}vmin, ${n.y}vmin)`,
              width: `${n.size}px`,
              height: `${n.size}px`,
              boxShadow: '0 0 10px #00f0ff, 0 0 20px #ffffff',
              animation: 'stardustTwinkle 1.1s ease-in-out infinite alternate',
              animationDelay: n.delay
            }}
            className="absolute rounded-full bg-cyan-100 pointer-events-none"
          />
        ))}
      </div>

      {/* Central Glowing Blue Logo — Scales Forward at 3.1s to Dive Into the Mind */}
      <div
        className="relative z-10 rounded-full flex items-center justify-center transition-all duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          width: 'clamp(92px, 22vmin, 120px)',
          height: 'clamp(92px, 22vmin, 120px)',
          backgroundColor: isPortalSurge ? '#ffffff' : 'rgba(2, 12, 24, 0.92)',
          border: '2px solid rgba(165, 248, 255, 0.9)',
          transform: isPortalSurge ? 'scale(2.4)' : isDiving ? 'scale(1.12)' : 'scale(1)',
          opacity: isPortalSurge ? 0.95 : 1,
          boxShadow: isPortalSurge
            ? '0 0 60px #ffffff, 0 0 120px #00f0ff, 0 0 180px #0088ff'
            : '0 0 32px rgba(0, 240, 255, 0.85), inset 0 0 20px rgba(0, 240, 255, 0.45)'
        }}
      >
        <BrandLogoSVG
          className="w-11 h-11 sm:w-12 sm:h-12"
          variant={isPortalSurge ? 'darkOnLight' : 'lightOnDark'}
        />
      </div>
    </div>
  );
});

// ==========================================
// OPTION 1 (STAGE 2): ENTERING THE MIND — 3D NEURAL MATRIX & BREATH FLASH (0:04.4 - 0:09.6)
// ==========================================
const ExpandedResonanceSoundwaveStage2 = React.memo(function ExpandedResonanceSoundwaveStage2({ waveStage }) {
  const isHighSynapse = waveStage === 'SPIKE_BURST' || waveStage === 'LETTER_COMPRESS';
  const isCoreBreathFlash = waveStage === 'LETTER_COMPRESS';

  // 3D depth layers of neural nodes & electric blue synapses flying toward the viewer
  const neuralLayers = useMemo(() => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    return [0, 1, 2].map((layerIdx) => {
      const nodeCount = 18;
      const nodes = Array.from({ length: nodeCount }).map((_, i) => {
        const angle = (i / nodeCount) * Math.PI * 2 + layerIdx * 0.72;
        const ringRadius = 110 + ((i * 53 + layerIdx * 37) % 295);
        const cx = +(500 + Math.cos(angle) * ringRadius).toFixed(1);
        const cy = +(500 + Math.sin(angle) * ringRadius).toFixed(1);
        const r = +(2.6 + (i % 4) * 1.15).toFixed(1);
        const hasGlyph = i % 3 === 0;
        const glyph = alphabet[(layerIdx * 11 + i * 5) % alphabet.length];
        return { id: i, cx, cy, r, hasGlyph, glyph };
      });

      const edges = [];
      for (let i = 0; i < nodeCount; i++) {
        const next1 = (i + 1) % nodeCount;
        const next2 = (i + 4) % nodeCount;
        const next3 = (i + 7) % nodeCount;
        edges.push({ id: `${i}-${next1}`, x1: nodes[i].cx, y1: nodes[i].cy, x2: nodes[next1].cx, y2: nodes[next1].cy, bright: i % 2 === 0 });
        if (i % 2 === 0) {
          edges.push({ id: `${i}-${next2}`, x1: nodes[i].cx, y1: nodes[i].cy, x2: nodes[next2].cx, y2: nodes[next2].cy, bright: false });
        }
        if (i % 3 === 0) {
          edges.push({ id: `${i}-${next3}`, x1: nodes[i].cx, y1: nodes[i].cy, x2: nodes[next3].cx, y2: nodes[next3].cy, bright: true });
        }
      }

      return {
        layerIdx,
        delay: `${(layerIdx * 1.15).toFixed(2)}s`,
        duration: '3.45s',
        nodes,
        edges
      };
    });
  }, []);

  // Hundreds of fine ambient constellation sparks representing every person in the room
  const constellationStars = useMemo(() => {
    return Array.from({ length: 110 }).map((_, i) => {
      const angle = (i * 137.508) * (Math.PI / 180);
      const dist = 6 + ((i * 19) % 44);
      return {
        id: i,
        left: `${(50 + Math.cos(angle) * dist).toFixed(1)}%`,
        top: `${(50 + Math.sin(angle) * dist * 1.35).toFixed(1)}%`,
        size: 1.4 + (i % 3) * 0.9,
        delay: `${(i % 9) * 0.15}s`,
        dur: `${0.75 + (i % 5) * 0.25}s`
      };
    });
  }, []);

  return (
    <div className="relative w-full h-full min-h-[100dvh] bg-black flex items-center justify-center overflow-hidden select-none pointer-events-none">
      <style>{`
        @keyframes neuralFlyThrough {
          0% {
            transform: scale(0.32) rotate(-6deg);
            opacity: 0;
          }
          18% {
            opacity: 0.95;
          }
          78% {
            opacity: 0.9;
          }
          100% {
            transform: scale(2.35) rotate(8deg);
            opacity: 0;
          }
        }
        @keyframes synapsePulseGlow {
          0%, 100% { opacity: 0.28; }
          50% { opacity: 0.98; }
        }
        @keyframes organicGlyphFlicker {
          0%, 100% { opacity: 0.08; }
          35% { opacity: 0.85; }
          55% { opacity: 0.22; }
          80% { opacity: 0.95; }
        }
      `}</style>

      {/* Deep Neural Nebula Backdrop */}
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-700"
        style={{
          background: isHighSynapse
            ? 'radial-gradient(circle at center, rgba(0,240,255,0.28) 0%, rgba(0,95,200,0.16) 45%, #000000 82%)'
            : 'radial-gradient(circle at center, rgba(0,210,255,0.18) 0%, rgba(0,60,140,0.1) 45%, #000000 80%)'
        }}
      />

      {/* Hundreds of Tiny Glowing Cyan Constellation Nodes */}
      {constellationStars.map((st) => (
        <span
          key={st.id}
          style={{
            left: st.left,
            top: st.top,
            width: `${st.size}px`,
            height: `${st.size}px`,
            boxShadow: '0 0 8px #00f0ff, 0 0 14px rgba(224,250,255,0.85)',
            animation: `stardustTwinkle ${st.dur} ease-in-out infinite alternate`,
            animationDelay: st.delay
          }}
          className="absolute rounded-full bg-cyan-100 pointer-events-none"
        />
      ))}

      {/* 3D Camera Fly-Through Neural Web Layers */}
      {neuralLayers.map((layer) => (
        <svg
          key={layer.layerIdx}
          viewBox="0 0 1000 1000"
          className="absolute w-[135vmin] h-[135vmin] will-change-transform pointer-events-none"
          style={{
            animation: `neuralFlyThrough ${layer.duration} cubic-bezier(0.25, 0.46, 0.45, 0.94) infinite`,
            animationDelay: layer.delay,
            opacity: 0
          }}
        >
          <defs>
            <filter id={`neuralGlow_${layer.layerIdx}`} x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Electric Blue Synaptic Connections */}
          <g filter={`url(#neuralGlow_${layer.layerIdx})`}>
            {layer.edges.map((e, eIdx) => (
              <line
                key={e.id}
                x1={e.x1}
                y1={e.y1}
                x2={e.x2}
                y2={e.y2}
                stroke={e.bright ? '#bdf8ff' : '#00d8ff'}
                strokeWidth={isHighSynapse ? (e.bright ? '2.2' : '1.3') : '1.1'}
                strokeOpacity={e.bright ? '0.82' : '0.45'}
                style={{
                  animation: `synapsePulseGlow ${0.9 + (eIdx % 5) * 0.25}s ease-in-out infinite`,
                  animationDelay: `${(eIdx % 7) * 0.12}s`
                }}
              />
            ))}
          </g>

          {/* Glowing Cyan Soma Nodes + Organic Flickering Thought Letters */}
          {layer.nodes.map((n) => (
            <g key={n.id}>
              <circle
                cx={n.cx}
                cy={n.cy}
                r={n.r * 2.4}
                fill="#00f0ff"
                fillOpacity="0.22"
              />
              <circle
                cx={n.cx}
                cy={n.cy}
                r={n.r}
                fill="#ffffff"
                filter={`url(#neuralGlow_${layer.layerIdx})`}
              />
              {n.hasGlyph && (
                <text
                  x={n.cx + 8}
                  y={n.cy - 6}
                  fill="#cffafe"
                  fontSize="16"
                  fontWeight="800"
                  fontFamily="sans-serif"
                  filter={`url(#neuralGlow_${layer.layerIdx})`}
                  style={{
                    animation: `organicGlyphFlicker ${0.85 + (n.id % 4) * 0.3}s ease-in-out infinite`,
                    animationDelay: `${(n.id % 6) * 0.18}s`
                  }}
                >
                  {n.glyph}
                </text>
              )}
            </g>
          ))}
        </svg>
      ))}

      {/* 0:08 - 0:09 THE BREATH: Bright Synaptic Core Flash Before Sudden 1-Second Drop to Pure Black */}
      <div
        className="absolute inset-0 flex items-center justify-center pointer-events-none transition-all duration-700 ease-out"
        style={{
          opacity: isCoreBreathFlash ? 1 : 0,
          transform: isCoreBreathFlash ? 'scale(1.15)' : 'scale(0.35)'
        }}
      >
        <div
          className="w-[95vmin] h-[95vmin] rounded-full"
          style={{
            background: 'radial-gradient(circle at center, #ffffff 0%, rgba(210,252,255,0.92) 22%, rgba(0,240,255,0.55) 48%, transparent 74%)'
          }}
        />
      </div>
    </div>
  );
});

// ==========================================
// OPTION 2 (STAGE 1): FOCUS APERTURE IRIS (0.0s - 4.4s)
// ==========================================
const FocusApertureIrisStage1 = React.memo(function FocusApertureIrisStage1({
  shutterStage
}) {
  const tickAngles = useMemo(() => Array.from({ length: 72 }).map((_, i) => i * 5), []);
  const bladeAngles = useMemo(() => Array.from({ length: 12 }).map((_, i) => i * 30), []);

  const isDarkCore = shutterStage === 'IRIS_DARK' || shutterStage === 'OPEN_VORTEX';
  const isOpening = shutterStage === 'OPEN_VORTEX';

  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden bg-black select-none">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(circle at center, rgba(0,240,255,0.12) 0%, rgba(0,18,36,0.88) 65%, #000000 100%)'
        }}
      />

      <div className="relative flex items-center justify-center w-[96vmin] h-[96vmin] max-w-[520px] max-h-[520px]">
        <svg viewBox="-500 -500 1000 1000" className="w-full h-full overflow-visible">
          <defs>
            <clipPath id="shutterBarrelClip">
              <circle cx="0" cy="0" r="248" />
            </clipPath>

            <linearGradient id="shutterBladeCyanMetallic" x1="0%" y1="0%" x2="100%" y2="85%">
              <stop offset="0%" stopColor="#d8f8ff" stopOpacity="0.92" />
              <stop offset="35%" stopColor="#38bdf8" stopOpacity="0.78" />
              <stop offset="72%" stopColor="#082f49" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#020617" stopOpacity="0.99" />
            </linearGradient>

            <linearGradient id="rimSweepCyan" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="40%" stopColor="#00f0ff" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#00f0ff" stopOpacity="0.0" />
            </linearGradient>

            <filter id="bladeDropShadow" x="-25%" y="-25%" width="150%" height="150%">
              <feDropShadow dx="-3" dy="4" stdDeviation="5" floodColor="#000000" floodOpacity="0.95" />
            </filter>

            <filter id="rimGlowFilter" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Outer Precision HUD & Degree Ticks */}
          <g
            className="transition-all duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transform: isOpening ? 'scale(1.36)' : 'scale(1)',
              opacity: isOpening ? 0.75 : 1,
            }}
          >
            <circle cx="0" cy="0" r="425" fill="none" stroke="#00f0ff" strokeOpacity="0.48" strokeWidth="1.2" />

            <line x1="0" y1="-425" x2="0" y2="-362" stroke="#e0faff" strokeOpacity="0.85" strokeWidth="1.8" filter="url(#rimGlowFilter)" />
            <line x1="0" y1="362" x2="0" y2="425" stroke="#e0faff" strokeOpacity="0.85" strokeWidth="1.8" filter="url(#rimGlowFilter)" />
            <line x1="-425" y1="0" x2="-362" y2="0" stroke="#e0faff" strokeOpacity="0.85" strokeWidth="1.8" filter="url(#rimGlowFilter)" />
            <line x1="362" y1="0" x2="425" y2="0" stroke="#e0faff" strokeOpacity="0.85" strokeWidth="1.8" filter="url(#rimGlowFilter)" />

            {tickAngles.map((deg) => {
              const isCardinal = deg % 90 === 0;
              const isMajor = deg % 30 === 0;
              const r1 = isCardinal ? 292 : isMajor ? 298 : 304;
              const r2 = isCardinal ? 338 : isMajor ? 324 : 316;
              const rad = (deg * Math.PI) / 180;
              return (
                <line
                  key={deg}
                  x1={(r1 * Math.cos(rad)).toFixed(1)}
                  y1={(r1 * Math.sin(rad)).toFixed(1)}
                  x2={(r2 * Math.cos(rad)).toFixed(1)}
                  y2={(r2 * Math.sin(rad)).toFixed(1)}
                  stroke={isCardinal ? '#ffffff' : '#00f0ff'}
                  strokeOpacity={isCardinal ? '0.95' : isMajor ? '0.7' : '0.35'}
                  strokeWidth={isCardinal ? '2.2' : isMajor ? '1.4' : '0.9'}
                />
              );
            })}
          </g>

          {/* Swirling Fibrous Vortex Tunnel Underneath Blades */}
          <g
            clipPath="url(#shutterBarrelClip)"
            className="transition-opacity duration-700"
            style={{ opacity: isOpening ? 1 : 0 }}
          >
            <g style={{ animation: 'vortexSpinClockwise 5.5s linear infinite' }}>
              {[75, 110, 145, 180, 215, 240].map((r, i) => (
                <ellipse
                  key={i}
                  cx="0"
                  cy="0"
                  rx={r}
                  ry={Math.round(r * 0.9)}
                  transform={`rotate(${i * 30})`}
                  fill="none"
                  stroke="#00f0ff"
                  strokeWidth={i % 2 === 0 ? "1.6" : "0.9"}
                  strokeOpacity={0.22 + (i % 3) * 0.1}
                  strokeDasharray={`${60 + i * 25} ${35 + i * 15}`}
                />
              ))}
            </g>
          </g>

          {/* Clipped 12-Blade Mechanical Iris */}
          <g clipPath="url(#shutterBarrelClip)">
            <g
              className="transition-all duration-900 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                animation: !isOpening ? 'shutterSubtlePulse 2.2s ease-in-out infinite' : 'none',
              }}
            >
              {bladeAngles.map((deg) => (
                <g key={deg} transform={`rotate(${deg})`}>
                  <g
                    className="transition-transform duration-900 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{
                      transform: isOpening
                        ? 'translate(145px, -105px) rotate(28deg) scale(0.92)'
                        : isDarkCore
                          ? 'translate(-8px, 6px) rotate(-4deg)'
                          : 'translate(0px, 0px) rotate(0deg)',
                    }}
                  >
                    <path
                      d="M 58 -38 C 120 -130, 225 -155, 290 -65 L 290 85 C 205 60, 115 25, 58 -38 Z"
                      fill="url(#shutterBladeCyanMetallic)"
                      stroke="#020617"
                      strokeWidth="1.5"
                      filter="url(#bladeDropShadow)"
                    />
                    <path
                      d="M 62 -36 C 122 -122, 215 -145, 275 -65"
                      fill="none"
                      stroke="#e0faff"
                      strokeOpacity="0.6"
                      strokeWidth="1.1"
                    />
                  </g>
                </g>
              ))}
            </g>
          </g>

          <circle
            cx="0"
            cy="0"
            r="250"
            fill="none"
            stroke="#00f0ff"
            strokeOpacity={isOpening ? "0.45" : "0.75"}
            strokeWidth="2"
            filter="url(#rimGlowFilter)"
          />
          <circle
            cx="0"
            cy="0"
            r="260"
            fill="none"
            stroke="#e0faff"
            strokeOpacity="0.35"
            strokeWidth="1"
          />

          <g className="transition-opacity duration-700" style={{ opacity: isOpening ? 0.75 : 0 }}>
            <circle cx="0" cy="0" r="175" fill="none" stroke="#00f0ff" strokeWidth="1.1" strokeOpacity="0.6" />
            <circle cx="0" cy="0" r="205" fill="none" stroke="#e0faff" strokeWidth="0.9" strokeOpacity="0.45" />
          </g>

          <circle
            cx="0"
            cy="0"
            r="255"
            fill="none"
            stroke="url(#rimSweepCyan)"
            strokeWidth="4.5"
            strokeDasharray="135 480"
            strokeLinecap="round"
            filter="url(#rimGlowFilter)"
            style={{
              opacity: isOpening ? 0 : 0.98,
              animation: 'rimLightOrbit 2.2s linear infinite',
              transition: 'opacity 0.5s ease'
            }}
          />
        </svg>

        {/* Center AL Emblem */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
          <div
            className={`rounded-full flex items-center justify-center transition-all duration-700 ease-in-out ${
              isDarkCore
                ? 'w-24 h-24 bg-black/85 border border-cyan-400/60 shadow-[0_0_35px_rgba(0,240,255,0.75)] scale-90'
                : 'w-[22.5vmin] h-[22.5vmin] max-w-[122px] max-h-[122px] bg-white shadow-[0_0_45px_rgba(0,240,255,0.85)] scale-100'
            }`}
          >
            <BrandLogoSVG
              className="w-11 h-11 sm:w-12 sm:h-12 transition-transform duration-700"
              variant={isDarkCore ? "lightOnDark" : "darkOnLight"}
            />
          </div>
        </div>
      </div>
    </div>
  );
});

// ==========================================
// OPTION 2 (STAGE 2): THE MAGNETIC VORTEX (4.4s - 9.6s)
// ==========================================
const MagneticVortexStage2 = React.memo(function MagneticVortexStage2({ coreFlareActive }) {
  const glyphPool = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  const orbitalRings = useMemo(() => {
    const ringConfigs = [
      { radiusVmin: 15, count: 14, size: '0.78rem', speed: '6.5s', dir: 'normal' },
      { radiusVmin: 23, count: 20, size: '0.92rem', speed: '8.5s', dir: 'reverse' },
      { radiusVmin: 32, count: 26, size: '1.08rem', speed: '10.5s', dir: 'normal' },
      { radiusVmin: 42, count: 30, size: '1.22rem', speed: '13s', dir: 'reverse' },
    ];

    return ringConfigs.map((cfg, rIdx) => {
      const items = Array.from({ length: cfg.count }).map((_, i) => {
        const angleDeg = (i / cfg.count) * 360 + (rIdx * 17);
        const angleRad = (angleDeg * Math.PI) / 180;
        const char = glyphPool[(rIdx * 19 + i * 7) % glyphPool.length];
        return {
          id: `${rIdx}-${i}`,
          char,
          x: (Math.cos(angleRad) * cfg.radiusVmin).toFixed(2),
          y: (Math.sin(angleRad) * cfg.radiusVmin).toFixed(2),
          rot: angleDeg + 90,
          opacity: 0.45 + ((i % 3) * 0.22)
        };
      });
      return { ...cfg, rIdx, items };
    });
  }, []);

  return (
    <div className="relative w-full h-full min-h-[100dvh] bg-black flex items-center justify-center overflow-hidden select-none pointer-events-none">
      <div
        className="absolute w-[130vmin] h-[130vmin] rounded-full pointer-events-none transition-all duration-700"
        style={{
          background: `repeating-radial-gradient(
            circle at center,
            rgba(0, 240, 255, 0.24) 0px,
            rgba(224, 250, 255, 0.35) 14px,
            rgba(4, 20, 38, 0.92) 30px,
            rgba(0, 0, 0, 0.98) 46px
          )`,
          maskImage: 'radial-gradient(circle, black 22%, rgba(0,0,0,0.75) 55%, transparent 74%)',
          WebkitMaskImage: 'radial-gradient(circle, black 22%, rgba(0,0,0,0.75) 55%, transparent 74%)',
          animation: 'acousticConePulse 2.1s ease-in-out infinite'
        }}
      />

      <div
        className={`absolute w-[95vmin] h-[95vmin] rounded-full pointer-events-none transition-all duration-700 ${
          coreFlareActive ? 'opacity-100 scale-110' : 'opacity-40 scale-75'
        }`}
        style={{
          background: 'radial-gradient(circle at center, rgba(255,255,255,0.92) 0%, rgba(165,243,252,0.68) 22%, rgba(0,240,255,0.32) 45%, transparent 72%)'
        }}
      />

      <svg
        viewBox="-500 -500 1000 1000"
        className="absolute w-[115vmin] h-[115vmin] will-change-transform"
        style={{ animation: 'vortexSpinClockwise 4.2s linear infinite' }}
      >
        <defs>
          <filter id="cyanArcGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {[115, 165, 220, 280, 345, 415].map((r, idx) => (
          <circle
            key={idx}
            cx="0"
            cy="0"
            r={r}
            fill="none"
            stroke={idx % 2 === 0 ? "#e0faff" : "#00f0ff"}
            strokeWidth={coreFlareActive ? "2.6" : "1.8"}
            strokeOpacity={coreFlareActive ? 0.75 : 0.42}
            strokeDasharray={`${90 + idx * 35} ${160 + idx * 25}`}
            strokeLinecap="round"
            filter="url(#cyanArcGlow)"
            transform={`rotate(${idx * 52})`}
          />
        ))}
      </svg>

      {orbitalRings.map((ring) => (
        <div
          key={ring.rIdx}
          className="absolute inset-0 flex items-center justify-center will-change-transform"
          style={{
            animation: `${ring.dir === 'normal' ? 'vortexSpinClockwise' : 'vortexSpinCounter'} ${ring.speed} linear infinite`
          }}
        >
          {ring.items.map((item) => (
            <span
              key={item.id}
              style={{
                transform: `translate(${item.x}vmin, ${item.y}vmin) rotate(${item.rot}deg)`,
                fontSize: ring.size,
                opacity: item.opacity,
                textShadow: coreFlareActive
                  ? '0 0 14px #ffffff, 0 0 28px #00f0ff'
                  : '0 0 10px rgba(0,240,255,0.85)'
              }}
              className="absolute font-sans font-extrabold text-cyan-50 select-none pointer-events-none"
            >
              {item.char}
            </span>
          ))}
        </div>
      ))}

      <div
        className={`relative z-10 rounded-full flex items-center justify-center transition-all duration-700 ${
          coreFlareActive
            ? 'w-28 h-28 bg-white shadow-[0_0_55px_#ffffff,0_0_95px_#00f0ff] scale-105'
            : 'w-22 h-22 bg-black/85 border border-cyan-400/60 shadow-[0_0_30px_rgba(0,240,255,0.65)] scale-100'
        }`}
      >
        <BrandLogoSVG
          className="w-11 h-11 sm:w-12 sm:h-12"
          variant={coreFlareActive ? "darkOnLight" : "lightOnDark"}
        />
      </div>
    </div>
  );
});

// ==========================================
// NEON BLUE RANDOM LETTER SCRAMBLE REVEAL (STAGE 3)
// ==========================================
const NeonScrambleReveal = React.memo(function NeonScrambleReveal({
  chars,
  isLocked,
  fontSizeVw,
  wordSpaceEm,
  letterSpacingEm,
  postLockCaption = ''
}) {
  const glyphPool = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789?=#><;_/\\[]';
  const [frameTick, setFrameTick] = useState(0);
  const startTimeRef = useRef(Date.now());

  useEffect(() => {
    startTimeRef.current = Date.now();
    setFrameTick(0);
    if (isLocked) return;

    const interval = setInterval(() => {
      setFrameTick((t) => t + 1);
    }, 45);
    return () => clearInterval(interval);
  }, [isLocked, chars]);

  const elapsed = isLocked ? 9999 : Date.now() - startTimeRef.current;
  const totalNonSpace = Math.max(1, chars.filter((c) => c.ch !== ' ').length);
  const cleanCaption = (postLockCaption || '').trim();

  let nonSpaceIndex = -1;
  return (
    <div className="relative flex items-center justify-center w-full h-full min-h-[100dvh] bg-black px-4 sm:px-10 overflow-hidden pointer-events-none select-none">
      {/* Subtle Neon Blue Ambient Core Backglow */}
      <div
        className="absolute w-[82vmin] h-[36vmin] rounded-full pointer-events-none transition-opacity duration-700"
        style={{
          background: 'radial-gradient(ellipse at center, rgba(0,240,255,0.22) 0%, rgba(0,140,255,0.08) 52%, transparent 78%)',
          opacity: isLocked ? 0.95 : 0.65
        }}
      />

      <div className="relative z-10 flex items-center justify-center whitespace-nowrap select-none max-w-[94vw]">
        {/* Optional Post-Lock Caption (Stays hidden during scramble; fades in softly after lock without shifting the word) */}
        {cleanCaption && (
          <div
            className={`absolute left-1/2 -translate-x-1/2 -top-11 sm:-top-14 w-[88vw] text-center pointer-events-none transition-all duration-700 delay-150 ease-out ${
              isLocked ? 'opacity-80 translate-y-0' : 'opacity-0 -translate-y-2'
            }`}
          >
            <span
              className="text-[11px] sm:text-xs font-mono font-bold uppercase tracking-[0.38em] text-cyan-200/85"
              style={{
                textShadow: '0 0 10px rgba(0,240,255,0.55), 0 0 22px rgba(0,160,255,0.3)'
              }}
            >
              {cleanCaption}
            </span>
          </div>
        )}

        {chars.map((item, idx) => {
          const isSpace = item.ch === ' ';
          if (!isSpace) nonSpaceIndex += 1;

          // Progressive left-to-right lock-in across the 1.3s CONVERGE window (finished before 1300ms)
          const lockThresholdMs = isSpace
            ? 0
            : Math.round(280 + (nonSpaceIndex / totalNonSpace) * 860);
          const charIsLocked = isSpace || isLocked || elapsed >= lockThresholdMs;

          let displayChar = item.ch;
          if (!charIsLocked) {
            const randIdx = Math.abs((frameTick * 7 + idx * 13 + ((elapsed >> 4) * 3)) % glyphPool.length);
            displayChar = glyphPool[randIdx];
          }

          return (
            <span
              key={idx}
              style={{
                fontSize: `clamp(1.0rem, min(${fontSizeVw}vw, 14vh), 7.5rem)`,
                width: isSpace ? `${wordSpaceEm}em` : 'auto',
                marginRight: idx < chars.length - 1 ? `${letterSpacingEm}em` : '0em',
                color: charIsLocked ? '#ecfeff' : '#38bdf8',
                opacity: charIsLocked ? 1 : 0.9,
                transition: 'color 0.18s ease, text-shadow 0.25s ease',
                textShadow: isSpace
                  ? 'none'
                  : charIsLocked
                    ? '0 0 10px #ffffff, 0 0 22px #00f0ff, 0 0 42px #00b8ff, 0 0 70px rgba(0,160,255,0.65)'
                    : '0 0 10px rgba(0,240,255,0.85), 0 0 24px rgba(0,150,255,0.55)'
              }}
              className="font-mono font-black uppercase inline-block leading-none shrink-0 text-center"
            >
              {isSpace ? '\u00A0' : displayChar}
            </span>
          );
        })}
      </div>
    </div>
  );
});

// ==========================================
// REDIRECT LOGIC
// ==========================================
const formatValidUrl = (rawUrl, fallbackUrl) => {
  let clean = (rawUrl || fallbackUrl || '').trim();
  if (!clean) return fallbackUrl;
  if (!clean.startsWith('http') && !clean.includes('://')) {
    clean = `https://${clean}`;
  }
  return clean;
};

const executeGuaranteedRedirect = (rawPrimaryUrl, rawFeedbackUrl, isAudience = true) => {
  const finalPrimaryUrl = formatValidUrl(rawPrimaryUrl, DEFAULT_REDIRECT_URL);
  const finalFeedbackUrl = formatValidUrl(rawFeedbackUrl, DEFAULT_FEEDBACK_URL);
  const startTime = Date.now();

  if (isAudience) {
    try {
      sessionStorage.setItem('pulseRedirectTimestamp', String(startTime));
      sessionStorage.setItem('pulseFeedbackUrl', finalFeedbackUrl);
    } catch (e) {}
  }

  let hasRedirectedToFeedback = false;

  const goToFeedback = () => {
    if (hasRedirectedToFeedback) return;
    hasRedirectedToFeedback = true;
    try {
      sessionStorage.removeItem('pulseRedirectTimestamp');
      sessionStorage.removeItem('pulseFeedbackUrl');
    } catch (e) {}
    window.location.replace(finalFeedbackUrl);
  };

  const timerId = setTimeout(goToFeedback, FEEDBACK_DELAY_MS);

  const handleBrowserWake = () => {
    if (document.visibilityState === 'visible') {
      const elapsed = Date.now() - startTime;
      if (elapsed >= FEEDBACK_DELAY_MS) {
        clearTimeout(timerId);
        goToFeedback();
      } else {
        clearTimeout(timerId);
        setTimeout(goToFeedback, FEEDBACK_DELAY_MS - elapsed);
      }
    }
  };

  document.addEventListener('visibilitychange', handleBrowserWake);
  window.addEventListener('pageshow', handleBrowserWake);
  window.addEventListener('focus', handleBrowserWake);

  window.location.href = finalPrimaryUrl;
};

// ==========================================
// MAIN APP COMPONENT (CLEAN ROUTING: ?master OR 5-TAP)
// ==========================================
export default function App() {
  const searchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const [isMasterView, setIsMasterView] = useState(() => searchParams.has('master'));
  const [skipEntryPrompt, setSkipEntryPrompt] = useState(false);
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const roomID = searchParams.get('room') || 'v2-stage';

  // Enforce strict 1.0 viewport scale so iOS Safari cannot stay magnified/pinch-zoomed during reveals
  useEffect(() => {
    try {
      let meta = document.querySelector('meta[name="viewport"]');
      const lockedContent = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';
      if (meta) {
        meta.setAttribute('content', lockedContent);
      } else {
        meta = document.createElement('meta');
        meta.name = 'viewport';
        meta.content = lockedContent;
        document.head.appendChild(meta);
      }
      document.documentElement.style.touchAction = 'manipulation';
      document.body.style.overflowX = 'hidden';
    } catch (e) {}
  }, []);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return () => unsubAuth();
  }, []);

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (e) {}
    setIsMasterView(true);
  };

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] bg-black flex items-center justify-center text-zinc-500 font-mono text-xs tracking-widest">
        CONNECTING...
      </div>
    );
  }

  // Gate Master Deck behind Firebase Authentication so spectators cannot access controls
  if (isMasterView && !user) {
    return (
      <AdminLogin
        onSuccess={() => setIsMasterView(true)}
        onReturnToAudience={() => setIsMasterView(false)}
      />
    );
  }

  return isMasterView ? (
    <ControlView 
      roomID={roomID}
      onLogout={handleLogout}
      onSwitchToHeartbeatView={() => {
        setSkipEntryPrompt(true);
        setIsMasterView(false);
      }}
    />
  ) : (
    <AudienceView 
      roomID={roomID}
      isAdmin={Boolean(user)}
      skipEntryPrompt={skipEntryPrompt}
      onEnterMaster={() => {
        if (user) setIsMasterView(true);
      }}
    />
  );
}

// ==========================================
// ADMIN LOGIN WALL (Protects Master Deck)
// ==========================================
function AdminLogin({ onSuccess, onReturnToAudience }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      if (onSuccess) onSuccess();
    } catch (err) {
      setError('Invalid email or password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center p-6 select-none">
      <form
        onSubmit={handleLogin}
        className="w-full max-w-xs bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-2xl"
      >
        <div className="text-center space-y-1">
          <div className="text-[10px] font-mono font-bold uppercase tracking-[0.3em] text-cyan-400">
            🔒 Access Restricted
          </div>
          <h1 className="text-xs font-black uppercase tracking-[0.22em] text-zinc-200">
            Performer Login
          </h1>
        </div>

        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Admin Email"
          autoComplete="email"
          className="w-full bg-black border border-zinc-800 focus:border-cyan-500 rounded-xl px-4 py-3 text-base sm:text-sm text-white outline-none select-text"
        />
        <input
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          autoComplete="current-password"
          className="w-full bg-black border border-zinc-800 focus:border-cyan-500 rounded-xl px-4 py-3 text-base sm:text-sm text-white outline-none select-text"
        />

        {error && (
          <p className="text-[11px] text-red-400 font-mono text-center">{error}</p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-3 rounded-xl bg-cyan-600 border border-cyan-400 text-xs font-black uppercase tracking-widest text-white shadow-[0_0_15px_rgba(0,240,255,0.3)] active:bg-cyan-500 disabled:opacity-50"
        >
          {loading ? 'SIGNING IN...' : 'SIGN IN'}
        </button>

        {onReturnToAudience && (
          <button
            type="button"
            onClick={onReturnToAudience}
            className="w-full py-2 text-[10px] font-mono uppercase tracking-widest text-zinc-500 hover:text-zinc-300"
          >
            ← Return to Experience
          </button>
        )}
      </form>
    </div>
  );
}

// ==========================================
// AUDIENCE VIEW (Spectator's Phone)
// ==========================================
function AudienceView({ roomID, isAdmin = false, skipEntryPrompt = false, onEnterMaster }) {
  const [cameraReady, setCameraReady] = useState(skipEntryPrompt);
  const [isFlashing, setIsFlashing] = useState(false);
  const [flashIntensity, setFlashIntensity] = useState(100);
  const flashIntensityRef = useRef(100);
  const [dbStatus, setDbStatus] = useState('waiting'); 
  
  const [kickerWord, setKickerWord] = useState('');
  const kickerWordRef = useRef('');
  const [revealWord, setRevealWord] = useState('');
  const [revealTheme, setRevealTheme] = useState('RIPPLE_WAVE');
  const revealThemeRef = useRef('RIPPLE_WAVE');
  const [postLockCaption, setPostLockCaption] = useState('');
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const sfxEnabledRef = useRef(true);
  const [holdUpPromptActive, setHoldUpPromptActive] = useState(false);
  const [uiReady, setUiReady] = useState(false);

  const [promptIndex, setPromptIndex] = useState(0);
  const [promptFade, setPromptFade] = useState(true);
  const [isThumbHolding, setIsThumbHolding] = useState(false);
  const [thumbFocused, setThumbFocused] = useState(false);
  const thumbHoldTimerRef = useRef(null);

  const [stagePhase, setStagePhase] = useState('PULSE');
  const [emblemVisible, setEmblemVisible] = useState(false);
  const [shutterStage, setShutterStage] = useState('CLOSED_WHITE');
  const [stormVisible, setStormVisible] = useState(false);
  const [waveSubStage, setWaveSubStage] = useState('RIBBON_BEAM');
  const [vortexFlare, setVortexFlare] = useState(false);
  const [convergeActive, setConvergeActive] = useState(false);
  const phaseTimeoutsRef = useRef([]);

  const trackRef = useRef(null);
  const videoRef = useRef(null);
  const desiredTorchRef = useRef(false);
  const activeModeRef = useRef('OFF');
  const isStartingCameraRef = useRef(false);
  const torchControllerRef = useRef(null);
  if (!torchControllerRef.current) {
    torchControllerRef.current = createTorchController(trackRef);
  }
  const timerRef = useRef(null);
  const initialLoadRef = useRef(true); 
  const isRedirectingRef = useRef(false);
  const clientPresenceRefHolder = useRef(null);
  const feedbackUrlRef = useRef(DEFAULT_FEEDBACK_URL);

  const audioCtxRef = useRef(null);
  const silentAudioRef = useRef(null);
  const activeNodesRef = useRef([]);

  const idleTimerRef = useRef(null);
  const IDLE_TIMEOUT_MS = 180 * 1000; 
  const IDLE_FALLBACK_URL = ""; 

  const clearPhaseTimeouts = () => {
    phaseTimeoutsRef.current.forEach(clearTimeout);
    phaseTimeoutsRef.current = [];
  };

  const stopActiveSynthNodes = () => {
    activeNodesRef.current.forEach((item) => {
      try {
        if (item.timerId) clearTimeout(item.timerId);
        if (item.gain && audioCtxRef.current) {
          const now = audioCtxRef.current.currentTime;
          item.gain.gain.cancelScheduledValues(now);
          item.gain.gain.setValueAtTime(Math.max(item.gain.gain.value || 0.0001, 0.0001), now);
          item.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
        }
        if (item.osc) {
          setTimeout(() => {
            try { item.osc.stop(); } catch (e) {}
          }, 75);
        }
        if (item.src) {
          setTimeout(() => {
            try { item.src.stop(); } catch (e) {}
          }, 75);
        }
      } catch (e) {}
    });
    activeNodesRef.current = [];
  };

  const resetIdleTimer = () => {
    clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      if (IDLE_FALLBACK_URL) window.location.replace(IDLE_FALLBACK_URL);
    }, IDLE_TIMEOUT_MS);
  };
  
  const secretClickCount = useRef(0);
  const secretLastClickTime = useRef(0);

  useEffect(() => {
    if (skipEntryPrompt) {
      startCamera();
    }
  }, [skipEntryPrompt]);

  useEffect(() => {
    if (!cameraReady || stagePhase !== 'PULSE') return;
    const interval = setInterval(() => {
      setPromptFade(false);
      setTimeout(() => {
        setPromptIndex((prev) => (prev + 1) % EMOTIONAL_TUNING_PROMPTS.length);
        setPromptFade(true);
      }, 400);
    }, 4500);
    return () => clearInterval(interval);
  }, [cameraReady, stagePhase]);

  const targetChars = useMemo(() => {
    const clean = (revealWord || kickerWord || 'JAMES').trim().replace(/\s+/g, ' ').toUpperCase();
    return clean.split('').map((ch, idx) => {
      const angle = (idx * 137.5) * (Math.PI / 180);
      const radius = 90 + (idx % 3) * 45;
      return {
        ch,
        startX: Math.round(Math.cos(angle) * radius),
        startY: Math.round(Math.sin(angle) * radius * 1.4),
      };
    });
  }, [revealWord, kickerWord]);

  useEffect(() => {
    const checkPendingFeedbackRedirect = () => {
      try {
        const savedTime = Number(sessionStorage.getItem('pulseRedirectTimestamp') || 0);
        const savedUrl = sessionStorage.getItem('pulseFeedbackUrl') || DEFAULT_FEEDBACK_URL;
        if (!savedTime) return;

        const elapsed = Date.now() - savedTime;
        if (elapsed > 5 * 60 * 1000) {
          sessionStorage.removeItem('pulseRedirectTimestamp');
          sessionStorage.removeItem('pulseFeedbackUrl');
          return;
        }

        if (elapsed >= FEEDBACK_DELAY_MS) {
          sessionStorage.removeItem('pulseRedirectTimestamp');
          sessionStorage.removeItem('pulseFeedbackUrl');
          window.location.replace(savedUrl);
        } else if (elapsed >= 2000) {
          setTimeout(() => {
            sessionStorage.removeItem('pulseRedirectTimestamp');
            sessionStorage.removeItem('pulseFeedbackUrl');
            window.location.replace(savedUrl);
          }, FEEDBACK_DELAY_MS - elapsed);
        }
      } catch (e) {}
    };

    checkPendingFeedbackRedirect();
    window.addEventListener('pageshow', checkPendingFeedbackRedirect);
    return () => window.removeEventListener('pageshow', checkPendingFeedbackRedirect);
  }, []);

  const unlockAudio = () => {
    try {
      if ('audioSession' in navigator) {
        navigator.audioSession.type = 'playback';
      }

      if (!silentAudioRef.current) {
        const sampleRate = 8000;
        const numSamples = sampleRate; 
        const buffer = new ArrayBuffer(44 + numSamples);
        const view = new DataView(buffer);
        const writeStr = (offset, str) => {
          for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
        };
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + numSamples, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); 
        view.setUint16(22, 1, true); 
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate, true);
        view.setUint16(32, 1, true);
        view.setUint16(34, 8, true); 
        writeStr(36, 'data');
        view.setUint32(40, numSamples, true);
        for (let i = 0; i < numSamples; i++) view.setUint8(44 + i, 128); 

        const blob = new Blob([buffer], { type: 'audio/wav' });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.loop = true;
        audio.setAttribute('playsinline', '');
        audio.setAttribute('x-webkit-airplay', 'deny');
        audio.play().catch(() => {});
        silentAudioRef.current = audio;
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
        if (audioCtxRef.current.state === 'suspended' || audioCtxRef.current.state === 'interrupted') audioCtxRef.current.resume().catch(() => {});
      }
    } catch (e) {}
  };

  const revealSynthRef = useRef(null);
  if (!revealSynthRef.current) {
    revealSynthRef.current = createRevealSynth({
      getContext: () => audioCtxRef.current,
      activeNodesRef,
      isAllowed: () => sfxEnabledRef.current && !isRedirectingRef.current
    });
  }

  const playRevealSubDrone = (themeId) => revealSynthRef.current.playRevealSubDrone(themeId);
  const playApertureCyberSweep = (themeId) => revealSynthRef.current.playApertureCyberSweep(themeId);
  const playRevealTensionRiser = (themeId) => revealSynthRef.current.playRevealTensionRiser(themeId);
  const playVacuumPowerDown = (themeId) => revealSynthRef.current.playVacuumPowerDown(themeId);
  const playRevealConvergenceImpact = (themeId, nonSpaceCount) =>
    revealSynthRef.current.playRevealConvergenceImpact(themeId, nonSpaceCount, true);

  const playHeartbeatThud = (mode = false) => {
    if (isRedirectingRef.current) return;
    try {
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume().catch(() => {});

      const now = ctx.currentTime;
      const oscSub = ctx.createOscillator();
      const oscPunch = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      oscSub.type = 'triangle';
      oscPunch.type = 'sine';

      const isStrobe = mode === 'strobe';
      const isSecondBeat = mode === true || mode === 'dub';

      const startFreq = isStrobe ? 225 : isSecondBeat ? 210 : 185;
      const endFreq = isStrobe ? 65 : isSecondBeat ? 70 : 58;
      const duration = isStrobe ? 0.11 : isSecondBeat ? 0.14 : 0.18;
      const peakGain = isStrobe ? 3.0 : isSecondBeat ? 2.4 : 3.5;

      oscSub.frequency.setValueAtTime(startFreq, now);
      oscSub.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

      oscPunch.frequency.setValueAtTime(startFreq * 1.5, now);
      oscPunch.frequency.exponentialRampToValueAtTime(endFreq * 1.2, now + duration);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(isStrobe ? 380 : 340, now);
      filter.Q.setValueAtTime(3.5, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(peakGain, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      oscSub.connect(filter);
      oscPunch.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      oscSub.start(now);
      oscPunch.start(now);
      oscSub.stop(now + duration + 0.02);
      oscPunch.stop(now + duration + 0.02);
    } catch (e) {}
  };

  useEffect(() => {
    let wakeLock = null;
    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
      } catch (err) {}
    };

    if (cameraReady) requestWakeLock();

    const handleVisibilityChange = () => {
      if (wakeLock !== null && document.visibilityState === 'visible' && cameraReady) {
        requestWakeLock();
      }
    };
    
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (wakeLock !== null) wakeLock.release();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [cameraReady]);

  // Real-time Spectator Presence Registration (counts connected phones in the QR pulse)
  useEffect(() => {
    if (!cameraReady) return;

    let sessionId = '';
    try {
      sessionId = sessionStorage.getItem('pulseSpectatorId') || '';
      if (!sessionId) {
        sessionId = 'sp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
        sessionStorage.setItem('pulseSpectatorId', sessionId);
      }
    } catch (e) {
      sessionId = 'sp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    }

    const clientPresenceRef = ref(db, `${roomID}/connectedSpectators/${sessionId}`);
    clientPresenceRefHolder.current = clientPresenceRef;
    const connectedInfoRef = ref(db, '.info/connected');

    const registerPresence = () => {
      if (isRedirectingRef.current || document.visibilityState === 'hidden') return;
      try {
        onDisconnect(clientPresenceRef).remove().catch(() => {});
        set(clientPresenceRef, {
          joinedAt: Date.now(),
          lastSeen: Date.now()
        }).catch(() => {});
      } catch (e) {}
    };

    const unsubConn = onValue(connectedInfoRef, (snap) => {
      if (snap.val() === true) {
        registerPresence();
      }
    });

    registerPresence();
    const heartbeatPing = setInterval(() => {
      if (isRedirectingRef.current || document.visibilityState === 'hidden') {
        remove(clientPresenceRef).catch(() => {});
        return;
      }
      set(clientPresenceRef, {
        joinedAt: Date.now(),
        lastSeen: Date.now()
      }).catch(() => {});
    }, 10000);

    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden' || isRedirectingRef.current) {
        remove(clientPresenceRef).catch(() => {});
      } else {
        registerPresence();
      }
    };

    const handlePageHide = () => {
      remove(clientPresenceRef).catch(() => {});
    };

    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    return () => {
      clearInterval(heartbeatPing);
      unsubConn();
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      remove(clientPresenceRef).catch(() => {});
    };
  }, [cameraReady, roomID]);

  const startCamera = async () => {
    if (isStartingCameraRef.current) return;
    isStartingCameraRef.current = true;

    unlockAudio();

    // Safety fallback timer so Android/in-app browsers never stay stuck on the heart screen
    const fallbackUiTimer = setTimeout(() => {
      setCameraReady(true);
    }, 1200);

    try {
      const result = await acquireTorchCapableRearStream(videoRef.current);
      if (result && result.track) {
        trackRef.current = result.track;
        if (desiredTorchRef.current && !isRedirectingRef.current && flashIntensityRef.current > 0) {
          torchControllerRef.current(true, flashIntensityRef.current / 100, activeModeRef.current === 'ON');
        }
      }
    } catch (err) {
      // Fallback: visual screen flash handles the pulse
    } finally {
      clearTimeout(fallbackUiTimer);
      setCameraReady(true);
      isStartingCameraRef.current = false;
    }

    try {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else if (document.documentElement.webkitRequestFullscreen) {
        document.documentElement.webkitRequestFullscreen();
      }
    } catch (err) {}
  };

  const applyTorch = async (active, beatType = 'lub') => {
    const level = Math.max(0, Math.min(100, Number(flashIntensityRef.current ?? 100)));
    const effectiveActive = Boolean(active) && level > 0;
    desiredTorchRef.current = effectiveActive;
    if (isRedirectingRef.current && effectiveActive) return;
    setIsFlashing(effectiveActive); 

    if (effectiveActive) {
      if (beatType === 'strobe') {
        playHeartbeatThud('strobe');
        if (navigator.vibrate) navigator.vibrate(50);
      } else if (beatType === 'dub') {
        playHeartbeatThud(true);
        if (navigator.vibrate) navigator.vibrate(70);
      } else {
        playHeartbeatThud(false);
        if (navigator.vibrate) navigator.vibrate(100);
      }
    }

    if (torchControllerRef.current) {
      torchControllerRef.current(effectiveActive, level / 100, beatType === 'steady');
    }
  };

  const handleThumbDown = (e) => {
    e.stopPropagation();
    unlockAudio();
    setIsThumbHolding(true);
    playHeartbeatThud(false);
    if (navigator.vibrate) navigator.vibrate(60);

    clearTimeout(thumbHoldTimerRef.current);
    thumbHoldTimerRef.current = setTimeout(() => {
      setThumbFocused(true);
      playHeartbeatThud(true);
      if (navigator.vibrate) navigator.vibrate([50, 80, 90]);
    }, 900);
  };

  const handleThumbUp = () => {
    setIsThumbHolding(false);
    clearTimeout(thumbHoldTimerRef.current);
  };

  const runRevealSequence = (wordToReveal, incomingTheme) => {
    clearPhaseTimeouts();
    stopActiveSynthNodes();
    clearTimeout(timerRef.current);
    applyTorch(false);

    const activeTheme = incomingTheme || revealThemeRef.current || 'RIPPLE_WAVE';
    if (incomingTheme) {
      setRevealTheme(incomingTheme);
      revealThemeRef.current = incomingTheme;
    }

    const finalWord = (wordToReveal || kickerWordRef.current || 'JAMES').trim();
    const nonSpaceCount = Math.max(1, finalWord.replace(/\s+/g, '').length);
    setRevealWord(finalWord);
    setConvergeActive(false);
    setEmblemVisible(false);
    setShutterStage('CLOSED_WHITE');
    setStormVisible(false);
    setWaveSubStage('RIBBON_BEAM');
    setVortexFlare(false);

    setStagePhase('STAGE_1');
    playRevealSubDrone(activeTheme);
    const tEmblemIn = setTimeout(() => setEmblemVisible(true), 80);

    const tMidStage1 = setTimeout(() => {
      setShutterStage('IRIS_DARK');
    }, 1900);

    const tOpenStage1 = setTimeout(() => {
      setShutterStage('OPEN_VORTEX');
      playApertureCyberSweep(activeTheme);
    }, 3100);

    const tEmblemOut = setTimeout(() => {
      setEmblemVisible(false);
    }, 4200);

    const tStormIn = setTimeout(() => {
      setStagePhase('STAGE_2');
      playRevealTensionRiser(activeTheme);
      setTimeout(() => setStormVisible(true), 60);
    }, 4400);

    const tSpikeBurst = setTimeout(() => {
      setWaveSubStage('SPIKE_BURST');
    }, 5400);

    const tClimaxFlare = setTimeout(() => {
      setWaveSubStage('LETTER_COMPRESS');
      setVortexFlare(true);
    }, 7400);

    const tStormOut = setTimeout(() => {
      setStormVisible(false);
      stopActiveSynthNodes();
      playVacuumPowerDown(activeTheme);
    }, 9000);

    const tConverge = setTimeout(() => {
      setStagePhase('CONVERGE');
      playRevealConvergenceImpact(activeTheme, nonSpaceCount);
      setTimeout(() => setConvergeActive(true), 60);
    }, 9600);

    const tLocked = setTimeout(() => {
      setStagePhase('LOCKED');
    }, 10900);

    phaseTimeoutsRef.current = [
      tEmblemIn,
      tMidStage1,
      tOpenStage1,
      tEmblemOut,
      tStormIn,
      tSpikeBurst,
      tClimaxFlare,
      tStormOut,
      tConverge,
      tLocked
    ];
  };

  useEffect(() => {
    const uiTimer = setTimeout(() => setUiReady(true), 300);

    const feedbackRef = ref(db, `${roomID}/feedbackUrl`);
    const unsubFeedback = onValue(feedbackRef, (snapshot) => {
      const val = snapshot.val();
      if (val && String(val).trim() !== '') feedbackUrlRef.current = String(val).trim();
      else feedbackUrlRef.current = DEFAULT_FEEDBACK_URL;
    });

    let unsubText = () => {};
    if (isAdmin) {
      const textRef = ref(db, `${roomID}/buttonText`);
      unsubText = onValue(textRef, (snapshot) => {
        const val = snapshot.val();
        const cleaned = val && val.trim() !== '' ? val.trim() : '';
        setKickerWord(cleaned);
        kickerWordRef.current = cleaned;
      });
    }

    const holdUpTextRef = ref(db, `${roomID}/showHoldUpText`);
    const unsubHoldUpText = onValue(holdUpTextRef, (snapshot) => {
      setHoldUpPromptActive(Boolean(snapshot.val()));
    });

    const themeRef = ref(db, `${roomID}/revealStyle`);
    const unsubTheme = onValue(themeRef, (snapshot) => {
      const val = snapshot.val();
      if (val) {
        const nextTheme = String(val);
        setRevealTheme(nextTheme);
        revealThemeRef.current = nextTheme;
      }
    });

    const captionRef = ref(db, `${roomID}/postLockCaption`);
    const unsubCaption = onValue(captionRef, (snapshot) => {
      const val = snapshot.val();
      setPostLockCaption(val ? String(val).trim() : '');
    });

    const sfxRef = ref(db, `${roomID}/sfxEnabled`);
    const unsubSfx = onValue(sfxRef, (snapshot) => {
      const val = snapshot.val();
      const enabled = val === null ? true : Boolean(val);
      setSfxEnabled(enabled);
      sfxEnabledRef.current = enabled;
    });

    const intensityRef = ref(db, `${roomID}/flashIntensity`);
    const unsubIntensity = onValue(intensityRef, (snapshot) => {
      const val = snapshot.val();
      const parsed = val === null || val === undefined ? 100 : Math.max(0, Math.min(100, Number(val)));
      setFlashIntensity(parsed);
      flashIntensityRef.current = parsed;
      if (parsed === 0) {
        setIsFlashing(false);
        if (torchControllerRef.current) torchControllerRef.current(false, 0, false);
      } else if (desiredTorchRef.current) {
        setIsFlashing(true);
        if (torchControllerRef.current) {
          torchControllerRef.current(true, parsed / 100, activeModeRef.current === 'ON');
        }
      }
    });

    const commandRef = ref(db, `${roomID}/audienceCommand`);
    const unsubCommand = onValue(commandRef, (snapshot) => {
      setDbStatus('live');
      const command = snapshot.val();
      if (command) {
        const isInitialLoad = initialLoadRef.current;
        if (isInitialLoad) {
          initialLoadRef.current = false;
          const safeCommand = String(command);
          const parts = safeCommand.split('|');
          const baseCmd = parts[0];
          const timestamp = Number(parts[1] || 0);
          // On initial page load only, ignore leftover redirects/reveals or old commands
          if (baseCmd === 'REDIRECT' || baseCmd === 'PHASE_REVEAL' || baseCmd === 'OFF' || baseCmd === 'PHASE_1_RESET') {
            return;
          }
          if (Math.abs(Date.now() - timestamp) > 10000) return;
        }
        // Execute 100% of live commands after initial load regardless of device clock skew
        handleCommand(command, isInitialLoad);
      }
    }, () => { setDbStatus('error'); });
    
    return () => {
      clearTimeout(uiTimer);
      clearTimeout(thumbHoldTimerRef.current);
      clearPhaseTimeouts();
      stopActiveSynthNodes();
      unsubFeedback();
      unsubCommand();
      unsubText();
      unsubHoldUpText();
      unsubTheme();
      unsubCaption();
      unsubSfx();
      unsubIntensity();
      clearTimeout(timerRef.current);
      clearTimeout(idleTimerRef.current);
      if (silentAudioRef.current) {
        silentAudioRef.current.pause();
        silentAudioRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [roomID, isAdmin]);

  const handleCommand = (command, isInitialLoad = false) => {
    clearTimeout(timerRef.current);
    clearTimeout(idleTimerRef.current);
    
    const safeCommand = String(command);
    const parts = safeCommand.split('|');
    const baseCmd = parts[0];
    
    if (baseCmd === 'PHASE_1_RESET') {
      clearPhaseTimeouts();
      stopActiveSynthNodes();
      applyTorch(false);
      setHoldUpPromptActive(false);
      setThumbFocused(false);
      setEmblemVisible(false);
      setShutterStage('CLOSED_WHITE');
      setStormVisible(false);
      setWaveSubStage('RIBBON_BEAM');
      setVortexFlare(false);
      setConvergeActive(false);
      setStagePhase('PULSE');
    } else if (baseCmd === 'PHASE_REVEAL') {
      setHoldUpPromptActive(false);
      const passedWord = (parts[2] || '').trim();
      const passedTheme = (parts[3] || '').trim();
      runRevealSequence(passedWord, passedTheme);
    } else if (baseCmd === 'ON') {
      isRedirectingRef.current = false;
      activeModeRef.current = 'ON';
      setStagePhase('PULSE');
      setHoldUpPromptActive(true);
      applyTorch(true, 'steady');
    } else if (baseCmd === 'OFF') {
      activeModeRef.current = 'OFF';
      applyTorch(false);
      if (!isInitialLoad) resetIdleTimer();
    } else if (baseCmd === 'STRIKE_LUB') {
      isRedirectingRef.current = false;
      activeModeRef.current = 'STRIKE';
      setStagePhase('PULSE');
      setHoldUpPromptActive(true);
      const scale = Math.max(0.15, (flashIntensityRef.current ?? 100) / 100);
      applyTorch(true, 'lub');
      timerRef.current = setTimeout(() => applyTorch(false), Math.round(140 * scale));
    } else if (baseCmd === 'STRIKE_DUB') {
      isRedirectingRef.current = false;
      activeModeRef.current = 'STRIKE';
      setStagePhase('PULSE');
      setHoldUpPromptActive(true);
      const scale = Math.max(0.15, (flashIntensityRef.current ?? 100) / 100);
      applyTorch(true, 'dub');
      timerRef.current = setTimeout(() => applyTorch(false), Math.round(110 * scale));
    } else if (baseCmd === 'BLINK') {
      isRedirectingRef.current = false;
      activeModeRef.current = 'BLINK';
      setStagePhase('PULSE');
      setHoldUpPromptActive(true);
      const pattern = [100, 150, 100, 650]; 
      let step = 0;
      const playHeartbeat = () => {
        if (isRedirectingRef.current) return;
        const duration = pattern[step];
        const isOn = (step === 0 || step === 2); 
        const beatType = step === 2 ? 'dub' : 'lub';
        applyTorch(isOn, beatType);
        step = (step + 1) % pattern.length;
        timerRef.current = setTimeout(playHeartbeat, duration);
      };
      playHeartbeat();
    } else if (baseCmd === 'STROBE') {
      isRedirectingRef.current = false;
      activeModeRef.current = 'STROBE';
      setStagePhase('PULSE');
      setHoldUpPromptActive(true);
      let strobeOn = true;
      const playStrobe = () => {
        if (isRedirectingRef.current) return;
        applyTorch(strobeOn, 'strobe');
        const randomDelay = strobeOn
          ? Math.floor(Math.random() * 45) + 55
          : Math.floor(Math.random() * 65) + 60;
        strobeOn = !strobeOn;
        timerRef.current = setTimeout(playStrobe, randomDelay);
      };
      playStrobe();
    } else if (baseCmd === 'REDIRECT') {
      isRedirectingRef.current = true;
      if (clientPresenceRefHolder.current) {
        remove(clientPresenceRefHolder.current).catch(() => {});
      }
      clearPhaseTimeouts();
      stopActiveSynthNodes();
      clearTimeout(timerRef.current);
      setIsFlashing(false);

      if (trackRef.current) {
        try {
          trackRef.current.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
          trackRef.current.stop();
        } catch (e) {}
      }
      if (silentAudioRef.current) {
        try { silentAudioRef.current.pause(); } catch (e) {}
      }
      if (navigator.vibrate) navigator.vibrate(0);

      const rawUrl = (parts[2] || '').trim();
      const passedFeedbackUrl = (parts[3] || '').trim();

      executeGuaranteedRedirect(
        rawUrl || DEFAULT_REDIRECT_URL,
        passedFeedbackUrl || feedbackUrlRef.current,
        true
      );
    }
  };

  // Admin-Only 5-Tap Return Trigger in Bottom-Right Corner
  const handleSecretClick = () => {
    if (!isAdmin) return;
    const currentTime = new Date().getTime();
    if (currentTime - secretLastClickTime.current < 500) {
      secretClickCount.current += 1;
    } else {
      secretClickCount.current = 1;
    }
    secretLastClickTime.current = currentTime;

    if (secretClickCount.current === 5) {
      secretClickCount.current = 0;
      if (onEnterMaster) {
        onEnterMaster();
      }
    }
  };

  const revealCharCount = Math.max(targetChars.length, 1);
  const revealSpaceCount = targetChars.filter((item) => item.ch === ' ').length;
  const revealNonSpaceCount = revealCharCount - revealSpaceCount;
  const revealLetterSpacingEm = (
    revealCharCount <= 5 ? 0.16 : revealCharCount <= 8 ? 0.13 : revealCharCount <= 12 ? 0.10 : 0.09
  ).toFixed(2);
  const revealWordSpaceEm = 0.52;
  const revealWidthFactor =
    revealNonSpaceCount * 0.78 +
    revealSpaceCount * revealWordSpaceEm +
    Math.max(0, revealCharCount - 1) * Number(revealLetterSpacingEm);
  const rawRevealVw = 86.0 / Math.max(revealWidthFactor, 1);
  const revealFontSizeVw = (Number.isFinite(rawRevealVw) ? Math.max(4.5, Math.min(17.0, rawRevealVw)) : 12.0).toFixed(2);

  const mappedRippleSubStage = shutterStage === 'CLOSED_WHITE'
    ? 'RIPPLE_PURE'
    : shutterStage === 'IRIS_DARK'
      ? 'RIPPLE_LETTERS'
      : 'RIPPLE_HORIZON';

  // Continuous live dimmer veil: 100% slider = 0.0 veil (full bright), 0% slider = 1.0 veil (full blackout)
  const continuousDimmerVeilOpacity = stagePhase === 'PULSE' && cameraReady
    ? Math.max(0, Math.min(1, 1 - (flashIntensity / 100)))
    : 0;
  // Beat contrast flash during Heartbeat / Strobe (scaled by slider brightness, never overriding steady ON)
  const isSteadyOn = activeModeRef.current === 'ON';
  const beatFlashOverlayOpacity = stagePhase === 'PULSE' && cameraReady && isFlashing && !isSteadyOn
    ? Math.max(0, Math.min(1, flashIntensity / 100))
    : 0;
  const effectiveDarkness = Math.max(continuousDimmerVeilOpacity, beatFlashOverlayOpacity);
  const isHighContrastFlash = effectiveDarkness >= 0.5;

  return (
    <div className={`min-h-[100dvh] relative flex flex-col items-center justify-center transition-colors duration-300 overflow-hidden select-none ${
      stagePhase !== 'PULSE' ? 'bg-black text-white' :
      !cameraReady ? 'bg-[#f4f4f2] text-black' :
      'bg-white text-black'
    }`}>
      {stagePhase === 'PULSE' && cameraReady && (
        <div
          style={{ opacity: effectiveDarkness }}
          className="fixed inset-0 bg-black pointer-events-none z-[25] transition-opacity duration-75 linear"
        />
      )}
      <style>{`
        @keyframes shutterSubtlePulse {
          0%, 100% { transform: scale(1) rotate(0deg); }
          50% { transform: scale(1.018) rotate(1.2deg); }
        }
        @keyframes rimLightOrbit {
          0% { transform: rotate(-45deg); }
          100% { transform: rotate(315deg); }
        }
        @keyframes vortexSpinClockwise {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        @keyframes vortexSpinCounter {
          0% { transform: rotate(360deg); }
          100% { transform: rotate(0deg); }
        }
        @keyframes acousticConePulse {
          0%, 100% { transform: scale(0.96); opacity: 0.85; }
          50% { transform: scale(1.05); opacity: 1; }
        }
        @keyframes moldedRippleExpand {
          0% { transform: scale(0.75); opacity: 0; }
          15% { opacity: 0.9; }
          80% { opacity: 0.35; }
          100% { transform: scale(5.8); opacity: 0; }
        }
        @keyframes stardustTwinkle {
          0% { opacity: 0.15; transform: scale(0.7); }
          100% { opacity: 0.95; transform: scale(1.3); }
        }
        @keyframes glyphRippleFloat {
          0% { opacity: 0.2; filter: blur(1px); }
          100% { opacity: 0.85; filter: blur(0px); }
        }
        @keyframes soundwaveMorph {
          0% { transform: scaleY(0.25); }
          100% { transform: scaleY(1.35); }
        }
        @keyframes seismographSpike {
          0% { transform: scaleY(0.12); opacity: 0.35; }
          100% { transform: scaleY(1.18); opacity: 1; }
        }
        @keyframes floatSpark {
          0% { transform: translate(0px, 0px); opacity: 0.25; }
          100% { transform: translate(var(--dx), var(--dy)); opacity: 0.95; }
        }
        @keyframes artisticHeartbeat {
          0%, 100% { transform: scale(1); }
          14% { transform: scale(1.06); }
          28% { transform: scale(0.99); }
          42% { transform: scale(1.035); }
          70% { transform: scale(1); }
        }
        @keyframes subtleAura {
          0%, 100% { transform: scale(0.95); opacity: 0.18; }
          50% { transform: scale(1.12); opacity: 0.04; }
        }
        @keyframes inwardThoughtWave {
          0% { transform: scale(3.6); opacity: 0; }
          25% { opacity: 0.28; }
          85% { opacity: 0.12; }
          100% { transform: scale(0.15); opacity: 0; }
        }
      `}</style>

      {/* Top-Left Status Dot (Visual-only indicator) */}
      <div className="absolute top-4 left-4 z-50 opacity-25 pointer-events-none">
        <div className={`w-3 h-3 rounded-full ${dbStatus === 'live' ? 'bg-green-500 shadow-[0_0_10px_#22c55e]' : dbStatus === 'error' ? 'bg-red-500 shadow-[0_0_10px_#ef4444]' : 'bg-yellow-500 animate-pulse'}`}></div>
      </div>

      {/* Admin-Only 5-Tap Return Zone in Bottom-Right Corner (not rendered at all for spectators) */}
      {isAdmin && (
        <div
          onPointerDown={(e) => { e.stopPropagation(); handleSecretClick(); }}
          className="absolute bottom-0 right-0 w-24 h-24 z-[100] bg-black/0 touch-none cursor-pointer"
        />
      )}

      <video ref={videoRef} autoPlay playsInline muted className="fixed top-0 left-0 opacity-[0.01] w-4 h-4 pointer-events-none z-0" />

      {stagePhase === 'STAGE_1' && (
        <div className={`relative flex items-center justify-center w-full min-h-[100dvh] overflow-hidden bg-black select-none pointer-events-none transition-opacity duration-500 ease-in-out ${emblemVisible ? 'opacity-100' : 'opacity-0'}`}>
          {revealTheme === 'APERTURE_VORTEX' ? (
            <FocusApertureIrisStage1 shutterStage={shutterStage} />
          ) : (
            <ExpandedResonanceRippleStage1 subStage={mappedRippleSubStage} />
          )}
        </div>
      )}

      {stagePhase === 'STAGE_2' && (
        <div className={`relative w-full min-h-[100dvh] bg-black overflow-hidden transition-opacity duration-700 ease-in-out ${stormVisible ? 'opacity-100' : 'opacity-0'}`}>
          {revealTheme === 'APERTURE_VORTEX' ? (
            <MagneticVortexStage2 coreFlareActive={vortexFlare} />
          ) : (
            <ExpandedResonanceSoundwaveStage2 waveStage={waveSubStage} />
          )}
        </div>
      )}

      {(stagePhase === 'CONVERGE' || stagePhase === 'LOCKED') && (
        <NeonScrambleReveal
          chars={targetChars}
          isLocked={stagePhase === 'LOCKED'}
          fontSizeVw={revealFontSizeVw}
          wordSpaceEm={revealWordSpaceEm}
          letterSpacingEm={revealLetterSpacingEm}
          postLockCaption={postLockCaption}
        />
      )}

      {stagePhase === 'PULSE' && (
        !cameraReady ? (
          <div 
            onClick={startCamera}
            role="button"
            tabIndex={0}
            className={`relative flex flex-col items-center justify-between w-full min-h-[100dvh] py-12 px-6 z-10 cursor-pointer select-none transition-opacity duration-700 ease-in-out overflow-hidden ${uiReady ? 'opacity-100' : 'opacity-0'}`}
          >
            <div className="flex items-center space-x-2.5 pt-2 opacity-80">
              <span className="w-1.5 h-1.5 rounded-full bg-[#d91b1b] shadow-[0_0_8px_#d91b1b] animate-pulse"></span>
              <span className="text-[10px] font-semibold uppercase tracking-[0.38em] text-zinc-500">
                Touch the Heart
              </span>
            </div>

            <div className="relative flex items-center justify-center w-full my-auto">
              <div 
                className="absolute w-[92vw] max-w-[420px] aspect-square rounded-full bg-red-600/10 blur-2xl pointer-events-none"
                style={{ animation: 'subtleAura 3.6s ease-in-out infinite' }}
              />
              <div 
                className="absolute w-[78vw] max-w-[350px] aspect-square rounded-full border border-red-600/15 pointer-events-none"
                style={{ animation: 'subtleAura 2.2s ease-in-out infinite' }}
              />

              <div 
                className="relative flex items-center justify-center w-[88vw] max-w-[390px] aspect-square transition-transform active:scale-95"
                style={{ animation: 'artisticHeartbeat 2.2s infinite ease-in-out' }}
              >
                <svg 
                  viewBox="0 0 24 24" 
                  className="w-full h-full text-[#d91b1b] fill-current drop-shadow-[0_22px_45px_rgba(217,27,27,0.32)]"
                >
                  <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                </svg>

                <div className="absolute inset-0 flex flex-col items-center justify-center pb-5 px-8 text-center pointer-events-none">
                  <span className="text-[9px] font-medium uppercase tracking-[0.42em] text-white/75 mb-2">
                    Begin
                  </span>
                  <span className="text-base sm:text-lg font-extrabold uppercase tracking-[0.32em] text-white drop-shadow-sm">
                    Experiment
                  </span>
                  <div className="w-6 h-[1px] bg-white/40 mt-3.5" />
                </div>
              </div>
            </div>

            <div className="w-full max-w-xs text-center pb-2">
              <p className="text-zinc-400 text-[9.5px] font-medium uppercase tracking-[0.26em] leading-relaxed">
                Please allow camera access when prompted to join the experience
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="absolute top-16 left-0 right-0 w-full px-8 text-center pointer-events-none z-20 flex flex-col items-center">
              <div className="flex items-center space-x-2 mb-3">
                <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-ping" />
                <span className="text-[9px] font-mono font-bold uppercase tracking-[0.3em] text-red-600/80">
                  Collective Resonance
                </span>
              </div>
              <p 
                className={`text-xs sm:text-sm font-bold uppercase tracking-[0.24em] leading-relaxed max-w-xs transition-opacity duration-500 ${
                  promptFade ? 'opacity-90' : 'opacity-0'
                } ${isHighContrastFlash ? 'text-zinc-200' : 'text-zinc-600'}`}
              >
                {EMOTIONAL_TUNING_PROMPTS[promptIndex]}
              </p>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center w-full relative">
              <div className="absolute inset-x-0 flex items-center justify-center pointer-events-none overflow-hidden">
                <svg 
                  viewBox="0 0 400 100" 
                  className={`w-full max-w-md h-24 transition-all duration-150 ${
                    isFlashing || isThumbHolding 
                      ? 'opacity-65 scale-y-125' 
                      : 'opacity-20 scale-y-100'
                  }`}
                >
                  <polyline
                    fill="none"
                    stroke="#dc2626"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points="0,50 130,50 148,50 158,36 168,62 180,14 194,86 206,40 218,50 270,50 400,50"
                  />
                </svg>
              </div>

              <div 
                onPointerDown={handleThumbDown}
                onPointerUp={handleThumbUp}
                onPointerLeave={handleThumbUp}
                onPointerCancel={handleThumbUp}
                onContextMenu={(e) => e.preventDefault()}
                className="relative flex items-center justify-center w-56 h-56 cursor-pointer touch-none z-10"
              >
                <div 
                  className="absolute w-24 h-24 border border-red-600/40 rounded-full pointer-events-none"
                  style={{ animation: `inwardThoughtWave ${isThumbHolding ? '1.6s' : '3.6s'} cubic-bezier(0.2, 0.8, 0.4, 1) infinite` }}
                />
                <div 
                  className="absolute w-24 h-24 border border-red-600/30 rounded-full pointer-events-none"
                  style={{ animation: `inwardThoughtWave ${isThumbHolding ? '1.6s' : '3.6s'} cubic-bezier(0.2, 0.8, 0.4, 1) infinite 1.2s` }}
                />
                <div 
                  className="absolute w-24 h-24 border border-red-600/25 rounded-full pointer-events-none"
                  style={{ animation: `inwardThoughtWave ${isThumbHolding ? '1.6s' : '3.6s'} cubic-bezier(0.2, 0.8, 0.4, 1) infinite 2.4s` }}
                />

                {isThumbHolding && (
                  <div className="absolute w-32 h-32 rounded-full bg-red-600/20 animate-ping pointer-events-none" />
                )}

                <div 
                  className={`rounded-full bg-red-600 transition-all duration-200 shadow-[0_0_25px_rgba(220,38,38,0.65)] ${
                    isThumbHolding ? 'w-11 h-11 scale-110' : thumbFocused ? 'w-8 h-8' : 'w-7 h-7'
                  }`}
                />
              </div>

              <div className="mt-2 text-center pointer-events-none z-20 px-6">
                {thumbFocused ? (
                  <p className="text-[10px] font-mono font-bold uppercase tracking-[0.25em] text-red-600">
                    ♥ Presence Felt
                  </p>
                ) : isThumbHolding ? (
                  <p className="text-[10px] font-mono font-bold uppercase tracking-[0.25em] text-red-500">
                    ♥ Feeling the Pulse...
                  </p>
                ) : (
                  <p className="text-[9.5px] font-mono font-bold uppercase tracking-[0.25em] text-zinc-400">
                    Hold Thumb on Pulse to Focus
                  </p>
                )}
              </div>
            </div>

            <div className="absolute bottom-14 left-0 right-0 w-full text-center px-6 pointer-events-none z-20 space-y-2.5">
              <div
                className={`transition-all duration-1000 ease-in-out ${
                  holdUpPromptActive
                    ? 'opacity-100 translate-y-0'
                    : 'opacity-0 translate-y-2 pointer-events-none'
                }`}
              >
                <h1 className="text-[26px] sm:text-[28px] font-black uppercase tracking-[0.15em] leading-tight">
                  Hold up your<br/>phone
                </h1>
              </div>
              <p className={`text-[10px] font-bold uppercase tracking-[0.28em] ${isHighContrastFlash ? 'text-zinc-300' : 'text-zinc-400'}`}>
                Let their memory fill the room
              </p>
            </div>
          </>
        )
      )}
    </div>
  );
}

// ==========================================
// SHOW CONTROL VIEW (Master Deck)
// ==========================================
function ControlView({ roomID, onSwitchToHeartbeatView, onLogout }) {
  const [isReady, setIsReady] = useState(false);
  const trackRef = useRef(null);
  const localVideoRef = useRef(null);
  const localTorchControllerRef = useRef(null);
  if (!localTorchControllerRef.current) {
    localTorchControllerRef.current = createTorchController(trackRef);
  }
  
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [localMode, setLocalMode] = useState('OFF');
  const [audienceMode, setAudienceMode] = useState('OFF');
  const [activePhase, setActivePhase] = useState('PHASE_1');

  const [revealTheme, setRevealTheme] = useState(() => localStorage.getItem('magicRevealStyle') || 'RIPPLE_WAVE');
  const revealThemeRef = useRef(revealTheme);
  const [sfxEnabled, setSfxEnabled] = useState(() => {
    const saved = localStorage.getItem('magicSfxEnabled');
    return saved !== null ? JSON.parse(saved) : true;
  });
  const [postLockCaption, setPostLockCaption] = useState(() => localStorage.getItem('magicPostLockCaption') || '');
  const [postLockCaptionEnabled, setPostLockCaptionEnabled] = useState(() => {
    const saved = localStorage.getItem('magicPostLockCaptionEnabled');
    return saved !== null ? JSON.parse(saved) : false;
  });

  // Local-only SFX audition engine for Master Settings (never broadcasts to spectators)
  const [sfxPreviewStage, setSfxPreviewStage] = useState(null);
  const previewAudioCtxRef = useRef(null);
  const previewActiveNodesRef = useRef([]);
  const previewTimeoutsRef = useRef([]);
  const previewSynthRef = useRef(null);
  if (!previewSynthRef.current) {
    previewSynthRef.current = createRevealSynth({
      getContext: () => previewAudioCtxRef.current,
      activeNodesRef: previewActiveNodesRef,
      isAllowed: () => true
    });
  }

  const [flashIntensity, setFlashIntensity] = useState(() => {
    const saved = localStorage.getItem('magicFlashIntensity');
    return saved !== null ? Math.max(0, Math.min(100, Number(saved))) : 100;
  });
  const flashIntensityRef = useRef(flashIntensity);

  const [isCuesTouchLocked, setIsCuesTouchLocked] = useState(true);
  const isCuesTouchLockedRef = useRef(true);
  const [cueLockConfirmArmed, setCueLockConfirmArmed] = useState(false);
  const cueLockConfirmTimeoutRef = useRef(null);

  const [masterMonitorPhase, setMasterMonitorPhase] = useState('NONE');
  const masterMonitorPhaseRef = useRef('NONE');
  const [masterEmblemVisible, setMasterEmblemVisible] = useState(false);
  const [masterShutterStage, setMasterShutterStage] = useState('CLOSED_WHITE');
  const [masterStormVisible, setMasterStormVisible] = useState(false);
  const [masterWaveSubStage, setMasterWaveSubStage] = useState('RIBBON_BEAM');
  const [masterVortexFlare, setMasterVortexFlare] = useState(false);
  const [masterConvergeActive, setMasterConvergeActive] = useState(false);
  const [masterRevealWord, setMasterRevealWord] = useState('');
  const masterPhaseTimeoutsRef = useRef([]);

  const [redirectUrl, setRedirectUrl] = useState(() => localStorage.getItem('magicRedirectUrl') || '');
  const [feedbackUrl, setFeedbackUrl] = useState(() => localStorage.getItem('magicFeedbackUrl') || DEFAULT_FEEDBACK_URL);
  const [redirectStatus, setRedirectStatus] = useState('HOLD TO REDIRECT');
  const [customText, setCustomText] = useState('');
  
  const [injectUrl, setInjectUrl] = useState(() => localStorage.getItem('magicInjectUrl') || '');
  const [injectPushUrl, setInjectPushUrl] = useState(() => {
    const saved = localStorage.getItem('magicInjectPushUrl');
    return saved !== null ? saved : DEFAULT_INJECT_PUSH_URL;
  });
  const [injectPushStatus, setInjectPushStatus] = useState('');
  const injectPushStatusTimerRef = useRef(null);
  const manualPushHoldUntilRef = useRef(0);
  const pollGenerationRef = useRef(0);
  const isPollingRef = useRef(false);
  const [injectKey, setInjectKey] = useState(() => localStorage.getItem('magicInjectKey') || 'peek');
  const [isInjectSyncing, setIsInjectSyncing] = useState(() => {
    const saved = localStorage.getItem('magicInjectSyncing');
    return saved !== null ? JSON.parse(saved) : true; 
  });
  const [peekedWord, setPeekedWord] = useState('');
  const peekedWordRef = useRef('');
  const lastInjectRef = useRef('');
  const isBaselineCaptureRef = useRef(true);
  const [holdUpPromptSent, setHoldUpPromptSent] = useState(false);
  const [isPeekEditorOpen, setIsPeekEditorOpen] = useState(false);
  const isPeekEditorOpenRef = useRef(false);
  const manualOverrideActiveRef = useRef(false);
  const peekPressTimerRef = useRef(null);
  const isPeekPressingRef = useRef(false);
  const peekInputRef = useRef(null);
  const [connectedCount, setConnectedCount] = useState(0);
  const connectedCountRef = useRef(0);
  const sessionUniqueIdsRef = useRef(new Set());
  const sessionPeakCountRef = useRef(0);
  const [sessionHistoryLog, setSessionHistoryLog] = useState(() => {
    try {
      const saved = localStorage.getItem(`magicSessionLog_${roomID}`);
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [clearLogConfirmArmed, setClearLogConfirmArmed] = useState(false);
  const clearLogConfirmTimerRef = useRef(null);
  const [swipedSessionId, setSwipedSessionId] = useState(null);
  const [swipeDragState, setSwipeDragState] = useState({ id: null, offsetX: 0 });
  const sessionRowSwipeRef = useRef({ id: null, startX: 0, startY: 0, active: false });
  const counterPressTimerRef = useRef(null);
  const isCounterPressingRef = useRef(false);

  const [lastKey, setLastKey] = useState('NONE'); 
  const hiddenInputRef = useRef(null);
  const deckContainerRef = useRef(null);

  const isCloudHydratedRef = useRef(false);
  const [isRecording, setIsRecording] = useState(false);
  const isRecordingRef = useRef(false);
  const [recConfirmArmed, setRecConfirmArmed] = useState(false);
  const recConfirmTimeoutRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  const [recordedSequence, setRecordedSequence] = useState([]);
  const recordedSequenceRef = useRef([]);
  const recordingStartRef = useRef(0);
  const playbackTimeoutsRef = useRef([]);

  const localTimerRef = useRef(null);
  const localPressTimer = useRef(null);
  const localStepRef = useRef(0);
  const isLocalPressing = useRef(false);
  
  const audiencePressTimer = useRef(null);
  const isAudiencePressing = useRef(false);

  const redirectPressTimer = useRef(null);
  const isRedirectPressing = useRef(false);

  const [isLogoutHolding, setIsLogoutHolding] = useState(false);
  const logoutPressTimer = useRef(null);
  const isLogoutPressing = useRef(false);

  const overlayExitClickCount = useRef(0);
  const overlayExitLastClickTime = useRef(0);

  const overlaySwipeRef = useRef({
    startX: null,
    startY: null,
    startTime: 0,
    swiped: false,
    multiTouch: false
  });

  const updateMasterMonitorPhase = (nextPhase) => {
    masterMonitorPhaseRef.current = nextPhase;
    setMasterMonitorPhase(nextPhase);
  };

  const masterTargetChars = useMemo(() => {
    const clean = (masterRevealWord || peekedWord || customText || 'JAMES').trim().replace(/\s+/g, ' ').toUpperCase();
    return clean.split('').map((ch, idx) => {
      const angle = (idx * 137.5) * (Math.PI / 180);
      const radius = 90 + (idx % 3) * 45;
      return {
        ch,
        startX: Math.round(Math.cos(angle) * radius),
        startY: Math.round(Math.sin(angle) * radius * 1.4),
      };
    });
  }, [masterRevealWord, peekedWord, customText]);

  const clearMasterPhaseTimeouts = () => {
    masterPhaseTimeoutsRef.current.forEach(clearTimeout);
    masterPhaseTimeoutsRef.current = [];
  };

  // Hydrate Settings, Recorded Choreography, and Session Log from localStorage + Firebase Cloud Backup (`${roomID}/masterBackup`)
  useEffect(() => {
    let localSeq = [];
    try {
      const saved = localStorage.getItem(`magicSequence_${roomID}`);
      if (saved) {
        localSeq = JSON.parse(saved);
        setRecordedSequence(localSeq);
        recordedSequenceRef.current = localSeq;
      }
    } catch (e) {}

    let cancelled = false;
    get(ref(db, `${roomID}/masterBackup`))
      .then((snapshot) => {
        if (cancelled) return;
        const backup = snapshot.val();
        if (backup && typeof backup === 'object') {
          // Restore settings if localStorage was wiped by iOS 7-day purge
          if (backup.settings && typeof backup.settings === 'object') {
            const s = backup.settings;
            if (!localStorage.getItem('magicRedirectUrl') && typeof s.redirectUrl === 'string' && s.redirectUrl) {
              setRedirectUrl(s.redirectUrl);
            }
            if (!localStorage.getItem('magicFeedbackUrl') && typeof s.feedbackUrl === 'string' && s.feedbackUrl) {
              setFeedbackUrl(s.feedbackUrl);
            }
            if (!localStorage.getItem('magicInjectUrl') && typeof s.injectUrl === 'string' && s.injectUrl) {
              setInjectUrl(s.injectUrl);
            }
            if (localStorage.getItem('magicInjectPushUrl') === null && typeof s.injectPushUrl === 'string') {
              setInjectPushUrl(s.injectPushUrl);
            }
            if (!localStorage.getItem('magicInjectKey') && typeof s.injectKey === 'string' && s.injectKey) {
              setInjectKey(s.injectKey);
            }
            if (localStorage.getItem('magicInjectSyncing') === null && typeof s.isInjectSyncing === 'boolean') {
              setIsInjectSyncing(s.isInjectSyncing);
            }
            if (!localStorage.getItem('magicRevealStyle') && typeof s.revealTheme === 'string' && s.revealTheme) {
              setRevealTheme(s.revealTheme);
            }
            if (localStorage.getItem('magicSfxEnabled') === null && typeof s.sfxEnabled === 'boolean') {
              setSfxEnabled(s.sfxEnabled);
            }
            if (localStorage.getItem('magicFlashIntensity') === null && typeof s.flashIntensity === 'number') {
              setFlashIntensity(Math.max(0, Math.min(100, s.flashIntensity)));
            }
            if (!localStorage.getItem('magicPostLockCaption') && typeof s.postLockCaption === 'string' && s.postLockCaption) {
              setPostLockCaption(s.postLockCaption);
            }
            if (localStorage.getItem('magicPostLockCaptionEnabled') === null && typeof s.postLockCaptionEnabled === 'boolean') {
              setPostLockCaptionEnabled(s.postLockCaptionEnabled);
            }
          }

          // Restore Recorded Choreography if local is empty
          if ((!localSeq || localSeq.length === 0) && Array.isArray(backup.recordedSequence) && backup.recordedSequence.length > 0) {
            setRecordedSequence(backup.recordedSequence);
            recordedSequenceRef.current = backup.recordedSequence;
            try {
              localStorage.setItem(`magicSequence_${roomID}`, JSON.stringify(backup.recordedSequence));
            } catch (e) {}
          }

          // Restore or merge Session History Log
          if (Array.isArray(backup.sessionHistoryLog) && backup.sessionHistoryLog.length > 0) {
            setSessionHistoryLog((prevLocal) => {
              if (!prevLocal || prevLocal.length === 0) {
                try {
                  localStorage.setItem(`magicSessionLog_${roomID}`, JSON.stringify(backup.sessionHistoryLog));
                } catch (e) {}
                return backup.sessionHistoryLog;
              }
              const seenIds = new Set(prevLocal.map((item) => item.id).filter(Boolean));
              const merged = [...prevLocal];
              backup.sessionHistoryLog.forEach((item) => {
                if (item && item.id && !seenIds.has(item.id)) {
                  seenIds.add(item.id);
                  merged.push(item);
                }
              });
              merged.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
              try {
                localStorage.setItem(`magicSessionLog_${roomID}`, JSON.stringify(merged));
              } catch (e) {}
              return merged;
            });
          }
        }
        isCloudHydratedRef.current = true;
      })
      .catch(() => {
        isCloudHydratedRef.current = true;
      });

    return () => {
      cancelled = true;
    };
  }, [roomID]);

  useEffect(() => {
    return () => {
      previewTimeoutsRef.current.forEach(clearTimeout);
      previewTimeoutsRef.current = [];
      if (previewSynthRef.current) previewSynthRef.current.stopActiveNodes();
      if (previewAudioCtxRef.current) {
        previewAudioCtxRef.current.close().catch(() => {});
        previewAudioCtxRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    revealThemeRef.current = revealTheme;
    localStorage.setItem('magicRevealStyle', revealTheme);
    set(ref(db, `${roomID}/revealStyle`), revealTheme).catch(() => {});
  }, [revealTheme, roomID]);

  useEffect(() => {
    localStorage.setItem('magicSfxEnabled', JSON.stringify(sfxEnabled));
    set(ref(db, `${roomID}/sfxEnabled`), sfxEnabled).catch(() => {});
  }, [sfxEnabled, roomID]);

  const lastIntensitySyncRef = useRef(0);
  const intensitySyncTimerRef = useRef(null);

  useEffect(() => {
    flashIntensityRef.current = flashIntensity;
    localStorage.setItem('magicFlashIntensity', String(flashIntensity));
    if (localMode === 'ON' && localTorchControllerRef.current) {
      localTorchControllerRef.current(flashIntensity > 0, flashIntensity / 100, true);
    }

    const now = Date.now();
    const elapsed = now - lastIntensitySyncRef.current;
    clearTimeout(intensitySyncTimerRef.current);

    if (elapsed >= 45 || flashIntensity === 0 || flashIntensity === 100) {
      lastIntensitySyncRef.current = now;
      set(ref(db, `${roomID}/flashIntensity`), flashIntensity).catch(() => {});
    } else {
      intensitySyncTimerRef.current = setTimeout(() => {
        lastIntensitySyncRef.current = Date.now();
        set(ref(db, `${roomID}/flashIntensity`), flashIntensity).catch(() => {});
      }, 45 - elapsed);
    }
  }, [flashIntensity, roomID]);

  useEffect(() => {
    const textRef = ref(db, `${roomID}/buttonText`);
    const unsubText = onValue(textRef, (snapshot) => {
      const val = snapshot.val();
      const cleaned = val && String(val).trim() !== '' ? String(val).trim() : '';
      if (cleaned || manualOverrideActiveRef.current) {
        setPeekedWord(cleaned);
        peekedWordRef.current = cleaned;
      }
    });

    const holdUpRef = ref(db, `${roomID}/promptHoldUp`);
    const unsubHoldUp = onValue(holdUpRef, (snapshot) => {
      setHoldUpPromptSent(Boolean(snapshot.val()));
    });

    const spectatorsRef = ref(db, `${roomID}/connectedSpectators`);
    let latestData = null;

    const evaluateSpectators = (data) => {
      if (!data || typeof data !== 'object') {
        setConnectedCount(0);
        connectedCountRef.current = 0;
        return;
      }
      const now = Date.now();
      const activeIds = [];
      Object.keys(data).forEach((key) => {
        const entry = data[key];
        const lastSeen = entry && typeof entry === 'object' ? Number(entry.lastSeen || 0) : 0;
        if (lastSeen > 0 && now - lastSeen < 30000) {
          activeIds.push(key);
        } else if (lastSeen > 0 && now - lastSeen >= 35000) {
          // Auto-purge stale ghost entry from Firebase
          remove(ref(db, `${roomID}/connectedSpectators/${key}`)).catch(() => {});
        }
      });
      activeIds.forEach((id) => sessionUniqueIdsRef.current.add(id));
      if (activeIds.length > sessionPeakCountRef.current) {
        sessionPeakCountRef.current = activeIds.length;
      }
      connectedCountRef.current = activeIds.length;
      setConnectedCount(activeIds.length);
    };

    const unsubSpectators = onValue(spectatorsRef, (snapshot) => {
      latestData = snapshot.val();
      evaluateSpectators(latestData);
    });

    const pruneInterval = setInterval(() => {
      evaluateSpectators(latestData);
    }, 4000);

    return () => {
      clearInterval(pruneInterval);
      unsubText();
      unsubHoldUp();
      unsubSpectators();
    };
  }, [roomID]);

  useEffect(() => {
    if (!isRecording) {
      try {
        localStorage.setItem(`magicSequence_${roomID}`, JSON.stringify(recordedSequence));
      } catch (e) {}
      if (isCloudHydratedRef.current) {
        set(ref(db, `${roomID}/masterBackup/recordedSequence`), recordedSequence).catch(() => {});
      }
    }
  }, [recordedSequence, isRecording, roomID]);

  useEffect(() => {
    try {
      localStorage.setItem('magicInjectUrl', injectUrl);
      localStorage.setItem('magicInjectPushUrl', injectPushUrl);
      localStorage.setItem('magicInjectKey', injectKey);
      localStorage.setItem('magicInjectSyncing', JSON.stringify(isInjectSyncing));
      localStorage.setItem('magicRedirectUrl', redirectUrl);
      localStorage.setItem('magicFeedbackUrl', feedbackUrl);
      localStorage.setItem('magicPostLockCaption', postLockCaption);
      localStorage.setItem('magicPostLockCaptionEnabled', JSON.stringify(postLockCaptionEnabled));
    } catch (e) {}

    const activeFeedback = (feedbackUrl && feedbackUrl.trim() !== '') ? feedbackUrl.trim() : DEFAULT_FEEDBACK_URL;
    set(ref(db, `${roomID}/feedbackUrl`), activeFeedback).catch(() => {});

    const activeCaption = postLockCaptionEnabled ? postLockCaption.trim() : '';
    set(ref(db, `${roomID}/postLockCaption`), activeCaption).catch(() => {});

    if (isCloudHydratedRef.current) {
      set(ref(db, `${roomID}/masterBackup/settings`), {
        redirectUrl,
        feedbackUrl,
        injectUrl,
        injectPushUrl,
        injectKey,
        isInjectSyncing,
        revealTheme,
        sfxEnabled,
        flashIntensity,
        postLockCaption,
        postLockCaptionEnabled,
        updatedAt: Date.now()
      }).catch(() => {});
    }
  }, [injectUrl, injectPushUrl, injectKey, isInjectSyncing, redirectUrl, feedbackUrl, revealTheme, sfxEnabled, flashIntensity, postLockCaption, postLockCaptionEnabled, roomID]);

  useEffect(() => {
    let timer;
    let cancelled = false;

    const executeMasterPoll = async () => {
      if (cancelled) return;
      if (!isInjectSyncing || !injectUrl || !injectUrl.trim()) return;
      if (isPollingRef.current) return;
      if (Date.now() < manualPushHoldUntilRef.current) return;

      isPollingRef.current = true;
      const myGen = pollGenerationRef.current;

      try {
        const cleanEndpoint = injectUrl.trim();
        const sep = cleanEndpoint.includes('?') ? '&' : '?';
        const urlWithBust = `${cleanEndpoint}${sep}_t=${Date.now()}`;

        let text = "";
        try {
          const res = await fetch(urlWithBust, { cache: 'no-store' });
          if (!res.ok) throw new Error();
          text = await res.text();
        } catch (e) {
          const targetUrl = encodeURIComponent(urlWithBust);
          const proxyUrl = `https://api.allorigins.win/raw?url=${targetUrl}&_t=${Date.now()}`;
          const res2 = await fetch(proxyUrl, { cache: 'no-store' });
          text = await res2.text();
        }

        // Discard stale in-flight poll if a manual Set Word / Clear happened while fetching
        if (cancelled || myGen !== pollGenerationRef.current || Date.now() < manualPushHoldUntilRef.current) {
          return;
        }

        let word = "";
        try {
          const json = JSON.parse(text);
          const keyToPoll = injectKey.trim() || 'peek';
          if (json && json[keyToPoll] !== undefined && json[keyToPoll] !== null) {
            word = String(json[keyToPoll]).trim();
          } else if (json && json.data && json.data[keyToPoll] !== undefined) {
            word = String(json.data[keyToPoll]).trim();
          } else if (typeof json === 'string') {
            word = json.trim();
          }
        } catch (e) {
          const rawText = (text || '').trim();
          if (rawText && !rawText.startsWith('<') && rawText.length < 60) {
            word = rawText;
          }
        }

        if (word) {
          if (isBaselineCaptureRef.current) {
            isBaselineCaptureRef.current = false;
            lastInjectRef.current = word;
            if (!manualOverrideActiveRef.current) {
              setPeekedWord(word);
              peekedWordRef.current = word;
            }
          } else if (word !== lastInjectRef.current) {
            lastInjectRef.current = word;
            manualOverrideActiveRef.current = false;
            setPeekedWord(word);
            peekedWordRef.current = word;
            set(ref(db, `${roomID}/buttonText`), word);
            set(ref(db, `${roomID}/promptHoldUp`), true);
          }
        } else if (isBaselineCaptureRef.current) {
          isBaselineCaptureRef.current = false;
        }
      } catch (e) {
      } finally {
        isPollingRef.current = false;
      }
    };

    const handleWakePoll = () => {
      if (document.visibilityState === 'visible') {
        executeMasterPoll();
      }
    };

    if (isInjectSyncing && injectUrl) {
      executeMasterPoll();
      timer = setInterval(executeMasterPoll, 400);
      document.addEventListener('visibilitychange', handleWakePoll);
      window.addEventListener('focus', executeMasterPoll);
    }
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleWakePoll);
      window.removeEventListener('focus', executeMasterPoll);
    };
  }, [isInjectSyncing, injectUrl, injectKey, roomID]);

  useEffect(() => {
    setIsReady(true);
    acquireTorchCapableRearStream(localVideoRef.current)
      .then(res => {
        if (res && res.track) trackRef.current = res.track;
      })
      .catch(() => {});

    const keepRemoteLocked = () => {
      if (isPeekEditorOpenRef.current) return;
      const activeEl = document.activeElement;
      const isTypingInSettings = activeEl && activeEl.tagName === 'INPUT' && activeEl.type === 'text' && activeEl !== hiddenInputRef.current;
      if (!isTypingInSettings) {
        if (hiddenInputRef.current) {
          hiddenInputRef.current.focus({ preventScroll: true });
        }
      }
    };

    const focusInterval = setInterval(keepRemoteLocked, 600);

    const handleKeyDown = (e) => {
      if (e.repeat) return; 
      if (isPeekEditorOpenRef.current) return;
      const activeEl = document.activeElement;
      const isTypingInSettings = activeEl && activeEl.tagName === 'INPUT' && activeEl.type === 'text' && activeEl !== hiddenInputRef.current;
      if (isTypingInSettings) return;
      
      const k = e.key;
      setLastKey(k);

      if (k === 'i' || k === 'I') { e.preventDefault(); fireInstantRedirect(); return; }
      if (k === 'r' || k === 'R') { e.preventDefault(); triggerPhase2Reveal(); return; }
      if (k === 'q' || k === 'Q') { e.preventDefault(); setShowQrModal((prev) => !prev); return; }
      if (isPlayingRef.current) { handleStopPlayback(); return; }
      if (k === 'p' || k === 'P') { e.preventDefault(); handlePlayToggle(); return; }
      
      if (k === 'u' || k === 'U') { e.preventDefault(); toggleLocalTorch(); }
      else if (k === 'b' || k === 'B') { e.preventDefault(); startLocalHeartbeat(); }
      else if (k === 's' || k === 'S') { e.preventDefault(); startLocalStrobe(); }
      else if (k === 'd' || k === 'D') { e.preventDefault(); toggleAudienceTorch(); }
      else if (k === 't' || k === 'T') { e.preventDefault(); startAudienceHeartbeat(); }
      else if (k === 'e' || k === 'E') { e.preventDefault(); startAudienceStrobe(); }
    };

    const handleKeyUp = (e) => {
      if (isPeekEditorOpenRef.current) return;
      const activeEl = document.activeElement;
      const isTypingInSettings = activeEl && activeEl.tagName === 'INPUT' && activeEl.type === 'text' && activeEl !== hiddenInputRef.current;
      if (isTypingInSettings) return;

      const k = e.key;
      if (k === 'b' || k === 'B') { e.preventDefault(); stopLocalHeartbeat(); }
      else if (k === 't' || k === 'T') { e.preventDefault(); stopAudienceHeartbeat(); }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);

    return () => {
      clearInterval(focusInterval);
      clearTimeout(recConfirmTimeoutRef.current);
      clearTimeout(cueLockConfirmTimeoutRef.current);
      clearTimeout(logoutPressTimer.current);
      clearTimeout(injectPushStatusTimerRef.current);
      clearMasterPhaseTimeouts();
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
    };
  }, [localMode, audienceMode, redirectUrl, feedbackUrl]); 

  const handleCounterDown = (e) => {
    e.stopPropagation();
    if (isCounterPressingRef.current) return;
    isCounterPressingRef.current = true;
    clearTimeout(counterPressTimerRef.current);
    counterPressTimerRef.current = setTimeout(() => {
      counterPressTimerRef.current = null;
      isCounterPressingRef.current = false;
      if (navigator.vibrate) navigator.vibrate(45);
      setClearLogConfirmArmed(false);
      setIsLogModalOpen(true);
    }, 550);
  };

  const handleCounterUp = (e) => {
    if (e) e.stopPropagation();
    isCounterPressingRef.current = false;
    if (counterPressTimerRef.current) {
      clearTimeout(counterPressTimerRef.current);
      counterPressTimerRef.current = null;
    }
  };

  const handleDeleteSingleSession = (targetId, targetIdx) => {
    setSessionHistoryLog((prev) => {
      const updated = prev.filter((item, i) => (item.id ? item.id !== targetId : i !== targetIdx));
      try {
        if (updated.length === 0) {
          localStorage.removeItem(`magicSessionLog_${roomID}`);
        } else {
          localStorage.setItem(`magicSessionLog_${roomID}`, JSON.stringify(updated));
        }
      } catch (e) {}
      set(ref(db, `${roomID}/masterBackup/sessionHistoryLog`), updated).catch(() => {});
      return updated;
    });
    if (swipedSessionId === targetId) setSwipedSessionId(null);
    if (navigator.vibrate) navigator.vibrate(35);
  };

  const handleSessionRowTouchStart = (e, rowKey) => {
    const t = e.touches && e.touches[0];
    if (!t) return;
    sessionRowSwipeRef.current = {
      id: rowKey,
      startX: t.clientX,
      startY: t.clientY,
      active: true
    };
  };

  const handleSessionRowTouchMove = (e, rowKey) => {
    const st = sessionRowSwipeRef.current;
    if (!st.active || st.id !== rowKey) return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;
    if (Math.abs(dy) > 28 && Math.abs(dx) < 20) {
      st.active = false;
      setSwipeDragState({ id: null, offsetX: 0 });
      return;
    }
    if (dx < 0) {
      const clamped = Math.max(-110, dx);
      setSwipeDragState({ id: rowKey, offsetX: clamped });
    } else if (swipedSessionId === rowKey && dx > 15) {
      setSwipeDragState({ id: rowKey, offsetX: Math.min(0, -84 + dx) });
    }
  };

  const handleSessionRowTouchEnd = (rowKey) => {
    const st = sessionRowSwipeRef.current;
    if (!st.active || st.id !== rowKey) return;
    st.active = false;
    const currentOffset = swipeDragState.id === rowKey ? swipeDragState.offsetX : 0;
    if (currentOffset <= -48) {
      setSwipedSessionId(rowKey);
    } else {
      if (swipedSessionId === rowKey) setSwipedSessionId(null);
    }
    setSwipeDragState({ id: null, offsetX: 0 });
  };

  const handleEraseSessionLog = () => {
    if (!clearLogConfirmArmed) {
      setClearLogConfirmArmed(true);
      clearTimeout(clearLogConfirmTimerRef.current);
      clearLogConfirmTimerRef.current = setTimeout(() => {
        setClearLogConfirmArmed(false);
      }, 2000);
      return;
    }
    clearTimeout(clearLogConfirmTimerRef.current);
    setClearLogConfirmArmed(false);
    setSwipedSessionId(null);
    setSessionHistoryLog([]);
    try {
      localStorage.removeItem(`magicSessionLog_${roomID}`);
    } catch (e) {}
    set(ref(db, `${roomID}/masterBackup/sessionHistoryLog`), []).catch(() => {});
  };

  const handleCueLockButtonTap = () => {
    if (!cueLockConfirmArmed) {
      setCueLockConfirmArmed(true);
      clearTimeout(cueLockConfirmTimeoutRef.current);
      cueLockConfirmTimeoutRef.current = setTimeout(() => {
        setCueLockConfirmArmed(false);
      }, 1500);
      return;
    }

    clearTimeout(cueLockConfirmTimeoutRef.current);
    setCueLockConfirmArmed(false);
    const nextLockedState = !isCuesTouchLockedRef.current;
    isCuesTouchLockedRef.current = nextLockedState;
    setIsCuesTouchLocked(nextLockedState);
  };

  const handlePeekBoxDown = (e) => {
    e.stopPropagation();
    if (isPeekPressingRef.current) return;
    isPeekPressingRef.current = true;
    clearTimeout(peekPressTimerRef.current);
    peekPressTimerRef.current = setTimeout(() => {
      peekPressTimerRef.current = null;
      isPeekPressingRef.current = false;
      if (navigator.vibrate) navigator.vibrate(45);
      setCustomText(peekedWordRef.current || '');
      isPeekEditorOpenRef.current = true;
      setIsPeekEditorOpen(true);
      setTimeout(() => {
        if (peekInputRef.current) {
          peekInputRef.current.focus();
          peekInputRef.current.select();
        }
      }, 60);
    }, 550);
  };

  const handlePeekBoxUp = (e) => {
    if (e) e.stopPropagation();
    isPeekPressingRef.current = false;
    if (peekPressTimerRef.current) {
      clearTimeout(peekPressTimerRef.current);
      peekPressTimerRef.current = null;
    }
  };

  const closePeekEditor = () => {
    isPeekEditorOpenRef.current = false;
    setIsPeekEditorOpen(false);
    setTimeout(() => {
      if (hiddenInputRef.current) {
        hiddenInputRef.current.focus({ preventScroll: true });
      }
    }, 50);
  };

  const pushWordToInject = async (word) => {
    const rawBase = (injectPushUrl || '').trim();
    if (!rawBase || !word) return;

    let cleanBase = rawBase;
    if (!cleanBase.startsWith('http') && !cleanBase.includes('://')) {
      cleanBase = `https://${cleanBase}`;
    }

    const encoded = encodeURIComponent(word);
    clearTimeout(injectPushStatusTimerRef.current);
    setInjectPushStatus('SENDING TO INJECT...');

    const showPushFeedback = (msg) => {
      setInjectPushStatus(msg);
      clearTimeout(injectPushStatusTimerRef.current);
      injectPushStatusTimerRef.current = setTimeout(() => {
        setInjectPushStatus('');
      }, 3000);
    };

    try {
      let targetUrl = '';
      let isPostJson = false;

      if (cleanBase.includes('{word}')) {
        targetUrl = cleanBase.replace(/\{word\}/g, encoded);
      } else if (/\/s\/?$/i.test(cleanBase)) {
        if (word.includes('/')) {
          const origin = new URL(cleanBase).origin;
          targetUrl = `${origin}/api/relay?set=${encoded}`;
        } else {
          targetUrl = `${cleanBase.replace(/\/+$/, '')}/${encoded}`;
        }
      } else if (/[?&](set|peek|value|text)=$/i.test(cleanBase)) {
        targetUrl = `${cleanBase}${encoded}`;
      } else {
        targetUrl = cleanBase;
        isPostJson = true;
      }

      if (isPostJson) {
        const keyName = (injectKey || 'peek').trim() || 'peek';
        const res = await fetch(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [keyName]: word, peek: word, value: word, type: 'text' }),
          cache: 'no-store',
          keepalive: true
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } else {
        const res = await fetch(targetUrl, {
          method: 'GET',
          cache: 'no-store',
          keepalive: true
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      }

      lastInjectRef.current = word;
      manualPushHoldUntilRef.current = Date.now() + 350;
      showPushFeedback('SENT TO INJECT ✓');
    } catch (err) {
      // Fallback: no-cors GET still delivers the word even if a custom endpoint omits CORS headers
      try {
        const fallbackUrl = cleanBase.includes('{word}')
          ? cleanBase.replace(/\{word\}/g, encoded)
          : /\/s\/?$/i.test(cleanBase)
            ? `${cleanBase.replace(/\/+$/, '')}/${encoded}`
            : /[?&](set|peek|value|text)=$/i.test(cleanBase)
              ? `${cleanBase}${encoded}`
              : `${cleanBase}${cleanBase.includes('?') ? '&' : '?'}set=${encoded}`;
        await fetch(fallbackUrl, {
          method: 'GET',
          mode: 'no-cors',
          cache: 'no-store',
          keepalive: true
        });
        lastInjectRef.current = word;
        manualPushHoldUntilRef.current = Date.now() + 350;
        showPushFeedback('SENT TO INJECT ✓');
      } catch (err2) {
        showPushFeedback('INJECT SEND FAILED');
      }
    }
  };

  const handleSetCustomText = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (e && e.stopPropagation) e.stopPropagation();
    const rawVal = peekInputRef.current ? peekInputRef.current.value : customText;
    const trimmed = (rawVal || '').trim();
    pollGenerationRef.current += 1;
    manualOverrideActiveRef.current = true;
    setCustomText(trimmed);
    setPeekedWord(trimmed);
    peekedWordRef.current = trimmed;
    if (trimmed) {
      lastInjectRef.current = trimmed;
      manualPushHoldUntilRef.current = Date.now() + 1800;
    }
    set(ref(db, `${roomID}/buttonText`), trimmed).catch(() => {});
    set(ref(db, `${roomID}/promptHoldUp`), Boolean(trimmed)).catch(() => {});
    if (trimmed) {
      pushWordToInject(trimmed);
    }
    if (navigator.vibrate) navigator.vibrate(35);
    closePeekEditor();
  };

  const handleClearCustomText = (e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    pollGenerationRef.current += 1;
    manualOverrideActiveRef.current = true;
    setCustomText('');
    setPeekedWord('');
    peekedWordRef.current = '';
    set(ref(db, `${roomID}/buttonText`), '').catch(() => {});
    set(ref(db, `${roomID}/promptHoldUp`), false).catch(() => {});
    if (navigator.vibrate) navigator.vibrate(25);
    closePeekEditor();
  };

  const recordCue = (target, cmd) => {
    if (isRecordingRef.current) {
      const offset = Date.now() - recordingStartRef.current;
      const newCue = { target, cmd, offset };
      setRecordedSequence(prev => [...prev, newCue]);
      recordedSequenceRef.current.push(newCue);
    }
  };

  const getTargetRedirectUrl = () => formatValidUrl(redirectUrl, DEFAULT_REDIRECT_URL);
  const getTargetFeedbackUrl = () => formatValidUrl(feedbackUrl, DEFAULT_FEEDBACK_URL);

  const latchHoldUpPromptOn = () => {
    set(ref(db, `${roomID}/showHoldUpText`), true).catch(() => {});
  };

  const resetHoldUpPrompt = () => {
    set(ref(db, `${roomID}/showHoldUpText`), false).catch(() => {});
  };

  const fireAudienceCommand = (cmd, isPlayback = false) => {
    if (!isPlayback) recordCue('AUDIENCE', cmd);
    if (isPlayback && (cmd === 'ON' || cmd === 'OFF' || cmd === 'BLINK' || cmd === 'STROBE')) {
      setAudienceMode(cmd);
    }
    if (cmd === 'ON' || cmd === 'BLINK' || cmd === 'STROBE' || cmd === 'STRIKE_LUB' || cmd === 'STRIKE_DUB') {
      latchHoldUpPromptOn();
    }
    
    const nonce = Math.random().toString(36).slice(2, 8);
    let payload = `${cmd}|${Date.now()}|${nonce}`;
    if (cmd === 'REDIRECT') {
      payload = `REDIRECT|${Date.now()}|${getTargetRedirectUrl()}|${getTargetFeedbackUrl()}|${nonce}`;
    } else if (cmd === 'PHASE_REVEAL') {
      const wordToBroadcast = peekedWordRef.current || customText || 'JAMES';
      payload = `PHASE_REVEAL|${Date.now()}|${wordToBroadcast}|${revealThemeRef.current}|${nonce}`;
    }
    
    return set(ref(db, `${roomID}/audienceCommand`), payload).catch(err => {
      alert(`🔥 FIREBASE SYNC BLOCKED: ${err.message}`);
    });
  };

  const runMasterMonitorSequence = (wordToReveal) => {
    clearMasterPhaseTimeouts();
    setMasterRevealWord(wordToReveal);
    setMasterConvergeActive(false);
    setMasterEmblemVisible(false);
    setMasterShutterStage('CLOSED_WHITE');
    setMasterStormVisible(false);
    setMasterWaveSubStage('RIBBON_BEAM');
    setMasterVortexFlare(false);

    updateMasterMonitorPhase('STAGE_1');
    const tEmblemIn = setTimeout(() => setMasterEmblemVisible(true), 80);
    const tMidStage1 = setTimeout(() => setMasterShutterStage('IRIS_DARK'), 1900);
    const tOpenStage1 = setTimeout(() => setMasterShutterStage('OPEN_VORTEX'), 3100);
    const tEmblemOut = setTimeout(() => setMasterEmblemVisible(false), 4200);

    const tStormIn = setTimeout(() => {
      updateMasterMonitorPhase('STAGE_2');
      setTimeout(() => setMasterStormVisible(true), 60);
    }, 4400);

    const tSpikeBurst = setTimeout(() => {
      setMasterWaveSubStage('SPIKE_BURST');
    }, 5400);

    const tClimaxFlare = setTimeout(() => {
      setMasterWaveSubStage('LETTER_COMPRESS');
      setMasterVortexFlare(true);
    }, 7400);

    const tStormOut = setTimeout(() => {
      setMasterStormVisible(false);
    }, 9000);

    const tConverge = setTimeout(() => {
      updateMasterMonitorPhase('CONVERGE');
      setTimeout(() => setMasterConvergeActive(true), 60);
    }, 9600);

    const tLocked = setTimeout(() => {
      updateMasterMonitorPhase('LOCKED');
      setActivePhase('PHASE_2_DONE');
    }, 10900);

    masterPhaseTimeoutsRef.current = [
      tEmblemIn,
      tMidStage1,
      tOpenStage1,
      tEmblemOut,
      tStormIn,
      tSpikeBurst,
      tClimaxFlare,
      tStormOut,
      tConverge,
      tLocked
    ];
  };

  const resetToPhase1Pulse = () => {
    clearMasterPhaseTimeouts();
    setMasterEmblemVisible(false);
    setMasterShutterStage('CLOSED_WHITE');
    setMasterWaveSubStage('RIBBON_BEAM');
    setMasterVortexFlare(false);
    setMasterConvergeActive(false);
    updateMasterMonitorPhase('NONE');
    setActivePhase('PHASE_1');
    setAudienceMode('OFF');
    isBaselineCaptureRef.current = true;
    set(ref(db, `${roomID}/promptHoldUp`), true);
    resetHoldUpPrompt();
    fireAudienceCommand('PHASE_1_RESET');
  };

  const unlockLocalPreviewAudio = () => {
    try {
      if ('audioSession' in navigator) {
        navigator.audioSession.type = 'playback';
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!previewAudioCtxRef.current || previewAudioCtxRef.current.state === 'closed') {
        previewAudioCtxRef.current = new AudioCtx();
      }
      const ctx = previewAudioCtxRef.current;
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        ctx.resume().catch(() => {});
      }
      // Play a 1-sample silent buffer inside the tap gesture so iOS Safari unlocks Web Audio immediately
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
      return ctx;
    } catch (e) {
      return null;
    }
  };

  const stopLocalSfxPreview = () => {
    previewTimeoutsRef.current.forEach(clearTimeout);
    previewTimeoutsRef.current = [];
    if (previewSynthRef.current) {
      previewSynthRef.current.stopActiveNodes();
    }
    setSfxPreviewStage(null);
  };

  const handleToggleLocalSfxPreview = () => {
    if (sfxPreviewStage) {
      stopLocalSfxPreview();
      return;
    }

    stopLocalSfxPreview();
    unlockLocalPreviewAudio();

    const activeTheme = revealThemeRef.current || 'RIPPLE_WAVE';
    const isPandora = activeTheme === 'APERTURE_VORTEX';
    const sampleWord = (peekedWordRef.current || customText || 'STEVEN').trim();
    const nonSpaceCount = Math.max(1, sampleWord.replace(/\s+/g, '').length);

    setSfxPreviewStage('STAGE 1');
    previewSynthRef.current.playRevealSubDrone(activeTheme);

    const tTransition = setTimeout(() => {
      setSfxPreviewStage(isPandora ? 'UNSEAL' : 'DIVE');
      previewSynthRef.current.playApertureCyberSweep(activeTheme);
    }, 3100);

    const tRiser = setTimeout(() => {
      setSfxPreviewStage('RISER');
      previewSynthRef.current.playRevealTensionRiser(activeTheme);
    }, 4400);

    const tBreath = setTimeout(() => {
      setSfxPreviewStage('BREATH');
      previewSynthRef.current.stopActiveNodes();
      previewSynthRef.current.playVacuumPowerDown(activeTheme);
    }, 9000);

    const tLockIn = setTimeout(() => {
      setSfxPreviewStage('LOCK-IN');
      previewSynthRef.current.playRevealConvergenceImpact(activeTheme, nonSpaceCount, false);
    }, 9600);

    const tDone = setTimeout(() => {
      setSfxPreviewStage(null);
      previewTimeoutsRef.current = [];
    }, 13100);

    previewTimeoutsRef.current = [tTransition, tRiser, tBreath, tLockIn, tDone];
  };

  const triggerPhase2Reveal = () => {
    stopLocalSfxPreview();
    resetHoldUpPrompt();
    const wordToBroadcast = (peekedWordRef.current || customText || 'JAMES').trim();
    setActivePhase('REVEALING');
    setAudienceMode('OFF');
    fireAudienceCommand('PHASE_REVEAL');
    runMasterMonitorSequence(wordToBroadcast);
  };

  const executeSynchronizedRedirect = async () => {
    stopLocalSfxPreview();
    clearMasterPhaseTimeouts();
    playbackTimeoutsRef.current.forEach(clearTimeout);
    playbackTimeoutsRef.current = [];
    setIsPlaying(false);
    isPlayingRef.current = false;
    clearTimeout(localTimerRef.current);
    applyLocalTorch(false);
    setAudienceMode('OFF');

    // Log completed experiment session: Joined (Pulsing) vs. Stayed (Redirect) vs. Dropped Out
    const stayedAtRedirect = Math.max(0, Number(connectedCountRef.current || 0));
    const totalJoined = Math.max(
      sessionUniqueIdsRef.current.size,
      sessionPeakCountRef.current,
      stayedAtRedirect
    );
    const droppedOut = Math.max(0, totalJoined - stayedAtRedirect);
    const retentionRate = totalJoined > 0 ? Math.round((stayedAtRedirect / totalJoined) * 100) : 0;
    const revealedSubject = (peekedWordRef.current || customText || '').trim();
    const nowDate = new Date();
    const newEntry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      dateLabel: nowDate.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }),
      timeLabel: nowDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      totalJoined,
      stayedAtRedirect,
      droppedOut,
      retentionRate,
      totalDevices: totalJoined,
      peakConcurrent: sessionPeakCountRef.current,
      revealedWord: revealedSubject || '—'
    };
    try {
      const existingRaw = localStorage.getItem(`magicSessionLog_${roomID}`);
      const existingList = existingRaw ? JSON.parse(existingRaw) : sessionHistoryLog;
      const updatedList = [newEntry, ...(Array.isArray(existingList) ? existingList : [])];
      localStorage.setItem(`magicSessionLog_${roomID}`, JSON.stringify(updatedList));
      setSessionHistoryLog(updatedList);
      set(ref(db, `${roomID}/masterBackup/sessionHistoryLog`), updatedList).catch(() => {});
    } catch (e) {}
    sessionUniqueIdsRef.current = new Set();
    sessionPeakCountRef.current = 0;
    connectedCountRef.current = 0;
    setConnectedCount(0);

    const finalUrl = getTargetRedirectUrl();
    const targetFeedback = getTargetFeedbackUrl();
    setRedirectStatus('FIRED!');

    try {
      await Promise.race([
        Promise.all([
          fireAudienceCommand('REDIRECT'),
          set(ref(db, `${roomID}/showHoldUpText`), false).catch(() => {}),
          remove(ref(db, `${roomID}/connectedSpectators`)).catch(() => {})
        ]),
        new Promise((resolve) => setTimeout(resolve, 1000))
      ]);
      await new Promise((resolve) => setTimeout(resolve, 300));
    } catch (e) {}

    executeGuaranteedRedirect(finalUrl, targetFeedback, false);
  };

  const handleRecordButtonTap = () => {
    if (isRecordingRef.current) {
      setIsRecording(false);
      isRecordingRef.current = false;
      setRecConfirmArmed(false);
      clearTimeout(recConfirmTimeoutRef.current);
      return;
    }

    if (!recConfirmArmed) {
      setRecConfirmArmed(true);
      clearTimeout(recConfirmTimeoutRef.current);
      recConfirmTimeoutRef.current = setTimeout(() => setRecConfirmArmed(false), 1500);
      return;
    }

    clearTimeout(recConfirmTimeoutRef.current);
    setRecConfirmArmed(false);
    if (isPlayingRef.current) handleStopPlayback();
    setRecordedSequence([]); 
    recordedSequenceRef.current = [];
    recordingStartRef.current = Date.now();
    setIsRecording(true);
    isRecordingRef.current = true;
  };

  const handlePlayToggle = () => {
    if (isPlayingRef.current) handleStopPlayback();
    else {
      if (isRecordingRef.current) {
        setIsRecording(false);
        isRecordingRef.current = false;
      }
      if (recordedSequenceRef.current.length === 0) return;
      
      setIsPlaying(true);
      isPlayingRef.current = true;
      playbackTimeoutsRef.current.forEach(clearTimeout);
      playbackTimeoutsRef.current = [];

      let maxOffset = 0;
      recordedSequenceRef.current.forEach(({ target, cmd, offset }) => {
        const actualTarget = target || 'AUDIENCE';
        if (offset > maxOffset) maxOffset = offset;
        
        const tid = setTimeout(() => {
          if (actualTarget === 'AUDIENCE') fireAudienceCommand(cmd, true);
          else if (actualTarget === 'LOCAL') {
            if (cmd === 'ON') turnLocalOn(true);
            else if (cmd === 'OFF') turnLocalOff(true);
            else if (cmd === 'BLINK') startLocalHeartbeat(true);
            else if (cmd === 'STROBE') startLocalStrobe(true);
          }
        }, offset);
        
        playbackTimeoutsRef.current.push(tid);
      });

      const endTid = setTimeout(() => {
        setIsPlaying(false);
        isPlayingRef.current = false;
      }, maxOffset + 500);
      playbackTimeoutsRef.current.push(endTid);
    }
  };

  const handleStopPlayback = () => {
    playbackTimeoutsRef.current.forEach(clearTimeout);
    playbackTimeoutsRef.current = [];
    setIsPlaying(false);
    isPlayingRef.current = false;
    setAudienceMode('OFF');
    set(ref(db, `${roomID}/audienceCommand`), `OFF|${Date.now()}`);
    turnLocalOff(true); 
  };

  const applyLocalTorch = (active, isSteady = false) => {
    if (localTorchControllerRef.current) {
      const level = Math.max(0, Math.min(100, Number(flashIntensityRef.current ?? 100)));
      localTorchControllerRef.current(Boolean(active) && level > 0, level / 100, isSteady);
    }
  };

  const turnLocalOn = (isPlayback = false) => {
    if (!isPlayback) recordCue('LOCAL', 'ON');
    clearTimeout(localTimerRef.current);
    setLocalMode('ON');
    latchHoldUpPromptOn();
    applyLocalTorch(true, true);
  };

  const turnLocalOff = (isPlayback = false) => {
    if (!isPlayback) recordCue('LOCAL', 'OFF');
    clearTimeout(localTimerRef.current);
    setLocalMode('OFF');
    applyLocalTorch(false);
  };

  const toggleLocalTorch = () => localMode === 'OFF' ? turnLocalOn() : turnLocalOff();
  
  const startLocalHeartbeat = (isPlayback = false) => {
    if (!isPlayback) recordCue('LOCAL', 'BLINK');
    clearTimeout(localTimerRef.current);
    setLocalMode('BLINK');
    latchHoldUpPromptOn();
    localStepRef.current = 0;
    const pattern = [100, 150, 100, 650]; 
    const playLocalHeartbeat = () => {
      const isOn = (localStepRef.current === 0 || localStepRef.current === 2);
      applyLocalTorch(isOn);
      localStepRef.current = (localStepRef.current + 1) % pattern.length;
      localTimerRef.current = setTimeout(playLocalHeartbeat, pattern[localStepRef.current]);
    };
    playLocalHeartbeat();
  };
  const stopLocalHeartbeat = () => turnLocalOff();

  const startLocalStrobe = (isPlayback = false) => {
    if (!isPlayback) recordCue('LOCAL', 'STROBE');
    clearTimeout(localTimerRef.current);
    setLocalMode('STROBE');
    latchHoldUpPromptOn();
    const playLocalStrobe = () => {
      const isOn = Math.random() > 0.5;
      applyLocalTorch(isOn);
      const delay = Math.floor(Math.random() * 90) + 60;
      localTimerRef.current = setTimeout(playLocalStrobe, delay);
    };
    playLocalStrobe();
  };
  const toggleLocalStrobe = () => localMode === 'STROBE' ? turnLocalOff() : startLocalStrobe();

  const handleLocalDown = (fromRemote = false) => {
    if (!fromRemote && isCuesTouchLockedRef.current) return;
    if (isLocalPressing.current) return;
    isLocalPressing.current = true;
    localPressTimer.current = setTimeout(() => {
      localPressTimer.current = null;
      startLocalHeartbeat();
    }, 400); 
  };
  
  const handleLocalUp = (fromRemote = false) => {
    if (!fromRemote && isCuesTouchLockedRef.current) return;
    if (!isLocalPressing.current) return;
    isLocalPressing.current = false;
    if (localPressTimer.current) {
      clearTimeout(localPressTimer.current);
      localPressTimer.current = null;
      toggleLocalTorch();
    } else stopLocalHeartbeat();
  };

  const turnAudienceOn = () => { setAudienceMode('ON'); fireAudienceCommand('ON'); };
  const turnAudienceOff = () => { setAudienceMode('OFF'); fireAudienceCommand('OFF'); };
  const toggleAudienceTorch = () => audienceMode === 'OFF' ? turnAudienceOn() : turnAudienceOff();
  
  const startAudienceHeartbeat = () => { setAudienceMode('BLINK'); fireAudienceCommand('BLINK'); };
  const stopAudienceHeartbeat = () => turnAudienceOff();
  const toggleAudienceHeartbeat = () => audienceMode === 'BLINK' ? stopAudienceHeartbeat() : startAudienceHeartbeat();

  const startAudienceStrobe = () => { setAudienceMode('STROBE'); fireAudienceCommand('STROBE'); };
  const toggleAudienceStrobe = () => audienceMode === 'STROBE' ? turnAudienceOff() : startAudienceStrobe();

  const handleAudienceDown = (fromRemote = false) => {
    if (!fromRemote && isCuesTouchLockedRef.current) return;
    if (isAudiencePressing.current) return;
    isAudiencePressing.current = true;
    audiencePressTimer.current = setTimeout(() => {
      audiencePressTimer.current = null;
      startAudienceHeartbeat();
    }, 400); 
  };
  
  const handleAudienceUp = (fromRemote = false) => {
    if (!fromRemote && isCuesTouchLockedRef.current) return;
    if (!isAudiencePressing.current) return;
    isAudiencePressing.current = false;
    if (audiencePressTimer.current) {
      clearTimeout(audiencePressTimer.current);
      audiencePressTimer.current = null;
      toggleAudienceTorch();
    } else stopAudienceHeartbeat();
  };

  const handleRedirectDown = () => {
    if (isRedirectPressing.current) return;
    isRedirectPressing.current = true;
    setRedirectStatus('HOLDING...');
    redirectPressTimer.current = setTimeout(() => {
      redirectPressTimer.current = null;
      executeSynchronizedRedirect();
    }, 800); 
  };
  
  const handleRedirectUp = () => {
    if (!isRedirectPressing.current) return;
    isRedirectPressing.current = false;
    if (redirectPressTimer.current) {
      clearTimeout(redirectPressTimer.current);
      redirectPressTimer.current = null;
      setRedirectStatus('HOLD TO REDIRECT');
    }
  };

  const handleLogoutDown = (e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    if (isLogoutPressing.current) return;
    isLogoutPressing.current = true;
    setIsLogoutHolding(true);
    if (navigator.vibrate) navigator.vibrate(25);
    clearTimeout(logoutPressTimer.current);
    logoutPressTimer.current = setTimeout(() => {
      logoutPressTimer.current = null;
      isLogoutPressing.current = false;
      setIsLogoutHolding(false);
      if (navigator.vibrate) navigator.vibrate([40, 40, 80]);
      stopLocalSfxPreview();
      if (onLogout) onLogout();
    }, 1200);
  };

  const handleLogoutUp = (e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    isLogoutPressing.current = false;
    setIsLogoutHolding(false);
    if (logoutPressTimer.current) {
      clearTimeout(logoutPressTimer.current);
      logoutPressTimer.current = null;
    }
  };

  const handleOverlayTouchStart = (clientX, clientY, touchCount = 1) => {
    const phase = masterMonitorPhaseRef.current;
    if (touchCount > 1) {
      overlaySwipeRef.current = { startX: null, startY: null, startTime: 0, swiped: false, multiTouch: true };
      return;
    }
    if (phase === 'STAGE_1' || phase === 'STAGE_2') {
      if (clientX <= 110) {
        overlaySwipeRef.current = {
          startX: clientX,
          startY: clientY,
          startTime: Date.now(),
          swiped: false,
          multiTouch: false
        };
      } else {
        overlaySwipeRef.current = { startX: null, startY: null, startTime: 0, swiped: false, multiTouch: false };
      }
    } else if (phase === 'CONVERGE' || phase === 'LOCKED') {
      overlaySwipeRef.current = { startX: null, startY: null, startTime: 0, swiped: false, multiTouch: false };
      handleRedirectDown();
    }
  };

  const handleOverlayTouchMove = (clientX, clientY, touchCount = 1) => {
    const phase = masterMonitorPhaseRef.current;
    if (phase !== 'STAGE_1' && phase !== 'STAGE_2') return;
    if (touchCount > 1) {
      overlaySwipeRef.current.multiTouch = true;
      return;
    }
    const { startX, startY, startTime, swiped, multiTouch } = overlaySwipeRef.current;
    if (startX === null || swiped || multiTouch) return;

    const dx = clientX - startX;
    const dy = clientY - startY;
    const elapsed = Date.now() - startTime;

    if (elapsed > 600 || Math.abs(dy) > 50) {
      overlaySwipeRef.current.startX = null;
      return;
    }

    if (dx >= 185) {
      overlaySwipeRef.current.swiped = true;
      if (navigator.vibrate) navigator.vibrate(45);
      resetToPhase1Pulse();
    }
  };

  const handleOverlayTouchEnd = () => {
    overlaySwipeRef.current = { startX: null, startY: null, startTime: 0, swiped: false, multiTouch: false };
    handleRedirectUp();
  };

  const fireInstantRedirect = () => executeSynchronizedRedirect();

  const armRemote = (e) => {
    if (isPeekEditorOpenRef.current) return;
    if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
    if (hiddenInputRef.current) hiddenInputRef.current.focus({ preventScroll: true });
  };

  const handleOverlaySecretExit = (e) => {
    e.stopPropagation();
    const now = Date.now();
    if (now - overlayExitLastClickTime.current < 500) overlayExitClickCount.current += 1;
    else overlayExitClickCount.current = 1;
    overlayExitLastClickTime.current = now;

    if (overlayExitClickCount.current === 5) {
      overlayExitClickCount.current = 0;
      handleRedirectUp();
      clearMasterPhaseTimeouts();
      updateMasterMonitorPhase('NONE');
    }
  };

  const masterCharCount = Math.max(masterTargetChars.length, 1);
  const masterSpaceCount = masterTargetChars.filter((item) => item.ch === ' ').length;
  const masterNonSpaceCount = masterCharCount - masterSpaceCount;
  const masterLetterSpacingEm = (
    masterCharCount <= 5 ? 0.16 : masterCharCount <= 8 ? 0.13 : masterCharCount <= 12 ? 0.10 : 0.09
  ).toFixed(2);
  const masterWordSpaceEm = 0.52;
  const masterWidthFactor =
    masterNonSpaceCount * 0.78 +
    masterSpaceCount * masterWordSpaceEm +
    Math.max(0, masterCharCount - 1) * Number(masterLetterSpacingEm);
  const rawMasterVw = 86.0 / Math.max(masterWidthFactor, 1);
  const masterFontSizeVw = (Number.isFinite(rawMasterVw) ? Math.max(4.5, Math.min(17.0, rawMasterVw)) : 12.0).toFixed(2);

  const mappedMasterRippleSubStage = masterShutterStage === 'CLOSED_WHITE'
    ? 'RIPPLE_PURE'
    : masterShutterStage === 'IRIS_DARK'
      ? 'RIPPLE_LETTERS'
      : 'RIPPLE_HORIZON';

  if (!isReady) return <div className="bg-black text-white h-screen flex justify-center items-center font-mono">Initializing Master Deck...</div>;

  return (
    <div 
      ref={deckContainerRef}
      tabIndex={-1}
      onClick={armRemote}
      className="h-[100dvh] w-full flex flex-col touch-none select-none overflow-hidden bg-[#0a0a0a] text-white relative font-sans outline-none"
    >
      <style>{`
        @keyframes shutterSubtlePulse {
          0%, 100% { transform: scale(1) rotate(0deg); }
          50% { transform: scale(1.018) rotate(1.2deg); }
        }
        @keyframes rimLightOrbit {
          0% { transform: rotate(-45deg); }
          100% { transform: rotate(315deg); }
        }
        @keyframes vortexSpinClockwise {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        @keyframes vortexSpinCounter {
          0% { transform: rotate(360deg); }
          100% { transform: rotate(0deg); }
        }
        @keyframes acousticConePulse {
          0%, 100% { transform: scale(0.96); opacity: 0.85; }
          50% { transform: scale(1.05); opacity: 1; }
        }
        @keyframes moldedRippleExpand {
          0% { transform: scale(0.75); opacity: 0; }
          15% { opacity: 0.9; }
          80% { opacity: 0.35; }
          100% { transform: scale(5.8); opacity: 0; }
        }
        @keyframes stardustTwinkle {
          0% { opacity: 0.15; transform: scale(0.7); }
          100% { opacity: 0.95; transform: scale(1.3); }
        }
        @keyframes glyphRippleFloat {
          0% { opacity: 0.2; filter: blur(1px); }
          100% { opacity: 0.85; filter: blur(0px); }
        }
        @keyframes soundwaveMorph {
          0% { transform: scaleY(0.25); }
          100% { transform: scaleY(1.35); }
        }
        @keyframes seismographSpike {
          0% { transform: scaleY(0.12); opacity: 0.35; }
          100% { transform: scaleY(1.18); opacity: 1; }
        }
        @keyframes floatSpark {
          0% { transform: translate(0px, 0px); opacity: 0.25; }
          100% { transform: translate(var(--dx), var(--dy)); opacity: 0.95; }
        }
      `}</style>

      <video ref={localVideoRef} autoPlay playsInline muted className="fixed top-0 left-0 opacity-[0.01] w-4 h-4 pointer-events-none z-0" />
      <input 
        ref={hiddenInputRef}
        type="text"
        readOnly
        inputMode="none" 
        autoComplete="off"
        autoCorrect="off"
        spellCheck="false"
        className="absolute opacity-0 w-px h-px pointer-events-none -z-10"
      />

      {showQrModal && (
        <div 
          onPointerDown={() => setShowQrModal(false)}
          className="fixed inset-0 z-[110] bg-black flex flex-col items-center justify-center p-5 cursor-pointer select-none touch-none"
        >
          <div 
            onPointerDown={(e) => {
              e.stopPropagation();
              setShowQrModal(false);
              if (onSwitchToHeartbeatView) onSwitchToHeartbeatView();
            }}
            className="bg-white p-7 rounded-3xl shadow-[0_0_70px_rgba(255,255,255,0.2)] flex flex-col items-center max-w-sm w-full text-black cursor-pointer active:scale-95 transition-transform"
          >
            <span className="text-[11px] font-extrabold uppercase tracking-[0.28em] text-zinc-500 mb-5">
              Scan to Join Experience
            </span>
            <div className="bg-white p-3 border-2 border-zinc-200 rounded-2xl mb-5 flex items-center justify-center">
              <img 
                src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(APP_QR_URL)}`} 
                alt="App QR Code"
                className="w-64 h-64 sm:w-72 sm:h-72 object-contain pointer-events-none"
              />
            </div>
            <span className="text-sm font-mono font-bold text-zinc-800 tracking-wider mb-2">
              {APP_QR_URL.replace('https://', '')}
            </span>
            <span className="text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-red-600 animate-pulse mt-2 text-center whitespace-nowrap">
              TAP QR CODE TO OPEN HEARTBEAT VIEW
            </span>
          </div>
        </div>
      )}

      {isLogModalOpen && (
        <div
          onPointerDown={() => {
            setIsLogModalOpen(false);
            setClearLogConfirmArmed(false);
            setSwipedSessionId(null);
          }}
          className="fixed inset-0 z-[115] bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 select-none"
        >
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-sm w-full max-h-[82dvh] flex flex-col shadow-2xl text-white"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3 mb-3 shrink-0">
              <div>
                <h2 className="text-xs font-black uppercase tracking-[0.22em] text-emerald-400">
                  📊 Session Log
                </h2>
                <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
                  {sessionHistoryLog.length} {sessionHistoryLog.length === 1 ? 'Session' : 'Sessions'} •{' '}
                  {sessionHistoryLog.reduce((sum, item) => sum + Number(item.totalJoined ?? item.totalDevices ?? 0), 0)} Joined •{' '}
                  {sessionHistoryLog.reduce((sum, item) => sum + Number(item.stayedAtRedirect ?? item.totalDevices ?? 0), 0)} Stayed
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsLogModalOpen(false);
                  setClearLogConfirmArmed(false);
                  setSwipedSessionId(null);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[10px] font-bold tracking-widest uppercase text-zinc-400"
              >
                ✕ CLOSE
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 min-h-[150px]">
              {sessionHistoryLog.length === 0 ? (
                <div className="h-36 flex flex-col items-center justify-center text-center px-4">
                  <span className="text-xs font-bold uppercase tracking-widest text-zinc-500">
                    No Sessions Logged Yet
                  </span>
                  <span className="text-[10px] text-zinc-600 mt-1">
                    Each Instagram redirect records 1 session showing how many joined, stayed, and dropped out.
                  </span>
                </div>
              ) : (
                sessionHistoryLog.map((entry, idx) => {
                  const rowKey = entry.id || `row_${idx}`;
                  const sessionNum = sessionHistoryLog.length - idx;
                  const joined = Number(entry.totalJoined ?? entry.totalDevices ?? 0);
                  const stayed = Number(entry.stayedAtRedirect ?? entry.totalDevices ?? 0);
                  const dropped = Number(entry.droppedOut ?? Math.max(0, joined - stayed));
                  const retention = entry.retentionRate !== undefined
                    ? Number(entry.retentionRate)
                    : joined > 0 ? Math.round((stayed / joined) * 100) : 0;

                  const isDraggingThis = swipeDragState.id === rowKey;
                  const isOpenThis = swipedSessionId === rowKey;
                  const translateX = isDraggingThis ? swipeDragState.offsetX : isOpenThis ? -84 : 0;

                  return (
                    <div
                      key={rowKey}
                      className="relative overflow-hidden rounded-xl border border-zinc-800 bg-red-950/80 select-none"
                    >
                      {/* Revealed Delete Action Behind Card */}
                      <button
                        type="button"
                        onClick={() => handleDeleteSingleSession(entry.id, idx)}
                        className="absolute inset-y-0 right-0 w-[84px] bg-red-600 active:bg-red-500 text-white flex flex-col items-center justify-center space-y-1 font-bold text-[9.5px] uppercase tracking-widest"
                      >
                        <span className="text-sm">🗑️</span>
                        <span>Delete</span>
                      </button>

                      {/* Foreground Swipeable Session Card */}
                      <div
                        onTouchStart={(e) => handleSessionRowTouchStart(e, rowKey)}
                        onTouchMove={(e) => handleSessionRowTouchMove(e, rowKey)}
                        onTouchEnd={() => handleSessionRowTouchEnd(rowKey)}
                        onTouchCancel={() => handleSessionRowTouchEnd(rowKey)}
                        onClick={() => {
                          if (isOpenThis) setSwipedSessionId(null);
                        }}
                        style={{
                          transform: `translateX(${translateX}px)`,
                          transition: isDraggingThis ? 'none' : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)'
                        }}
                        className="relative bg-[#09090b] p-3 flex flex-col space-y-2.5 touch-pan-y"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-2 min-w-0">
                            <span className="text-[10px] font-mono font-black uppercase tracking-wider text-zinc-200">
                              Session #{sessionNum}
                            </span>
                            {entry.revealedWord && entry.revealedWord !== '—' && (
                              <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-cyan-950/80 border border-cyan-500/40 text-cyan-300 truncate max-w-[110px]">
                                {entry.revealedWord}
                              </span>
                            )}
                          </div>
                          <span className="text-[9.5px] font-mono text-zinc-500 shrink-0">
                            {entry.dateLabel} • {entry.timeLabel}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 text-center">
                          <div className="bg-zinc-950/90 border border-zinc-800/90 rounded-lg py-1.5 px-1 flex flex-col">
                            <span className="text-[8px] font-bold uppercase tracking-wider text-zinc-500">
                              Joined
                            </span>
                            <span className="text-sm font-mono font-black text-cyan-300 mt-0.5">
                              {joined}
                            </span>
                            <span className="text-[7.5px] font-mono uppercase text-zinc-600">
                              Pulsing
                            </span>
                          </div>

                          <div className="bg-emerald-950/25 border border-emerald-500/30 rounded-lg py-1.5 px-1 flex flex-col">
                            <span className="text-[8px] font-bold uppercase tracking-wider text-emerald-400/80">
                              Stayed
                            </span>
                            <span className="text-sm font-mono font-black text-emerald-400 mt-0.5">
                              {stayed}
                            </span>
                            <span className="text-[7.5px] font-mono uppercase text-emerald-500/70">
                              {retention}% Kept
                            </span>
                          </div>

                          <div className={`rounded-lg py-1.5 px-1 flex flex-col border ${
                            dropped > 0
                              ? 'bg-red-950/25 border-red-500/35'
                              : 'bg-zinc-950/90 border-zinc-800/90'
                          }`}>
                            <span className={`text-[8px] font-bold uppercase tracking-wider ${
                              dropped > 0 ? 'text-red-400/80' : 'text-zinc-500'
                            }`}>
                              Dropped
                            </span>
                            <span className={`text-sm font-mono font-black mt-0.5 ${
                              dropped > 0 ? 'text-red-400' : 'text-zinc-500'
                            }`}>
                              {dropped}
                            </span>
                            <span className="text-[7.5px] font-mono uppercase text-zinc-600">
                              Left Early
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-3 mt-3 border-t border-zinc-800 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                disabled={sessionHistoryLog.length === 0}
                onClick={handleEraseSessionLog}
                className={`w-full py-2.5 px-3 rounded-xl text-[10px] font-bold uppercase tracking-widest border transition-colors ${
                  sessionHistoryLog.length === 0
                    ? 'bg-zinc-950 border-zinc-900 text-zinc-700 opacity-50'
                    : clearLogConfirmArmed
                      ? 'bg-red-600 border-red-400 text-white animate-pulse'
                      : 'bg-red-950/60 border-red-500/50 text-red-300'
                }`}
              >
                {clearLogConfirmArmed ? '⚠️ TAP AGAIN TO ERASE ALL HISTORY' : '🗑️ ERASE SESSION HISTORY'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isPeekEditorOpen && (
        <div
          onPointerDown={closePeekEditor}
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 z-[115] bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 touch-auto"
        >
          <form
            onSubmit={handleSetCustomText}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-sm w-full flex flex-col space-y-4 shadow-2xl text-white touch-auto"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3 select-none">
              <div>
                <h2 className="text-xs font-black uppercase tracking-[0.22em] text-cyan-400">
                  ✍️ Manual Reveal Word
                </h2>
                <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
                  {injectPushUrl.trim()
                    ? `Updates reveal & sends to ${injectPushUrl.trim().replace(/^https?:\/\//i, '')}`
                    : 'Overrides Live API Peek until next new poll'}
                </p>
              </div>
              <button
                type="button"
                onClick={closePeekEditor}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[10px] font-bold tracking-widest uppercase text-zinc-400"
              >
                ✕
              </button>
            </div>

            <input
              ref={peekInputRef}
              type="text"
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck="false"
              placeholder="ENTER REVEAL WORD..."
              className="w-full bg-black border border-cyan-500/60 focus:border-cyan-400 rounded-xl px-4 py-3 text-base font-mono font-black uppercase tracking-[0.18em] text-white outline-none select-text touch-auto"
            />

            <div className="grid grid-cols-2 gap-2.5 select-none">
              <button
                type="button"
                onClick={handleClearCustomText}
                className="py-2.5 px-3 rounded-xl bg-zinc-950 border border-zinc-800 text-[10px] font-bold uppercase tracking-widest text-zinc-400 active:bg-zinc-800"
              >
                CLEAR
              </button>
              <button
                type="submit"
                className="py-2.5 px-3 rounded-xl bg-cyan-600 border border-cyan-400 text-[10px] font-black uppercase tracking-widest text-white shadow-[0_0_15px_rgba(0,240,255,0.4)] active:bg-cyan-500"
              >
                ✓ SET WORD
              </button>
            </div>
          </form>
        </div>
      )}

      {masterMonitorPhase !== 'NONE' && (
        <div 
          onTouchStart={(e) => {
            const count = e.touches ? e.touches.length : 1;
            const t = e.touches && e.touches[0];
            if (t) handleOverlayTouchStart(t.clientX, t.clientY, count);
          }}
          onTouchMove={(e) => {
            const count = e.touches ? e.touches.length : 1;
            const t = e.touches && e.touches[0];
            if (t) handleOverlayTouchMove(t.clientX, t.clientY, count);
          }}
          onTouchEnd={handleOverlayTouchEnd}
          onTouchCancel={handleOverlayTouchEnd}
          onMouseDown={(e) => handleOverlayTouchStart(e.clientX, e.clientY, 1)}
          onMouseMove={(e) => {
            if (e.buttons === 1) handleOverlayTouchMove(e.clientX, e.clientY, 1);
          }}
          onMouseUp={handleOverlayTouchEnd}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed inset-0 z-[90] flex flex-col items-center justify-center overflow-hidden select-none touch-none bg-black transition-colors duration-500"
        >
          <div 
            onPointerDown={handleOverlaySecretExit}
            className="absolute bottom-0 right-0 w-32 h-32 z-[95] bg-black/0 touch-none"
          />

          {masterMonitorPhase === 'STAGE_1' && (
            <div className={`relative flex items-center justify-center w-full h-full overflow-hidden pointer-events-none bg-black transition-opacity duration-500 ease-in-out ${masterEmblemVisible ? 'opacity-100' : 'opacity-0'}`}>
              {revealTheme === 'APERTURE_VORTEX' ? (
                <FocusApertureIrisStage1 shutterStage={masterShutterStage} />
              ) : (
                <ExpandedResonanceRippleStage1 subStage={mappedMasterRippleSubStage} />
              )}
            </div>
          )}

          {masterMonitorPhase === 'STAGE_2' && (
            <div className={`relative w-full h-full bg-black overflow-hidden pointer-events-none transition-opacity duration-700 ease-in-out ${masterStormVisible ? 'opacity-100' : 'opacity-0'}`}>
              {revealTheme === 'APERTURE_VORTEX' ? (
                <MagneticVortexStage2 coreFlareActive={masterVortexFlare} />
              ) : (
                <ExpandedResonanceSoundwaveStage2 waveStage={masterWaveSubStage} />
              )}
            </div>
          )}

          {(masterMonitorPhase === 'CONVERGE' || masterMonitorPhase === 'LOCKED') && (
            <NeonScrambleReveal
              chars={masterTargetChars}
              isLocked={masterMonitorPhase === 'LOCKED'}
              fontSizeVw={masterFontSizeVw}
              wordSpaceEm={masterWordSpaceEm}
              letterSpacingEm={masterLetterSpacingEm}
              postLockCaption={postLockCaptionEnabled ? postLockCaption.trim() : ''}
            />
          )}
        </div>
      )}

      {/* --- TOP BAR --- */}
      <div className="w-full h-14 flex items-center justify-between px-4 gap-2 shrink-0 z-40 border-b border-zinc-900">
        <button 
          onPointerDown={handleRedirectDown}
          onPointerUp={handleRedirectUp}
          onPointerLeave={handleRedirectUp}
          onPointerCancel={handleRedirectUp}
          onContextMenu={(e) => e.preventDefault()}
          className={`px-3.5 py-2 rounded-full border text-[9px] font-bold tracking-widest whitespace-nowrap shrink-0 transition-colors ${
            redirectStatus === 'FIRED!' ? 'bg-red-600 border-red-500 text-white shadow-[0_0_15px_rgba(220,38,38,0.5)]' 
            : redirectStatus === 'HOLDING...' ? 'bg-zinc-700 border-zinc-500 text-white' 
            : 'bg-zinc-950 border-zinc-800 text-zinc-400'
          }`}
        >
          🚀 {redirectStatus}
        </button>

        <button 
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            setShowQrModal(true);
          }}
          className="px-4 py-2 rounded-full border text-[9px] font-extrabold tracking-widest whitespace-nowrap shrink-0 bg-zinc-900 border-zinc-700 text-white active:scale-95 active:bg-zinc-700 transition-all cursor-pointer"
        >
          🔳 SHOW QR
        </button>

        <button 
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            setIsSettingsOpen((prev) => {
              if (prev) {
                stopLocalSfxPreview();
                handleLogoutUp();
              }
              return !prev;
            });
          }}
          className={`px-3.5 py-2 rounded-full border text-[9px] font-bold tracking-widest whitespace-nowrap shrink-0 transition-colors ${
            isSettingsOpen ? 'bg-zinc-800 border-zinc-600 text-white' : 'bg-zinc-950 border-zinc-800 text-zinc-500'
          }`}
        >
          ⚙️ SETTINGS
        </button>
      </div>

      {isSettingsOpen && (
        <div className="absolute top-16 left-4 right-4 max-h-[82dvh] overflow-y-auto bg-zinc-900 border border-zinc-700 rounded-xl p-4 shadow-2xl z-50 flex flex-col space-y-4">
          <div className="flex flex-col w-full">
            <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">Custom Redirect URL (Instant)</label>
            <input 
              type="text" 
              value={redirectUrl}
              onChange={(e) => setRedirectUrl(e.target.value)}
              className="w-full bg-black border border-zinc-800 text-zinc-300 rounded px-3 py-2 text-base sm:text-xs outline-none focus:border-zinc-500 transition-colors"
              placeholder="https://instagram.com/andrewleemagic"
            />
          </div>

          <div className="flex flex-col w-full">
            <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">Feedback / Review Page URL (After 30s)</label>
            <input 
              type="text" 
              value={feedbackUrl}
              onChange={(e) => setFeedbackUrl(e.target.value)}
              className="w-full bg-black border border-zinc-800 text-zinc-300 rounded px-3 py-2 text-base sm:text-xs outline-none focus:border-zinc-500 transition-colors"
              placeholder="https://andrewleemagic.com/feedback"
            />
          </div>

          <div className="flex space-x-2 items-end">
            <div className="flex-1 flex flex-col">
              <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">API Poll URL (Proxy)</label>
              <input type="text" value={injectUrl} onChange={(e) => setInjectUrl(e.target.value)} className="w-full bg-black border border-zinc-800 text-zinc-300 rounded px-2 py-2 text-base sm:text-xs outline-none focus:border-zinc-500 transition-colors" placeholder="https://..." />
            </div>
            <div className="w-16 flex flex-col">
              <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">Key</label>
              <input type="text" value={injectKey} onChange={(e) => setInjectKey(e.target.value)} className="w-full bg-black border border-zinc-800 text-zinc-300 rounded px-2 py-2 text-base sm:text-xs outline-none focus:border-zinc-500 transition-colors" placeholder="peek" />
            </div>
            <button 
              onClick={() => setIsInjectSyncing(!isInjectSyncing)}
              className={`w-20 h-10 rounded font-bold text-[9px] tracking-widest transition-colors border ${isInjectSyncing ? 'bg-green-600 border-green-500 text-white shadow-[0_0_10px_rgba(22,163,74,0.5)]' : 'bg-zinc-950 border-zinc-800 text-zinc-500'}`}
            >
              {isInjectSyncing ? 'SYNCING' : 'AUTO-SYNC'}
            </button>
          </div>

          <div className="flex flex-col w-full">
            <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">
              Inject Push URL (Manual Set Word → Relay / Hydra)
            </label>
            <input
              type="text"
              value={injectPushUrl}
              onChange={(e) => setInjectPushUrl(e.target.value)}
              className="w-full bg-black border border-zinc-800 text-zinc-300 rounded px-3 py-2 text-base sm:text-xs outline-none focus:border-cyan-500 transition-colors"
              placeholder="https://i.alst.app/s"
            />
          </div>

          {/* DUAL THEME SELECTOR + SFX TOGGLE */}
          <div className="flex flex-col w-full space-y-2">
            <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">
              Reveal Theme & Audio Control
            </label>
            <div className="grid grid-cols-2 gap-2">
              {REVEAL_THEMES.map((themeItem) => {
                const isSelected = revealTheme === themeItem.id;
                return (
                  <button
                    key={themeItem.id}
                    type="button"
                    onClick={() => { stopLocalSfxPreview(); setRevealTheme(themeItem.id); }}
                    className={`py-3 px-3 rounded-lg border text-[10px] font-bold tracking-wider uppercase transition-all text-left truncate ${
                      isSelected
                        ? 'bg-cyan-950/80 border-cyan-400 text-cyan-200 shadow-[0_0_15px_rgba(0,240,255,0.4)]'
                        : 'bg-black border-zinc-800 text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    {themeItem.label}
                  </button>
                );
              })}
            </div>

            {/* LIVE AUDIENCE SFX TOGGLE (SHOWS ACTIVE THEME SOUNDSCAPE) */}
            <button
              type="button"
              onClick={() => setSfxEnabled((prev) => !prev)}
              className={`w-full py-2.5 px-3 rounded-lg border text-[10px] font-bold tracking-wider uppercase transition-colors flex items-center justify-between ${
                sfxEnabled
                  ? 'bg-cyan-950/60 border-cyan-500/80 text-cyan-200'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-500'
              }`}
            >
              <span className="truncate pr-2">
                🔊 AUDIENCE SFX • {revealTheme === 'APERTURE_VORTEX' ? "PANDORA'S BOX" : 'DIGITAL CODE'}
              </span>
              <span className="font-mono font-black shrink-0">{sfxEnabled ? 'ENABLED' : 'MUTED'}</span>
            </button>

            {/* LOCAL PHONE-ONLY SFX PREVIEW (NEVER TRIGGERS LIVE AUDIENCE REVEAL) */}
            <button
              type="button"
              onClick={handleToggleLocalSfxPreview}
              className={`w-full py-2.5 px-3 rounded-lg border text-[10px] font-bold tracking-wider uppercase transition-all flex items-center justify-between ${
                sfxPreviewStage
                  ? 'bg-cyan-600/30 border-cyan-400 text-cyan-100 shadow-[0_0_16px_rgba(0,240,255,0.35)] animate-pulse'
                  : 'bg-black border-zinc-800 text-zinc-300 active:bg-zinc-900'
              }`}
            >
              <span className="truncate pr-2">
                {sfxPreviewStage
                  ? `■ STOP PREVIEW • ${sfxPreviewStage}`
                  : `🎧 PREVIEW ${revealTheme === 'APERTURE_VORTEX' ? "PANDORA'S BOX" : 'DIGITAL CODE'} (LOCAL)`}
              </span>
              <span className={`font-mono font-black shrink-0 ${sfxPreviewStage ? 'text-cyan-300' : 'text-zinc-500'}`}>
                {sfxPreviewStage ? 'PLAYING' : '▶ TEST'}
              </span>
            </button>
          </div>

          {/* OPTIONAL POST-LOCK CAPTION (FADES IN AFTER NAME LOCKS) */}
          <div className="flex flex-col w-full space-y-2">
            <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">
              Post-Lock Caption (Optional • Fades In After Lock)
            </label>
            <div className="flex space-x-2 items-center">
              <input
                type="text"
                value={postLockCaption}
                onChange={(e) => setPostLockCaption(e.target.value)}
                className="flex-1 bg-black border border-zinc-800 text-zinc-300 rounded px-3 py-2 text-base sm:text-xs outline-none focus:border-zinc-500 transition-colors"
                placeholder="e.g. SAY HELLO TO / THINKING OF"
              />
              <button
                type="button"
                onClick={() => setPostLockCaptionEnabled((prev) => !prev)}
                className={`w-16 h-10 rounded font-bold text-[10px] tracking-widest transition-colors border shrink-0 ${
                  postLockCaptionEnabled
                    ? 'bg-cyan-600 border-cyan-400 text-white shadow-[0_0_12px_rgba(0,240,255,0.4)]'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-500'
                }`}
              >
                {postLockCaptionEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['THINKING OF', 'SAY HELLO TO', 'IN YOUR HEART'].map((presetText) => (
                <button
                  key={presetText}
                  type="button"
                  onClick={() => {
                    setPostLockCaption(presetText);
                    setPostLockCaptionEnabled(true);
                  }}
                  className={`px-2 py-1 rounded text-[9px] font-mono font-bold uppercase tracking-wider border transition-colors ${
                    postLockCaptionEnabled && postLockCaption.trim().toUpperCase() === presetText
                      ? 'bg-cyan-950/80 border-cyan-400 text-cyan-200'
                      : 'bg-black border-zinc-800 text-zinc-500'
                  }`}
                >
                  {presetText}
                </button>
              ))}
            </div>
          </div>

          <div className="w-full bg-black/50 border border-zinc-800 rounded-lg p-3 flex flex-col space-y-2">
            <span className="text-[10px] font-bold text-zinc-500 tracking-widest uppercase">Keyboard / Flic Triggers</span>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[10px] font-mono">
              <div className="text-zinc-500 font-bold uppercase col-span-1 border-b border-zinc-800 pb-1">Local Cues</div>
              <div className="text-zinc-500 font-bold uppercase col-span-1 border-b border-zinc-800 pb-1">Master Cues</div>

              <div className="flex justify-between text-zinc-300"><span>Torch ON/OFF</span><span className="text-white font-bold">[U]</span></div>
              <div className="flex justify-between text-zinc-300"><span>Torch ON/OFF</span><span className="text-white font-bold">[D]</span></div>

              <div className="flex justify-between text-zinc-300"><span>Heartbeat</span><span className="text-red-400 font-bold">[B]</span></div>
              <div className="flex justify-between text-zinc-300"><span>Heartbeat</span><span className="text-red-400 font-bold">[T]</span></div>

              <div className="flex justify-between text-zinc-300"><span>Strobe</span><span className="text-yellow-400 font-bold">[S]</span></div>
              <div className="flex justify-between text-zinc-300"><span>Strobe</span><span className="text-yellow-400 font-bold">[E]</span></div>

              <div className="col-span-2 h-px bg-zinc-800 my-0.5"></div>

              <div className="flex justify-between text-zinc-300"><span>Phase 2 Reveal</span><span className="text-cyan-400 font-bold">[R]</span></div>
              <div className="flex justify-between text-zinc-300"><span>Play / Stop Seq</span><span className="text-green-400 font-bold">[P]</span></div>
              <div className="flex justify-between text-zinc-300"><span>Toggle QR Code</span><span className="text-zinc-200 font-bold">[Q]</span></div>
              <div className="flex justify-between text-zinc-300"><span>Phase 3 Redirect</span><span className="text-red-500 font-bold">[I]</span></div>
            </div>
          </div>

          <div className="w-full h-px bg-zinc-800 my-1"></div>
          <button 
            onClick={() => {
              stopLocalSfxPreview();
              if (onSwitchToHeartbeatView) onSwitchToHeartbeatView();
            }}
            className="w-full py-3 rounded bg-zinc-800 border border-zinc-600 text-white font-bold text-[10px] tracking-widest transition-colors flex justify-center items-center"
          >
            👁️ TEST SPECTATOR VIEW
          </button>

          {onLogout && (
            <div className="pt-2 border-t border-zinc-800/80">
              <button
                type="button"
                onPointerDown={handleLogoutDown}
                onPointerUp={handleLogoutUp}
                onPointerLeave={handleLogoutUp}
                onPointerCancel={handleLogoutUp}
                onContextMenu={(e) => e.preventDefault()}
                className={`relative overflow-hidden w-full py-2.5 rounded border font-bold text-[10px] tracking-widest uppercase transition-colors flex justify-center items-center select-none touch-none ${
                  isLogoutHolding
                    ? 'bg-red-950 border-red-400 text-white'
                    : 'bg-red-950/50 border-red-500/45 text-red-300'
                }`}
              >
                <span
                  style={{
                    width: isLogoutHolding ? '100%' : '0%',
                    transition: isLogoutHolding ? 'width 1.2s linear' : 'width 0.12s ease-out'
                  }}
                  className="absolute inset-y-0 left-0 bg-red-600/80 pointer-events-none"
                />
                <span className="relative z-10 pointer-events-none">
                  {isLogoutHolding ? '⏳ KEEP HOLDING TO SIGN OUT...' : '🔒 HOLD TO SIGN OUT ADMIN'}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* --- MAIN CONTROL SCREEN --- */}
      <div className="flex-1 flex flex-col items-center w-full min-h-0 pt-2.5 pb-3 z-10 px-4 space-y-2">
        
        {/* 1. CHOREOGRAPHY CONTROLS */}
        <div className="w-full bg-zinc-900/40 border border-zinc-800 rounded-xl p-2.5 flex items-center justify-between shrink-0">
          <div className="flex flex-col pr-2">
            <span className="text-[10px] font-bold text-zinc-500 tracking-widest uppercase whitespace-nowrap">Choreography ({roomID})</span>
            <span className="text-xs font-mono text-zinc-300 mt-0.5">{recordedSequence.length} Cues Saved</span>
          </div>
          
          <div className="flex space-x-2 shrink-0">
            <button 
              onClick={handleRecordButtonTap}
              className={`px-3 py-2 rounded-lg text-[10px] font-bold tracking-widest uppercase transition-colors border whitespace-nowrap ${
                isRecording 
                  ? 'bg-red-600 border-red-500 text-white shadow-[0_0_15px_rgba(220,38,38,0.5)] animate-pulse'
                  : recConfirmArmed
                    ? 'bg-amber-600 border-amber-400 text-white animate-pulse'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400'
              }`}
            >
              {isRecording ? '■ STOP' : recConfirmArmed ? '⚠️ TAP 2X' : '● REC'}
            </button>

            <button 
              onClick={handlePlayToggle}
              disabled={recordedSequence.length === 0 || isRecording}
              className={`px-4 py-2 rounded-lg text-[10px] font-bold tracking-widest uppercase transition-colors border whitespace-nowrap ${
                isPlaying
                  ? 'bg-green-600 border-green-500 text-white shadow-[0_0_15px_rgba(22,163,74,0.5)]'
                  : recordedSequence.length === 0 || isRecording
                    ? 'bg-zinc-950 border-zinc-800 text-zinc-700 opacity-50'
                    : 'bg-zinc-800 border-zinc-700 text-white'
              }`}
            >
              {isPlaying ? '■ STOP' : '▶ PLAY'}
            </button>
          </div>
        </div>

        {/* 2. CONNECTED QR PULSE COUNTER (LONG-PRESS FOR LOG) + PALM LOCK SPLIT BAR */}
        <div className="w-full bg-zinc-900/40 border border-zinc-800 rounded-xl p-2 grid grid-cols-2 gap-2 shrink-0">
          <button
            type="button"
            onPointerDown={handleCounterDown}
            onPointerUp={handleCounterUp}
            onPointerLeave={handleCounterUp}
            onPointerCancel={handleCounterUp}
            onContextMenu={(e) => e.preventDefault()}
            className="w-full py-2.5 px-2.5 rounded-lg border bg-black/60 border-zinc-800 active:border-emerald-500/60 flex items-center justify-between min-w-0 transition-colors select-none"
          >
            <div className="flex items-center space-x-1.5 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  connectedCount > 0
                    ? 'bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse'
                    : 'bg-zinc-700'
                }`}
              />
              <span className="text-[9px] font-bold tracking-wider uppercase text-zinc-400 truncate">
                Live
              </span>
            </div>
            <span
              className={`text-[11px] font-mono font-black tracking-wider shrink-0 ml-1 ${
                connectedCount > 0 ? 'text-emerald-400' : 'text-zinc-400'
              }`}
            >
              {connectedCount} {connectedCount === 1 ? 'PHONE' : 'PHONES'}
            </span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              handleCueLockButtonTap();
            }}
            className={`w-full py-2.5 px-2 rounded-lg text-[10px] font-bold tracking-widest uppercase transition-colors border truncate ${
              cueLockConfirmArmed
                ? 'bg-amber-600 border-amber-400 text-white animate-pulse'
                : isCuesTouchLocked
                  ? 'bg-red-950/80 border-red-500 text-red-300 shadow-[0_0_12px_rgba(220,38,38,0.25)]'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-400'
            }`}
          >
            {cueLockConfirmArmed
              ? '⚠️ TAP 2X'
              : isCuesTouchLocked
                ? '🔒 PALM LOCKED'
                : '🔓 UNLOCKED'}
          </button>
        </div>

        {/* 3. FULL-WIDTH LIVE API PEEK (HOLD TO EDIT) + REVEAL TRIGGER */}
        <div className="w-full bg-zinc-900/40 border border-zinc-800 rounded-xl p-2.5 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onPointerDown={handlePeekBoxDown}
            onPointerUp={handlePeekBoxUp}
            onPointerLeave={handlePeekBoxUp}
            onPointerCancel={handlePeekBoxUp}
            onContextMenu={(e) => e.preventDefault()}
            className="flex items-center space-x-2.5 min-w-0 flex-1 bg-black/60 border border-zinc-800/90 active:border-cyan-500/70 px-3 py-2 rounded-lg text-left transition-colors select-none"
          >
            <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              holdUpPromptSent
                ? 'bg-green-500 animate-pulse shadow-[0_0_10px_#22c55e]'
                : peekedWord
                  ? 'bg-cyan-400'
                  : 'bg-zinc-700'
            }`} />
            <div className="flex flex-col min-w-0 flex-1">
              <span className={`text-[8px] font-bold uppercase tracking-[0.2em] truncate ${
                injectPushStatus === 'INJECT SEND FAILED'
                  ? 'text-red-400'
                  : injectPushStatus
                    ? 'text-cyan-400'
                    : 'text-zinc-500'
              }`}>
                {injectPushStatus
                  ? `Live API Peek • ${injectPushStatus}`
                  : holdUpPromptSent
                    ? 'Live API Peek • Hold to Edit'
                    : 'Live API Peek • Hold to Type'}
              </span>
              <span className={`text-sm font-mono font-black tracking-widest uppercase truncate ${
                holdUpPromptSent ? 'text-green-400' : peekedWord ? 'text-zinc-300' : 'text-zinc-600'
              }`}>
                {peekedWord || 'WAITING FOR PEEK...'}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={triggerPhase2Reveal}
            className={`px-3 py-2.5 rounded-lg text-[10px] font-black tracking-wider uppercase border transition-colors whitespace-nowrap shrink-0 ${
              activePhase === 'REVEALING'
                ? 'bg-cyan-600 border-cyan-300 text-white shadow-[0_0_15px_rgba(0,240,255,0.6)] animate-pulse'
                : activePhase === 'PHASE_2_DONE'
                  ? 'bg-cyan-950/70 border-cyan-400 text-cyan-200'
                  : 'bg-cyan-950/60 border-cyan-500/70 text-cyan-200'
            }`}
          >
            {activePhase === 'REVEALING'
              ? '🌀 REVEALING...'
              : activePhase === 'PHASE_2_DONE'
                ? `✓ ${peekedWord || customText || 'LOCKED'} [R]`
                : `🌀 REVEAL (${revealTheme === 'APERTURE_VORTEX' ? 'APERTURE' : 'NEURAL'}) [R]`}
          </button>
        </div>

        {/* 3.5 FLASH INTENSITY DIMMER SLIDER (0 - 100%) */}
        <div className="w-full bg-zinc-900/40 border border-zinc-800 rounded-xl px-3 py-2 flex flex-col space-y-1.5 shrink-0">
          <div className="flex items-center justify-between">
            <span className="text-[9.5px] font-bold uppercase tracking-[0.2em] text-zinc-400">
              ☀️ Flash Intensity Dimmer
            </span>
            <div className="flex items-center space-x-1.5">
              {[0, 25, 50, 75, 100].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setFlashIntensity(preset);
                  }}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold transition-colors border ${
                    flashIntensity === preset
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-500'
                  }`}
                >
                  {preset}%
                </button>
              ))}
              <span className="text-xs font-mono font-black text-amber-400 w-10 text-right">
                {flashIntensity}%
              </span>
            </div>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={flashIntensity}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => setFlashIntensity(Number(e.target.value))}
            aria-label="Flash Intensity Dimmer"
            className="w-full h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-amber-400 touch-pan-x"
          />
        </div>

        {/* 4. LOCAL CUE & MASTER CUE (AUDIENCE) CONTROLS */}
        <div className="flex-1 w-full flex items-center justify-center">
          <div className={`w-full grid grid-cols-2 gap-4 items-center transition-opacity duration-200 ${
            isCuesTouchLocked ? 'opacity-45' : 'opacity-100'
          }`}>
            
            {/* LOCAL CUE */}
            <div className="flex flex-col items-center w-full">
              <div className="text-zinc-500 font-bold tracking-widest text-[10px] uppercase mb-1">LOCAL CUE</div>
              <div className="text-xs mb-2.5">
                <span className="text-zinc-400">State: </span>
                <span className={
                  localMode === 'OFF' ? 'text-red-500 font-bold' : 
                  localMode === 'ON' ? 'text-white font-bold' : 
                  localMode === 'STROBE' ? 'text-yellow-400 font-bold animate-pulse' : 
                  'text-red-500 font-bold animate-pulse'
                }>
                  {localMode === 'OFF' ? 'BLACKOUT' : localMode === 'ON' ? 'ILLUMINATED' : localMode === 'STROBE' ? 'STROBING' : 'HEARTBEAT'}
                </span>
              </div>
              <button
                onPointerDown={() => handleLocalDown(false)}
                onPointerUp={() => handleLocalUp(false)}
                onPointerLeave={() => handleLocalUp(false)}
                onPointerCancel={() => handleLocalUp(false)}
                onContextMenu={(e) => e.preventDefault()}
                className={`w-32 h-32 sm:w-36 sm:h-36 rounded-full border-4 flex flex-col items-center justify-center transition-all duration-200 outline-none select-none ${
                  localMode === 'OFF' ? 'border-zinc-800 text-zinc-600 bg-black' :
                  localMode === 'ON' ? 'border-white text-white bg-white/10 shadow-[0_0_25px_rgba(255,255,255,0.2)]' :
                  localMode === 'STROBE' ? 'border-yellow-400 text-yellow-400 bg-yellow-900/20 shadow-[0_0_25px_rgba(250,204,21,0.3)]' :
                  'border-red-600 text-red-500 bg-red-900/20 shadow-[0_0_25px_rgba(220,38,38,0.3)]'
                }`}
              >
                <span className="font-bold tracking-widest text-xs uppercase">
                  {isCuesTouchLocked ? '🔒 LOCKED' : localMode === 'OFF' ? 'STANDBY' : localMode === 'ON' ? 'ACTIVE' : localMode === 'STROBE' ? 'STROBING' : 'PULSING'}
                </span>
              </button>
              <div className="mt-3 flex">
                <button 
                  onPointerDown={(e) => {
                    e.preventDefault();
                    if (isCuesTouchLockedRef.current) return;
                    toggleLocalStrobe();
                  }}
                  className={`px-4 py-2 rounded-full border text-[10px] font-bold tracking-widest transition-colors ${localMode === 'STROBE' ? 'bg-yellow-500 border-yellow-400 text-black shadow-[0_0_10px_rgba(250,204,21,0.5)]' : 'bg-zinc-900 border-zinc-800 text-zinc-500'}`}
                >
                  ⚡ STROBE (s)
                </button>
              </div>
            </div>

            {/* MASTER CUE (AUDIENCE) */}
            <div className="flex flex-col items-center w-full">
              <div className="text-zinc-500 font-bold tracking-widest text-[10px] uppercase mb-1 text-center">MASTER CUE (AUDIENCE)</div>
              <div className="text-xs mb-2.5">
                <span className="text-zinc-400">State: </span>
                <span className={
                  audienceMode === 'OFF' ? 'text-red-500 font-bold' : 
                  audienceMode === 'ON' ? 'text-white font-bold' : 
                  audienceMode === 'STROBE' ? 'text-yellow-400 font-bold animate-pulse' : 
                  'text-red-500 font-bold animate-pulse'
                }>
                  {audienceMode === 'OFF' ? 'BLACKOUT' : audienceMode === 'ON' ? 'ILLUMINATED' : audienceMode === 'STROBE' ? 'STROBING' : 'HEARTBEAT'}
                </span>
              </div>
              <button
                onPointerDown={() => handleAudienceDown(false)}
                onPointerUp={() => handleAudienceUp(false)}
                onPointerLeave={() => handleAudienceUp(false)}
                onPointerCancel={() => handleAudienceUp(false)}
                onContextMenu={(e) => e.preventDefault()}
                className={`w-32 h-32 sm:w-36 sm:h-36 rounded-full border-4 flex flex-col items-center justify-center transition-all duration-200 outline-none select-none ${
                  audienceMode === 'OFF' ? 'border-zinc-800 text-zinc-600 bg-black' :
                  audienceMode === 'ON' ? 'border-white text-white bg-white/10 shadow-[0_0_25px_rgba(255,255,255,0.2)]' :
                  audienceMode === 'STROBE' ? 'border-yellow-400 text-yellow-400 bg-yellow-900/20 shadow-[0_0_25px_rgba(250,204,21,0.3)]' :
                  'border-red-600 text-red-500 bg-red-900/20 shadow-[0_0_25px_rgba(220,38,38,0.3)]'
                }`}
              >
                <span className="font-bold tracking-widest text-xs uppercase">
                  {isCuesTouchLocked ? '🔒 LOCKED' : audienceMode === 'OFF' ? 'STANDBY' : audienceMode === 'ON' ? 'ACTIVE' : audienceMode === 'STROBE' ? 'STROBING' : 'PULSING'}
                </span>
              </button>
              <div className="mt-3 flex">
                <button 
                  onPointerDown={(e) => {
                    e.preventDefault();
                    if (isCuesTouchLockedRef.current) return;
                    toggleAudienceStrobe();
                  }}
                  className={`px-4 py-2 rounded-full border text-[10px] font-bold tracking-widest transition-colors ${audienceMode === 'STROBE' ? 'bg-yellow-500 border-yellow-400 text-black shadow-[0_0_10px_rgba(250,204,21,0.5)]' : 'bg-zinc-900 border-zinc-800 text-zinc-500'}`}
                >
                  ⚡ STROBE (e)
                </button>
              </div>
            </div>

          </div>
        </div>

      </div>

      {/* --- STATUS FOOTER --- */}
      <div className="w-full shrink-0 bg-zinc-950 border-t border-zinc-800 flex flex-col items-center px-4 pt-3 pb-8 z-20 space-y-1">
        <div className="text-[10px] font-bold uppercase tracking-widest text-green-500">
          🟢 FLIC REMOTE LOCKED (ALWAYS ON)
        </div>
        <div className="text-zinc-600 font-mono text-[10px] uppercase tracking-widest flex items-center space-x-2">
          <span>Last Flic Key: [{lastKey}]</span>
          <span>•</span>
          <span className={
            isRecording ? 'text-red-500 font-bold animate-pulse' : 
            isPlaying ? 'text-green-400 font-bold animate-pulse' : 
            'text-zinc-600'
          }>
            {isRecording ? '● REC ACTIVE' : isPlaying ? '▶ SEQ PLAYING' : `${recordedSequence.length} Cues`}
          </span>
        </div>
      </div>

    </div>
  );
}