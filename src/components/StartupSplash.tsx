import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';

interface StartupSplashProps {
  onComplete: () => void;
}

const DURATION_MS = 5000;

export function StartupSplash({ onComplete }: StartupSplashProps) {
  const [progress, setProgress] = useState(0);
  const [blink, setBlink] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const start = performance.now();
    let rafId = 0;
    let finished = false;
    let blinkOffTimer = 0;

    const finish = () => {
      if (finished) return;
      finished = true;
      setProgress(100);
      onCompleteRef.current();
    };

    const tick = (now: number) => {
      if (finished) return;
      const elapsed = now - start;
      const pct = Math.min(100, (elapsed / DURATION_MS) * 100);
      setProgress(pct);
      if (elapsed < DURATION_MS) {
        rafId = requestAnimationFrame(tick);
      } else {
        finish();
      }
    };
    rafId = requestAnimationFrame(tick);

    const safetyTimeout = window.setTimeout(finish, DURATION_MS + 50);

    const blinkTimer = window.setInterval(() => {
      setBlink(true);
      blinkOffTimer = window.setTimeout(() => setBlink(false), 160);
    }, 1800);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(safetyTimeout);
      window.clearTimeout(blinkOffTimer);
      window.clearInterval(blinkTimer);
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.02 }}
      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white dark:bg-[#040a17] px-6"
    >
      <div
        className="pointer-events-none absolute inset-0 dark:opacity-100 opacity-40"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(16, 42, 92, 0.14), transparent 55%), radial-gradient(circle at 50% 60%, rgba(34, 211, 238, 0.12), transparent 60%)',
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="glass-panel-elevated relative flex w-full max-w-md flex-col items-center rounded-3xl px-8 py-10"
      >
        {/* Treecko Waking Up Character */}
        <motion.div
          animate={{ y: [0, -6, 0] }}
          transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
          className="relative mb-6 flex h-36 w-36 items-center justify-center"
        >
          <div className="absolute inset-2 rounded-full bg-[#102a5c]/10 dark:bg-cyan-400/15 blur-2xl" />
          <svg viewBox="0 0 180 180" className="relative h-full w-full drop-shadow-[0_12px_24px_rgba(16,42,92,0.18)] dark:drop-shadow-[0_12px_24px_rgba(34,211,238,0.22)]">
            {/* Leaf Crest */}
            <path
              d="M90 12 C78 24, 72 38, 82 48 L90 42 L98 48 C108 38, 102 24, 90 12 Z"
              fill="#34d399"
            />
            <path d="M72 26 C58 32, 54 46, 68 52 Z" fill="#10b981" opacity="0.85" />
            <path d="M108 26 C122 32, 126 46, 112 52 Z" fill="#10b981" opacity="0.85" />

            {/* Robot Head Shell */}
            <rect x="28" y="42" width="124" height="96" rx="34" fill="#0f2942" stroke="#38bdf8" strokeWidth="2.5" />
            {/* Visor Screen */}
            <rect x="40" y="56" width="100" height="66" rx="22" fill="#040d1c" stroke="#22d3ee" strokeWidth="1.5" strokeOpacity="0.55" />

            {/* Blinking Eyes */}
            <motion.rect
              x="58"
              y={blink ? 85 : 74}
              width="20"
              height={blink ? 4 : 24}
              rx={blink ? 2 : 9}
              fill="#22d3ee"
              transition={{ duration: 0.08 }}
            />
            <motion.rect
              x="102"
              y={blink ? 85 : 74}
              width="20"
              height={blink ? 4 : 24}
              rx={blink ? 2 : 9}
              fill="#22d3ee"
              transition={{ duration: 0.08 }}
            />
            {!blink && (
              <>
                <circle cx="71" cy="82" r="3" fill="#ecfeff" />
                <circle cx="115" cy="82" r="3" fill="#ecfeff" />
              </>
            )}

            {/* Gentle Smile */}
            <path
              d="M78 106 Q90 114 102 106"
              fill="none"
              stroke="#34d399"
              strokeWidth="3"
              strokeLinecap="round"
            />
            {/* Neck / Base */}
            <rect x="74" y="138" width="32" height="10" rx="5" fill="#1e3a5f" />
            <rect x="56" y="148" width="68" height="12" rx="6" fill="#0f2942" stroke="#38bdf8" strokeWidth="1.5" strokeOpacity="0.45" />
          </svg>
        </motion.div>

        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#0b1f44] dark:text-sky-50">
          Treecko Bot
        </h1>

        <motion.p
          animate={{ opacity: [0.6, 1, 0.6] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
          className="mt-2 text-sm font-medium text-[#102a5c] dark:text-cyan-300"
        >
          Treecko Bot is waking up...
        </motion.p>

        {/* Smooth 5-second progress bar */}
        <div className="mt-7 w-full">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#102a5c]/15 dark:bg-slate-800/90">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#102a5c] via-[#1d4ed8] to-[#0284c7] dark:from-emerald-400 dark:via-cyan-400 dark:to-sky-400 transition-[width] duration-75 ease-linear"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400 font-mono tabular-nums">
            <span>Initializing companion UI</span>
            <span>{Math.round(progress)}%</span>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
