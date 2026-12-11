import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Info,
  Monitor,
  Send,
  Smile,
  Terminal,
  Trash2,
  Usb,
} from 'lucide-react';
import type { RobotStatus } from '../types/treecko';
import { OledPreview } from './OledPreview';

export interface SerialLogLine {
  id: number;
  time: string;
  direction: 'rx' | 'tx' | 'sys';
  text: string;
}

interface SerialMonitorViewProps {
  status: RobotStatus;
  baudRate: number;
  connected: boolean;
  portLabel: string;
  logs: SerialLogLine[];
  webSerialSupported: boolean;
  isInIframe: boolean;
  directLanConnected: boolean;
  onChangeBaudRate: (baud: number) => Promise<void>;
  onConnect: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onSendCommand: (cmd: string) => Promise<void>;
  onClearLogs: () => void;
}

const BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];

const FACE_COMMANDS = [
  'FACE:neutral',
  'FACE:happy',
  'FACE:sad',
  'FACE:angry',
  'FACE:lovely',
  'FACE:surprised',
  'FACE:sleepy',
  'FACE:NEXT',
];

const OLED_HARDWARE_COMMANDS = [
  'STATUS',
  'PING',
  'I2C_SCAN',
  'TEST:OLED',
  'BLINK',
  'OLED:ON',
  'OLED:OFF',
  'OLED:TEXT:Treecko Hi!',
  'GREET',
  'SCAN',
  'HEAD:45',
  'HEAD:90',
  'HEAD:135',
  'BOTTOM:60',
  'BOTTOM:90',
  'BOTTOM:120',
  'CENTER',
  'HELP',
];

const USB_ONLY_PREFIXES = ['STATUS', 'PING', 'I2C_SCAN', 'TEST:OLED', 'OLED:TEST', 'BLINK', 'HELP', 'WIFI'];

export function SerialMonitorView({
  status,
  baudRate,
  connected,
  portLabel,
  logs,
  webSerialSupported,
  isInIframe,
  directLanConnected,
  onChangeBaudRate,
  onConnect,
  onDisconnect,
  onSendCommand,
  onClearLogs,
}: SerialMonitorViewProps) {
  const [command, setCommand] = useState('');
  const [customOledMsg, setCustomOledMsg] = useState('Hello Treecko!');
  const terminalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = terminalRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = command.trim();
    if (!clean) return;
    setCommand('');
    await onSendCommand(clean);
  };

  const isUsbOnlyCmd = (cmd: string) => {
    const up = cmd.toUpperCase();
    return USB_ONLY_PREFIXES.some((prefix) => up.startsWith(prefix));
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Serial Terminal + Face/OLED Command Deck */}
        <div className="glass-panel flex flex-col rounded-2xl p-5 sm:p-6 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#102a5c]/15 dark:border-cyan-400/15 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0b1f44] dark:text-sky-50">
                USB Serial Monitor &amp; Live OLED Sync
              </h2>
              <p className="text-xs text-[#475e84] dark:text-slate-400">
                USB Port:{' '}
                <span
                  className={
                    connected
                      ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                      : 'text-[#0b1f44] dark:text-slate-300 font-medium'
                  }
                >
                  {connected ? `Connected (${portLabel} @ ${baudRate})` : 'Disconnected (Face/OLED cmds still sync Dashboard & Wi-Fi)'}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={baudRate}
                disabled={connected}
                onChange={(e) => void onChangeBaudRate(Number(e.target.value))}
                aria-label="Select baud rate"
                className="h-9 rounded-xl border border-[#102a5c]/25 bg-white px-3 font-mono text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none disabled:opacity-50 dark:border-cyan-400/25 dark:bg-slate-950/80 dark:text-sky-100 dark:focus:border-cyan-400"
              >
                {BAUD_RATES.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate} baud {rate === 115200 ? '(ESP32)' : rate === 9600 ? '(Uno)' : ''}
                  </option>
                ))}
              </select>

              {!connected ? (
                <button
                  type="button"
                  onClick={() => void onConnect()}
                  className="flex h-9 items-center gap-1.5 rounded-xl bg-[#102a5c] px-3.5 text-xs font-semibold text-white hover:bg-[#163a7d] dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
                >
                  <Usb className="h-3.5 w-3.5" />
                  <span>Select USB Port &amp; Connect</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void onDisconnect()}
                  className="flex h-9 items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-400/40 dark:bg-rose-500/15 dark:text-rose-200 dark:hover:bg-rose-500/25 whitespace-nowrap shrink-0"
                >
                  <span>Disconnect</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClearLogs}
                title="Clear terminal output"
                className="flex h-9 items-center gap-1.5 rounded-xl border border-[#102a5c]/20 bg-white px-3 text-xs text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:border-cyan-400/40 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          {/* Face Change Serial Commands */}
          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#475e84] dark:text-cyan-300">
              <span className="flex items-center gap-1.5">
                <Smile className="h-3.5 w-3.5" />
                Face Change Serial Commands (Syncs Dashboard + OLED + USB)
              </span>
              <span className="font-mono normal-case text-[#0b1f44] dark:text-slate-300">
                Current: {status.expression}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {FACE_COMMANDS.map((cmd) => {
                const faceKey = cmd.replace('FACE:', '').toLowerCase();
                const isActive = status.expression === faceKey;
                return (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => void onSendCommand(cmd)}
                    className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-cyan-400 dark:bg-cyan-500/25 dark:text-cyan-100'
                        : 'border-[#102a5c]/20 bg-[#f8fafc] text-[#102a5c] hover:bg-[#102a5c] hover:text-white dark:border-cyan-400/20 dark:bg-slate-900/60 dark:text-cyan-200 dark:hover:bg-cyan-500/20'
                    }`}
                  >
                    {cmd}
                  </button>
                );
              })}
            </div>
          </div>

          {/* OLED & Hardware Serial Commands */}
          <div className="mt-3.5">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#475e84] dark:text-slate-400">
              <Monitor className="h-3.5 w-3.5" />
              <span>OLED Diagnostics, Servos &amp; Hardware Commands</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {OLED_HARDWARE_COMMANDS.map((cmd) => {
                const disabled = !connected && isUsbOnlyCmd(cmd);
                return (
                  <button
                    key={cmd}
                    type="button"
                    disabled={disabled}
                    title={disabled ? 'Connect ESP32/Uno over USB first' : `Send ${cmd}`}
                    onClick={() => void onSendCommand(cmd)}
                    className="rounded-lg border border-[#102a5c]/20 bg-[#f8fafc] px-2.5 py-1 font-mono text-[11px] text-[#102a5c] hover:bg-[#102a5c] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed dark:border-cyan-400/20 dark:bg-slate-900/60 dark:text-cyan-200 dark:hover:bg-cyan-500/15 whitespace-nowrap shrink-0"
                  >
                    {cmd}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom OLED Banner Text over Serial */}
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              type="text"
              maxLength={21}
              value={customOledMsg}
              onChange={(e) => setCustomOledMsg(e.target.value)}
              placeholder="Custom OLED line (max 21 chars)..."
              className="h-9 flex-1 min-w-[180px] rounded-xl border border-[#102a5c]/20 bg-white px-3 font-mono text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/80 dark:text-sky-50"
            />
            <button
              type="button"
              onClick={() => {
                const clean = customOledMsg.trim();
                if (clean) void onSendCommand(`OLED:TEXT:${clean}`);
              }}
              className="h-9 rounded-xl border border-[#102a5c]/25 bg-[#f8fafc] px-3.5 font-mono text-xs font-semibold text-[#102a5c] hover:bg-[#102a5c] hover:text-white dark:border-cyan-400/30 dark:bg-slate-900/75 dark:text-cyan-200 dark:hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
            >
              Send OLED:TEXT
            </button>
          </div>

          {/* Terminal output console */}
          <div
            ref={terminalRef}
            className="mt-3.5 h-72 overflow-y-auto rounded-xl border border-[#102a5c]/25 dark:border-slate-800 bg-[#0b1f44] dark:bg-[#030812] p-3.5 font-mono text-xs leading-relaxed"
          >
            {logs.length === 0 ? (
              <p className="text-blue-200/80 dark:text-slate-400">
                Ready. Click &quot;Select USB Port &amp; Connect&quot; (115200 baud for ESP32, 9600 for Uno) to stream hardware logs &amp; test OLED via I2C_SCAN / TEST:OLED — or click any FACE:... command above to sync Dashboard &amp; OLED right now.
              </p>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="flex gap-2.5 py-0.5">
                  <span className="shrink-0 text-blue-300/70 dark:text-slate-600 tabular-nums">
                    {entry.time}
                  </span>
                  <span
                    className={
                      entry.direction === 'tx'
                        ? 'text-emerald-300'
                        : entry.direction === 'sys'
                        ? 'text-amber-300'
                        : 'text-cyan-200'
                    }
                  >
                    {entry.direction === 'tx' ? '> ' : entry.direction === 'sys' ? '* ' : ''}
                    {entry.text}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Command input */}
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-3 flex gap-2">
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder={
                connected
                  ? 'Type command (FACE:lovely, OLED:TEXT:Hi, TEST:OLED, I2C_SCAN, HEAD:110)...'
                  : 'Type FACE:happy, FACE:lovely, GREET, SCAN, HEAD:120, or connect USB for STATUS / I2C_SCAN...'
              }
              className="h-10 flex-1 rounded-xl border border-[#102a5c]/20 bg-white px-3.5 font-mono text-xs text-[#0b1f44] placeholder-[#64748b] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/80 dark:text-sky-50 dark:placeholder-slate-500 dark:focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={!command.trim()}
              className="flex h-10 items-center gap-1.5 rounded-xl bg-[#102a5c] px-4 text-xs font-semibold text-white hover:bg-[#163a7d] disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>

        {/* Right: Live OLED Mirror + How to Connect ESP32 & OLED Step-by-Step */}
        <div className="space-y-5 lg:col-span-4">
          {/* Live OLED Preview */}
          <div className="glass-panel rounded-2xl p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#0b1f44] dark:text-sky-50">
                Live OLED Mirror (128×64)
              </h3>
              <span className="font-mono text-[11px] text-[#475e84] dark:text-cyan-300">
                {status.oled.enabled ? status.expression.toUpperCase() : 'OLED OFF'}
              </span>
            </div>
            <OledPreview
              status={status}
              serialConnected={connected}
              directLanConnected={directLanConnected}
              autoBlink
            />
            <p className="mt-2.5 text-[11px] leading-relaxed text-[#475e84] dark:text-slate-400">
              Every <span className="font-mono text-[#102a5c] dark:text-cyan-200">FACE:</span>,{' '}
              <span className="font-mono text-[#102a5c] dark:text-cyan-200">OLED:TEXT:</span>, or{' '}
              <span className="font-mono text-[#102a5c] dark:text-cyan-200">GREET</span> command updates this OLED mirror and your physical SSD1306 display simultaneously.
            </p>
          </div>

          {/* Step-by-step ESP32 + OLED Serial Connection Guide */}
          <div className="glass-panel rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[#102a5c] dark:text-cyan-300" />
              <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
                How to Connect ESP32 &amp; OLED
              </h3>
            </div>

            {(!webSerialSupported || isInIframe) && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 dark:border-amber-400/35 dark:bg-amber-950/40 dark:text-amber-200">
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <Info className="h-3.5 w-3.5 shrink-0" />
                  <span>{isInIframe ? 'Iframe Notice (Web Serial)' : 'Browser Notice'}</span>
                </div>
                <p>
                  {isInIframe
                    ? 'Web Serial is often blocked inside embedded preview iframes. Open this dashboard directly in Chrome or Edge (e.g. your Render HTTPS URL or http://localhost:5000) to select your USB port.'
                    : 'Use desktop Google Chrome or Microsoft Edge over HTTPS or http://localhost for USB Web Serial.'}
                </p>
                {typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 font-semibold underline"
                  >
                    <span>Open Dashboard in Standalone Tab</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}

            <ol className="space-y-2 text-xs leading-relaxed text-[#0b1f44] dark:text-slate-300 list-decimal pl-4">
              <li>
                <strong>Wire 0.96&quot; SSD1306 OLED:</strong>{' '}
                <span className="font-mono text-[#102a5c] dark:text-cyan-200">VCC→3.3V</span>,{' '}
                <span className="font-mono text-[#102a5c] dark:text-cyan-200">GND→GND</span>,{' '}
                <span className="font-mono text-[#102a5c] dark:text-cyan-200">SDA→GPIO21</span>,{' '}
                <span className="font-mono text-[#102a5c] dark:text-cyan-200">SCL→GPIO22</span> (Uno: <span className="font-mono text-[#102a5c] dark:text-cyan-200">A4 / A5</span>).
              </li>
              <li>
                <strong>Upload firmware in Arduino IDE:</strong> Flash{' '}
                <span className="font-mono text-[#102a5c] dark:text-cyan-200">esp32/TreeckoBot.ino</span> (115200 baud) or{' '}
                <span className="font-mono text-[#102a5c] dark:text-cyan-200">arduino_uno/TreeckoUnoBridge.ino</span> (9600 baud).
              </li>
              <li>
                <strong>Close Arduino IDE Serial Monitor:</strong> Only one app can hold{' '}
                <span className="font-mono text-[#102a5c] dark:text-cyan-200">/dev/ttyUSB0</span> at a time. Close Arduino IDE&apos;s monitor before clicking Connect here.
              </li>
              <li>
                <strong>Connect &amp; verify OLED:</strong> Click{' '}
                <span className="font-semibold">Select USB Port &amp; Connect</span>, then run{' '}
                <span className="font-mono text-[#102a5c] dark:text-cyan-200">I2C_SCAN</span> and{' '}
                <span className="font-mono text-[#102a5c] dark:text-cyan-200">TEST:OLED</span>.
              </li>
            </ol>

            <div className="rounded-xl border border-[#102a5c]/15 bg-[#f8fafc] p-3 text-[11px] text-[#475e84] dark:border-cyan-400/20 dark:bg-slate-950/60 dark:text-slate-300">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-[#102a5c] dark:text-cyan-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Ubuntu USB Permission Fix (if port fails to open)</span>
              </div>
              <pre className="mt-1 overflow-x-auto rounded-lg bg-[#0b1f44] dark:bg-slate-950 p-2 font-mono text-[10px] text-cyan-200">
{`sudo usermod -aG dialout $USER
ls /dev/ttyUSB* /dev/ttyACM*`}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
