import { useEffect, useState } from 'react';
import { Check, Link2, Usb, Wifi, X } from 'lucide-react';
import type { RobotSettings } from '../types/treecko';

interface WifiConnectModalProps {
  open: boolean;
  settings: RobotSettings;
  esp32Online: boolean;
  esp32Ip: string | null;
  serialConnected: boolean;
  directLanIp: string;
  directLanConnected: boolean;
  onClose: () => void;
  onSaveWifiConfig: (partial: Partial<RobotSettings>) => Promise<void>;
  onSendWifiViaUsb: (ssid: string, password: string, backendUrl: string) => Promise<void>;
  onConnectDirectLan: (ip: string) => Promise<string | null>;
  onDisconnectDirectLan: () => void;
  onOpenSerialTab: () => void;
}

export function WifiConnectModal({
  open,
  settings,
  esp32Online,
  esp32Ip,
  serialConnected,
  directLanIp,
  directLanConnected,
  onClose,
  onSaveWifiConfig,
  onSendWifiViaUsb,
  onConnectDirectLan,
  onDisconnectDirectLan,
  onOpenSerialTab,
}: WifiConnectModalProps) {
  const [ssid, setSsid] = useState(settings.wifi_ssid);
  const [password, setPassword] = useState(settings.wifi_password);
  const [backendUrl, setBackendUrl] = useState(settings.backend_url);
  const [lanIpInput, setLanIpInput] = useState(directLanIp || esp32Ip || '192.168.1.50');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (open) {
      setSsid(settings.wifi_ssid);
      setPassword(settings.wifi_password);
      setBackendUrl(settings.backend_url);
      if (directLanIp || esp32Ip) {
        setLanIpInput(directLanIp || esp32Ip || '');
      }
      setFeedback(null);
    }
  }, [open, settings, directLanIp, esp32Ip]);

  if (!open) return null;

  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';

  const handleSaveAndUsbPush = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await onSaveWifiConfig({
        wifi_ssid: ssid.trim(),
        wifi_password: password,
        backend_url: backendUrl.trim(),
      });
      if (serialConnected) {
        await onSendWifiViaUsb(ssid.trim(), password, backendUrl.trim());
        setFeedback({
          type: 'ok',
          text: 'Saved and sent Wi-Fi credentials to ESP32 over USB! Watch Serial Monitor for its IP.',
        });
      } else {
        setFeedback({
          type: 'ok',
          text: 'Wi-Fi settings saved. Connect USB Serial or flash firmware with these credentials.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save Wi-Fi config.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDirectConnect = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const err = await onConnectDirectLan(lanIpInput.trim());
      if (err) {
        setFeedback({ type: 'err', text: err });
      } else {
        setFeedback({
          type: 'ok',
          text: `Connected directly to ESP32 at ${lanIpInput.trim()}! Live telemetry & OLED sync active.`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="glass-panel-elevated w-full max-w-xl rounded-2xl p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-[#102a5c]/15 dark:border-cyan-400/15 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#102a5c] text-white dark:bg-cyan-500/20 dark:text-cyan-300">
              <Wifi className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
                Connect ESP32 over Wi-Fi
              </h3>
              <p className="text-xs text-[#475e84] dark:text-slate-400">
                Configure 2.4 GHz Wi-Fi credentials or link directly to your ESP32 LAN IP
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Wi-Fi setup"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#102a5c]/20 text-[#475e84] hover:text-[#0b1f44] dark:border-slate-700 dark:text-slate-400 dark:hover:text-sky-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {feedback && (
          <div
            className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs ${
              feedback.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-rose-500/40 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="mt-4 space-y-5">
          {/* Method 1: Configure ESP32 Wi-Fi + Push via USB Serial */}
          <div className="rounded-xl border border-[#102a5c]/15 bg-[#f8fafc] p-4 dark:border-cyan-400/15 dark:bg-slate-900/55">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0b1f44] dark:text-sky-100">
                1. ESP32 Wi-Fi &amp; Backend Sync (Works with Render &amp; Local Flask)
              </span>
              <span
                className={`text-[11px] font-medium ${
                  esp32Online
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-[#475e84] dark:text-slate-400'
                }`}
              >
                {esp32Online ? `Heartbeat OK (${esp32Ip ?? 'LAN'})` : 'Waiting for Heartbeat'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#475e84] dark:text-slate-300">
                  2.4 GHz Wi-Fi SSID
                </label>
                <input
                  type="text"
                  value={ssid}
                  onChange={(e) => setSsid(e.target.value)}
                  placeholder="MyHomeWiFi"
                  className="h-9 w-full rounded-xl border border-[#102a5c]/20 bg-white px-3 text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/80 dark:text-sky-50"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#475e84] dark:text-slate-300">
                  Wi-Fi Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-9 w-full rounded-xl border border-[#102a5c]/20 bg-white px-3 text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/80 dark:text-sky-50"
                />
              </div>
            </div>

            <div className="mt-3">
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs text-[#475e84] dark:text-slate-300">
                  Backend URL (Render URL or Local Ubuntu LAN IP)
                </label>
                <button
                  type="button"
                  onClick={() => setBackendUrl(window.location.origin)}
                  className="text-[11px] font-semibold text-[#102a5c] hover:underline dark:text-cyan-300"
                >
                  Use Current URL
                </button>
              </div>
              <input
                type="text"
                value={backendUrl}
                onChange={(e) => setBackendUrl(e.target.value)}
                placeholder="https://your-app.onrender.com or http://192.168.1.100:5000"
                className="h-9 w-full rounded-xl border border-[#102a5c]/20 bg-white px-3 font-mono text-xs text-[#102a5c] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/80 dark:text-cyan-200"
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveAndUsbPush()}
                className="flex h-9 items-center gap-1.5 rounded-xl bg-[#102a5c] px-3.5 text-xs font-semibold text-white hover:bg-[#163a7d] disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
              >
                {serialConnected ? <Usb className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                <span>
                  {serialConnected ? 'Save & Push Wi-Fi to ESP32 (USB)' : 'Save Wi-Fi Settings'}
                </span>
              </button>

              {!serialConnected && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSerialTab();
                  }}
                  className="flex h-9 items-center gap-1.5 rounded-xl border border-[#102a5c]/20 bg-white px-3 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 whitespace-nowrap shrink-0"
                >
                  <Usb className="h-3.5 w-3.5" />
                  <span>Connect USB First</span>
                </button>
              )}
            </div>
          </div>

          {/* Method 2: Direct ESP32 Local IP Link */}
          <div className="rounded-xl border border-[#102a5c]/15 bg-[#f8fafc] p-4 dark:border-cyan-400/15 dark:bg-slate-900/55">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0b1f44] dark:text-sky-100">
                2. Direct Local Wi-Fi Link (Browser → ESP32 IP)
              </span>
              {directLanConnected && (
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Direct Link Active
                </span>
              )}
            </div>
            <p className="mb-3 text-xs text-[#475e84] dark:text-slate-400">
              When running the dashboard locally on <code className="text-[#102a5c] dark:text-cyan-200">http://localhost:5000</code> on the same Wi-Fi as your ESP32, enter your ESP32&apos;s IP to sync directly without cloud polling.
              {isHttpsPage && ' (Note: HTTPS pages may block local HTTP requests—use Method 1 on HTTPS.)'}
            </p>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={lanIpInput}
                onChange={(e) => setLanIpInput(e.target.value)}
                placeholder="192.168.1.50"
                className="h-9 flex-1 rounded-xl border border-[#102a5c]/20 bg-white px-3 font-mono text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/80 dark:text-sky-50"
              />
              {!directLanConnected ? (
                <button
                  type="button"
                  disabled={busy || !lanIpInput.trim()}
                  onClick={() => void handleDirectConnect()}
                  className="flex h-9 items-center gap-1.5 rounded-xl bg-[#102a5c] px-3.5 text-xs font-semibold text-white hover:bg-[#163a7d] disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Connect ESP32 IP</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onDisconnectDirectLan}
                  className="flex h-9 items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-200 whitespace-nowrap shrink-0"
                >
                  <span>Disconnect IP</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
