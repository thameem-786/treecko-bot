import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  BookOpen,
  Camera,
  Cpu,
  FileText,
  LayoutDashboard,
  Menu,
  Mic,
  Moon,
  Settings,
  Smile,
  Sun,
  Terminal,
  Wifi,
  X,
} from 'lucide-react';
import { api } from './services/api';
import type {
  ActiveTab,
  ChatMessage,
  ColorMode,
  ExpressionType,
  RobotSettings,
  RobotStatus,
  SensorLogEntry,
} from './types/treecko';
import { StartupSplash } from './components/StartupSplash';
import { DashboardView } from './components/DashboardView';
import { FaceStudioView } from './components/FaceStudioView';
import { LiveCameraView } from './components/LiveCameraView';
import { VoiceAssistantView } from './components/VoiceAssistantView';
import { SerialMonitorView, type SerialLogLine } from './components/SerialMonitorView';
import { SettingsView } from './components/SettingsView';
import { HardwareGuideView } from './components/HardwareGuideView';
import { UserManualView } from './components/UserManualView';
import { WifiConnectModal } from './components/WifiConnectModal';

interface WebSerialPort {
  open: (options: {
    baudRate: number;
    dataBits?: number;
    stopBits?: number;
    parity?: string;
    bufferSize?: number;
  }) => Promise<void>;
  close: () => Promise<void>;
  setSignals?: (signals: {
    dataTerminalReady?: boolean;
    requestToSend?: boolean;
    break?: boolean;
  }) => Promise<void>;
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo: () => { usbVendorId?: number; usbProductId?: number };
}

const VALID_EXPRESSIONS: ExpressionType[] = [
  'neutral',
  'happy',
  'sad',
  'angry',
  'lovely',
  'surprised',
  'sleepy',
];

function getUsbPortLabel(info: { usbVendorId?: number; usbProductId?: number }): string {
  switch (info.usbVendorId) {
    case 0x10c4:
      return 'ESP32 CP210x';
    case 0x1a86:
      return 'CH340 USB-UART';
    case 0x0403:
      return 'FTDI UART';
    case 0x303a:
      return 'Espressif USB';
    case 0x2341:
      return 'Arduino Uno';
    default:
      return info.usbVendorId ? `USB ${info.usbVendorId.toString(16).toUpperCase()}` : 'ESP32 USB';
  }
}

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'face-studio', label: 'Face Studio', icon: Smile },
  { id: 'live-camera', label: 'Live Camera', icon: Camera },
  { id: 'voice-assistant', label: 'Voice Assistant', icon: Mic },
  { id: 'serial-monitor', label: 'Serial Monitor', icon: Terminal },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'hardware-guide', label: 'Hardware Guide', icon: BookOpen },
  { id: 'user-manual', label: 'User Manual', icon: FileText },
];

export default function App() {
  const [splashing, setSplashing] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [status, setStatus] = useState<RobotStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sensorLogs, setSensorLogs] = useState<SensorLogEntry[]>([]);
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
  const serialPipeClosedRef = useRef<Promise<void> | null>(null);
  const lastUsbTelemPushRef = useRef(0);
  const statusRef = useRef<RobotStatus | null>(null);
  const [serialConnected, setSerialConnected] = useState(false);
  const [serialPortLabel, setSerialPortLabel] = useState('USB');
  const [serialLogs, setSerialLogs] = useState<SerialLogLine[]>([]);
  const logIdRef = useRef(1);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const webSerialSupported =
    typeof navigator !== 'undefined' && 'serial' in navigator;

  const isInIframe =
    typeof window !== 'undefined' && window.self !== window.top;

  const appendSerialLog = useCallback((direction: 'rx' | 'tx' | 'sys', text: string) => {
    const time = new Date().toLocaleTimeString('en-US', { hour12: false });
    setSerialLogs((prev) => [
      ...prev.slice(-240),
      { id: logIdRef.current++, time, direction, text },
    ]);
  }, []);

  const refreshStatus = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const next = await api.getStatus();
      consecutiveFailuresRef.current = 0;
      setStatus((prev) => {
        if (prev && next.oled.sync_seq < prev.oled.sync_seq) {
          return prev;
        }
        return next;
      });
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
    void api.getSensorHistory().then((d) => setSensorLogs(d.logs)).catch(() => {});
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 1500);
    const logTimer = window.setInterval(() => {
      void api.getSensorHistory().then((d) => setSensorLogs(d.logs)).catch(() => {});
    }, 6000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(logTimer);
    };
  }, [refreshStatus]);

  const weatherAutoFetchedRef = useRef(false);
  useEffect(() => {
    if (
      weatherAutoFetchedRef.current ||
      !status ||
      !status.settings.location_weather_enabled ||
      status.weather?.fetched_at !== null
    ) {
      return;
    }
    const hasSavedLoc =
      Boolean(status.settings.weather_location?.trim()) ||
      (status.settings.weather_lat !== null && status.settings.weather_lon !== null);
    if (!hasSavedLoc) return;
    weatherAutoFetchedRef.current = true;
    void api
      .fetchLocationWeather({
        location: status.settings.weather_location || undefined,
        lat: status.settings.weather_lat ?? undefined,
        lon: status.settings.weather_lon ?? undefined,
      })
      .then((res) => setStatus(res.status))
      .catch(() => {});
  }, [status]);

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

  // Parse [TELEM] / SENSORS: lines streamed over USB so Dashboard updates live even without Wi-Fi
  const handleIncomingSerialTelemetry = useCallback((line: string) => {
    const trimmed = line.trim();
    const now = Date.now();
    if (!trimmed.startsWith('[TELEM]') && !trimmed.startsWith('SENSORS:')) {
      return;
    }
    if (now - lastUsbTelemPushRef.current < 2200) {
      return;
    }
    lastUsbTelemPushRef.current = now;

    const getToken = (key: string): string | null => {
      const m = trimmed.match(new RegExp(`(?:^|[\\s,])${key}=([^\\s,]+)`));
      return m ? m[1] : null;
    };

    const tempStr = getToken('temp');
    const humStr = getToken('hum');
    const dhtStr = getToken('dht');
    const distStr = getToken('dist');
    const pirStr = getToken('pir');
    const ipStr = getToken('ip');

    const tempVal = tempStr ? Number(tempStr) : NaN;
    const humVal = humStr ? Number(humStr) : NaN;
    const distVal = distStr ? Number(distStr) : NaN;
    const dhtValid = dhtStr === '1' && !Number.isNaN(tempVal) && tempVal > -40 && !Number.isNaN(humVal);
    const motion = pirStr === '1';

    void api
      .pushEsp32SensorsToBackend({
        device_id: 'usb-serial-device',
        ip: ipStr && ipStr !== '0.0.0.0' ? ipStr : 'USB Serial',
        temperature: dhtValid ? tempVal : null,
        humidity: dhtValid ? humVal : null,
        dht_valid: dhtValid,
        distance_cm: !Number.isNaN(distVal) && distVal > 0 ? distVal : null,
        motion_detected: motion,
      })
      .then(() => {
        void refreshStatus();
      })
      .catch(() => {});
  }, [refreshStatus]);

  // Serial transmit helper
  const sendSerialRaw = useCallback(
    async (line: string) => {
      const port = serialPortRef.current;
      if (!port || !port.writable) return false;
      try {
        const writer = port.writable.getWriter();
        const encoded = new TextEncoder().encode(`${line.trim()}\n`);
        await writer.write(encoded);
        writer.releaseLock();
        appendSerialLog('tx', line.trim());
        return true;
      } catch (err) {
        appendSerialLog('sys', `Write error: ${err instanceof Error ? err.message : 'unknown'}`);
        return false;
      }
    },
    [appendSerialLog],
  );

  const disconnectSerial = useCallback(async () => {
    try {
      if (serialReaderRef.current) {
        await serialReaderRef.current.cancel().catch(() => {});
        serialReaderRef.current = null;
      }
      if (serialPipeClosedRef.current) {
        await serialPipeClosedRef.current.catch(() => {});
        serialPipeClosedRef.current = null;
      }
      if (serialPortRef.current) {
        await serialPortRef.current.close().catch(() => {});
        serialPortRef.current = null;
      }
    } finally {
      setSerialConnected(false);
      appendSerialLog('sys', 'Serial port disconnected');
    }
  }, [appendSerialLog]);

  const connectSerial = async () => {
    if (!webSerialSupported) {
      appendSerialLog(
        'sys',
        isInIframe
          ? 'Web Serial is blocked inside embedded preview iframes. Open the app directly in Chrome/Edge at http://localhost:5000 or your Render HTTPS URL.'
          : 'Web Serial is not supported in this browser. Use desktop Google Chrome or Microsoft Edge.',
      );
      return;
    }

    if (serialPortRef.current) {
      await disconnectSerial();
    }

    try {
      const navSerial = (navigator as unknown as { serial: { requestPort: () => Promise<WebSerialPort> } }).serial;
      const port = await navSerial.requestPort();
      const baudRate = status?.settings.serial_baud_rate || 115200;
      await port.open({
        baudRate,
        dataBits: 8,
        stopBits: 1,
        parity: 'none',
        bufferSize: 4096,
      });
      await port.setSignals?.({ dataTerminalReady: false, requestToSend: false }).catch(() => {});

      serialPortRef.current = port;
      const info = port.getInfo?.() || {};
      const label = getUsbPortLabel(info);
      setSerialPortLabel(label);
      setSerialConnected(true);
      appendSerialLog('sys', `Connected to ${label} at ${baudRate} baud`);

      const onPhysicalDisconnect = () => {
        appendSerialLog('sys', 'USB device unplugged');
        void disconnectSerial();
      };
      port.addEventListener?.('disconnect', onPhysicalDisconnect);

      if (port.readable) {
        const decoder = new TextDecoderStream();
        const pipeClosed = port.readable.pipeTo(decoder.writable as unknown as WritableStream<Uint8Array>).catch(() => {});
        serialPipeClosedRef.current = pipeClosed;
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
                  if (l.trim()) {
                    appendSerialLog('rx', l);
                    handleIncomingSerialTelemetry(l);
                  }
                }
              }
            }
          } catch {
            // stream closed on disconnect
          } finally {
            port.removeEventListener?.('disconnect', onPhysicalDisconnect);
          }
        })();
      }

      // Immediately sync current Dashboard face, OLED message & ambient temp/hum to ESP32/Uno
      window.setTimeout(() => {
        const snap = statusRef.current;
        if (!serialPortRef.current) return;
        void sendSerialRaw('PING');
        if (snap) {
          const tVal =
            snap.settings.dht11_enabled && snap.sensors.dht_valid && snap.sensors.temperature_c != null
              ? snap.sensors.temperature_c
              : snap.weather?.temperature_c ?? null;
          const hVal =
            snap.settings.dht11_enabled && snap.sensors.dht_valid && snap.sensors.humidity_pct != null
              ? snap.sensors.humidity_pct
              : snap.weather?.humidity_pct ?? null;
          const tStr = tVal != null ? tVal.toFixed(1) : '--';
          const hStr = hVal != null ? hVal.toFixed(0) : '--';
          const msg = snap.oled.summary_text || `Face: ${snap.expression}`;
          void sendSerialRaw(`SYNC:${snap.expression}|${tStr}|${hStr}|${msg}`);
        }
      }, 450);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('no port selected') || msg.toLowerCase().includes('notfounderror')) {
        appendSerialLog('sys', 'Port selection cancelled.');
      } else if (msg.toLowerCase().includes('failed to open') || msg.toLowerCase().includes('networkerror')) {
        appendSerialLog(
          'sys',
          'Could not open USB port: close Arduino IDE Serial Monitor or any other terminal using /dev/ttyUSB0, check Ubuntu dialout permissions (sudo usermod -aG dialout $USER), then retry.',
        );
      } else {
        appendSerialLog('sys', `Serial connect failed: ${msg}`);
      }
    }
  };

  const handleSelectFace = async (expr: ExpressionType) => {
    const faceLabel = `${expr.charAt(0).toUpperCase()}${expr.slice(1)}`;
    const nextSummary = `Face: ${faceLabel}`;
    setStatus((prev) =>
      prev
        ? {
            ...prev,
            expression: expr,
            expression_source: 'dashboard',
            oled: {
              ...prev.oled,
              summary_text: nextSummary,
              sync_seq: prev.oled.sync_seq + 1,
            },
          }
        : prev,
    );
    if (serialConnected) {
      void sendSerialRaw(`FACE:${expr}`);
    }
    if (directLanConnected && directLanIp) {
      void api.sendDirectEsp32Cmd(directLanIp, { face: expr, summary: nextSummary }).catch(() => {});
    }
    const res = await api.setFace(expr, 'dashboard');
    setStatus(res.status);
  };

  const handleTriggerGreeting = async (msg = 'Vanakkam! Hello!') => {
    const res = await api.triggerGreeting(msg, 2000, 'manual');
    setStatus(res.status);
    if (serialConnected) {
      await sendSerialRaw('GREET');
    }
    if (directLanConnected && directLanIp) {
      void api.sendDirectEsp32Cmd(directLanIp, { greet: true }).catch(() => {});
    }
  };

  const handleServoCommand = async (payload: {
    action?: 'set' | 'center' | 'scan';
    head_angle?: number;
    bottom_angle?: number;
  }) => {
    const res = await api.controlServo(payload);
    setStatus(res.status);
    if (serialConnected) {
      if (payload.action === 'scan') {
        await sendSerialRaw('SCAN');
      } else {
        await sendSerialRaw(`HEAD:${res.status.servos.head_angle}`);
        await sendSerialRaw(`BOTTOM:${res.status.servos.bottom_angle}`);
      }
    }
    if (directLanConnected && directLanIp) {
      void api
        .sendDirectEsp32Cmd(directLanIp, {
          head: res.status.servos.head_angle,
          bottom: res.status.servos.bottom_angle,
          summary: res.status.oled.summary_text,
        })
        .catch(() => {});
    }
  };

  const handleUpdateOled = async (payload: { enabled?: boolean; summary_text?: string }) => {
    const res = await api.controlOled(payload);
    setStatus(res.status);
    if (serialConnected) {
      if (payload.enabled !== undefined) {
        await sendSerialRaw(payload.enabled ? 'OLED:ON' : 'OLED:OFF');
      }
      if (payload.summary_text !== undefined && payload.summary_text.trim()) {
        await sendSerialRaw(`OLED:TEXT:${payload.summary_text.trim().slice(0, 21)}`);
      }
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

  // Voice assistant: tell the robot (USB / Wi-Fi) when the laptop is speaking so the OLED can animate
  const handleVoiceSpeaking = (speaking: boolean) => {
    if (serialConnected) void sendSerialRaw(speaking ? 'SPEAK:ON' : 'SPEAK:OFF');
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

  const handleFetchWeather = useCallback(
    async (payload: { location?: string; lat?: number; lon?: number }) => {
      const res = await api.fetchLocationWeather(payload);
      setStatus(res.status);
      if (
        serialConnected &&
        res.status.weather?.temperature_c != null &&
        res.status.weather?.humidity_pct != null
      ) {
        await sendSerialRaw(
          `AMBIENT:${res.status.weather.temperature_c.toFixed(1)}|${res.status.weather.humidity_pct.toFixed(0)}`,
        );
      }
    },
    [serialConnected, sendSerialRaw],
  );

  // Run Serial Monitor command on USB hardware AND simultaneously mirror to Dashboard & OLED
  const handleSerialMonitorCommand = useCallback(
    async (rawCmd: string) => {
      const clean = rawCmd.trim();
      if (!clean) return;
      const upper = clean.toUpperCase();

      if (serialConnected) {
        await sendSerialRaw(clean);
      }

      const snap = statusRef.current;
      const bareFace = upper as ExpressionType;

      if (upper === 'FACE:NEXT' || upper === 'FACE:CYCLE' || upper === 'NEXT') {
        const curIdx = snap ? VALID_EXPRESSIONS.indexOf(snap.expression) : 0;
        const nextExpr = VALID_EXPRESSIONS[(curIdx + 1) % VALID_EXPRESSIONS.length];
        await handleSelectFace(nextExpr);
        if (!serialConnected) appendSerialLog('sys', `[OLED] Cycled Dashboard & OLED -> ${nextExpr}`);
        return;
      }

      if (upper.startsWith('FACE:') || VALID_EXPRESSIONS.includes(bareFace)) {
        const requested = (upper.startsWith('FACE:') ? clean.slice(5) : clean).trim().toLowerCase();
        const resolved = VALID_EXPRESSIONS.includes(requested as ExpressionType)
          ? (requested as ExpressionType)
          : null;
        if (resolved) {
          await handleSelectFace(resolved);
          if (!serialConnected) appendSerialLog('sys', `[OLED] Applied FACE:${resolved} to Dashboard & OLED`);
          return;
        }
      }

      if (upper === 'GREET') {
        await handleTriggerGreeting('Vanakkam! Hello!');
        if (!serialConnected) appendSerialLog('sys', '[OLED] Triggered 2s greeting on Dashboard & OLED');
        return;
      }

      if (upper === 'SCAN') {
        await handleServoCommand({ action: 'scan' });
        if (!serialConnected) appendSerialLog('sys', '[SERVO] Triggered Head Scan on Dashboard & OLED');
        return;
      }

      if (upper === 'CENTER') {
        await handleServoCommand({ action: 'center' });
        if (!serialConnected) appendSerialLog('sys', '[SERVO] Centered servos on Dashboard');
        return;
      }

      if (upper.startsWith('HEAD:')) {
        const angle = Number(clean.slice(5).trim());
        if (!Number.isNaN(angle)) {
          await handleServoCommand({ action: 'set', head_angle: angle });
          if (!serialConnected) appendSerialLog('sys', `[SERVO] Head -> ${angle}° on Dashboard`);
          return;
        }
      }

      if (upper.startsWith('BOTTOM:')) {
        const angle = Number(clean.slice(7).trim());
        if (!Number.isNaN(angle)) {
          await handleServoCommand({ action: 'set', bottom_angle: angle });
          if (!serialConnected) appendSerialLog('sys', `[SERVO] Bottom -> ${angle}° on Dashboard`);
          return;
        }
      }

      if (upper === 'OLED:ON' || upper === 'OLED:OFF') {
        const enabled = upper === 'OLED:ON';
        await handleUpdateOled({ enabled });
        if (!serialConnected) appendSerialLog('sys', `[OLED] Display turned ${enabled ? 'ON' : 'OFF'} on Dashboard`);
        return;
      }

      if (upper.startsWith('OLED:TEXT:')) {
        const msg = clean.slice(10).trim();
        if (msg) {
          await handleUpdateOled({ enabled: true, summary_text: msg.slice(0, 21) });
          if (!serialConnected) appendSerialLog('sys', `[OLED] Message "${msg.slice(0, 21)}" synced to Dashboard & OLED`);
          return;
        }
      }

      if (upper === 'BLINK') {
        if (!serialConnected) {
          appendSerialLog('sys', '[OLED] Blink works on live USB ESP32/Uno OLED (connect USB to trigger hardware blink).');
        }
        return;
      }

      if (!serialConnected) {
        appendSerialLog('sys', `Command "${clean}" requires an active USB connection — click "Select USB Port & Connect" first.`);
      }
    },
    [
      serialConnected,
      directLanConnected,
      directLanIp,
      sendSerialRaw,
      appendSerialLog,
    ],
  );

  const handleReportVision = useCallback(
    async (payload: {
      webcam_active: boolean;
      faces_detected: number;
      detected_emotion: ExpressionType | null;
      confidence?: number;
      force_apply?: boolean;
      engine?: string;
    }) => {
      const shouldSyncNow =
        payload.webcam_active &&
        payload.faces_detected > 0 &&
        payload.detected_emotion !== null &&
        Boolean(payload.force_apply);

      if (shouldSyncNow && payload.detected_emotion) {
        const nextEmotion = payload.detected_emotion;
        const nextSummary =
          nextEmotion === 'happy' && (payload.confidence ?? 100) >= 95
            ? 'Happy 100% :D'
            : `Cam: ${nextEmotion.charAt(0).toUpperCase()}${nextEmotion.slice(1)}`;
        setStatus((prev) =>
          prev
            ? {
                ...prev,
                expression: nextEmotion,
                expression_source: 'camera',
                webcam: {
                  active: payload.webcam_active,
                  faces_detected: payload.faces_detected,
                  last_emotion: nextEmotion,
                  engine: payload.engine || prev.webcam.engine,
                },
                oled: {
                  ...prev.oled,
                  summary_text: nextSummary,
                  sync_seq: prev.oled.sync_seq + 1,
                },
              }
            : prev,
        );
        if (serialConnected) {
          void sendSerialRaw(`FACE:${nextEmotion}`);
          void sendSerialRaw(`OLED:TEXT:${nextSummary}`);
        }
        if (directLanConnected && directLanIp) {
          void api
            .sendDirectEsp32Cmd(directLanIp, {
              face: nextEmotion,
              summary: nextSummary,
            })
            .catch(() => {});
        }
      }

      const res = await api.sendEmotionUpdate(payload);
      setStatus(res.status);
      if (shouldSyncNow && res.status.settings.auto_emotion_mode) {
        if (serialConnected) {
          void sendSerialRaw(`FACE:${res.status.expression}`);
        }
        if (directLanConnected && directLanIp) {
          void api
            .sendDirectEsp32Cmd(directLanIp, {
              face: res.status.expression,
              summary: res.status.oled.summary_text,
            })
            .catch(() => {});
        }
      }
    },
    [serialConnected, sendSerialRaw, directLanConnected, directLanIp],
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
            {/* Top Workspace Header */}
            <header className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-[#102a5c]/15 dark:border-cyan-400/15 pb-3.5">
              <div className="flex items-center gap-2 text-xs text-[#475e84] dark:text-slate-400">
                <span className="font-semibold text-[#0b1f44] dark:text-sky-100">Treecko Bot</span>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-[#102a5c] dark:text-cyan-300">
                  {NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Dashboard'}
                </span>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleToggleColorMode()}
                  className="hidden sm:flex items-center gap-1.5 rounded-lg border border-[#102a5c]/20 bg-white px-3 py-1.5 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-cyan-400/20 dark:bg-slate-900/70 dark:text-cyan-200 whitespace-nowrap shrink-0"
                >
                  {activeColorMode === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  <span>{activeColorMode === 'dark' ? 'Light' : 'Dark'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWifiModalOpen(true)}
                  className="flex items-center gap-1.5 rounded-lg bg-[#102a5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163a7d] dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
                >
                  <Wifi className="h-3.5 w-3.5" />
                  <span>{status?.esp32.online || directLanConnected ? 'Wi-Fi Active' : 'Connect ESP32'}</span>
                </button>
              </div>
            </header>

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
                    sensorLogs={sensorLogs}
                    onSelectFace={handleSelectFace}
                    onTriggerGreeting={handleTriggerGreeting}
                    onServoCommand={handleServoCommand}
                    onUpdateOled={handleUpdateOled}
                    onSendChat={handleSendChat}
                    onClearChat={handleClearChat}
                    onToggleSpeaker={() =>
                      handleSaveSettings({ speaker_enabled: !status.settings.speaker_enabled })
                    }
                    onFetchWeather={handleFetchWeather}
                    onToggleLocationWeather={(enabled) =>
                      handleSaveSettings({ location_weather_enabled: enabled })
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
                    directLanConnected={directLanConnected}
                    serialConnected={serialConnected}
                    onSelectFace={handleSelectFace}
                    onUpdateOled={handleUpdateOled}
                  />
                )}

                {activeTab === 'live-camera' && (
                  <LiveCameraView
                    status={status}
                    directLanConnected={directLanConnected}
                    serialConnected={serialConnected}
                    onSelectFace={handleSelectFace}
                    onReportVision={handleReportVision}
                    onToggleAutoEmotion={(enabled) =>
                      handleSaveSettings({ auto_emotion_mode: enabled })
                    }
                    onEnableWebcamSetting={() => handleSaveSettings({ webcam_enabled: true })}
                  />
                )}

                {activeTab === 'voice-assistant' && (
                  <VoiceAssistantView
                    status={status}
                    serialConnected={serialConnected}
                    directLanConnected={directLanConnected}
                    onSetFace={handleSelectFace}
                    onOledText={(text) => handleUpdateOled({ summary_text: text })}
                    onSpeakingChange={handleVoiceSpeaking}
                    onToggleSpeaker={() =>
                      handleSaveSettings({ speaker_enabled: !status.settings.speaker_enabled })
                    }
                  />
                )}

                {activeTab === 'serial-monitor' && (
                  <SerialMonitorView
                    status={status}
                    baudRate={status.settings.serial_baud_rate}
                    connected={serialConnected}
                    portLabel={serialPortLabel}
                    logs={serialLogs}
                    webSerialSupported={webSerialSupported}
                    isInIframe={isInIframe}
                    directLanConnected={directLanConnected}
                    onChangeBaudRate={(baud) => handleSaveSettings({ serial_baud_rate: baud })}
                    onConnect={connectSerial}
                    onDisconnect={disconnectSerial}
                    onSendCommand={handleSerialMonitorCommand}
                    onClearLogs={() => setSerialLogs([])}
                  />
                )}

                {activeTab === 'settings' && (
                  <SettingsView
                    status={status}
                    onSaveSettings={handleSaveSettings}
                    onResetSettings={handleResetSettings}
                    onServoCommand={handleServoCommand}
                    onFetchWeather={handleFetchWeather}
                  />
                )}

                {activeTab === 'hardware-guide' && <HardwareGuideView />}

                {activeTab === 'user-manual' && <UserManualView />}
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
