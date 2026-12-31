import React, { useEffect, useRef } from 'react';
import { usePlayer } from '../context/PlayerContext';

interface ViviCircularVisualizerProps {
  active: boolean;
}

interface OrbitSpark {
  angle: number;
  radiusOffset: number;
  speed: number;
  size: number;
  band: number;
}

const SPARK_COUNT = 28;
const RING_BARS = 64;

// Pre-generate deterministic orbital pixel sparks around the faceless Vivi cloud.
function createOrbitSparks(): OrbitSpark[] {
  const sparks: OrbitSpark[] = [];
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    const t = i / SPARK_COUNT;
    sparks.push({
      angle: t * Math.PI * 2,
      radiusOffset: (i % 5) * 4 - 8,
      speed: (i % 2 === 0 ? 1 : -0.7) * (0.35 + ((i * 17) % 10) * 0.06),
      size: i % 3 === 0 ? 4 : 3,
      band: i % RING_BARS,
    });
  }
  return sparks;
}

export const ViviCircularVisualizer: React.FC<ViviCircularVisualizerProps> = ({ active }) => {
  const { isPlaying, corsAudioBlocked, ensureAudioAnalyser } = usePlayer();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peaksRef = useRef<Float32Array>(new Float32Array(RING_BARS));
  const sparksRef = useRef<OrbitSpark[]>(createOrbitSparks());

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const analyser = !corsAudioBlocked ? ensureAudioAnalyser() : null;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let lastTime = performance.now();
    let spinPhase = 0;
    let swirlPhase = 0;
    let smoothBass = 0;
    let smoothMid = 0;
    let smoothHigh = 0;

    let palette = {
      text: '#F0F0F3',
      muted: '#B0B0BC',
      glacier: '#86B3E6',
      coral: '#F77A5E',
      line: '#26262C',
    };

    const readPalette = () => {
      const styles = getComputedStyle(document.documentElement);
      palette = {
        text: styles.getPropertyValue('--text').trim() || '#F0F0F3',
        muted: styles.getPropertyValue('--muted').trim() || '#B0B0BC',
        glacier: styles.getPropertyValue('--glacier').trim() || '#86B3E6',
        coral: styles.getPropertyValue('--coral').trim() || '#F77A5E',
        line: styles.getPropertyValue('--line').trim() || '#26262C',
      };
    };

    readPalette();
    const themeObserver = new MutationObserver(readPalette);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    const schemeMq = window.matchMedia?.('(prefers-color-scheme: dark)');
    schemeMq?.addEventListener('change', readPalette);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : new Uint8Array(128);
    const barEnergies = new Float32Array(RING_BARS);

    const drawFrame = (now: number) => {
      if (document.hidden) {
        lastTime = now;
        rafId = requestAnimationFrame(drawFrame);
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      /* Gather real frequency energy from Web Audio API when available. */
      let bassRaw = 0;
      let midRaw = 0;
      let highRaw = 0;

      if (analyser && isPlaying && !corsAudioBlocked) {
        analyser.getByteFrequencyData(freqData);
        const usable = Math.max(RING_BARS, Math.floor(freqData.length * 0.72));

        for (let i = 0; i < RING_BARS; i += 1) {
          // Mirror spectrum across left/right semicircles for balanced circular symmetry.
          const halfIdx = i < RING_BARS / 2 ? i : RING_BARS - 1 - i;
          const halfCount = RING_BARS / 2;
          const t0 = Math.pow(halfIdx / halfCount, 1.45);
          const t1 = Math.pow((halfIdx + 1) / halfCount, 1.45);
          const b0 = Math.floor(t0 * usable);
          const b1 = Math.max(b0 + 1, Math.floor(t1 * usable));
          let sum = 0;
          for (let b = b0; b < b1 && b < freqData.length; b += 1) {
            sum += freqData[b];
          }
          barEnergies[i] = sum / (Math.max(1, b1 - b0) * 255);
        }

        for (let i = 0; i < 6; i += 1) bassRaw += freqData[i] / 255;
        bassRaw /= 6;

        for (let i = 6; i < 28; i += 1) midRaw += freqData[i] / 255;
        midRaw /= 22;

        for (let i = 28; i < 72 && i < freqData.length; i += 1) highRaw += freqData[i] / 255;
        highRaw /= Math.max(1, Math.min(72, freqData.length) - 28);
      } else {
        barEnergies.fill(0);
      }

      // Smooth envelope followers so circular rotation responds tightly to beats without jitter.
      const attack = 0.28;
      const release = 0.09;
      smoothBass += (bassRaw - smoothBass) * (bassRaw > smoothBass ? attack : release);
      smoothMid += (midRaw - smoothMid) * (midRaw > smoothMid ? attack : release);
      smoothHigh += (highRaw - smoothHigh) * (highRaw > smoothHigh ? attack : release);

      // Advance circular orbit phases — accelerates on bass hits, slows calmly when paused.
      const TWO_PI = Math.PI * 2;
      const motionScale = reducedMotion ? 0.2 : 1;
      const baseSpeed = isPlaying ? 0.48 : 0.14;
      spinPhase = (spinPhase + dt * (baseSpeed + smoothBass * 2.2 + smoothMid * 0.7) * motionScale) % (TWO_PI * 64);
      swirlPhase = (swirlPhase - dt * (baseSpeed * 1.35 + smoothMid * 1.8) * motionScale) % (TWO_PI * 64);

      /* Clear transparent canvas so Vivi sits directly on --bg. */
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const minDim = Math.min(width, height);
      if (minDim < 32) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }
      const cloudRadius = minDim * 0.2;
      const ringInnerRadius = minDim * 0.3;
      const ringMaxLength = minDim * 0.165;

      /* Subtle hairline reticle rings directly on canvas background. */
      ctx.strokeStyle = palette.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1, ringInnerRadius - 4), 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, ringInnerRadius + ringMaxLength * 0.5, 0, Math.PI * 2);
      ctx.stroke();

      /* Draw circular pixel spectrum ring rotating gently around Vivi. */
      const peaks = peaksRef.current;
      const ringRotation = spinPhase * 0.28;
      const pixelStep = minDim < 320 ? 3 : 4;

      for (let i = 0; i < RING_BARS; i += 1) {
        const energy = barEnergies[i];
        const prevPeak = peaks[i];
        peaks[i] = energy >= prevPeak ? energy : Math.max(0, prevPeak - dt * 0.45);

        const angle = (i / RING_BARS) * Math.PI * 2 + ringRotation - Math.PI / 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);

        const len = Math.max(2, energy * ringMaxLength);
        const segments = Math.max(1, Math.floor(len / (pixelStep + 1)));

        for (let s = 0; s < segments; s += 1) {
          const r = ringInnerRadius + s * (pixelStep + 1);
          const px = Math.round(cx + cos * r - pixelStep / 2);
          const py = Math.round(cy + sin * r - pixelStep / 2);
          ctx.fillStyle = s > segments * 0.72 && energy > 0.55 ? palette.coral : palette.glacier;
          ctx.fillRect(px, py, pixelStep, pixelStep);
        }

        if (peaks[i] > 0.04) {
          const peakR = ringInnerRadius + peaks[i] * ringMaxLength + pixelStep;
          const ppx = Math.round(cx + cos * peakR - 1.5);
          const ppy = Math.round(cy + sin * peakR - 1.5);
          ctx.fillStyle = palette.coral;
          ctx.fillRect(ppx, ppy, 3, 3);
        }
      }

      /* Draw faceless Vivi pixel-noise cloud with circular rotational beat animation. */
      const cell = minDim < 320 ? 4 : 5;
      const pulseRadius = cloudRadius * (1 + smoothBass * 0.22);
      const gridBound = Math.ceil((pulseRadius + cell * 5) / cell);

      for (let gy = -gridBound; gy <= gridBound; gy += 1) {
        for (let gx = -gridBound; gx <= gridBound; gx += 1) {
          const dx = gx * cell;
          const dy = gy * cell;
          const dist = Math.hypot(dx, dy);
          if (dist > pulseRadius * 1.45) continue;

          const theta = Math.atan2(dy, dx);
          const lobeA = Math.sin(theta * 3 + spinPhase * 1.9) * (0.1 + smoothBass * 0.14);
          const lobeB = Math.cos(theta * 5 + swirlPhase * 1.5) * (0.06 + smoothMid * 0.12);
          const lobeC = Math.sin(theta * 2 - spinPhase * 1.1) * (0.05 + smoothHigh * 0.08);

          const normAngle = ((((theta - ringRotation + Math.PI / 2) % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI;
          const binIdx = Math.floor(normAngle * RING_BARS) % RING_BARS;
          const binBoost = (barEnergies[binIdx] || 0) * 0.24;

          const localRadius = pulseRadius * (1 + lobeA + lobeB + lobeC + binBoost);
          const ratio = dist / Math.max(1, localRadius);
          if (!Number.isFinite(ratio) || ratio > 1.08) continue;

          const bayer = ((gx & 1) * 2 + (gy & 1) + ((gx + gy) & 1)) * 0.2;
          const spiralWave = Math.sin(theta * 2 + dist * 0.11 - spinPhase * 3.1) * 0.5 + 0.5;
          const density = 1 - ratio + (spiralWave - 0.5) * (0.18 + smoothMid * 0.28);

          if (density < 0.14 + bayer * 0.22) continue;

          const px = Math.round(cx + dx - cell / 2);
          const py = Math.round(cy + dy - cell / 2);

          if (ratio < 0.42 + smoothBass * 0.14) {
            ctx.fillStyle = palette.text;
          } else if (spiralWave > 0.72 && (smoothBass > 0.35 || smoothMid > 0.3)) {
            ctx.fillStyle = palette.glacier;
          } else if (ratio > 0.86 && binBoost > 0.14) {
            ctx.fillStyle = palette.coral;
          } else {
            ctx.fillStyle = palette.muted;
          }

          ctx.fillRect(px, py, cell - 1, cell - 1);
        }
      }

      /* Orbiting pixel sparks circling Vivi along the perimeter. */
      const sparks = sparksRef.current;
      for (let i = 0; i < sparks.length; i += 1) {
        const sp = sparks[i];
        const bandVal = barEnergies[sp.band];
        sp.angle += dt * sp.speed * (isPlaying ? 1 + smoothBass * 2.4 + bandVal : 0.25) * motionScale;

        const orbitR =
          pulseRadius * 1.18 +
          sp.radiusOffset +
          Math.sin(sp.angle * 3 + spinPhase) * 4 +
          bandVal * 16;

        const sx = Math.round(cx + Math.cos(sp.angle) * orbitR - sp.size / 2);
        const sy = Math.round(cy + Math.sin(sp.angle) * orbitR - sp.size / 2);

        ctx.fillStyle = i % 7 === 0 && (smoothBass > 0.25 || bandVal > 0.4) ? palette.coral : palette.glacier;
        ctx.fillRect(sx, sy, sp.size, sp.size);
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      themeObserver.disconnect();
      schemeMq?.removeEventListener('change', readPalette);
    };
  }, [active, corsAudioBlocked, ensureAudioAnalyser, isPlaying]);

  return (
    <div className="vivi-orbit-stage">
      <canvas
        ref={canvasRef}
        className="vivi-orbit-canvas"
        aria-label="Круговой аудиовизуализатор Vivi"
      />
      {corsAudioBlocked && (
        <div className="vivi-cors-hint">
          <span className="status-dot warn" />
          <span>Аудиоспектр недоступен для текущего потока</span>
        </div>
      )}
    </div>
  );
};
