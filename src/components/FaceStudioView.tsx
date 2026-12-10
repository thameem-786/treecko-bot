import { useState } from 'react';
import { Check, Eye, Monitor, Send } from 'lucide-react';
import { EXPRESSIONS, type ExpressionType, type RobotStatus } from '../types/treecko';
import { TreeckoCharacter } from './TreeckoCharacter';
import { OledPreview } from './OledPreview';

interface FaceStudioViewProps {
  status: RobotStatus;
  onSelectFace: (expr: ExpressionType) => Promise<void>;
  onUpdateOled: (payload: { enabled?: boolean; summary_text?: string }) => Promise<void>;
}

export function FaceStudioView({ status, onSelectFace, onUpdateOled }: FaceStudioViewProps) {
  const [autoBlink, setAutoBlink] = useState(true);
  const [customSummary, setCustomSummary] = useState(status.oled.summary_text || '');
  const [savingSummary, setSavingSummary] = useState(false);

  const handleApplySummary = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSummary(true);
    try {
      await onUpdateOled({ summary_text: customSummary.trim() || 'Treecko Ready!' });
    } finally {
      setSavingSummary(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Studio Stage + OLED Mirror */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <div className="glass-panel flex flex-col justify-between rounded-2xl p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#0b1f44] dark:text-sky-50">
                Face Studio
              </h2>
              <p className="text-xs text-[#475e84] dark:text-slate-400">
                Every selection updates the dashboard and synchronizes immediately to the ESP32 SSD1306 OLED.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAutoBlink((b) => !b)}
              className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                autoBlink
                  ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-cyan-400/40 dark:bg-cyan-500/15 dark:text-cyan-200'
                  : 'border-[#102a5c]/20 bg-white text-[#475e84] dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Auto Blink: {autoBlink ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          <div className="my-4 flex justify-center">
            <TreeckoCharacter
              expression={status.expression}
              headAngle={status.servos.head_angle}
              bottomAngle={status.servos.bottom_angle}
              headCenter={status.settings.head_center_angle}
              bottomCenter={status.settings.bottom_center_angle}
              animationSpeed={status.settings.animation_speed}
              autoBlink={autoBlink}
              greetingActive={status.greeting.active}
              greetingMessage={status.greeting.message}
              size="lg"
            />
          </div>

          <div className="flex items-center justify-between border-t border-[#102a5c]/15 dark:border-cyan-400/15 pt-3 text-xs text-[#475e84] dark:text-slate-400">
            <span>
              Active Expression:{' '}
              <strong className="capitalize text-[#102a5c] dark:text-cyan-300">{status.expression}</strong>
            </span>
            <span className="font-mono tabular-nums">
              Sync Seq #{status.oled.sync_seq}
            </span>
          </div>
        </div>

        {/* OLED Synchronization Controls */}
        <div className="glass-panel flex flex-col justify-between rounded-2xl p-6 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
                OLED Synchronization
              </h3>
              <button
                type="button"
                onClick={() => void onUpdateOled({ enabled: !status.oled.enabled })}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  status.oled.enabled
                    ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-emerald-400/40 dark:bg-emerald-500/15 dark:text-emerald-200'
                    : 'border-[#102a5c]/20 bg-white text-[#475e84] dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-400'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                <span>{status.oled.enabled ? 'OLED ON' : 'OLED OFF'}</span>
              </button>
            </div>
            <p className="mt-1 text-xs text-[#475e84] dark:text-slate-400">
              Hardware target: ESP32 I2C (SDA GPIO 21, SCL GPIO 22, Address 0x3C).
            </p>
          </div>

          <div className="my-5">
            <OledPreview status={status} />
          </div>

          <form onSubmit={(e) => void handleApplySummary(e)} className="space-y-2.5">
            <label className="block text-xs font-medium text-[#0b1f44] dark:text-slate-300">
              OLED Bottom Status Message (max 21 chars shown)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={40}
                value={customSummary}
                onChange={(e) => setCustomSummary(e.target.value)}
                placeholder="Treecko Ready!"
                className="h-9 flex-1 rounded-xl border border-[#102a5c]/20 bg-white px-3 text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/70 dark:text-sky-50 dark:focus:border-cyan-400"
              />
              <button
                type="submit"
                disabled={savingSummary}
                className="flex h-9 items-center gap-1.5 rounded-xl bg-[#102a5c] px-3.5 text-xs font-semibold text-white hover:bg-[#163a7d] dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Push</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Seven Facial Expressions Selection Grid */}
      <div>
        <h3 className="font-display mb-3 text-base font-semibold text-[#0b1f44] dark:text-sky-50">
          Seven Synchronized Expressions
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {EXPRESSIONS.map((item) => {
            const active = status.expression === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => void onSelectFace(item.id)}
                className={`glass-panel flex flex-col items-center rounded-2xl p-4 text-center transition-all ${
                  active
                    ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-cyan-400 dark:bg-cyan-500/15 dark:text-sky-50'
                    : 'hover:border-[#102a5c]/45 dark:hover:border-cyan-400/40 hover:-translate-y-0.5'
                }`}
              >
                <div className="pointer-events-none my-1 scale-75 -my-6">
                  <TreeckoCharacter
                    expression={item.id}
                    animationSpeed={status.settings.animation_speed}
                    autoBlink={autoBlink}
                    size="md"
                  />
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  <span
                    className={`font-display text-sm font-semibold ${
                      active ? 'text-white dark:text-sky-50' : 'text-[#0b1f44] dark:text-sky-50'
                    }`}
                  >
                    {item.label}
                  </span>
                  {active && <Check className="h-3.5 w-3.5 text-blue-200 dark:text-cyan-300" />}
                </div>
                <p
                  className={`mt-1 text-xs leading-snug ${
                    active ? 'text-blue-100 dark:text-slate-300' : 'text-[#475e84] dark:text-slate-400'
                  }`}
                >
                  {item.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
