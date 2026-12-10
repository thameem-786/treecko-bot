import { useState } from 'react';
import { Info, Send, Terminal, Trash2, Usb } from 'lucide-react';

export interface SerialLogLine {
  id: number;
  time: string;
  direction: 'rx' | 'tx' | 'sys';
  text: string;
}

interface SerialMonitorViewProps {
  baudRate: number;
  connected: boolean;
  portLabel: string;
  logs: SerialLogLine[];
  webSerialSupported: boolean;
  onChangeBaudRate: (baud: number) => Promise<void>;
  onConnect: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onSendCommand: (cmd: string) => Promise<void>;
  onClearLogs: () => void;
}

const BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];
const QUICK_COMMANDS = ['STATUS', 'HELP', 'GREET', 'SCAN', 'FACE:happy', 'FACE:lovely'];

export function SerialMonitorView({
  baudRate,
  connected,
  portLabel,
  logs,
  webSerialSupported,
  onChangeBaudRate,
  onConnect,
  onDisconnect,
  onSendCommand,
  onClearLogs,
}: SerialMonitorViewProps) {
  const [command, setCommand] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = command.trim();
    if (!clean) return;
    setCommand('');
    await onSendCommand(clean);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Serial Terminal */}
        <div className="glass-panel flex flex-col rounded-2xl p-5 sm:p-6 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#102a5c]/15 dark:border-cyan-400/15 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0b1f44] dark:text-sky-50">
                USB Serial Monitor
              </h2>
              <p className="text-xs text-[#475e84] dark:text-slate-400">
                Status:{' '}
                <span
                  className={
                    connected
                      ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                      : 'text-[#0b1f44] dark:text-slate-300'
                  }
                >
                  {connected ? `Connected (${portLabel} @ ${baudRate})` : 'Disconnected'}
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
                    {rate} baud
                  </option>
                ))}
              </select>

              {!connected ? (
                <button
                  type="button"
                  disabled={!webSerialSupported}
                  onClick={() => void onConnect()}
                  className="flex h-9 items-center gap-1.5 rounded-xl bg-[#102a5c] px-3.5 text-xs font-semibold text-white hover:bg-[#163a7d] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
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

          {/* Quick commands */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                disabled={!connected}
                onClick={() => void onSendCommand(cmd)}
                className="rounded-lg border border-[#102a5c]/20 bg-[#f8fafc] px-2.5 py-1 font-mono text-xs text-[#102a5c] hover:bg-[#102a5c] hover:text-white disabled:opacity-40 dark:border-cyan-400/20 dark:bg-slate-900/60 dark:text-cyan-200 dark:hover:bg-cyan-500/15 whitespace-nowrap shrink-0"
              >
                {cmd}
              </button>
            ))}
          </div>

          {/* Output box (dark-blue terminal surface) */}
          <div className="mt-3 h-80 overflow-y-auto rounded-xl border border-[#102a5c]/25 dark:border-slate-800 bg-[#0b1f44] dark:bg-[#030812] p-3.5 font-mono text-xs leading-relaxed">
            {logs.length === 0 ? (
              <p className="text-blue-200/80 dark:text-slate-500">
                No serial output yet. Connect your ESP32 via USB and click &quot;Select USB Port &amp; Connect&quot; (default 115200 baud).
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
              disabled={!connected}
              onChange={(e) => setCommand(e.target.value)}
              placeholder={
                connected
                  ? 'Send command to ESP32 (e.g. STATUS, FACE:happy, SCAN)...'
                  : 'Connect a USB serial port to send commands'
              }
              className="h-10 flex-1 rounded-xl border border-[#102a5c]/20 bg-white px-3.5 font-mono text-xs text-[#0b1f44] placeholder-[#64748b] focus:border-[#102a5c] focus:outline-none disabled:opacity-50 dark:border-cyan-400/20 dark:bg-slate-950/80 dark:text-sky-50 dark:placeholder-slate-500 dark:focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={!connected || !command.trim()}
              className="flex h-10 items-center gap-1.5 rounded-xl bg-[#102a5c] px-4 text-xs font-semibold text-white hover:bg-[#163a7d] disabled:opacity-45 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>

        {/* Browser Requirements & Alternative Terminal Guide */}
        <div className="glass-panel flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[#102a5c] dark:text-cyan-300" />
              <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
                Web Serial &amp; Fallback Methods
              </h3>
            </div>

            <div className="rounded-xl border border-[#102a5c]/15 bg-[#f8fafc] p-3.5 text-xs leading-relaxed text-[#475e84] dark:border-cyan-400/20 dark:bg-slate-950/60 dark:text-slate-300">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-[#102a5c] dark:text-cyan-300">
                <Info className="h-3.5 w-3.5" />
                <span>Browser Support Status</span>
              </div>
              <p>
                {webSerialSupported
                  ? 'Web Serial API is available in this browser. Note: it requires HTTPS (such as Render) or http://localhost, and is blocked inside restricted iframes.'
                  : 'Web Serial API is not supported in this browser or context (requires desktop Chrome/Edge over HTTPS or localhost, outside sandboxed iframes).'}
              </p>
            </div>

            <div className="space-y-2 text-xs text-[#0b1f44] dark:text-slate-300">
              <p className="font-semibold">Alternative 1: Ubuntu Terminal (USB Direct)</p>
              <pre className="overflow-x-auto rounded-xl border border-[#102a5c]/20 dark:border-slate-800 bg-[#0b1f44] dark:bg-slate-950 p-3 font-mono text-[11px] text-cyan-200">
{`# Check port (usually /dev/ttyUSB0)
ls /dev/ttyUSB* /dev/ttyACM*

# Grant permission if needed
sudo usermod -aG dialout $USER

# Open 115200 baud monitor
screen /dev/ttyUSB0 115200`}
              </pre>
            </div>

            <div className="space-y-2 text-xs text-[#0b1f44] dark:text-slate-300">
              <p className="font-semibold">Alternative 2: Arduino IDE 1.8.19</p>
              <p className="text-[#475e84] dark:text-slate-400">
                Open <span className="font-mono text-[#102a5c] dark:text-cyan-200">Tools → Serial Monitor</span>, set line ending to <span className="font-mono text-[#102a5c] dark:text-cyan-200">Newline</span>, and select <span className="font-mono text-[#102a5c] dark:text-cyan-200">115200 baud</span>. Or control the ESP32 wirelessly over Wi-Fi via the Dashboard &amp; Face Studio tabs!
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
