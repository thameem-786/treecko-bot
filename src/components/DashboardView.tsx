import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  Cpu,
  Droplets,
  Hand,
  LocateFixed,
  MapPin,
  Moon,
  PartyPopper,
  Radar,
  RotateCcw,
  Scan,
  Send,
  Smile,
  Thermometer,
  Usb,
  Wifi,
} from 'lucide-react';
import { EXPRESSIONS, type ChatMessage, type ExpressionType, type RobotStatus, type SensorLogEntry } from '../types/treecko';
import { TreeckoCharacter } from './TreeckoCharacter';
import { OledPreview } from './OledPreview';
import { ChatPanel } from './ChatPanel';

interface DashboardViewProps {
  status: RobotStatus;
  serialConnected: boolean;
  serialPortLabel: string;
  messages: ChatMessage[];
  sensorLogs: SensorLogEntry[];
  onSelectFace: (expr: ExpressionType) => Promise<void>;
  onTriggerGreeting: (msg?: string) => Promise<void>;
  onServoCommand: (payload: {
    action?: 'set' | 'center' | 'scan';
    head_angle?: number;
    bottom_angle?: number;
  }) => Promise<void>;
  onUpdateOled: (payload: { enabled?: boolean; summary_text?: string }) => Promise<void>;
  onSendChat: (text: string) => Promise<void>;
  onClearChat: () => Promise<void>;
  onToggleSpeaker: () => Promise<void>;
  onFetchWeather: (payload: { location?: string; lat?: number; lon?: number }) => Promise<void>;
  onToggleLocationWeather: (enabled: boolean) => Promise<void>;
  onNavigateTab: (tab: 'face-studio' | 'live-camera' | 'serial-monitor' | 'settings') => void;
  onOpenWifiConnect: () => void;
  directLanConnected: boolean;
  directLanIp: string;
}

export function DashboardView({
  status,
  serialConnected,
  serialPortLabel,
  messages,
  sensorLogs,
  onSelectFace,
  onTriggerGreeting,
  onServoCommand,
  onUpdateOled,
  onSendChat,
  onClearChat,
  onToggleSpeaker,
  onFetchWeather,
  onToggleLocationWeather,
  onNavigateTab,
  onOpenWifiConnect,
  directLanConnected,
  directLanIp,
}: DashboardViewProps) {
  const { sensors, weather, esp32, servos, webcam, settings } = status;

  // Immediate local mirror of servo angles so slider dragging feels 0ms responsive
  const [liveHead, setLiveHead] = useState(servos.head_angle);
  const [liveBottom, setLiveBottom] = useState(servos.bottom_angle);
  const [oledText, setOledText] = useState(status.oled.summary_text || '');
  const [sendingOled, setSendingOled] = useState(false);
  const [locationInput, setLocationInput] = useState(settings.weather_location || '');
  const [fetchingWeather, setFetchingWeather] = useState(false);
  const [weatherErr, setWeatherErr] = useState<string | null>(null);

  const throttleTimerRef = useRef<number | null>(null);
  const pendingAnglesRef = useRef<{ head_angle: number; bottom_angle: number } | null>(null);
  const lastServoDragAtRef = useRef<number>(0);

  useEffect(() => {
    if (Date.now() - lastServoDragAtRef.current < 700) return;
    setLiveHead(servos.head_angle);
    setLiveBottom(servos.bottom_angle);
  }, [servos.head_angle, servos.bottom_angle]);

  useEffect(() => {
    setOledText(status.oled.summary_text || '');
  }, [status.oled.summary_text]);

  useEffect(() => {
    if (settings.weather_location) {
      setLocationInput(settings.weather_location);
    }
  }, [settings.weather_location]);

  useEffect(() => {
    return () => {
      if (throttleTimerRef.current !== null) {
        window.clearTimeout(throttleTimerRef.current);
      }
    };
  }, []);

  const pushLiveServoAngles = (nextHead: number, nextBottom: number, immediate = false) => {
    lastServoDragAtRef.current = Date.now();
    pendingAnglesRef.current = { head_angle: nextHead, bottom_angle: nextBottom };
    if (immediate) {
      if (throttleTimerRef.current !== null) {
        window.clearTimeout(throttleTimerRef.current);
        throttleTimerRef.current = null;
      }
      const payload = pendingAnglesRef.current;
      pendingAnglesRef.current = null;
      void onServoCommand({ action: 'set', ...payload });
      return;
    }

    if (throttleTimerRef.current === null) {
      throttleTimerRef.current = window.setTimeout(() => {
        throttleTimerRef.current = null;
        if (pendingAnglesRef.current) {
          const payload = pendingAnglesRef.current;
          pendingAnglesRef.current = null;
          void onServoCommand({ action: 'set', ...payload });
        }
      }, 90);
    }
  };

  const handleOledPush = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingOled(true);
    try {
      await onUpdateOled({ summary_text: oledText.trim() || 'Treecko Ready!' });
    } finally {
      setSendingOled(false);
    }
  };

  const handlePartyBounce = async () => {
    await onSelectFace('happy');
    await onUpdateOled({ summary_text: 'Party Bounce!' });
    await onServoCommand({
      action: 'set',
      head_angle: Math.max(0, settings.head_center_angle - 28),
      bottom_angle: Math.min(180, settings.bottom_center_angle + 25),
    });
    window.setTimeout(() => {
      void onServoCommand({
        action: 'set',
        head_angle: Math.min(180, settings.head_center_angle + 28),
        bottom_angle: Math.max(0, settings.bottom_center_angle - 25),
      });
    }, 360);
    window.setTimeout(() => {
      void onServoCommand({ action: 'center' });
    }, 760);
  };

  const handleSleepRoutine = async () => {
    await onSelectFace('sleepy');
    await onUpdateOled({ summary_text: 'Goodnight Zzz' });
    await onServoCommand({ action: 'center' });
  };

  const handleLocationWeatherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const city = locationInput.trim();
    if (!city) {
      setWeatherErr('Enter a city or town name (e.g. Chennai, Bangalore).');
      return;
    }
    setFetchingWeather(true);
    setWeatherErr(null);
    try {
      await onFetchWeather({ location: city });
    } catch (err) {
      setWeatherErr(err instanceof Error ? err.message : 'Unable to fetch location weather.');
    } finally {
      setFetchingWeather(false);
    }
  };

  const handleUseGpsWeather = () => {
    if (!navigator.geolocation) {
      setWeatherErr('Browser geolocation is unavailable.');
      return;
    }
    setFetchingWeather(true);
    setWeatherErr(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void onFetchWeather({
          lat: Number(pos.coords.latitude.toFixed(4)),
          lon: Number(pos.coords.longitude.toFixed(4)),
        })
          .catch((err) => {
            setWeatherErr(err instanceof Error ? err.message : 'Failed to fetch weather for GPS coordinates.');
          })
          .finally(() => setFetchingWeather(false));
      },
      (geoErr) => {
        setFetchingWeather(false);
        setWeatherErr(`GPS unavailable (${geoErr.message}). Enter city name instead.`);
      },
      { timeout: 6000 },
    );
  };

  const dhtLive = settings.dht11_enabled && sensors.dht_valid && sensors.temperature_c != null;
  const locLive =
    !dhtLive &&
    settings.location_weather_enabled &&
    weather?.temperature_c != null &&
    weather?.humidity_pct != null;
  const displayTemp = dhtLive ? sensors.temperature_c : locLive ? weather.temperature_c : null;
  const displayHum = dhtLive ? sensors.humidity_pct : locLive ? weather.humidity_pct : null;
  const climateSourceLabel = dhtLive
    ? 'DHT11 Live'
    : locLive
    ? `Location: ${weather.location_name || 'Auto'}`
    : !settings.dht11_enabled && !settings.location_weather_enabled
    ? 'Sensors & Location Off'
    : 'Waiting / Set Location';

  return (
    <div className="space-y-6">
      {/* Top 4-column Telemetry & Status Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
            <span>Room Temperature</span>
            <Thermometer className="h-4 w-4 text-[#102a5c] dark:text-cyan-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-[#0b1f44] dark:text-sky-50 tabular-nums">
              {displayTemp !== null ? `${displayTemp.toFixed(1)}°C` : '—'}
            </span>
            <span className="truncate text-xs text-[#475e84] dark:text-slate-400">
              {climateSourceLabel}
            </span>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
            <span>Room Humidity</span>
            <Droplets className="h-4 w-4 text-[#1d4ed8] dark:text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-[#0b1f44] dark:text-sky-50 tabular-nums">
              {displayHum !== null ? `${displayHum.toFixed(0)}%` : '—'}
            </span>
            <span className="truncate text-xs text-[#475e84] dark:text-slate-400">
              {dhtLive
                ? `Interval ${settings.temp_interval_sec}s`
                : locLive
                ? 'OLED Always Visible'
                : 'OLED Keeps T & H'}
            </span>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
            <span>Proximity &amp; PIR</span>
            <Radar className="h-4 w-4 text-[#102a5c] dark:text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-[#0b1f44] dark:text-sky-50 tabular-nums">
              {settings.ultrasonic_enabled && sensors.distance_cm !== null
                ? `${sensors.distance_cm.toFixed(1)} cm`
                : '—'}
            </span>
            <span className="text-xs text-[#475e84] dark:text-slate-400">
              PIR: {settings.pir_enabled ? (sensors.motion_detected ? 'Motion' : 'Idle') : 'Off'}
            </span>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
            <span>Current Emotion</span>
            <Smile className="h-4 w-4 text-[#102a5c] dark:text-cyan-300" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-semibold capitalize text-[#102a5c] dark:text-cyan-300">
              {status.expression}
              {status.expression_source === 'camera' ? ' · 100%' : ''}
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('face-studio')}
              className="text-xs font-semibold text-[#102a5c] dark:text-cyan-300 underline-offset-4 hover:underline whitespace-nowrap shrink-0"
            >
              Face Studio
            </button>
          </div>
        </div>
      </div>

      {/* Location Climate Fetch Bar */}
      <div className="glass-panel rounded-2xl px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MapPin className="h-4 w-4 text-[#102a5c] dark:text-cyan-300 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-[#0b1f44] dark:text-sky-50">
                Location Ambient Temp &amp; Humidity Sync
              </div>
              <div className="text-[11px] text-[#475e84] dark:text-slate-400">
                {weather?.location_name && weather.temperature_c !== null
                  ? `${weather.location_name}: ${weather.temperature_c.toFixed(1)}°C · ${weather.humidity_pct?.toFixed(0)}% (OLED always shows Temp & Humidity)`
                  : 'Fetch local temperature & humidity by city or GPS when DHT11 is offline. OLED always shows T & H.'}
              </div>
            </div>
          </div>

          <form onSubmit={(e) => void handleLocationWeatherSubmit(e)} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
              placeholder="City (e.g. Chennai)"
              aria-label="Location city name"
              className="h-8 w-44 rounded-lg border border-[#102a5c]/20 bg-white px-2.5 text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/75 dark:text-sky-50"
            />
            <button
              type="submit"
              disabled={fetchingWeather}
              className="h-8 rounded-lg bg-[#102a5c] px-3 text-xs font-semibold text-white hover:bg-[#163a7d] disabled:opacity-60 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
            >
              {fetchingWeather ? 'Fetching...' : 'Fetch'}
            </button>
            <button
              type="button"
              onClick={handleUseGpsWeather}
              disabled={fetchingWeather}
              className="flex h-8 items-center gap-1 rounded-lg border border-[#102a5c]/20 bg-white px-2.5 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-cyan-400/25 dark:bg-slate-900/70 dark:text-cyan-200 whitespace-nowrap shrink-0"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              <span>Use GPS</span>
            </button>
            <button
              type="button"
              onClick={() => void onToggleLocationWeather(!settings.location_weather_enabled)}
              className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                settings.location_weather_enabled
                  ? 'bg-[#102a5c] text-white dark:bg-emerald-500 dark:text-slate-950'
                  : 'bg-[#e2e8f0] text-[#0b1f44] dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              Location: {settings.location_weather_enabled ? 'ON' : 'OFF'}
            </button>
          </form>
        </div>
        {(weatherErr || weather?.error) && (
          <p className="mt-2 text-xs text-rose-700 dark:text-rose-300">
            {weatherErr || weather?.error}
          </p>
        )}
      </div>

      {/* Main Split: Center Companion Stage + Chat */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <div className="glass-panel flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0b1f44] dark:text-sky-50">
                Companion Stage &amp; OLED Mirror
              </h2>
              <p className="text-xs text-[#475e84] dark:text-slate-400">
                Source: <span className="capitalize font-medium">{status.expression_source}</span>
                {' · '}
                Every dashboard update syncs live to SSD1306 OLED
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onTriggerGreeting()}
              className="flex items-center gap-2 rounded-xl border border-[#102a5c] bg-[#102a5c] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#163a7d] dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-200 dark:hover:bg-emerald-500/25 whitespace-nowrap shrink-0"
            >
              <Hand className="h-4 w-4" />
              <span>Wave &amp; Greet</span>
            </button>
          </div>

          <div className="my-4 grid grid-cols-1 items-center gap-6 md:grid-cols-12">
            <div className="flex flex-col items-center md:col-span-7">
              <TreeckoCharacter
                expression={status.expression}
                headAngle={liveHead}
                bottomAngle={liveBottom}
                headCenter={settings.head_center_angle}
                bottomCenter={settings.bottom_center_angle}
                animationSpeed={settings.animation_speed}
                greetingActive={status.greeting.active}
                greetingMessage={status.greeting.message}
              />
              <div className="mt-1 flex items-center gap-3 text-[11px] font-mono tabular-nums text-[#475e84] dark:text-slate-400">
                <span>Head: {liveHead}°</span>
                <span aria-hidden="true">·</span>
                <span>Bottom: {liveBottom}°</span>
              </div>
            </div>

            <div className="space-y-3 md:col-span-5">
              <OledPreview
                status={status}
                directLanConnected={directLanConnected}
                serialConnected={serialConnected}
              />
              <form onSubmit={(e) => void handleOledPush(e)} className="flex gap-1.5">
                <input
                  type="text"
                  maxLength={32}
                  value={oledText}
                  onChange={(e) => setOledText(e.target.value)}
                  placeholder="Write to OLED..."
                  className="h-8 flex-1 rounded-lg border border-[#102a5c]/20 bg-white px-2.5 text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/75 dark:text-sky-50"
                />
                <button
                  type="submit"
                  disabled={sendingOled}
                  aria-label="Send text to OLED"
                  className="flex h-8 items-center gap-1 rounded-lg bg-[#102a5c] px-2.5 text-xs font-semibold text-white hover:bg-[#163a7d] dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
                >
                  <Send className="h-3 w-3" />
                  <span>OLED</span>
                </button>
              </form>
            </div>
          </div>

          {/* Quick 7-Face Selector + Companion Routines */}
          <div className="space-y-3 border-t border-[#102a5c]/15 dark:border-cyan-400/15 pt-4">
            <div className="flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
              <span>Quick Expression Sync (Updates Dashboard + ESP32 OLED)</span>
              <span className="font-mono tabular-nums">Speed {settings.animation_speed.toFixed(1)}x</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
              {EXPRESSIONS.map((item) => {
                const active = status.expression === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void onSelectFace(item.id)}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-cyan-400 dark:bg-cyan-500/20 dark:text-cyan-100'
                        : 'border-[#102a5c]/20 bg-white text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700/80 dark:bg-slate-900/50 dark:text-slate-300 dark:hover:border-cyan-400/40 dark:hover:text-sky-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-[#475e84] dark:text-slate-400 mr-1">Companion Routines:</span>
              <button
                type="button"
                onClick={() => void onServoCommand({ action: 'scan' })}
                className="flex items-center gap-1.5 rounded-lg border border-[#102a5c]/20 bg-white px-2.5 py-1.5 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-cyan-400/20 dark:bg-slate-900/60 dark:text-cyan-200 whitespace-nowrap shrink-0"
              >
                <Scan className="h-3.5 w-3.5" />
                <span>Look Around</span>
              </button>
              <button
                type="button"
                onClick={() => void handlePartyBounce()}
                className="flex items-center gap-1.5 rounded-lg border border-[#102a5c]/20 bg-white px-2.5 py-1.5 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-cyan-400/20 dark:bg-slate-900/60 dark:text-cyan-200 whitespace-nowrap shrink-0"
              >
                <PartyPopper className="h-3.5 w-3.5" />
                <span>Happy Bounce</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSleepRoutine()}
                className="flex items-center gap-1.5 rounded-lg border border-[#102a5c]/20 bg-white px-2.5 py-1.5 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-cyan-400/20 dark:bg-slate-900/60 dark:text-cyan-200 whitespace-nowrap shrink-0"
              >
                <Moon className="h-3.5 w-3.5" />
                <span>Sleep Mode</span>
              </button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5">
          <ChatPanel
            messages={messages}
            speakerEnabled={settings.speaker_enabled}
            onSend={onSendChat}
            onClear={onClearChat}
            onToggleSpeaker={onToggleSpeaker}
          />
        </div>
      </div>

      {/* Live Real-Time Head & Bottom Servo Control Deck */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#102a5c]/15 dark:border-cyan-400/15 pb-3.5">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-[#102a5c] dark:text-cyan-300" />
            <div>
              <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
                Live Head &amp; Bottom Servo Control
              </h3>
              <p className="text-xs text-[#475e84] dark:text-slate-400">
                Drag sliders for real-time on-screen motion, OLED status sync, and live ESP32/Uno SG90 actuation.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setLiveHead(settings.head_center_angle);
              setLiveBottom(settings.bottom_center_angle);
              void onServoCommand({ action: 'center' });
            }}
            className="flex items-center gap-1.5 rounded-xl border border-[#102a5c] bg-[#102a5c] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#163a7d] dark:border-cyan-400/35 dark:bg-cyan-500/20 dark:text-cyan-100 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Center Both Servos</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Head Pan Servo */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-sm font-semibold text-[#0b1f44] dark:text-sky-100">
                  Head Servo (GPIO 18 / Uno Pin 9)
                </span>
                <span className="ml-2 text-xs text-[#475e84] dark:text-slate-400">
                  Center {settings.head_center_angle}°
                </span>
              </div>
              <span className="font-mono text-lg font-bold text-[#102a5c] dark:text-cyan-300 tabular-nums">
                {liveHead}°
              </span>
            </div>

            <input
              type="range"
              min={0}
              max={180}
              value={liveHead}
              aria-label="Head servo angle"
              onChange={(e) => {
                const angle = Number(e.target.value);
                setLiveHead(angle);
                pushLiveServoAngles(angle, liveBottom, false);
              }}
              onMouseUp={(e) => {
                const angle = Number((e.target as HTMLInputElement).value);
                pushLiveServoAngles(angle, liveBottom, true);
              }}
              onTouchEnd={(e) => {
                const angle = Number((e.target as HTMLInputElement).value);
                pushLiveServoAngles(angle, liveBottom, true);
              }}
              className="w-full accent-[#102a5c] dark:accent-cyan-400 cursor-pointer"
            />

            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Left 45°', angle: 45 },
                { label: `Center ${settings.head_center_angle}°`, angle: settings.head_center_angle },
                { label: 'Right 135°', angle: 135 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setLiveHead(preset.angle);
                    pushLiveServoAngles(preset.angle, liveBottom, true);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    liveHead === preset.angle
                      ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-cyan-400 dark:bg-cyan-500/20 dark:text-cyan-100'
                      : 'border-[#102a5c]/20 bg-white text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Bottom Base Servo */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-sm font-semibold text-[#0b1f44] dark:text-sky-100">
                  Bottom Base Servo (GPIO 19 / Uno Pin 10)
                </span>
                <span className="ml-2 text-xs text-[#475e84] dark:text-slate-400">
                  Center {settings.bottom_center_angle}°
                </span>
              </div>
              <span className="font-mono text-lg font-bold text-[#102a5c] dark:text-emerald-300 tabular-nums">
                {liveBottom}°
              </span>
            </div>

            <input
              type="range"
              min={0}
              max={180}
              value={liveBottom}
              aria-label="Bottom servo angle"
              onChange={(e) => {
                const angle = Number(e.target.value);
                setLiveBottom(angle);
                pushLiveServoAngles(liveHead, angle, false);
              }}
              onMouseUp={(e) => {
                const angle = Number((e.target as HTMLInputElement).value);
                pushLiveServoAngles(liveHead, angle, true);
              }}
              onTouchEnd={(e) => {
                const angle = Number((e.target as HTMLInputElement).value);
                pushLiveServoAngles(liveHead, angle, true);
              }}
              className="w-full accent-[#102a5c] dark:accent-emerald-400 cursor-pointer"
            />

            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Left 45°', angle: 45 },
                { label: `Center ${settings.bottom_center_angle}°`, angle: settings.bottom_center_angle },
                { label: 'Right 135°', angle: 135 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setLiveBottom(preset.angle);
                    pushLiveServoAngles(liveHead, preset.angle, true);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    liveBottom === preset.angle
                      ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-emerald-400 dark:bg-emerald-500/20 dark:text-emerald-100'
                      : 'border-[#102a5c]/20 bg-white text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Hardware Connection Matrix */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[#0b1f44] dark:text-sky-50">ESP32 Wi-Fi</span>
            <Wifi
              className={`h-4 w-4 ${
                esp32.online || directLanConnected
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-[#64748b] dark:text-slate-500'
              }`}
            />
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                esp32.online || directLanConnected ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <span
              className={
                esp32.online || directLanConnected
                  ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                  : 'text-amber-700 dark:text-amber-200 font-medium'
              }
            >
              {directLanConnected
                ? `Direct LAN (${directLanIp})`
                : esp32.online
                ? `Online (${esp32.ip_address ?? 'LAN'})`
                : 'Offline / Waiting'}
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenWifiConnect}
              className="rounded-lg bg-[#102a5c] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#163a7d] dark:bg-cyan-500/20 dark:text-cyan-200 dark:border dark:border-cyan-400/35 dark:hover:bg-cyan-500/30 whitespace-nowrap shrink-0"
            >
              {esp32.online || directLanConnected ? 'Wi-Fi Settings' : 'Connect Wi-Fi'}
            </button>
            <span className="text-[11px] text-[#475e84] dark:text-slate-400 font-mono tabular-nums truncate">
              {esp32.rssi ? `${esp32.rssi} dBm` : settings.wifi_ssid}
            </span>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[#0b1f44] dark:text-sky-50">USB Serial</span>
            <Usb
              className={`h-4 w-4 ${
                serialConnected ? 'text-[#102a5c] dark:text-cyan-400' : 'text-[#64748b] dark:text-slate-500'
              }`}
            />
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                serialConnected ? 'bg-[#102a5c] dark:bg-cyan-400' : 'bg-slate-400 dark:bg-slate-500'
              }`}
            />
            <span
              className={
                serialConnected
                  ? 'text-[#102a5c] dark:text-cyan-300 font-medium'
                  : 'text-[#475e84] dark:text-slate-300'
              }
            >
              {serialConnected ? `Connected (${serialPortLabel})` : 'Disconnected'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('serial-monitor')}
            className="mt-2.5 text-xs font-semibold text-[#102a5c] dark:text-cyan-300 hover:underline"
          >
            Manage USB Serial ({settings.serial_baud_rate} baud)
          </button>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[#0b1f44] dark:text-sky-50">Webcam Vision</span>
            <Camera
              className={`h-4 w-4 ${
                webcam.active ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#64748b] dark:text-slate-500'
              }`}
            />
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                webcam.active ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-500'
              }`}
            />
            <span
              className={
                webcam.active
                  ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                  : 'text-[#475e84] dark:text-slate-300'
              }
            >
              {webcam.active
                ? `Active · ${webcam.faces_detected} face(s)${webcam.last_emotion ? ` · ${webcam.last_emotion}` : ''}`
                : 'Standby'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('live-camera')}
            className="mt-2.5 text-xs font-semibold text-[#102a5c] dark:text-cyan-300 hover:underline"
          >
            Open Live Camera ({settings.auto_emotion_mode ? 'Auto-Sync ON' : 'Manual'})
          </button>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[#0b1f44] dark:text-sky-50">OLED Display Sync</span>
            <Activity className="h-4 w-4 text-[#102a5c] dark:text-cyan-400" />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="font-medium text-[#0b1f44] dark:text-sky-100">
              {status.oled.enabled ? 'Enabled (0x3C)' : 'Disabled'}
            </span>
            <span className="font-mono tabular-nums text-[#475e84] dark:text-slate-400">
              Sync #{status.oled.sync_seq}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onUpdateOled({ enabled: !status.oled.enabled })}
            className="mt-2.5 text-xs font-semibold text-[#102a5c] dark:text-cyan-300 hover:underline"
          >
            {status.oled.enabled ? 'Turn OLED OFF' : 'Turn OLED ON'}
          </button>
        </div>
      </div>

      {/* Real SQLite Sensor Log History */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#102a5c]/15 dark:border-cyan-400/15 pb-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
              Recent Hardware Sensor History
            </h3>
            <p className="text-xs text-[#475e84] dark:text-slate-400">
              Live telemetry logged from ESP32 &amp; Arduino Uno in SQLite
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#475e84] dark:text-slate-400">
            {sensorLogs.length} entries
          </span>
        </div>

        {sensorLogs.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#475e84] dark:text-slate-400">
            No sensor readings logged yet. Connect your ESP32 over Wi-Fi to see live DHT11 temperature, humidity, ultrasonic distance, and PIR motion history here.
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#102a5c]/10 dark:border-slate-800 text-[#475e84] dark:text-slate-400">
                  <th className="py-2 pr-4 font-medium">Recorded Time</th>
                  <th className="py-2 pr-4 font-medium text-right">Temp (°C)</th>
                  <th className="py-2 pr-4 font-medium text-right">Humidity (%)</th>
                  <th className="py-2 pr-4 font-medium text-right">Distance (cm)</th>
                  <th className="py-2 font-medium text-right">PIR Motion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#102a5c]/10 dark:divide-slate-800/70 font-mono tabular-nums text-[#0b1f44] dark:text-slate-200">
                {sensorLogs.slice(0, 8).map((row) => (
                  <tr key={row.id} className="hover:bg-[#102a5c]/5 dark:hover:bg-cyan-500/5">
                    <td className="py-2 pr-4 font-sans text-[#475e84] dark:text-slate-400">
                      {new Date(row.recorded_at).toLocaleTimeString()}
                    </td>
                    <td className="py-2 pr-4 text-right">
                      {row.temperature_c !== null ? `${row.temperature_c.toFixed(1)}°C` : '—'}
                    </td>
                    <td className="py-2 pr-4 text-right">
                      {row.humidity_pct !== null ? `${row.humidity_pct.toFixed(0)}%` : '—'}
                    </td>
                    <td className="py-2 pr-4 text-right">
                      {row.distance_cm !== null ? `${row.distance_cm.toFixed(1)} cm` : '—'}
                    </td>
                    <td className="py-2 text-right font-sans">
                      {row.motion_detected ? 'Detected' : 'Idle'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
