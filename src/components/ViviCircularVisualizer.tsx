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

interface CloudCell {
  dist: number;
  theta: number;
  bayerCut: number;
  px: number;
  py: number;
}

const SPARK_COUNT = 28;
const RING_BARS = 64;
const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI / 2;
// Cap active visualizer rendering to 30fps and paused idle drift to 12fps.
const PLAYING_FRAME_MS = 1000 / 30;
const PAUSED_FRAME_MS = 1000 / 12;

// Pre-generate deterministic orbital pixel sparks around the faceless Vivi cloud.
function createOrbitSparks(): OrbitSpark[] {
  const sparks: OrbitSpark[] = [];
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    const t = i / SPARK_COUNT;
    sparks.push({
      angle: t * TWO_PI,
      radiusOffset: (i % 5) * 4 - 8,
      speed: (i % 2 === 0 ? 1 : -0.7) * (0.35 + ((i * 17) % 10) * 0.06),
      size: i % 3 === 0 ? 4 : 3,
      band: i % RING_BARS,
    });
  }
  return sparks;
}

export const ViviCircularVisualizer: React.FC<ViviCircularVisualizerProps> = React.memo(
  ({ active }) => {
    const { isPlaying, corsAudioBlocked, ensureAudioAnalyser } = usePlayer();
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const peaksRef = useRef<Float32Array>(new Float32Array(RING_BARS));
    const sparksRef = useRef<OrbitSpark[]>(createOrbitSparks());
    const isPlayingRef = useRef(isPlaying);
    isPlayingRef.current = isPlaying;

    useEffect(() => {
      if (!active) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) return;

      const analyser = !corsAudioBlocked ? ensureAudioAnalyser() : null;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      let rafId = 0;
      let width = 0;
      let height = 0;
      let dpr = 1;
      let cx = 0;
      let cy = 0;
      let minDim = 0;
      let cloudRadius = 0;
      let ringInnerRadius = 0;
      let ringMaxLength = 0;
      let cell = 5;
      let pixelStep = 4;
      let cloudGrid: CloudCell[] = [];

      let lastFrameNow = performance.now();
      let lastSimNow = lastFrameNow;
      let spinPhase = 0;
      let swirlPhase = 0;
      let smoothBass = 0;
      let smoothMid = 0;
      let smoothHigh = 0;

      // Pre-allocated flat coordinate buckets to batch ctx.fillStyle switches (4 switches/frame instead of ~1000).
      let bucketText = new Int16Array(0);
      let bucketMuted = new Int16Array(0);
      let bucketGlacier = new Int16Array(0);
      let bucketCoral = new Int16Array(0);
      const ringGlacier = new Int16Array(RING_BARS * 32 * 2);
      const ringCoral = new Int16Array(RING_BARS * 32 * 2);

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

      const rebuildGrid = () => {
        cx = width / 2;
        cy = height / 2;
        minDim = Math.min(width, height);
        if (minDim < 32) {
          cloudGrid = [];
          return;
        }
        cloudRadius = minDim * 0.2;
        ringInnerRadius = minDim * 0.3;
        ringMaxLength = minDim * 0.165;
        cell = minDim < 320 ? 4 : 5;
        pixelStep = minDim < 320 ? 3 : 4;

        // Precompute polar coordinates & Bayer threshold for every possible cell inside max bass expansion.
        const maxPossibleRadius = cloudRadius * 1.24 * 1.45;
        const gridBound = Math.ceil((maxPossibleRadius + cell * 2) / cell);
        const cells: CloudCell[] = [];

        for (let gy = -gridBound; gy <= gridBound; gy += 1) {
          for (let gx = -gridBound; gx <= gridBound; gx += 1) {
            const dx = gx * cell;
            const dy = gy * cell;
            const dist = Math.hypot(dx, dy);
            if (dist > maxPossibleRadius) continue;
            const theta = Math.atan2(dy, dx);
            const bayer = ((gx & 1) * 2 + (gy & 1) + ((gx + gy) & 1)) * 0.2;
            cells.push({
              dist,
              theta,
              bayerCut: 0.14 + bayer * 0.22,
              px: Math.round(cx + dx - cell / 2),
              py: Math.round(cy + dy - cell / 2),
            });
          }
        }

        cloudGrid = cells;
        const cap = cells.length * 2;
        if (bucketText.length < cap) {
          bucketText = new Int16Array(cap);
          bucketMuted = new Int16Array(cap);
          bucketGlacier = new Int16Array(cap);
          bucketCoral = new Int16Array(cap);
        }
      };

      const isWindowPaused = () =>
        document.hidden || document.documentElement.dataset.windowHidden === 'true';

      const stopLoop = () => {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      };

      const startLoop = () => {
        if (rafId || isWindowPaused() || minDim < 32) return;
        lastFrameNow = performance.now();
        lastSimNow = lastFrameNow;
        rafId = requestAnimationFrame(drawFrame);
      };

      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        width = Math.max(0, Math.floor(rect.width));
        height = Math.max(0, Math.floor(rect.height));
        if (width < 32 || height < 32) {
          minDim = 0;
          stopLoop();
          return;
        }
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        rebuildGrid();
        startLoop();
      };

      const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : new Uint8Array(128);
      const barEnergies = new Float32Array(RING_BARS);

      // Precompute frequency bin index ranges per ring bar.
      const usableBins = Math.max(RING_BARS, Math.floor(freqData.length * 0.72));
      const binStarts = new Uint16Array(RING_BARS);
      const binEnds = new Uint16Array(RING_BARS);
      const halfCount = RING_BARS / 2;
      for (let i = 0; i < RING_BARS; i += 1) {
        const halfIdx = i < halfCount ? i : RING_BARS - 1 - i;
        const b0 = Math.floor(Math.pow(halfIdx / halfCount, 1.45) * usableBins);
        const b1 = Math.max(b0 + 1, Math.floor(Math.pow((halfIdx + 1) / halfCount, 1.45) * usableBins));
        binStarts[i] = b0;
        binEnds[i] = Math.min(b1, freqData.length);
      }

      const drawFrame = (now: number) => {
        rafId = 0;
        if (isWindowPaused() || minDim < 32) return;

        const playing = isPlayingRef.current;
        const frameBudget = playing ? PLAYING_FRAME_MS : PAUSED_FRAME_MS;
        if (now - lastFrameNow < frameBudget - 1) {
          rafId = requestAnimationFrame(drawFrame);
          return;
        }
        lastFrameNow = now;

        const dt = Math.min(0.06, Math.max(0.001, (now - lastSimNow) / 1000));
        lastSimNow = now;

        /* Gather real frequency energy from Web Audio API when available. */
        let bassRaw = 0;
        let midRaw = 0;
        let highRaw = 0;

        if (analyser && playing && !corsAudioBlocked) {
          analyser.getByteFrequencyData(freqData);
          for (let i = 0; i < RING_BARS; i += 1) {
            const b0 = binStarts[i];
            const b1 = binEnds[i];
            let sum = 0;
            for (let b = b0; b < b1; b += 1) {
              sum += freqData[b];
            }
            barEnergies[i] = sum / (Math.max(1, b1 - b0) * 255);
          }

          for (let i = 0; i < 6; i += 1) bassRaw += freqData[i];
          bassRaw /= 6 * 255;

          for (let i = 6; i < 28; i += 1) midRaw += freqData[i];
          midRaw /= 22 * 255;

          const highEnd = Math.min(72, freqData.length);
          for (let i = 28; i < highEnd; i += 1) highRaw += freqData[i];
          highRaw /= Math.max(1, highEnd - 28) * 255;
        } else {
          barEnergies.fill(0);
        }

        // Smooth envelope followers scaled to dt so 30fps matches 60fps feel identically.
        const stepScale = Math.min(1, dt * 60);
        const attack = 1 - Math.pow(1 - 0.28, stepScale);
        const release = 1 - Math.pow(1 - 0.09, stepScale);
        smoothBass += (bassRaw - smoothBass) * (bassRaw > smoothBass ? attack : release);
        smoothMid += (midRaw - smoothMid) * (midRaw > smoothMid ? attack : release);
        smoothHigh += (highRaw - smoothHigh) * (highRaw > smoothHigh ? attack : release);

        const motionScale = reducedMotion ? 0.2 : 1;
        const baseSpeed = playing ? 0.48 : 0.14;
        spinPhase =
          (spinPhase + dt * (baseSpeed + smoothBass * 2.2 + smoothMid * 0.7) * motionScale) %
          (TWO_PI * 64);
        swirlPhase =
          (swirlPhase - dt * (baseSpeed * 1.35 + smoothMid * 1.8) * motionScale) % (TWO_PI * 64);

        ctx.clearRect(0, 0, width, height);

        /* Subtle hairline reticle rings directly on canvas background. */
        ctx.strokeStyle = palette.line;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1, ringInnerRadius - 4), 0, TWO_PI);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, ringInnerRadius + ringMaxLength * 0.5, 0, TWO_PI);
        ctx.stroke();

        /* Circular pixel spectrum ring — batched into glacier & coral passes. */
        const peaks = peaksRef.current;
        const ringRotation = spinPhase * 0.28;
        const stepStride = pixelStep + 1;
        let rgLen = 0;
        let rcLen = 0;

        for (let i = 0; i < RING_BARS; i += 1) {
          const energy = barEnergies[i];
          const prevPeak = peaks[i];
          peaks[i] = energy >= prevPeak ? energy : Math.max(0, prevPeak - dt * 0.45);

          const angle = (i / RING_BARS) * TWO_PI + ringRotation - HALF_PI;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);

          const len = Math.max(2, energy * ringMaxLength);
          const segments = Math.max(1, Math.floor(len / stepStride));
          const coralCut = segments * 0.72;
          const hotEnergy = energy > 0.55;

          for (let s = 0; s < segments; s += 1) {
            const r = ringInnerRadius + s * stepStride;
            const px = Math.round(cx + cos * r - pixelStep / 2);
            const py = Math.round(cy + sin * r - pixelStep / 2);
            if (hotEnergy && s > coralCut) {
              if (rcLen + 2 <= ringCoral.length) {
                ringCoral[rcLen++] = px;
                ringCoral[rcLen++] = py;
              }
            } else if (rgLen + 2 <= ringGlacier.length) {
              ringGlacier[rgLen++] = px;
              ringGlacier[rgLen++] = py;
            }
          }
        }

        if (rgLen > 0) {
          ctx.fillStyle = palette.glacier;
          for (let i = 0; i < rgLen; i += 2) {
            ctx.fillRect(ringGlacier[i], ringGlacier[i + 1], pixelStep, pixelStep);
          }
        }
        if (rcLen > 0) {
          ctx.fillStyle = palette.coral;
          for (let i = 0; i < rcLen; i += 2) {
            ctx.fillRect(ringCoral[i], ringCoral[i + 1], pixelStep, pixelStep);
          }
        }

        // Peak dots (single coral fillStyle pass)
        ctx.fillStyle = palette.coral;
        for (let i = 0; i < RING_BARS; i += 1) {
          if (peaks[i] > 0.04) {
            const angle = (i / RING_BARS) * TWO_PI + ringRotation - HALF_PI;
            const peakR = ringInnerRadius + peaks[i] * ringMaxLength + pixelStep;
            ctx.fillRect(
              Math.round(cx + Math.cos(angle) * peakR - 1.5),
              Math.round(cy + Math.sin(angle) * peakR - 1.5),
              3,
              3,
            );
          }
        }

        /* Faceless Vivi pixel-noise cloud using precomputed polar LUT + 4-bucket batched draw. */
        const pulseRadius = cloudRadius * (1 + smoothBass * 0.22);
        const maxDistCut = pulseRadius * 1.45;
        const lobeAAmp = 0.1 + smoothBass * 0.14;
        const lobeBAmp = 0.06 + smoothMid * 0.12;
        const lobeCAmp = 0.05 + smoothHigh * 0.08;
        const spinA = spinPhase * 1.9;
        const swirlB = swirlPhase * 1.5;
        const spinC = spinPhase * 1.1;
        const spinSpiral = spinPhase * 3.1;
        const spiralAmp = 0.18 + smoothMid * 0.28;
        const coreRatioCut = 0.42 + smoothBass * 0.14;
        const hasGlacierAccent = smoothBass > 0.35 || smoothMid > 0.3;
        const angleBaseOffset = -ringRotation + HALF_PI;

        let tLen = 0;
        let mLen = 0;
        let gLen = 0;
        let cLen = 0;

        for (let i = 0; i < cloudGrid.length; i += 1) {
          const item = cloudGrid[i];
          const dist = item.dist;
          if (dist > maxDistCut) continue;

          const theta = item.theta;
          const lobeA = Math.sin(theta * 3 + spinA) * lobeAAmp;
          const lobeB = Math.cos(theta * 5 + swirlB) * lobeBAmp;
          const lobeC = Math.sin(theta * 2 - spinC) * lobeCAmp;

          const normAngle =
            ((((theta + angleBaseOffset) % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI;
          const binIdx = Math.floor(normAngle * RING_BARS) & 63;
          const binBoost = (barEnergies[binIdx] || 0) * 0.24;

          const localRadius = pulseRadius * (1 + lobeA + lobeB + lobeC + binBoost);
          const ratio = dist / (localRadius > 1 ? localRadius : 1);
          if (ratio > 1.08) continue;

          const spiralWave = Math.sin(theta * 2 + dist * 0.11 - spinSpiral) * 0.5 + 0.5;
          const density = 1 - ratio + (spiralWave - 0.5) * spiralAmp;
          if (density < item.bayerCut) continue;

          if (ratio < coreRatioCut) {
            bucketText[tLen++] = item.px;
            bucketText[tLen++] = item.py;
          } else if (hasGlacierAccent && spiralWave > 0.72) {
            bucketGlacier[gLen++] = item.px;
            bucketGlacier[gLen++] = item.py;
          } else if (ratio > 0.86 && binBoost > 0.14) {
            bucketCoral[cLen++] = item.px;
            bucketCoral[cLen++] = item.py;
          } else {
            bucketMuted[mLen++] = item.px;
            bucketMuted[mLen++] = item.py;
          }
        }

        const dotSize = cell - 1;
        if (tLen > 0) {
          ctx.fillStyle = palette.text;
          for (let i = 0; i < tLen; i += 2) ctx.fillRect(bucketText[i], bucketText[i + 1], dotSize, dotSize);
        }
        if (mLen > 0) {
          ctx.fillStyle = palette.muted;
          for (let i = 0; i < mLen; i += 2) ctx.fillRect(bucketMuted[i], bucketMuted[i + 1], dotSize, dotSize);
        }
        if (gLen > 0) {
          ctx.fillStyle = palette.glacier;
          for (let i = 0; i < gLen; i += 2) ctx.fillRect(bucketGlacier[i], bucketGlacier[i + 1], dotSize, dotSize);
        }
        if (cLen > 0) {
          ctx.fillStyle = palette.coral;
          for (let i = 0; i < cLen; i += 2) ctx.fillRect(bucketCoral[i], bucketCoral[i + 1], dotSize, dotSize);
        }

        /* Orbiting pixel sparks circling Vivi along the perimeter. */
        const sparks = sparksRef.current;
        for (let i = 0; i < sparks.length; i += 1) {
          const sp = sparks[i];
          const bandVal = barEnergies[sp.band];
          sp.angle +=
            dt * sp.speed * (playing ? 1 + smoothBass * 2.4 + bandVal : 0.25) * motionScale;

          const orbitR =
            pulseRadius * 1.18 +
            sp.radiusOffset +
            Math.sin(sp.angle * 3 + spinPhase) * 4 +
            bandVal * 16;

          const sx = Math.round(cx + Math.cos(sp.angle) * orbitR - sp.size / 2);
          const sy = Math.round(cy + Math.sin(sp.angle) * orbitR - sp.size / 2);

          ctx.fillStyle =
            i % 7 === 0 && (smoothBass > 0.25 || bandVal > 0.4) ? palette.coral : palette.glacier;
          ctx.fillRect(sx, sy, sp.size, sp.size);
        }

        rafId = requestAnimationFrame(drawFrame);
      };

      const onVisibilityOrState = () => {
        if (isWindowPaused()) {
          stopLoop();
        } else {
          startLoop();
        }
      };

      const themeObserver = new MutationObserver(() => {
        readPalette();
        onVisibilityOrState();
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'data-window-hidden'],
      });
      const schemeMq = window.matchMedia?.('(prefers-color-scheme: dark)');
      schemeMq?.addEventListener('change', readPalette);
      document.addEventListener('visibilitychange', onVisibilityOrState);

      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(canvas);

      return () => {
        stopLoop();
        ro.disconnect();
        themeObserver.disconnect();
        schemeMq?.removeEventListener('change', readPalette);
        document.removeEventListener('visibilitychange', onVisibilityOrState);
      };
    }, [active, corsAudioBlocked, ensureAudioAnalyser]);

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
  },
);

ViviCircularVisualizer.displayName = 'ViviCircularVisualizer';
