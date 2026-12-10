import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  BookOpen,
  Camera,
  Cpu,
  Download,
  LayoutDashboard,
  Menu,
  Moon,
  Settings,
  Smile,
  Sun,
  Terminal,
  Wifi,
  X,
} from 'lucide-react';
import { api } from './services/api';
import type { ActiveTab, ChatMessage, ColorMode, ExpressionType, RobotSettings, RobotStatus } from './types/treecko';
import { StartupSplash } from './components/StartupSplash';
import { DashboardView } from './components/DashboardView';
import { FaceStudioView } from './components/FaceStudioView';
import { LiveCameraView } from './components/LiveCameraView';
import { SerialMonitorView, type SerialLogLine } from './components/SerialMonitorView';
import { SettingsView } from './components/SettingsView';
import { HardwareGuideView } from './components/HardwareGuideView';
import { WifiConnectModal } from './components/WifiConnectModal';

interface WebSerialPort {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo: () => { usbVendorId?: number; usbProductId?: number };
}

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'face-studio', label: 'Face Studio', icon: Smile },
  { id: 'live-camera', label: 'Live Camera', icon: Camera },
  { id: 'serial-monitor', label: 'Serial Monitor', icon: Terminal },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'hardware-guide', label: 'Hardware Guide', icon: BookOpen },
];

export default function App() {
  const [splashing, setSplashing] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [status, setStatus] = useState<RobotStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const consecutiveFailuresRef = useRef(0);
  const inFlightRef = useRef(false);

  const [wifiModalOpen, setWifiModalOpen] = useState(false);
  const [directLanIp, setDirectLanIp] = useState<string>(() => {
    try {
      return window.localStorage.getItem('treecko_esp32_ip') || '';
    } catch {
      return '';
    }
  });
  const [directLanConnected, setDirectLanConnected] = useState(false);

  const [localColorMode, setLocalColorMode] = useState<ColorMode>(() => {
    try {
      const saved = window.localStorage.getItem('treecko_color_mode');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  // Web Serial state
  const serialPortRef = useRef<WebSerialPort | null>(null);
  const serialReaderRef = useRef<ReadableStreamDefaultReader<string> | null>(null);
  const [serialConnected, setSerialConnected] = useState(false);
  const [serialPortLabel, setSerialPortLabel] = useState('USB');
  const [serialLogs, setSerialLogs] = useState<SerialLogLine[]>([]);
  const logIdRef = useRef(1);

  const webSerialSupported =
    typeof navigator !== 'undefined' && 'serial' in navigator;

  const appendSerialLog = useCallback((direction: 'rx' | 'tx' | 'sys', text: string) => {
    const time = new Date().toLocaleTimeString('en-US', { hour12: false });
    setSerialLogs((prev) => [
      ...prev.slice(-200),
      { id: logIdRef.current++, time, direction, text },
    ]);
  }, []);

  const refreshStatus = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const next = await api.getStatus();
      consecutiveFailuresRef.current = 0;
      setStatus(next);
      setLocalColorMode(next.settings.color_mode);
      setErrorBanner(null);
    } catch (err) {
      consecutiveFailuresRef.current += 1;
      if (consecutiveFailuresRef.current >= 3) {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to reach Treecko backend.');
      }
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    void api.getChatHistory().then((d) => setMessages(d.messages)).catch(() => {});
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [refreshStatus]);

  // Direct LAN IP polling when user links ESP32 directly on local Wi-Fi
  useEffect(() => {
    if (!directLanConnected || !directLanIp) return;
    let cancelled = false;
    const pollDirect = async () => {
      try {
        const direct = await api.fetchDirectEsp32Status(directLanIp);
        if (cancelled) return;
        await api.pushEsp32SensorsToBackend({
          device_id: direct.device_id || 'esp32-direct-lan',
          ip: direct.ip || directLanIp,
          temperature: direct.temperature ?? null,
          humidity: direct.humidity ?? null,
          dht_valid: Boolean(direct.dht_valid),
          distance_cm: direct.distance_cm ?? null,
          motion_detected: Boolean(direct.motion_detected),
        });
      } catch {
        // Keep connection indicator accurate without noisy popup
      }
    };
    void pollDirect();
    const timer = window.setInterval(() => void pollDirect(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [directLanConnected, directLanIp]);

  // Apply light/dark class and dark theme variant to <html>
  const activeColorMode = status?.settings.color_mode ?? localColorMode;
  useEffect(() => {
    const root = document.documentElement;
    if (activeColorMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('treecko_color_mode', activeColorMode);
    } catch {
      // ignore storage failure
    }

    const theme = status?.settings.theme ?? 'dark-blue-cyan';
    if (theme === 'dark-blue-cyan' || activeColorMode === 'light') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', theme);
    }
  }, [activeColorMode, status?.settings.theme]);

  // Serial transmit helper
  const sendSerialRaw = useCallback(
    async (line: string) => {
      const port = serialPortRef.current;
      if (!port || !port.writable) return;
      try {
        const writer = port.writable.getWriter();
        const encoded = new TextEncoder().encode(`${line.trim()}\n`);
        await writer.write(encoded);
        writer.releaseLock();
        appendSerialLog('tx', line.trim());
      } catch (err) {
        appendSerialLog('sys', `Write error: ${err instanceof Error ? err.message : 'unknown'}`);
      }
    },
    [appendSerialLog],
  );

  const connectSerial = async () => {
    if (!webSerialSupported) return;
    try {
      const navSerial = (navigator as unknown as { serial: { requestPort: () => Promise<WebSerialPort> } }).serial;
      const port = await navSerial.requestPort();
      const baudRate = status?.settings.serial_baud_rate || 115200;
      await port.open({ baudRate });
      serialPortRef.current = port;
      const info = port.getInfo?.() || {};
      const label = info.usbVendorId
        ? `USB ${info.usbVendorId.toString(16).toUpperCase()}`
        : 'ESP32 USB';
      setSerialPortLabel(label);
      setSerialConnected(true);
      appendSerialLog('sys', `Connected to ${label} at ${baudRate} baud`);

      if (port.readable) {
        const decoder = new TextDecoderStream();
        void port.readable.pipeTo(decoder.writable as unknown as WritableStream<Uint8Array>).catch(() => {});
        const reader = decoder.readable.getReader();
        serialReaderRef.current = reader;

        let buffer = '';
        void (async () => {
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              if (value) {
                buffer += value;
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop() ?? '';
                for (const l of lines) {
                  if (l.trim()) appendSerialLog('rx', l);
                }
              }
            }
          } catch {
            // stream closed on disconnect
          }
        })();
      }
    } catch (err) {
      appendSerialLog('sys', `Serial connect cancelled or failed: ${err instanceof Error ? err.message : 'error'}`);
    }
  };

  const disconnectSerial = async () => {
    try {
      if (serialReaderRef.current) {
        await serialReaderRef.current.cancel().catch(() => {});
        serialReaderRef.current = null;
      }
      if (serialPortRef.current) {
        await serialPortRef.current.close().catch(() => {});
        serialPortRef.current = null;
      }
    } finally {
      setSerialConnected(false);
      appendSerialLog('sys', 'Serial port disconnected');
    }
  };

  const handleSelectFace = async (expr: ExpressionType) => {
    const res = await api.setFace(expr, 'dashboard');
    setStatus(res.status);
    if (serialConnected) {
      await sendSerialRaw(`FACE:${expr}`);
    }
    if (directLanConnected && directLanIp) {
      void api.sendDirectEsp32Cmd(directLanIp, { face: expr }).catch(() => {});
    }
  };

  const handleTriggerGreeting = async () => {
    const res = await api.triggerGreeting('Vanakkam! Hello!', 2000, 'manual');
    setStatus(res.status);
    if (serialConnected) {
      await sendSerialRaw('GREET');
    }
    if (directLanConnected && directLanIp) {
      void api.sendDirectEsp32Cmd(directLanIp, { greet: true }).catch(() => {});
    }
  };

  const handleServoCommand = async (payload: {
    action?: 'set' | 'center';
    head_angle?: number;
    bottom_angle?: number;
  }) => {
    const res = await api.controlServo(payload);
    setStatus(res.status);
    if (serialConnected) {
      if (payload.head_angle !== undefined) {
        await sendSerialRaw(`HEAD:${payload.head_angle}`);
      }
      if (payload.bottom_angle !== undefined) {
        await sendSerialRaw(`BOTTOM:${payload.bottom_angle}`);
      }
    }
    if (directLanConnected && directLanIp) {
      void api
        .sendDirectEsp32Cmd(directLanIp, {
          head: res.status.servos.head_angle,
          bottom: res.status.servos.bottom_angle,
        })
        .catch(() => {});
    }
  };

  const handleUpdateOled = async (payload: { enabled?: boolean; summary_text?: string }) => {
    const res = await api.controlOled(payload);
    setStatus(res.status);
    if (serialConnected && payload.enabled !== undefined) {
      await sendSerialRaw(payload.enabled ? 'OLED:ON' : 'OLED:OFF');
    }
    if (directLanConnected && directLanIp) {
      void api
        .sendDirectEsp32Cmd(directLanIp, {
          oled: payload.enabled,
          summary: payload.summary_text,
        })
        .catch(() => {});
    }
  };

  const handleConnectDirectLan = async (ip: string): Promise<string | null> => {
    const clean = ip.replace(/^https?:\/\//, '').replace(/\/+$/, '').trim();
    if (!clean) return 'Please enter a valid ESP32 IP address (e.g. 192.168.1.50).';
    try {
      const direct = await api.fetchDirectEsp32Status(clean);
      setDirectLanIp(clean);
      setDirectLanConnected(true);
      try {
        window.localStorage.setItem('treecko_esp32_ip', clean);
      } catch {
        // ignore
      }
      await api.pushEsp32SensorsToBackend({
        device_id: direct.device_id || 'esp32-direct-lan',
        ip: direct.ip || clean,
        temperature: direct.temperature ?? null,
        humidity: direct.humidity ?? null,
        dht_valid: Boolean(direct.dht_valid),
        distance_cm: direct.distance_cm ?? null,
        motion_detected: Boolean(direct.motion_detected),
      });
      await refreshStatus();
      return null;
    } catch (err) {
      return `Could not reach http://${clean}/status — check that your laptop and ESP32 are on the same 2.4 GHz Wi-Fi and you are using http://localhost:5000 (${err instanceof Error ? err.message : 'network error'}).`;
    }
  };

  const handleDisconnectDirectLan = () => {
    setDirectLanConnected(false);
  };

  const handleSendWifiViaUsb = async (ssid: string, password: string, backendUrl: string) => {
    if (!serialConnected) {
      throw new Error('USB Serial is not connected.');
    }
    await sendSerialRaw(`WIFI:${ssid}|${password}|${backendUrl}`);
  };

  const handleSendChat = async (text: string) => {
    const res = await api.sendChatMessage(text);
    setMessages((prev) => [...prev, res.user_message, res.bot_message]);
    setStatus(res.status);

    if (res.status.settings.speaker_enabled && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(res.bot_message.text);
      utter.rate = 1.04;
      utter.pitch = 1.12;
      window.speechSynthesis.speak(utter);
    }
  };

  const handleClearChat = async () => {
    await api.clearChatHistory();
    setMessages([]);
  };

  const handleSaveSettings = async (partial: Partial<RobotSettings>) => {
    if (partial.color_mode) {
      setLocalColorMode(partial.color_mode);
    }
    const res = await api.updateSettings(partial);
    setStatus(res.status);
  };

  const handleResetSettings = async () => {
    const res = await api.resetSettings();
    setStatus(res.status);
    setLocalColorMode(res.status.settings.color_mode);
  };

  const handleToggleColorMode = async () => {
    const nextMode: ColorMode = activeColorMode === 'dark' ? 'light' : 'dark';
    setLocalColorMode(nextMode);
    await handleSaveSettings({ color_mode: nextMode });
  };

  const handleReportVision = useCallback(
    async (payload: {
      webcam_active: boolean;
      faces_detected: number;
      detected_emotion: ExpressionType | null;
      force_apply?: boolean;
      engine?: string;
    }) => {
      const res = await api.sendEmotionUpdate(payload);
      setStatus(res.status);
    },
    [],
  );

  const handleSplashComplete = useCallback(() => {
    setSplashing(false);
  }, []);

  return (
    <div className="min-h-screen text-[#0b1f44] dark:text-sky-50">
      <AnimatePresence>
        {splashing && <StartupSplash onComplete={handleSplashComplete} />}
      </AnimatePresence>

      <div className="flex min-h-screen flex-col md:flex-row">
        {/* Left Sidebar Navigation */}
        <aside className="glass-panel z-30 flex flex-col justify-between border-b md:w-64 md:shrink-0 md:border-b-0 md:border-r border-[#102a5c]/15 dark:border-cyan-400/15">
          <div className="p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#102a5c] text-white dark:bg-gradient-to-br dark:from-emerald-400 dark:to-cyan-500 dark:text-slate-950 shadow-md">
                  <Cpu className="h-5 w-5" />
                </div>
                <div>
                  <span className="font-display block text-base font-bold tracking-tight text-[#0b1f44] dark:text-sky-50 whitespace-nowrap">
                    Treecko Bot
                  </span>
                  <span className="block text-[11px] text-[#475e84] dark:text-slate-400">
                    Desktop Companion
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleToggleColorMode()}
                  title={activeColorMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  aria-label="Toggle color mode"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#102a5c]/20 bg-white text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-cyan-400/20 dark:bg-slate-900/70 dark:text-cyan-300 dark:hover:bg-cyan-500/15 md:hidden"
                >
                  {activeColorMode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((o) => !o)}
                  aria-label="Toggle menu"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#102a5c]/20 text-[#102a5c] dark:border-cyan-400/20 dark:text-slate-300 md:hidden"
                >
                  {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <nav className={`mt-5 space-y-1 ${mobileMenuOpen ? 'block' : 'hidden md:block'}`}>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#102a5c] text-white border border-[#102a5c] dark:bg-cyan-500/20 dark:text-cyan-200 dark:border-cyan-400/35'
                        : 'text-[#0b1f44] hover:bg-[#102a5c]/8 dark:text-slate-300 dark:hover:bg-slate-900/60 dark:hover:text-sky-100 border border-transparent'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-white dark:text-cyan-300' : 'text-[#475e84] dark:text-slate-400'
                      }`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Light / Dark Mode Switch & Hardware Connection Summary in Sidebar Footer */}
          <div className="hidden border-t border-[#102a5c]/15 dark:border-cyan-400/15 p-4 text-xs text-[#475e84] dark:text-slate-400 md:block space-y-2.5">
            <button
              type="button"
              onClick={() => setWifiModalOpen(true)}
              className="flex w-full items-center justify-between rounded-xl bg-[#102a5c] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#163a7d] dark:bg-cyan-500/20 dark:text-cyan-200 dark:border dark:border-cyan-400/35 dark:hover:bg-cyan-500/30"
            >
              <span>Connect ESP32 Wi-Fi</span>
              <Wifi className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void handleToggleColorMode()}
              className="flex w-full items-center justify-between rounded-xl border border-[#102a5c]/20 bg-[#f8fafc] px-3 py-2 text-xs font-medium text-[#102a5c] transition-colors hover:bg-[#102a5c] hover:text-white dark:border-cyan-400/25 dark:bg-slate-900/65 dark:text-cyan-200 dark:hover:bg-cyan-500/15"
            >
              <span>{activeColorMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
              {activeColorMode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                void api.downloadProjectZip().catch((err) => {
                  setErrorBanner(err instanceof Error ? err.message : 'ZIP download failed.');
                });
              }}
              className="flex w-full items-center justify-between rounded-xl border border-[#102a5c]/20 bg-white px-3 py-2 text-xs font-medium text-[#102a5c] transition-colors hover:bg-[#102a5c] hover:text-white dark:border-cyan-400/25 dark:bg-slate-900/65 dark:text-cyan-200 dark:hover:bg-cyan-500/15"
            >
              <span>Download Full Code (.zip)</span>
              <Download className="h-4 w-4" />
            </button>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between">
                <span>ESP32 Link</span>
                <span
                  className={
                    status?.esp32.online || directLanConnected
                      ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                      : 'text-amber-700 dark:text-amber-200 font-medium'
                  }
                >
                  {directLanConnected ? 'Direct Wi-Fi' : status?.esp32.online ? 'Online' : 'Waiting'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>USB Serial</span>
                <span
                  className={
                    serialConnected
                      ? 'text-[#102a5c] dark:text-cyan-300 font-medium'
                      : 'text-[#475e84] dark:text-slate-400'
                  }
                >
                  {serialConnected ? 'Connected' : 'Idle'}
                </span>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-[1260px]">
            {errorBanner && (
              <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-400/40 dark:bg-rose-950/50 dark:text-rose-200">
                <span>Backend connection notice: {errorBanner}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void refreshStatus()}
                    className="rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-500"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => setErrorBanner(null)}
                    aria-label="Dismiss notice"
                    className="rounded-lg p-1 hover:bg-rose-500/15"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {!status ? (
              <div className="glass-panel rounded-2xl p-8 text-center text-sm text-[#475e84] dark:text-slate-300">
                Loading Treecko Bot state...
              </div>
            ) : (
              <>
                {activeTab === 'dashboard' && (
                  <DashboardView
                    status={status}
                    serialConnected={serialConnected}
                    serialPortLabel={serialPortLabel}
                    messages={messages}
                    onSelectFace={handleSelectFace}
                    onTriggerGreeting={handleTriggerGreeting}
                    onServoCommand={handleServoCommand}
                    onSendChat={handleSendChat}
                    onClearChat={handleClearChat}
                    onToggleSpeaker={() =>
                      handleSaveSettings({ speaker_enabled: !status.settings.speaker_enabled })
                    }
                    onNavigateTab={(tab) => setActiveTab(tab)}
                    onOpenWifiConnect={() => setWifiModalOpen(true)}
                    directLanConnected={directLanConnected}
                    directLanIp={directLanIp}
                  />
                )}

                {activeTab === 'face-studio' && (
                  <FaceStudioView
                    status={status}
                    onSelectFace={handleSelectFace}
                    onUpdateOled={handleUpdateOled}
                  />
                )}

                {activeTab === 'live-camera' && (
                  <LiveCameraView
                    status={status}
                    onSelectFace={handleSelectFace}
                    onReportVision={handleReportVision}
                    onToggleAutoEmotion={(enabled) =>
                      handleSaveSettings({ auto_emotion_mode: enabled })
                    }
                    onEnableWebcamSetting={() => handleSaveSettings({ webcam_enabled: true })}
                  />
                )}

                {activeTab === 'serial-monitor' && (
                  <SerialMonitorView
                    baudRate={status.settings.serial_baud_rate}
                    connected={serialConnected}
                    portLabel={serialPortLabel}
                    logs={serialLogs}
                    webSerialSupported={webSerialSupported}
                    onChangeBaudRate={(baud) => handleSaveSettings({ serial_baud_rate: baud })}
                    onConnect={connectSerial}
                    onDisconnect={disconnectSerial}
                    onSendCommand={sendSerialRaw}
                    onClearLogs={() => setSerialLogs([])}
                  />
                )}

                {activeTab === 'settings' && (
                  <SettingsView
                    status={status}
                    onSaveSettings={handleSaveSettings}
                    onResetSettings={handleResetSettings}
                    onServoCommand={handleServoCommand}
                  />
                )}

                {activeTab === 'hardware-guide' && <HardwareGuideView />}
              </>
            )}
          </div>
        </main>
      </div>

      {status && (
        <WifiConnectModal
          open={wifiModalOpen}
          settings={status.settings}
          esp32Online={status.esp32.online}
          esp32Ip={status.esp32.ip_address}
          serialConnected={serialConnected}
          directLanIp={directLanIp}
          directLanConnected={directLanConnected}
          onClose={() => setWifiModalOpen(false)}
          onSaveWifiConfig={handleSaveSettings}
          onSendWifiViaUsb={handleSendWifiViaUsb}
          onConnectDirectLan={handleConnectDirectLan}
          onDisconnectDirectLan={handleDisconnectDirectLan}
          onOpenSerialTab={() => setActiveTab('serial-monitor')}
        />
      )}
    </div>
  );
}
