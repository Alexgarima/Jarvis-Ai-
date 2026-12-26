import React, { useEffect, useRef, useState } from 'react';
import { OrbState } from '../types/jarvis';
import { themeManager } from '../modules/ThemeManager';
import { voiceManager } from '../modules/VoiceManager';

interface AIOrbProps {
  state: OrbState;
  audioLevel: number;
  onClick: () => void;
  variant?: 'home' | 'speaking';
  isOffline?: boolean;
  showLabel?: boolean;
}

interface OrbParticle {
  angle: number;
  radius: number;
  speed: number;
  size: number;
  alpha: number;
  phase: number;
}

const PARTICLE_COUNT = 22;

function createParticles(): OrbParticle[] {
  const arr: OrbParticle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    arr.push({
      angle: (Math.PI * 2 * i) / PARTICLE_COUNT + (i % 3) * 0.17,
      radius: 0.22 + ((i * 37) % 62) / 100,
      speed: 0.35 + ((i * 19) % 45) / 100,
      size: 1.1 + ((i * 13) % 18) / 10,
      alpha: 0.28 + ((i * 29) % 50) / 100,
      phase: i * 0.9,
    });
  }
  return arr;
}

function drawLiquidBlob(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  baseR: number,
  time: number,
  wobbleAmp: number,
  freqA: number,
  freqB: number,
  phase: number,
  rotation: number
) {
  const steps = 42;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const harmonic =
      Math.sin(theta * freqA + time * 1.15 + phase) * 0.55 +
      Math.cos(theta * freqB - time * 0.85 + phase * 1.3) * 0.45;
    const r = baseR * (1 + wobbleAmp * harmonic);
    const x = cx + Math.cos(theta + rotation) * r;
    const y = cy + Math.sin(theta + rotation) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export const AIOrb: React.FC<AIOrbProps> = ({
  state,
  audioLevel,
  onClick,
  variant = 'speaking',
  isOffline = false,
  showLabel = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<OrbState>(state);
  const audioLevelRef = useRef<number>(audioLevel);
  const isOfflineRef = useRef<boolean>(isOffline);
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const isDarkRef = useRef<boolean>(isDark);

  stateRef.current = state;
  audioLevelRef.current = audioLevel;
  isOfflineRef.current = isOffline;
  isDarkRef.current = isDark;

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const particles = createParticles();
    const reducedMotionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let rafId: number | null = null;
    let lastTs = performance.now();
    let simTime = 0;
    let smoothedLevel = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(120, rect.width || 240);
      height = Math.max(120, rect.height || 240);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const drawFrame = (dt: number, staticOnly: boolean) => {
      const curState = stateRef.current;
      const offline = isOfflineRef.current;
      const dark = isDarkRef.current;

      const isListening = !offline && curState === 'listening';
      const isSpeaking = !offline && curState === 'speaking';
      const isThinking = !offline && curState === 'thinking';
      const isExecuting = !offline && curState === 'executing';
      const isSwitching = curState === 'switching';
      const isModelLoading = curState === 'model_loading';
      const isPaused = curState === 'paused';

      // Real audio reactivity: mic level while listening; Web Audio output level while speaking if available
      let rawTargetLevel = 0;
      if (isListening) {
        rawTargetLevel = Math.max(0, Math.min(1, audioLevelRef.current || 0));
      } else if (isSpeaking) {
        const realOut = voiceManager.getOutputAudioLevel?.() || 0;
        if (realOut > 0.01) {
          rawTargetLevel = Math.max(0, Math.min(1, realOut * 1.65));
        } else {
          // Smooth active-speech envelope tied strictly to real speaking state (Android native MediaPlayer)
          rawTargetLevel =
            0.22 +
            0.16 * Math.abs(Math.sin(simTime * 4.4)) +
            0.1 * Math.abs(Math.sin(simTime * 7.2 + 0.9));
        }
      } else if (isThinking || isExecuting) {
        rawTargetLevel = 0.14;
      }

      const smoothing = rawTargetLevel > smoothedLevel ? 0.28 : 0.1;
      smoothedLevel += (rawTargetLevel - smoothedLevel) * (staticOnly ? 1 : smoothing);

      const speedMult = isExecuting || isModelLoading
        ? 2.15
        : isThinking || isSwitching
        ? 1.75
        : isSpeaking
        ? 1.55 + smoothedLevel * 0.9
        : isListening
        ? 1.35 + smoothedLevel * 1.15
        : isPaused || offline
        ? 0.35
        : 0.72;

      if (!staticOnly) {
        simTime += Math.min(0.05, dt) * speedMult;
      }

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const minDim = Math.min(width, height);
      const breath = Math.sin(simTime * 1.4) * (isListening || isSpeaking ? 0.025 : 0.018);
      const ampScale = isListening
        ? 1 + smoothedLevel * 0.085
        : isSpeaking
        ? 1 + smoothedLevel * 0.095
        : 1;
      const baseRadius = minDim * 0.325 * (1 + breath) * ampScale;

      // Color palette tuned per REAL state
      const palette = isSwitching
        ? {
            halo: 'rgba(245, 158, 11, 0.28)',
            deep: '#1a1204',
            mid: '#3b2806',
            electric: '#d97706',
            cyan: '#fbbf24',
            core: '#fef3c7',
            ring: 'rgba(251, 191, 36, 0.48)',
          }
        : isModelLoading
        ? {
            halo: 'rgba(6, 182, 212, 0.38)',
            deep: '#041a2b',
            mid: '#0e415e',
            electric: '#0284c7',
            cyan: '#22d3ee',
            core: '#ecfeff',
            ring: 'rgba(34, 211, 238, 0.6)',
          }
        : offline
        ? {
            halo: 'rgba(100, 116, 139, 0.22)',
            deep: '#0f172a',
            mid: '#1e293b',
            electric: '#475569',
            cyan: '#94a3b8',
            core: '#cbd5e1',
            ring: 'rgba(148, 163, 184, 0.36)',
          }
        : isPaused
        ? {
            halo: 'rgba(59, 130, 246, 0.16)',
            deep: '#061024',
            mid: '#10213d',
            electric: '#2563eb',
            cyan: '#60a5fa',
            core: '#93c5fd',
            ring: 'rgba(96, 165, 250, 0.25)',
          }
        : isListening
        ? {
            halo: 'rgba(56, 189, 248, 0.42)',
            deep: '#031238',
            mid: '#0b2d82',
            electric: '#2563eb',
            cyan: '#22d3ee',
            core: '#e0f2fe',
            ring: 'rgba(56, 189, 248, 0.58)',
          }
        : isSpeaking
        ? {
            halo: 'rgba(34, 211, 238, 0.44)',
            deep: '#03173a',
            mid: '#0c3b8e',
            electric: '#3b82f6',
            cyan: '#38bdf8',
            core: '#f0f9ff',
            ring: 'rgba(34, 211, 238, 0.62)',
          }
        : isThinking || isExecuting
        ? {
            halo: 'rgba(59, 130, 246, 0.38)',
            deep: '#041232',
            mid: '#123180',
            electric: '#3b82f6',
            cyan: '#67e8f9',
            core: '#e0f2fe',
            ring: 'rgba(103, 232, 249, 0.5)',
          }
        : {
            halo: dark ? 'rgba(37, 99, 235, 0.32)' : 'rgba(37, 99, 235, 0.22)',
            deep: '#030d26',
            mid: '#0a2766',
            electric: '#2563eb',
            cyan: '#38bdf8',
            core: '#bae6fd',
            ring: 'rgba(56, 189, 248, 0.3)',
          };

      // 1. Soft Outer Ambient Halo
      const haloGrad = ctx.createRadialGradient(
        cx,
        cy,
        baseRadius * 0.55,
        cx,
        cy,
        baseRadius * (1.72 + smoothedLevel * 0.35)
      );
      haloGrad.addColorStop(0, palette.halo);
      haloGrad.addColorStop(0.52, offline ? 'rgba(71, 85, 105, 0.08)' : 'rgba(29, 78, 216, 0.14)');
      haloGrad.addColorStop(1, 'rgba(3, 7, 18, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 1.9, 0, Math.PI * 2);
      ctx.fill();

      // 2. Expanding Sound-Wave Rings (Listening / Speaking)
      if (isListening || isSpeaking) {
        const ringCount = 3;
        for (let i = 0; i < ringCount; i++) {
          const progress = ((simTime * (isSpeaking ? 0.62 : 0.5) + i / ringCount) % 1);
          const ringR = baseRadius * (1.06 + progress * (0.48 + smoothedLevel * 0.35));
          const ringAlpha = (1 - progress) * (0.28 + smoothedLevel * 0.42);
          ctx.save();
          ctx.strokeStyle = isSpeaking
            ? `rgba(34, 211, 238, ${ringAlpha.toFixed(3)})`
            : `rgba(56, 189, 248, ${ringAlpha.toFixed(3)})`;
          ctx.lineWidth = 1.6 - progress * 0.9;
          ctx.beginPath();
          ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 3. Offline Dashed Halo Ring
      if (offline) {
        ctx.save();
        ctx.setLineDash([5, 6]);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(cx, cy, baseRadius * 1.16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Orbital Processing Arcs (Thinking / Executing / Switching / Model Loading)
      if (isThinking || isExecuting || isSwitching || isModelLoading) {
        ctx.save();
        ctx.translate(cx, cy);
        const arcCount = isExecuting || isModelLoading ? 3 : 2;
        for (let i = 0; i < arcCount; i++) {
          const start = simTime * (i % 2 === 0 ? 1.8 : -1.3) + (i * Math.PI * 2) / arcCount;
          const span = isExecuting || isModelLoading ? 1.35 : 1.1;
          ctx.strokeStyle = isSwitching
            ? i === 0
              ? 'rgba(251, 191, 36, 0.8)'
              : 'rgba(245, 158, 11, 0.45)'
            : i === 0
            ? 'rgba(103, 232, 249, 0.78)'
            : 'rgba(59, 130, 246, 0.55)';
          ctx.lineWidth = i === 0 ? 2.1 : 1.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, 0, baseRadius * (1.14 + i * 0.08), start, start + span);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5. Clipped 3D Liquid-Glass Sphere Core
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.clip();

      // Deep midnight-navy interior sphere gradient
      const coreBase = ctx.createRadialGradient(
        cx - baseRadius * 0.28,
        cy - baseRadius * 0.32,
        baseRadius * 0.08,
        cx,
        cy,
        baseRadius * 1.05
      );
      coreBase.addColorStop(0, palette.mid);
      coreBase.addColorStop(0.55, palette.deep);
      coreBase.addColorStop(1, '#020617');
      ctx.fillStyle = coreBase;
      ctx.fillRect(cx - baseRadius, cy - baseRadius, baseRadius * 2, baseRadius * 2);

      // Flowing Internal Liquid Layers (additive/screen blend)
      ctx.globalCompositeOperation = 'screen';
      const wobble = 0.085 + smoothedLevel * 0.11;

      // Layer A: Deep royal blue liquid body
      drawLiquidBlob(
        ctx,
        cx + Math.cos(simTime * 0.8) * baseRadius * 0.14,
        cy + Math.sin(simTime * 0.9) * baseRadius * 0.12,
        baseRadius * 0.74,
        simTime,
        wobble,
        3,
        4,
        0.2,
        simTime * 0.28
      );
      const blobAGrad = ctx.createRadialGradient(
        cx - baseRadius * 0.18,
        cy - baseRadius * 0.12,
        0,
        cx,
        cy,
        baseRadius * 0.88
      );
      blobAGrad.addColorStop(0, palette.electric);
      blobAGrad.addColorStop(1, 'rgba(29, 78, 216, 0)');
      ctx.fillStyle = blobAGrad;
      ctx.globalAlpha = offline ? 0.45 : 0.78;
      ctx.fill();

      // Layer B: Luminous cyan caustic ribbon
      drawLiquidBlob(
        ctx,
        cx + Math.sin(simTime * 1.05) * baseRadius * 0.16,
        cy + Math.cos(simTime * 0.72) * baseRadius * 0.18,
        baseRadius * 0.62,
        simTime * 1.25,
        wobble * 1.15,
        4,
        3,
        1.7,
        -simTime * 0.36
      );
      const blobBGrad = ctx.createRadialGradient(
        cx + baseRadius * 0.16,
        cy + baseRadius * 0.1,
        0,
        cx,
        cy,
        baseRadius * 0.72
      );
      blobBGrad.addColorStop(0, palette.cyan);
      blobBGrad.addColorStop(0.7, offline ? 'rgba(100, 116, 139, 0.2)' : 'rgba(56, 189, 248, 0.28)');
      blobBGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
      ctx.fillStyle = blobBGrad;
      ctx.globalAlpha = offline ? 0.3 : isListening || isSpeaking ? 0.85 : 0.62;
      ctx.fill();

      // Layer C: Bright inner energy core
      const innerPulse = 0.34 + smoothedLevel * 0.22 + Math.sin(simTime * 2.1) * 0.04;
      drawLiquidBlob(
        ctx,
        cx + Math.sin(simTime * 0.6) * baseRadius * 0.06,
        cy + Math.cos(simTime * 0.85) * baseRadius * 0.06,
        baseRadius * innerPulse,
        simTime * 1.45,
        wobble * 0.9,
        5,
        2,
        3.1,
        simTime * 0.45
      );
      const innerGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, baseRadius * 0.56);
      innerGrad.addColorStop(0, palette.core);
      innerGrad.addColorStop(0.45, palette.cyan);
      innerGrad.addColorStop(1, 'rgba(37, 99, 235, 0)');
      ctx.fillStyle = innerGrad;
      ctx.globalAlpha = offline ? 0.25 : 0.76;
      ctx.fill();

      // Layer D: Flowing Internal Silk Wave Line (Speaking / Listening)
      if (!offline) {
        const waveCount = isSpeaking || isListening ? 3 : 2;
        for (let w = 0; w < waveCount; w++) {
          ctx.beginPath();
          const lineAmp =
            baseRadius *
            ((isSpeaking || isListening ? 0.14 : 0.07) + smoothedLevel * 0.18) *
            (1 - w * 0.22);
          for (let xOff = -baseRadius; xOff <= baseRadius; xOff += 4) {
            const norm = xOff / baseRadius;
            const envelope = Math.cos(norm * Math.PI * 0.5);
            const yOff =
              Math.sin(norm * (3.2 + w * 0.9) + simTime * (2.6 + w * 0.55) + w * 1.4) *
              lineAmp *
              envelope *
              envelope;
            const px = cx + xOff;
            const py = cy + yOff + (w - 0.5) * baseRadius * 0.06;
            if (xOff === -baseRadius) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.strokeStyle =
            w === 0
              ? 'rgba(224, 242, 254, 0.78)'
              : 'rgba(56, 189, 248, 0.48)';
          ctx.lineWidth = w === 0 ? 1.8 : 1.1;
          ctx.globalAlpha = isSpeaking || isListening ? 0.9 : 0.38;
          ctx.stroke();
        }
      }

      // Layer E: Internal Luminous Particles (enhanced during Thinking / Executing)
      const activeParticleAlpha = isThinking || isExecuting ? 1.0 : offline ? 0.22 : 0.5;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const pAngle = p.angle + simTime * p.speed * (isThinking || isExecuting ? 1.8 : 0.48);
        const pDist =
          baseRadius * (p.radius + Math.sin(simTime * 1.5 + p.phase) * 0.08);
        const px = cx + Math.cos(pAngle) * pDist;
        const py = cy + Math.sin(pAngle) * pDist * 0.86;
        ctx.fillStyle = i % 3 === 0 ? '#f0f9ff' : '#38bdf8';
        ctx.globalAlpha = p.alpha * activeParticleAlpha;
        ctx.beginPath();
        ctx.arc(px, py, p.size * (isThinking || isExecuting ? 1.25 : 0.9), 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      // 6. Realistic 3D Liquid-Glass Specular Highlight (Top-Left Crescent)
      const specGrad = ctx.createRadialGradient(
        cx - baseRadius * 0.36,
        cy - baseRadius * 0.38,
        baseRadius * 0.04,
        cx - baseRadius * 0.26,
        cy - baseRadius * 0.28,
        baseRadius * 0.58
      );
      specGrad.addColorStop(0, 'rgba(255, 255, 255, 0.52)');
      specGrad.addColorStop(0.35, 'rgba(186, 230, 253, 0.16)');
      specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = specGrad;
      ctx.beginPath();
      ctx.ellipse(
        cx - baseRadius * 0.26,
        cy - baseRadius * 0.32,
        baseRadius * 0.44,
        baseRadius * 0.24,
        -0.55,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // Subtle Lower-Right Bounce Reflection
      const bounceGrad = ctx.createRadialGradient(
        cx + baseRadius * 0.34,
        cy + baseRadius * 0.38,
        0,
        cx + baseRadius * 0.3,
        cy + baseRadius * 0.34,
        baseRadius * 0.46
      );
      bounceGrad.addColorStop(0, offline ? 'rgba(148, 163, 184, 0.16)' : 'rgba(56, 189, 248, 0.36)');
      bounceGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = bounceGrad;
      ctx.beginPath();
      ctx.arc(cx + baseRadius * 0.3, cy + baseRadius * 0.34, baseRadius * 0.46, 0, Math.PI * 2);
      ctx.fill();

      // Dark Inner Rim Vignette for Glass Depth
      const rimVignette = ctx.createRadialGradient(
        cx,
        cy,
        baseRadius * 0.68,
        cx,
        cy,
        baseRadius
      );
      rimVignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      rimVignette.addColorStop(0.84, 'rgba(2, 6, 23, 0.18)');
      rimVignette.addColorStop(1, 'rgba(56, 189, 248, 0.36)');
      ctx.fillStyle = rimVignette;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // 7. Crisp Outer Fresnel Edge Stroke
      ctx.save();
      ctx.strokeStyle = palette.ring;
      ctx.lineWidth = isListening || isSpeaking ? 1.8 : 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    };

    const tick = (now: number) => {
      if (document.visibilityState === 'hidden') {
        rafId = null;
        return;
      }
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      drawFrame(dt, Boolean(reducedMotionQuery?.matches));
      if (!reducedMotionQuery?.matches) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const startLoop = () => {
      if (rafId !== null) return;
      lastTs = performance.now();
      if (reducedMotionQuery?.matches) {
        drawFrame(0, true);
      } else {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        startLoop();
      }
    };

    startLoop();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const isListening = !isOffline && state === 'listening';
  const isSpeaking = !isOffline && state === 'speaking';
  const isThinking = !isOffline && state === 'thinking';
  const isExecuting = !isOffline && state === 'executing';
  const isSwitching = state === 'switching';
  const isModelLoading = state === 'model_loading';
  const isPaused = state === 'paused';

  const dimsClass =
    variant === 'home'
      ? 'w-[228px] h-[228px] sm:w-[264px] sm:h-[264px]'
      : 'w-[236px] h-[236px] sm:w-[272px] sm:h-[272px]';

  const labelText = isSwitching
    ? 'Switching mode...'
    : isModelLoading
    ? 'Loading local model...'
    : isOffline
    ? 'Offline Mode · Local commands ready'
    : isListening
    ? 'Listening...'
    : isSpeaking
    ? 'Speaking...'
    : isThinking
    ? 'Thinking...'
    : isExecuting
    ? 'Executing...'
    : isPaused
    ? 'Paused'
    : variant === 'home'
    ? 'Tap orb to speak'
    : 'Tap to speak';

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      aria-label={labelText}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className="relative flex flex-col items-center justify-center select-none cursor-pointer group focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-full"
    >
      <div className={`relative ${dimsClass} transition-transform duration-200 group-active:scale-[0.97]`}>
        <canvas
          ref={canvasRef}
          className="w-full h-full block"
          aria-hidden="true"
        />
      </div>

      {showLabel && (
        <span
          className={`mt-1 text-xs font-medium tracking-wide flex items-center gap-1.5 transition-colors ${
            isSwitching
              ? isDark
                ? 'text-amber-300'
                : 'text-amber-700'
              : isModelLoading
              ? isDark
                ? 'text-cyan-300'
                : 'text-cyan-700'
              : isOffline
              ? isDark
                ? 'text-slate-400'
                : 'text-slate-600'
              : isListening || isSpeaking
              ? isDark
                ? 'text-sky-300'
                : 'text-blue-600'
              : isThinking || isExecuting
              ? isDark
                ? 'text-cyan-300'
                : 'text-sky-700'
              : isPaused
              ? isDark
                ? 'text-blue-300/75'
                : 'text-slate-600'
              : isDark
              ? 'text-slate-300/80 group-hover:text-sky-200'
              : 'text-slate-600 group-hover:text-blue-700'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              isSwitching
                ? 'bg-amber-400 animate-pulse'
                : isModelLoading
                ? 'bg-cyan-300 animate-pulse'
                : isOffline
                ? 'bg-slate-400'
                : isListening
                ? 'bg-cyan-400 animate-pulse'
                : isSpeaking
                ? 'bg-sky-400 animate-pulse'
                : isThinking || isExecuting
                ? 'bg-blue-400 animate-pulse'
                : isPaused
                ? 'bg-blue-300/50'
                : 'bg-sky-400/75'
            }`}
          />
          <span>{labelText}</span>
        </span>
      )}
    </div>
  );
};
