import { useEffect, useRef, useState } from 'react';
import type { RobotStatus } from '../types/treecko';

interface OledPreviewProps {
  status: RobotStatus;
}

export function OledPreview({ status }: OledPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [blink, setBlink] = useState(false);
  const [animPhase, setAnimPhase] = useState(0);

  const speed = status.settings.animation_speed || 1.0;

  useEffect(() => {
    const blinkId = window.setInterval(() => {
      if (status.expression === 'sleepy') return;
      setBlink(true);
      window.setTimeout(() => setBlink(false), 150);
    }, Math.max(1500, 3400 / speed));

    const phaseId = window.setInterval(() => {
      setAnimPhase((p) => (p + 1) % 6);
    }, Math.max(180, 420 / speed));

    return () => {
      window.clearInterval(blinkId);
      window.clearInterval(phaseId);
    };
  }, [status.expression, speed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 128;
    const H = 64;
    ctx.save();
    ctx.scale(2, 2);

    // Clear OLED black
    ctx.fillStyle = '#030812';
    ctx.fillRect(0, 0, W, H);

    if (!status.oled.enabled) {
      ctx.fillStyle = '#334155';
      ctx.font = '8px monospace';
      ctx.fillText('OLED OFF', 40, 34);
      ctx.restore();
      return;
    }

    const fg = '#67e8f9';
    ctx.fillStyle = fg;
    ctx.strokeStyle = fg;
    ctx.lineWidth = 1.5;

    // Top HUD bar
    ctx.font = '7px monospace';
    const wifiText = status.esp32.online ? 'WF:OK' : 'WF:--';
    const tempText =
      status.settings.dht11_enabled &&
      status.sensors.dht_valid &&
      status.sensors.temperature_c !== null &&
      status.sensors.humidity_pct !== null
        ? `${Math.round(status.sensors.temperature_c)}C ${Math.round(status.sensors.humidity_pct)}%`
        : '--C --%';

    ctx.fillText(`${wifiText} ${tempText}`, 2, 8);
    ctx.fillRect(0, 10, W, 1);

    // Face region
    const lx = 44;
    const rx = 84;
    const ey = 29;

    if (blink && status.expression !== 'sleepy') {
      ctx.fillRect(lx - 11, ey - 1, 22, 3);
      ctx.fillRect(rx - 11, ey - 1, 22, 3);
    } else {
      switch (status.expression) {
        case 'happy':
          ctx.beginPath();
          ctx.arc(lx, ey + 4, 9, Math.PI, 0);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(rx, ey + 4, 9, Math.PI, 0);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(64, 38, 6, 0, Math.PI);
          ctx.stroke();
          break;
        case 'sad': {
          ctx.fillRect(lx - 9, ey - 4, 18, 10);
          ctx.fillRect(rx - 9, ey - 4, 18, 10);
          const tearY = ey + 9 + (animPhase % 3) * 3;
          ctx.beginPath();
          ctx.arc(lx - 4, tearY, 2, 0, Math.PI * 2);
          ctx.arc(rx + 4, tearY, 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(64, 46, 5, Math.PI, 0);
          ctx.stroke();
          break;
        }
        case 'angry':
          ctx.beginPath();
          ctx.moveTo(lx - 10, ey - 7);
          ctx.lineTo(lx + 9, ey - 1);
          ctx.moveTo(rx + 10, ey - 7);
          ctx.lineTo(rx - 9, ey - 1);
          ctx.stroke();
          ctx.fillRect(lx - 8, ey, 16, 8);
          ctx.fillRect(rx - 8, ey, 16, 8);
          ctx.beginPath();
          ctx.moveTo(56, 45);
          ctx.lineTo(72, 45);
          ctx.stroke();
          break;
        case 'lovely': {
          const s = animPhase % 2 === 0 ? 1 : 1.12;
          const drawHeart = (cx: number, cy: number) => {
            ctx.beginPath();
            ctx.arc(cx - 3.5 * s, cy - 2 * s, 4 * s, 0, Math.PI * 2);
            ctx.arc(cx + 3.5 * s, cy - 2 * s, 4 * s, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(cx - 7.5 * s, cy);
            ctx.lineTo(cx + 7.5 * s, cy);
            ctx.lineTo(cx, cy + 8 * s);
            ctx.closePath();
            ctx.fill();
          };
          drawHeart(lx, ey);
          drawHeart(rx, ey);
          ctx.beginPath();
          ctx.moveTo(59, 43);
          ctx.lineTo(64, 46);
          ctx.lineTo(69, 43);
          ctx.stroke();
          break;
        }
        case 'surprised':
          ctx.beginPath();
          ctx.arc(lx, ey, 9, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(lx, ey, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(rx, ey, 9, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(rx, ey, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(64, 44, animPhase % 2 === 0 ? 4.5 : 3.5, 0, Math.PI * 2);
          ctx.stroke();
          break;
        case 'sleepy':
          ctx.fillRect(lx - 10, ey + 1, 20, 3);
          ctx.fillRect(rx - 10, ey + 1, 20, 3);
          ctx.fillRect(59, 44, 10, 1.5);
          ctx.font = '7px monospace';
          ctx.fillText('Zz', 106, 20 - (animPhase % 3) * 2);
          break;
        default:
          ctx.fillRect(lx - 9, ey - 8, 18, 16);
          ctx.fillRect(rx - 9, ey - 8, 18, 16);
          ctx.fillStyle = '#030812';
          ctx.fillRect(lx + 1, ey - 2, 3, 3);
          ctx.fillRect(rx + 1, ey - 2, 3, 3);
          ctx.fillStyle = fg;
          ctx.fillRect(59, 44, 10, 1.5);
          break;
      }
    }

    // Bottom status bar
    ctx.fillRect(0, 52, W, 1);
    ctx.font = '7px monospace';
    const bottomText =
      status.greeting.active && status.greeting.message
        ? status.greeting.message
        : status.oled.summary_text || 'Treecko Ready!';
    ctx.fillText(bottomText.slice(0, 21), 2, 61);

    ctx.restore();
  }, [status, blink, animPhase]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
        <span>SSD1306 128×64 I2C Mirror</span>
        <span className="font-mono tabular-nums font-medium text-[#102a5c] dark:text-cyan-300">
          0x3C · Sync #{status.oled.sync_seq}
        </span>
      </div>
      <div className="rounded-xl border border-[#102a5c]/25 dark:border-slate-700/80 bg-[#0b1f44] dark:bg-slate-950 p-2.5 shadow-inner">
        <canvas
          ref={canvasRef}
          width={256}
          height={128}
          className="h-auto w-full rounded-lg border border-cyan-500/20 bg-[#030812]"
        />
      </div>
    </div>
  );
}
