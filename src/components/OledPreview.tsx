import { useEffect, useRef, useState } from 'react';
import type { ExpressionType, RobotStatus } from '../types/treecko';
import { voiceState } from '../services/voiceState';

interface OledPreviewProps {
  status: RobotStatus;
  directLanConnected?: boolean;
  serialConnected?: boolean;
  autoBlink?: boolean;
  replayTrigger?: number;
}

interface FacePose {
  eyeWidth: number;
  eyeHeight: number;
  eyeRadius: number;
  eyeOffsetY: number;
  visorAlpha: number;
  happyArchAlpha: number;
  heartAlpha: number;
  ringAlpha: number;
  sleepyAlpha: number;
  angryCut: number;
  sadBrow: number;
  pupilAlpha: number;
  mouthCurve: number;
  mouthWidth: number;
  mouthOpenAlpha: number;
  mouthZigzagAlpha: number;
  cheekAlpha: number;
}

const EXPRESSION_POSES: Record<ExpressionType, FacePose> = {
  neutral: {
    eyeWidth: 18,
    eyeHeight: 16,
    eyeRadius: 5,
    eyeOffsetY: 0,
    visorAlpha: 1,
    happyArchAlpha: 0,
    heartAlpha: 0,
    ringAlpha: 0,
    sleepyAlpha: 0,
    angryCut: 0,
    sadBrow: 0,
    pupilAlpha: 1,
    mouthCurve: 0.16,
    mouthWidth: 12,
    mouthOpenAlpha: 0,
    mouthZigzagAlpha: 0,
    cheekAlpha: 0,
  },
  happy: {
    eyeWidth: 20,
    eyeHeight: 14,
    eyeRadius: 7,
    eyeOffsetY: -1,
    visorAlpha: 0,
    happyArchAlpha: 1,
    heartAlpha: 0,
    ringAlpha: 0,
    sleepyAlpha: 0,
    angryCut: 0,
    sadBrow: 0,
    pupilAlpha: 0,
    mouthCurve: 1.0,
    mouthWidth: 16,
    mouthOpenAlpha: 0,
    mouthZigzagAlpha: 0,
    cheekAlpha: 1,
  },
  sad: {
    eyeWidth: 18,
    eyeHeight: 11,
    eyeRadius: 4,
    eyeOffsetY: 1,
    visorAlpha: 1,
    happyArchAlpha: 0,
    heartAlpha: 0,
    ringAlpha: 0,
    sleepyAlpha: 0,
    angryCut: 0,
    sadBrow: 1,
    pupilAlpha: 0.35,
    mouthCurve: -0.95,
    mouthWidth: 13,
    mouthOpenAlpha: 0,
    mouthZigzagAlpha: 0,
    cheekAlpha: 0,
  },
  angry: {
    eyeWidth: 18,
    eyeHeight: 10,
    eyeRadius: 3,
    eyeOffsetY: 1,
    visorAlpha: 1,
    happyArchAlpha: 0,
    heartAlpha: 0,
    ringAlpha: 0,
    sleepyAlpha: 0,
    angryCut: 1,
    sadBrow: 0,
    pupilAlpha: 0,
    mouthCurve: 0,
    mouthWidth: 16,
    mouthOpenAlpha: 0,
    mouthZigzagAlpha: 1,
    cheekAlpha: 0,
  },
  lovely: {
    eyeWidth: 18,
    eyeHeight: 16,
    eyeRadius: 5,
    eyeOffsetY: 0,
    visorAlpha: 0,
    happyArchAlpha: 0,
    heartAlpha: 1,
    ringAlpha: 0,
    sleepyAlpha: 0,
    angryCut: 0,
    sadBrow: 0,
    pupilAlpha: 0,
    mouthCurve: 0.72,
    mouthWidth: 12,
    mouthOpenAlpha: 0,
    mouthZigzagAlpha: 0,
    cheekAlpha: 0.85,
  },
  surprised: {
    eyeWidth: 19,
    eyeHeight: 19,
    eyeRadius: 9,
    eyeOffsetY: -1,
    visorAlpha: 0,
    happyArchAlpha: 0,
    heartAlpha: 0,
    ringAlpha: 1,
    sleepyAlpha: 0,
    angryCut: 0,
    sadBrow: 0,
    pupilAlpha: 0,
    mouthCurve: 0,
    mouthWidth: 10,
    mouthOpenAlpha: 1,
    mouthZigzagAlpha: 0,
    cheekAlpha: 0,
  },
  sleepy: {
    eyeWidth: 20,
    eyeHeight: 4,
    eyeRadius: 2,
    eyeOffsetY: 2,
    visorAlpha: 0,
    happyArchAlpha: 0,
    heartAlpha: 0,
    ringAlpha: 0,
    sleepyAlpha: 1,
    angryCut: 0,
    sadBrow: 0,
    pupilAlpha: 0,
    mouthCurve: -0.05,
    mouthWidth: 10,
    mouthOpenAlpha: 0,
    mouthZigzagAlpha: 0,
    cheekAlpha: 0,
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5
    ? 4 * clamped * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
}

function lerpPose(from: FacePose, to: FacePose, t: number): FacePose {
  return {
    eyeWidth: lerp(from.eyeWidth, to.eyeWidth, t),
    eyeHeight: lerp(from.eyeHeight, to.eyeHeight, t),
    eyeRadius: lerp(from.eyeRadius, to.eyeRadius, t),
    eyeOffsetY: lerp(from.eyeOffsetY, to.eyeOffsetY, t),
    visorAlpha: lerp(from.visorAlpha, to.visorAlpha, t),
    happyArchAlpha: lerp(from.happyArchAlpha, to.happyArchAlpha, t),
    heartAlpha: lerp(from.heartAlpha, to.heartAlpha, t),
    ringAlpha: lerp(from.ringAlpha, to.ringAlpha, t),
    sleepyAlpha: lerp(from.sleepyAlpha, to.sleepyAlpha, t),
    angryCut: lerp(from.angryCut, to.angryCut, t),
    sadBrow: lerp(from.sadBrow, to.sadBrow, t),
    pupilAlpha: lerp(from.pupilAlpha, to.pupilAlpha, t),
    mouthCurve: lerp(from.mouthCurve, to.mouthCurve, t),
    mouthWidth: lerp(from.mouthWidth, to.mouthWidth, t),
    mouthOpenAlpha: lerp(from.mouthOpenAlpha, to.mouthOpenAlpha, t),
    mouthZigzagAlpha: lerp(from.mouthZigzagAlpha, to.mouthZigzagAlpha, t),
    cheekAlpha: lerp(from.cheekAlpha, to.cheekAlpha, t),
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const safeR = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + safeR, y);
  ctx.lineTo(x + w - safeR, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + safeR);
  ctx.lineTo(x + w, y + h - safeR);
  ctx.quadraticCurveTo(x + w, y + h, x + w - safeR, y + h);
  ctx.lineTo(x + safeR, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - safeR);
  ctx.lineTo(x, y + safeR);
  ctx.quadraticCurveTo(x, y, x + safeR, y);
  ctx.closePath();
}

export function OledPreview({
  status,
  directLanConnected = false,
  serialConnected = false,
  autoBlink = true,
  replayTrigger = 0,
}: OledPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isMorphing, setIsMorphing] = useState(false);

  // Refs read by the 60fps requestAnimationFrame loop without tearing down the RAF loop
  const latestStatusRef = useRef(status);
  const latestLanRef = useRef(directLanConnected);
  const latestSerialRef = useRef(serialConnected);
  const latestBlinkEnabledRef = useRef(autoBlink);

  latestStatusRef.current = status;
  latestLanRef.current = directLanConnected;
  latestSerialRef.current = serialConnected;
  latestBlinkEnabledRef.current = autoBlink;

  const currentPoseRef = useRef<FacePose>({ ...EXPRESSION_POSES[status.expression] });
  const fromPoseRef = useRef<FacePose>({ ...EXPRESSION_POSES[status.expression] });
  const targetExprRef = useRef<ExpressionType>(status.expression);
  const morphStartMsRef = useRef<number>(0);
  const morphActiveRef = useRef<boolean>(false);

  // Smooth servo-linked gaze refs
  const gazeXRef = useRef(0);
  const gazeYRef = useRef(0);

  // Trigger smooth morph whenever expression changes
  useEffect(() => {
    if (status.expression === targetExprRef.current) return;
    fromPoseRef.current = { ...currentPoseRef.current };
    targetExprRef.current = status.expression;
    morphStartMsRef.current = performance.now();
    morphActiveRef.current = true;
    setIsMorphing(true);
  }, [status.expression]);

  // Replay transition animation on demand from Face Studio
  useEffect(() => {
    if (replayTrigger === 0) return;
    fromPoseRef.current = {
      ...EXPRESSION_POSES[status.expression],
      eyeHeight: 3,
      visorAlpha: 0.25,
      happyArchAlpha: 0,
      heartAlpha: 0,
      ringAlpha: 0,
      sleepyAlpha: 0,
      mouthCurve: 0,
      mouthOpenAlpha: 0,
      mouthZigzagAlpha: 0,
    };
    targetExprRef.current = status.expression;
    morphStartMsRef.current = performance.now();
    morphActiveRef.current = true;
    setIsMorphing(true);
  }, [replayTrigger, status.expression]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let nextBlinkAt = performance.now() + 2600;
    let blinkStartAt = -1;

    const renderFrame = (now: number) => {
      const s = latestStatusRef.current;
      const speed = Math.max(0.4, s.settings.animation_speed || 1.0);
      const morphDuration = prefersReducedMotion ? 1 : Math.max(220, 400 / speed);

      // Compute smooth pose interpolation
      let transitionProgress = 1;
      if (morphActiveRef.current) {
        const rawT = (now - morphStartMsRef.current) / morphDuration;
        if (rawT >= 1) {
          transitionProgress = 1;
          currentPoseRef.current = { ...EXPRESSION_POSES[targetExprRef.current] };
          morphActiveRef.current = false;
          setIsMorphing(false);
        } else {
          transitionProgress = easeInOutCubic(rawT);
          currentPoseRef.current = lerpPose(
            fromPoseRef.current,
            EXPRESSION_POSES[targetExprRef.current],
            transitionProgress,
          );
        }
      } else {
        currentPoseRef.current = { ...EXPRESSION_POSES[targetExprRef.current] };
      }

      const pose = currentPoseRef.current;

      // Smooth blink curve (0 -> 1 -> 0 over 170ms)
      let blinkAmount = 0;
      if (
        latestBlinkEnabledRef.current &&
        s.expression !== 'sleepy' &&
        !prefersReducedMotion &&
        s.oled.enabled
      ) {
        if (blinkStartAt < 0 && now >= nextBlinkAt) {
          blinkStartAt = now;
        }
        if (blinkStartAt >= 0) {
          const blinkDuration = Math.max(110, 175 / speed);
          const bt = (now - blinkStartAt) / blinkDuration;
          if (bt >= 1) {
            blinkStartAt = -1;
            nextBlinkAt = now + Math.max(1500, (2800 + Math.random() * 1400) / speed);
            blinkAmount = 0;
          } else {
            blinkAmount = Math.sin(bt * Math.PI);
          }
        }
      } else {
        blinkStartAt = -1;
      }

      // Smooth servo-linked pupil gaze
      const targetGazeX = Math.max(
        -3.6,
        Math.min(3.6, ((s.servos.head_angle - s.settings.head_center_angle) / 90) * 4.2),
      );
      const targetGazeY = Math.max(
        -1.5,
        Math.min(1.5, ((s.servos.bottom_angle - s.settings.bottom_center_angle) / 90) * 1.6),
      );
      gazeXRef.current = lerp(gazeXRef.current, targetGazeX, 0.16);
      gazeYRef.current = lerp(gazeYRef.current, targetGazeY, 0.16);

      const tSec = (now / 1000) * speed;

      // Subtle morph eyelid squish + breathing micro-motion
      const morphSquish = morphActiveRef.current
        ? Math.sin(transitionProgress * Math.PI) * 0.42
        : 0;
      const eyeOpenScaleY = Math.max(0.12, 1 - Math.max(blinkAmount * 0.9, morphSquish));
      const idleBob = prefersReducedMotion
        ? 0
        : Math.sin(tSec * (s.expression === 'happy' ? 4.8 : 2.1)) *
          (s.expression === 'happy' ? 1.4 : 0.55);

      const W = 128;
      const H = 64;
      const fg = '#67e8f9';
      const bg = '#030812';

      ctx.save();
      ctx.scale(2, 2);

      // Clear OLED display
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      if (!s.oled.enabled) {
        ctx.fillStyle = '#334155';
        ctx.font = '8px monospace';
        ctx.fillText('OLED OFF', 40, 34);
        ctx.restore();
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }

      // Top HUD status bar (y: 0..10)
      ctx.fillStyle = fg;
      ctx.strokeStyle = fg;
      ctx.lineWidth = 1.5;
      ctx.font = '7px monospace';
      const wifiText = s.esp32.online || latestLanRef.current ? 'WF:OK' : latestSerialRef.current ? 'USB:OK' : 'WF:--';
      const useDht =
        s.settings.dht11_enabled &&
        s.sensors.dht_valid &&
        s.sensors.temperature_c != null &&
        s.sensors.humidity_pct != null;
      const useWeather =
        !useDht &&
        s.settings.location_weather_enabled &&
        s.weather?.temperature_c != null &&
        s.weather?.humidity_pct != null;
      const oledTemp = useDht
        ? s.sensors.temperature_c
        : useWeather
        ? s.weather.temperature_c
        : s.sensors.temperature_c ?? s.weather?.temperature_c ?? null;
      const oledHum = useDht
        ? s.sensors.humidity_pct
        : useWeather
        ? s.weather.humidity_pct
        : s.sensors.humidity_pct ?? s.weather?.humidity_pct ?? null;

      const tempText =
        oledTemp != null && oledHum != null
          ? `T:${Math.round(oledTemp)}C H:${Math.round(oledHum)}%`
          : 'T:--C H:--%';

      ctx.fillText(wifiText, 2, 8);
      ctx.fillText(tempText, W - ctx.measureText(tempText).width - 2, 8);
      ctx.fillRect(0, 10, W, 1);

      // Face coordinates
      const lx = 44 + gazeXRef.current * 0.45;
      const rx = 84 + gazeXRef.current * 0.45;
      const ey = 28.5 + pose.eyeOffsetY + idleBob + gazeYRef.current * 0.35;

      // Subtle phosphor glow during transitions & dynamic states
      ctx.shadowColor = 'rgba(103, 232, 249, 0.38)';
      ctx.shadowBlur = morphActiveRef.current ? 4 : 2;

      const drawEyePair = (centerX: number, centerY: number, isLeft: boolean) => {
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.scale(1, eyeOpenScaleY);

        // 1. Visor block eye (neutral / sad / angry)
        if (pose.visorAlpha > 0.02) {
          ctx.save();
          ctx.globalAlpha = pose.visorAlpha;
          ctx.fillStyle = fg;
          drawRoundedRectPath(
            ctx,
            -pose.eyeWidth / 2,
            -pose.eyeHeight / 2,
            pose.eyeWidth,
            pose.eyeHeight,
            pose.eyeRadius,
          );
          ctx.fill();

          // Pupil cutout (neutral / sad)
          if (pose.pupilAlpha > 0.02) {
            ctx.globalAlpha = pose.visorAlpha * pose.pupilAlpha;
            ctx.fillStyle = bg;
            const px = gazeXRef.current * 0.75;
            const py = gazeYRef.current * 0.75 - 1;
            ctx.fillRect(px - 1.5, py - 1.5, 3.2, 3.2);
          }

          // Angry diagonal brow slice
          if (pose.angryCut > 0.02) {
            const pulse = prefersReducedMotion ? 0 : Math.sin(tSec * 6.5) * 0.8;
            ctx.globalAlpha = pose.visorAlpha * pose.angryCut;
            ctx.fillStyle = bg;
            ctx.beginPath();
            if (isLeft) {
              ctx.moveTo(-12, -9 + pulse);
              ctx.lineTo(12, -9 + pulse);
              ctx.lineTo(12, -9 + pose.angryCut * 10 + pulse);
            } else {
              ctx.moveTo(12, -9 + pulse);
              ctx.lineTo(-12, -9 + pulse);
              ctx.lineTo(-12, -9 + pose.angryCut * 10 + pulse);
            }
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = fg;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            if (isLeft) {
              ctx.moveTo(-10, -8 + pulse);
              ctx.lineTo(9, -1 + pulse);
            } else {
              ctx.moveTo(10, -8 + pulse);
              ctx.lineTo(-9, -1 + pulse);
            }
            ctx.stroke();
          }

          // Sad tilted brow above eye
          if (pose.sadBrow > 0.02) {
            ctx.globalAlpha = pose.visorAlpha * pose.sadBrow;
            ctx.strokeStyle = fg;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            if (isLeft) {
              ctx.moveTo(-10, -7);
              ctx.lineTo(7, -10.5);
            } else {
              ctx.moveTo(-7, -10.5);
              ctx.lineTo(10, -7);
            }
            ctx.stroke();
          }
          ctx.restore();
        }

        // 2. Happy crescent arch eye
        if (pose.happyArchAlpha > 0.02) {
          ctx.save();
          ctx.globalAlpha = pose.happyArchAlpha;
          ctx.strokeStyle = fg;
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, 4, 8.8, Math.PI * 1.08, Math.PI * 1.92);
          ctx.stroke();
          ctx.restore();
        }

        // 3. Beating heart eye (lovely)
        if (pose.heartAlpha > 0.02) {
          const beat = prefersReducedMotion
            ? 1
            : 1 + 0.09 * Math.sin(tSec * 5.2 + (isLeft ? 0 : 0.5));
          const hs = (0.55 + 0.45 * pose.heartAlpha) * beat;
          ctx.save();
          ctx.globalAlpha = pose.heartAlpha;
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.arc(-3.6 * hs, -2.2 * hs, 4.1 * hs, 0, Math.PI * 2);
          ctx.arc(3.6 * hs, -2.2 * hs, 4.1 * hs, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(-7.6 * hs, -0.4 * hs);
          ctx.lineTo(7.6 * hs, -0.4 * hs);
          ctx.lineTo(0, 8.2 * hs);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        // 4. Wide surprised ring eye
        if (pose.ringAlpha > 0.02) {
          const ringR = (5 + 4.2 * pose.ringAlpha) + (prefersReducedMotion ? 0 : Math.sin(tSec * 4.5) * 0.45);
          ctx.save();
          ctx.globalAlpha = pose.ringAlpha;
          ctx.strokeStyle = fg;
          ctx.fillStyle = fg;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, ringR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(gazeXRef.current * 0.6, gazeYRef.current * 0.6, 3.3 * pose.ringAlpha, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // 5. Sleepy calm closed lid
        if (pose.sleepyAlpha > 0.02) {
          ctx.save();
          ctx.globalAlpha = pose.sleepyAlpha;
          ctx.strokeStyle = fg;
          ctx.lineWidth = 2.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-9.5, 0);
          ctx.quadraticCurveTo(0, 3.2, 9.5, 0);
          ctx.stroke();
          ctx.restore();
        }

        ctx.restore();
      };

      drawEyePair(lx, ey, true);
      drawEyePair(rx, ey, false);

      // Continuous Sad falling teardrops
      if (pose.sadBrow > 0.25) {
        const drop1 = ((tSec * 14) % 9);
        const drop2 = (((tSec * 14) + 4.5) % 9);
        ctx.save();
        ctx.fillStyle = fg;
        ctx.globalAlpha = pose.sadBrow * (1 - drop1 / 10);
        ctx.beginPath();
        ctx.arc(lx - 4, ey + 8 + drop1, 1.7, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = pose.sadBrow * (1 - drop2 / 10);
        ctx.beginPath();
        ctx.arc(rx + 4, ey + 8 + drop2, 1.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Continuous Lovely rising mini spark pixels
      if (pose.heartAlpha > 0.35 && !prefersReducedMotion) {
        const sparkY = 22 - ((tSec * 10) % 10);
        ctx.save();
        ctx.globalAlpha = pose.heartAlpha * (1 - ((tSec * 10) % 10) / 10);
        ctx.fillStyle = fg;
        ctx.fillRect(63, sparkY, 2, 2);
        ctx.restore();
      }

      // Continuous Sleepy Zzz drift
      if (pose.sleepyAlpha > 0.25) {
        const zDrift = prefersReducedMotion ? 0 : ((tSec * 4.5) % 6);
        ctx.save();
        ctx.globalAlpha = pose.sleepyAlpha * (1 - zDrift / 7);
        ctx.fillStyle = fg;
        ctx.font = '7px monospace';
        ctx.fillText('Zz', 105, 22 - zDrift);
        ctx.restore();
      }

      // Subtle happy/lovely cheek pixels
      if (pose.cheekAlpha > 0.1) {
        ctx.save();
        ctx.globalAlpha = pose.cheekAlpha * 0.75;
        ctx.fillStyle = fg;
        ctx.fillRect(lx - 14, ey + 6, 3, 1.6);
        ctx.fillRect(rx + 11, ey + 6, 3, 1.6);
        ctx.restore();
      }

      // Mouth rendering (smoothly morphs curve, O-ring, and angry zigzag)
      const mouthX = 64 + gazeXRef.current * 0.25;
      const mouthY = 43.5 + idleBob * 0.6;
      const isTalking = voiceState.isSpeaking();
      const standardMouthAlpha = isTalking
        ? 0
        : Math.max(0, 1 - pose.mouthOpenAlpha - pose.mouthZigzagAlpha * 0.85);

      // Talking mouth: opens and closes while the laptop speaker is speaking
      if (isTalking) {
        const open = 1.2 + Math.abs(Math.sin(tSec * 11)) * 3.8 + Math.abs(Math.sin(tSec * 6.7)) * 1.6;
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(mouthX, mouthY + 1, 5.2, open, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (standardMouthAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = standardMouthAlpha;
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'round';
        const hw = pose.mouthWidth / 2;
        const bend = pose.mouthCurve * 5.2;
        ctx.beginPath();
        ctx.moveTo(mouthX - hw, mouthY - bend * 0.25);
        ctx.quadraticCurveTo(mouthX, mouthY + bend, mouthX + hw, mouthY - bend * 0.25);
        ctx.stroke();
        ctx.restore();
      }

      if (pose.mouthOpenAlpha > 0.02) {
        const pulse = prefersReducedMotion ? 0 : Math.sin(tSec * 5.0) * 0.6;
        ctx.save();
        ctx.globalAlpha = pose.mouthOpenAlpha;
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(
          mouthX,
          mouthY,
          3.4 * pose.mouthOpenAlpha + pulse * 0.3,
          4.2 * pose.mouthOpenAlpha + pulse * 0.4,
          0,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
        ctx.restore();
      }

      if (pose.mouthZigzagAlpha > 0.02) {
        const vib = prefersReducedMotion ? 0 : Math.sin(tSec * 12) * 0.7;
        ctx.save();
        ctx.globalAlpha = pose.mouthZigzagAlpha;
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(mouthX - 8, mouthY + vib);
        ctx.lineTo(mouthX - 4, mouthY - 2 * pose.mouthZigzagAlpha - vib);
        ctx.lineTo(mouthX, mouthY + vib);
        ctx.lineTo(mouthX + 4, mouthY - 2 * pose.mouthZigzagAlpha - vib);
        ctx.lineTo(mouthX + 8, mouthY + vib);
        ctx.stroke();
        ctx.restore();
      }

      // Subtle horizontal phosphor transition sweep across the face viewport
      if (morphActiveRef.current && !prefersReducedMotion) {
        const sweepY = 12 + transitionProgress * 38;
        ctx.save();
        ctx.globalAlpha = Math.sin(transitionProgress * Math.PI) * 0.42;
        ctx.fillStyle = '#a5f3fc';
        ctx.fillRect(0, sweepY, W, 1.2);
        ctx.restore();
      }

      ctx.shadowBlur = 0;

      // Bottom status bar (y: 52..64)
      ctx.fillStyle = fg;
      ctx.fillRect(0, 52, W, 1);
      ctx.font = '7px monospace';
      const rawBottom =
        s.greeting.active && s.greeting.message
          ? s.greeting.message
          : s.oled.summary_text || 'Treecko Ready!';
      const cleanBottom = rawBottom.trim() || 'Treecko Ready!';
      ctx.fillText(cleanBottom.slice(0, 21), 2, 61);

      ctx.restore();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const hardwareTarget = directLanConnected
    ? 'Direct LAN OLED'
    : status.esp32.online
    ? `ESP32 (${status.esp32.ip_address ?? 'Wi-Fi'})`
    : serialConnected
    ? 'USB Serial OLED'
    : 'Live Mirror (Waiting ESP32)';

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
        <span>SSD1306 128×64 Live OLED</span>
        <span className="font-mono tabular-nums font-medium text-[#102a5c] dark:text-cyan-300">
          0x3C · Sync #{status.oled.sync_seq}
        </span>
      </div>
      <div className="rounded-xl border border-[#102a5c]/25 dark:border-slate-700/80 bg-[#0b1f44] dark:bg-slate-950 p-2.5 shadow-inner">
        <canvas
          ref={canvasRef}
          width={256}
          height={128}
          aria-label={`Live OLED preview showing ${status.expression} expression`}
          className="h-auto w-full rounded-lg border border-cyan-500/20 bg-[#030812]"
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] text-[#475e84] dark:text-slate-400">
        <span className="truncate">
          {isMorphing ? `Transitioning → ${status.expression}` : hardwareTarget}
        </span>
        <span className="font-mono tabular-nums shrink-0">
          H:{status.servos.head_angle}° · B:{status.servos.bottom_angle}°
        </span>
      </div>
    </div>
  );
}
