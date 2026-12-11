import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { ExpressionType } from '../types/treecko';

interface TreeckoCharacterProps {
  expression: ExpressionType;
  headAngle?: number;
  bottomAngle?: number;
  headCenter?: number;
  bottomCenter?: number;
  animationSpeed?: number;
  autoBlink?: boolean;
  greetingActive?: boolean;
  greetingMessage?: string;
  size?: 'md' | 'lg';
}

export function TreeckoCharacter({
  expression,
  headAngle = 90,
  bottomAngle = 90,
  headCenter = 90,
  bottomCenter = 90,
  animationSpeed = 1.0,
  autoBlink = true,
  greetingActive = false,
  greetingMessage = '',
  size = 'lg',
}: TreeckoCharacterProps) {
  const [isBlinking, setIsBlinking] = useState(false);

  useEffect(() => {
    if (!autoBlink || expression === 'sleepy') {
      setIsBlinking(false);
      return;
    }

    let timeoutId = 0;
    let blinkTimeoutId = 0;

    const scheduleBlink = () => {
      const baseDelay = Math.max(1200, (2800 + Math.random() * 1800) / animationSpeed);
      timeoutId = window.setTimeout(() => {
        setIsBlinking(true);
        blinkTimeoutId = window.setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, Math.max(90, 160 / animationSpeed));
      }, baseDelay);
    };

    scheduleBlink();
    return () => {
      window.clearTimeout(timeoutId);
      window.clearTimeout(blinkTimeoutId);
    };
  }, [autoBlink, expression, animationSpeed]);

  const headYaw = Math.max(-38, Math.min(38, (headAngle - headCenter) * 0.65));
  const baseTurn = Math.max(-32, Math.min(32, (bottomAngle - bottomCenter) * 0.55));
  const dur = (base: number) => Math.max(0.18, base / animationSpeed);

  const glowColor =
    expression === 'angry'
      ? 'rgba(244, 63, 94, 0.22)'
      : expression === 'lovely'
      ? 'rgba(236, 72, 153, 0.24)'
      : expression === 'sad'
      ? 'rgba(56, 189, 248, 0.16)'
      : expression === 'sleepy'
      ? 'rgba(99, 102, 241, 0.16)'
      : 'rgba(34, 211, 238, 0.24)';

  const containerSize = size === 'lg' ? 'h-64 w-64 sm:h-72 sm:w-72' : 'h-48 w-48';

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      {/* Greeting Speech Bubble */}
      <AnimatePresence>
        {greetingActive && greetingMessage && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.94 }}
            transition={{ duration: 0.2 }}
            className="glass-panel-elevated absolute -top-4 z-20 rounded-2xl px-4 py-2 text-xs font-semibold text-[#102a5c] dark:text-cyan-200"
          >
            {greetingMessage}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Ambient Visor Aura */}
      <div
        className="pointer-events-none absolute inset-4 rounded-full blur-3xl transition-colors duration-500"
        style={{ background: glowColor }}
      />

      <motion.div
        animate={{
          y: expression === 'happy' ? [0, -8, 0] : expression === 'sleepy' ? [0, 3, 0] : [0, -4, 0],
          rotate: baseTurn * 0.35,
          x: baseTurn * 0.45,
        }}
        transition={{
          y: { duration: dur(expression === 'happy' ? 1.4 : 3.2), repeat: Infinity, ease: 'easeInOut' },
          rotate: { type: 'spring', stiffness: 200, damping: 18 },
          x: { type: 'spring', stiffness: 200, damping: 18 },
        }}
        className={`relative ${containerSize}`}
      >
        <svg viewBox="0 0 240 240" className="h-full w-full overflow-visible">
          <defs>
            <linearGradient id="tbBodyGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#123456" />
              <stop offset="100%" stopColor="#091a30" />
            </linearGradient>
            <linearGradient id="tbVisorGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#040d1c" />
              <stop offset="100%" stopColor="#07182c" />
            </linearGradient>
            <linearGradient id="tbCrestGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#34d399" />
              <stop offset="100%" stopColor="#059669" />
            </linearGradient>
          </defs>

          {/* Base Pedestal (Bottom Servo) */}
          <ellipse cx="120" cy="212" rx="54" ry="12" fill="#071528" stroke="#38bdf8" strokeOpacity="0.35" strokeWidth="1.5" />
          <motion.g
            animate={{ x: baseTurn * 0.35 }}
            transition={{ type: 'spring', stiffness: 220, damping: 18 }}
          >
            <rect x="86" y="192" width="68" height="18" rx="9" fill="#0f2942" stroke="#38bdf8" strokeOpacity="0.45" strokeWidth="1.5" />
            <circle cx={120 + baseTurn * 0.55} cy="201" r="3" fill="#22d3ee" />
          </motion.g>

          {/* Torso */}
          <rect x="78" y="156" width="84" height="40" rx="18" fill="url(#tbBodyGrad)" stroke="#38bdf8" strokeOpacity="0.4" strokeWidth="2" />
          <circle cx="120" cy="176" r="7" fill="#041020" stroke="#22d3ee" strokeWidth="1.5" />
          <circle cx="120" cy="176" r="3" fill={expression === 'angry' ? '#fb7185' : '#22d3ee'} />

          {/* Articulated Head Group (Head Servo Pan) */}
          <motion.g
            animate={{ x: headYaw * 0.65, rotate: headYaw * 0.36 }}
            transition={{ type: 'spring', stiffness: 220, damping: 18 }}
            style={{ originX: '120px', originY: '140px' }}
          >
            {/* Treecko Leaf Crest */}
            <path d="M120 12 C104 28, 98 46, 110 58 L120 50 L130 58 C142 46, 136 28, 120 12 Z" fill="url(#tbCrestGrad)" />
            <path d="M96 30 C78 36, 72 54, 90 62 Z" fill="#10b981" opacity="0.88" />
            <path d="M144 30 C162 36, 168 54, 150 62 Z" fill="#10b981" opacity="0.88" />

            {/* Side Ear Pods */}
            <rect x="34" y="88" width="14" height="36" rx="7" fill="#0d253f" stroke="#22d3ee" strokeOpacity="0.55" strokeWidth="1.5" />
            <rect x="192" y="88" width="14" height="36" rx="7" fill="#0d253f" stroke="#22d3ee" strokeOpacity="0.55" strokeWidth="1.5" />

            {/* Main Head Shell */}
            <rect x="44" y="48" width="152" height="114" rx="40" fill="url(#tbBodyGrad)" stroke="#38bdf8" strokeWidth="2.4" />

            {/* Dark Glass Visor */}
            <rect
              x="58"
              y="64"
              width="124"
              height="82"
              rx="26"
              fill="url(#tbVisorGrad)"
              stroke={expression === 'angry' ? '#fb7185' : expression === 'lovely' ? '#f472b6' : '#22d3ee'}
              strokeOpacity="0.65"
              strokeWidth="1.8"
            />

            {/* EYES & EXPRESSIONS */}
            {isBlinking ? (
              <g>
                <rect x="76" y="99" width="28" height="5" rx="2.5" fill="#22d3ee" />
                <rect x="136" y="99" width="28" height="5" rx="2.5" fill="#22d3ee" />
              </g>
            ) : (
              <>
                {expression === 'neutral' && (
                  <g>
                    <rect x="78" y="84" width="24" height="30" rx="11" fill="#22d3ee" />
                    <rect x="138" y="84" width="24" height="30" rx="11" fill="#22d3ee" />
                    <circle cx="93" cy="94" r="4" fill="#ecfeff" />
                    <circle cx="153" cy="94" r="4" fill="#ecfeff" />
                    <path d="M108 128 Q120 132 132 128" fill="none" stroke="#34d399" strokeWidth="3.2" strokeLinecap="round" />
                  </g>
                )}

                {expression === 'happy' && (
                  <g>
                    <path d="M76 104 Q90 82 104 104" fill="none" stroke="#34d399" strokeWidth="6" strokeLinecap="round" />
                    <path d="M136 104 Q150 82 164 104" fill="none" stroke="#34d399" strokeWidth="6" strokeLinecap="round" />
                    <ellipse cx="75" cy="116" rx="7" ry="4" fill="#f472b6" opacity="0.45" />
                    <ellipse cx="165" cy="116" rx="7" ry="4" fill="#f472b6" opacity="0.45" />
                    <path d="M103 123 Q120 139 137 123" fill="none" stroke="#22d3ee" strokeWidth="4" strokeLinecap="round" />
                  </g>
                )}

                {expression === 'sad' && (
                  <g>
                    {/* Sad brows */}
                    <path d="M74 86 L102 79" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
                    <path d="M166 86 L138 79" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
                    {/* Droopy eyes */}
                    <ellipse cx="90" cy="100" rx="12" ry="11" fill="#38bdf8" />
                    <ellipse cx="150" cy="100" rx="12" ry="11" fill="#38bdf8" />
                    <circle cx="92" cy="97" r="3" fill="#e0f2fe" />
                    <circle cx="152" cy="97" r="3" fill="#e0f2fe" />
                    {/* Animated falling tears */}
                    <motion.path
                      d="M84 114 C80 120, 80 126, 84 126 C88 126, 88 120, 84 114 Z"
                      fill="#7dd3fc"
                      animate={{ y: [0, 14, 0], opacity: [0.95, 0.25, 0.95] }}
                      transition={{ duration: dur(1.3), repeat: Infinity, ease: 'easeIn' }}
                    />
                    <motion.path
                      d="M156 114 C152 120, 152 126, 156 126 C160 126, 160 120, 156 114 Z"
                      fill="#7dd3fc"
                      animate={{ y: [2, 16, 2], opacity: [0.95, 0.25, 0.95] }}
                      transition={{ duration: dur(1.3), repeat: Infinity, ease: 'easeIn', delay: 0.45 }}
                    />
                    {/* Sad frown */}
                    <path d="M106 134 Q120 124 134 134" fill="none" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
                  </g>
                )}

                {expression === 'angry' && (
                  <g>
                    {/* Animated furrowed brows */}
                    <motion.path
                      d="M73 82 L105 93"
                      stroke="#fb7185"
                      strokeWidth="5"
                      strokeLinecap="round"
                      animate={{ y: [0, 2, 0] }}
                      transition={{ duration: dur(0.7), repeat: Infinity }}
                    />
                    <motion.path
                      d="M167 82 L135 93"
                      stroke="#fb7185"
                      strokeWidth="5"
                      strokeLinecap="round"
                      animate={{ y: [0, 2, 0] }}
                      transition={{ duration: dur(0.7), repeat: Infinity }}
                    />
                    <path d="M77 96 L103 102 L99 113 L79 111 Z" fill="#f43f5e" />
                    <path d="M163 96 L137 102 L141 113 L161 111 Z" fill="#f43f5e" />
                    {/* Tense zigzag mouth */}
                    <path d="M104 130 L112 125 L120 130 L128 125 L136 130" fill="none" stroke="#fb7185" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                )}

                {expression === 'lovely' && (
                  <g>
                    <motion.path
                      d="M90 113 C74 102, 72 86, 83 84 C88 83, 90 88, 90 90 C90 88, 92 83, 97 84 C108 86, 106 102, 90 113 Z"
                      fill="#f472b6"
                      animate={{ scale: [1, 1.12, 1] }}
                      transition={{ duration: dur(0.95), repeat: Infinity }}
                      style={{ originX: '90px', originY: '98px' }}
                    />
                    <motion.path
                      d="M150 113 C134 102, 132 86, 143 84 C148 83, 150 88, 150 90 C150 88, 152 83, 157 84 C168 86, 166 102, 150 113 Z"
                      fill="#f472b6"
                      animate={{ scale: [1, 1.12, 1] }}
                      transition={{ duration: dur(0.95), repeat: Infinity, delay: 0.15 }}
                      style={{ originX: '150px', originY: '98px' }}
                    />
                    {/* Floating mini heart spark */}
                    <motion.circle
                      cx="120"
                      cy="74"
                      r="3"
                      fill="#f9a8d4"
                      animate={{ y: [0, -14], opacity: [0.9, 0] }}
                      transition={{ duration: dur(1.6), repeat: Infinity }}
                    />
                    <path d="M107 126 Q120 136 133 126" fill="none" stroke="#f472b6" strokeWidth="3.5" strokeLinecap="round" />
                  </g>
                )}

                {expression === 'surprised' && (
                  <g>
                    <motion.circle
                      cx="90"
                      cy="98"
                      r="14"
                      fill="none"
                      stroke="#22d3ee"
                      strokeWidth="4"
                      animate={{ r: [13, 15, 13] }}
                      transition={{ duration: dur(0.8), repeat: Infinity }}
                    />
                    <circle cx="90" cy="98" r="6" fill="#22d3ee" />
                    <motion.circle
                      cx="150"
                      cy="98"
                      r="14"
                      fill="none"
                      stroke="#22d3ee"
                      strokeWidth="4"
                      animate={{ r: [13, 15, 13] }}
                      transition={{ duration: dur(0.8), repeat: Infinity }}
                    />
                    <circle cx="150" cy="98" r="6" fill="#22d3ee" />
                    <motion.ellipse
                      cx="120"
                      cy="129"
                      rx="7"
                      ry="9"
                      fill="none"
                      stroke="#34d399"
                      strokeWidth="3.5"
                      animate={{ ry: [8, 10, 8] }}
                      transition={{ duration: dur(0.9), repeat: Infinity }}
                    />
                  </g>
                )}

                {expression === 'sleepy' && (
                  <g>
                    <path d="M74 96 Q90 105 106 96" fill="none" stroke="#818cf8" strokeWidth="4.5" strokeLinecap="round" />
                    <rect x="76" y="101" width="28" height="4" rx="2" fill="#818cf8" opacity="0.5" />
                    <path d="M134 96 Q150 105 166 96" fill="none" stroke="#818cf8" strokeWidth="4.5" strokeLinecap="round" />
                    <rect x="136" y="101" width="28" height="4" rx="2" fill="#818cf8" opacity="0.5" />
                    <line x1="112" y1="129" x2="128" y2="129" stroke="#818cf8" strokeWidth="3.5" strokeLinecap="round" />
                    <motion.text
                      x="166"
                      y="76"
                      fill="#a5b4fc"
                      fontSize="14"
                      fontWeight="700"
                      fontFamily="Outfit, sans-serif"
                      animate={{ y: [0, -10], opacity: [0.2, 1, 0.2] }}
                      transition={{ duration: dur(2.1), repeat: Infinity }}
                    >
                      Zzz
                    </motion.text>
                  </g>
                )}
              </>
            )}
          </motion.g>
        </svg>
      </motion.div>
    </div>
  );
}
