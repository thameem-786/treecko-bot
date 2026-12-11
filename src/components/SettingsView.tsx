import { useEffect, useState } from 'react';
import { Check, Copy, LocateFixed, MapPin, Moon, RotateCcw, Save, Sliders, Sun } from 'lucide-react';
import type { ColorMode, RobotSettings, RobotStatus, ThemeId } from '../types/treecko';

interface SettingsViewProps {
  status: RobotStatus;
  onSaveSettings: (partial: Partial<RobotSettings>) => Promise<void>;
  onResetSettings: () => Promise<void>;
  onServoCommand: (payload: { action?: 'set' | 'center'; head_angle?: number; bottom_angle?: number }) => Promise<void>;
  onFetchWeather: (payload: { location?: string; lat?: number; lon?: number }) => Promise<void>;
}

const BAUD_OPTIONS = [9600, 19200, 38400, 57600, 115200, 230400];

export function SettingsView({
  status,
  onSaveSettings,
  onResetSettings,
  onServoCommand,
  onFetchWeather,
}: SettingsViewProps) {
  const [form, setForm] = useState<RobotSettings>(status.settings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [fetchingWeather, setFetchingWeather] = useState(false);
  const [weatherMsg, setWeatherMsg] = useState<string | null>(null);

  useEffect(() => {
    setForm(status.settings);
  }, [status.settings]);

  const handleToggle = async (key: keyof RobotSettings, val: boolean) => {
    setForm((prev) => ({ ...prev, [key]: val }));
    await onSaveSettings({ [key]: val } as Partial<RobotSettings>);
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings(form);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const firmwareSnippet = `const char* WIFI_SSID     = "${form.wifi_ssid}";
const char* WIFI_PASSWORD = "${form.wifi_password}";
String BACKEND_URL        = "${form.backend_url}";`;

  const copySnippet = () => {
    void navigator.clipboard?.writeText(firmwareSnippet);
    setCopiedSnippet(true);
    window.setTimeout(() => setCopiedSnippet(false), 1800);
  };

  const toggleItems: { key: keyof RobotSettings; label: string; desc: string }[] = [
    { key: 'oled_enabled', label: 'OLED Display', desc: 'Enable SSD1306 128x64 I2C rendering on ESP32.' },
    { key: 'webcam_enabled', label: 'Webcam Module', desc: 'Allow browser webcam stream in Live Camera tab.' },
    { key: 'dht11_enabled', label: 'DHT11 Sensor', desc: 'Read room temperature & humidity from ESP32 GPIO 4.' },
    { key: 'location_weather_enabled', label: 'Location Weather (T & H)', desc: 'Fetch city/GPS temp & humidity on Dashboard. OLED always shows T & H.' },
    { key: 'pir_enabled', label: 'PIR Motion Sensor', desc: 'Trigger 2-second greeting when motion is detected.' },
    { key: 'ultrasonic_enabled', label: 'HC-SR04 Ultrasonic', desc: 'Trigger greeting when object enters threshold distance.' },
    { key: 'servo_auto_scan', label: 'Head Servo 30s Auto Scan', desc: 'Rotate head +/-30° every 30s and return to center.' },
    { key: 'speaker_enabled', label: 'Spoken Assistant (TTS)', desc: 'Speak Treecko Assistant replies via Speech Synthesis.' },
    { key: 'auto_emotion_mode', label: 'Auto Emotion Mode', desc: 'Sync webcam detected face (Happy 100%) to dashboard & OLED.' },
  ];

  return (
    <form onSubmit={(e) => void handleSaveAll(e)} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#0b1f44] dark:text-sky-50">
            System &amp; Hardware Settings
          </h2>
          <p className="text-xs text-[#475e84] dark:text-slate-400">
            All settings persist in SQLite and synchronize directly to the frontend and ESP32.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void onResetSettings()}
            className="flex items-center gap-1.5 rounded-xl border border-[#102a5c]/20 bg-white px-3.5 py-2 text-xs font-medium text-[#102a5c] hover:border-rose-500/50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:border-rose-400/40 dark:hover:text-rose-200 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Defaults</span>
          </button>

          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 rounded-xl bg-[#102a5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a7d] dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
          >
            {savedNotice ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            <span>{savedNotice ? 'Saved' : 'Save Settings'}</span>
          </button>
        </div>
      </div>

      {/* Wi-Fi & Backend URL + Hardware Switches */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="glass-panel space-y-4 rounded-2xl p-5 sm:p-6 lg:col-span-5">
          <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
            ESP32 Wi-Fi &amp; Backend URL
          </h3>

          <div>
            <label className="mb-1 block text-xs text-[#475e84] dark:text-slate-300">Wi-Fi SSID</label>
            <input
              type="text"
              value={form.wifi_ssid}
              onChange={(e) => setForm({ ...form, wifi_ssid: e.target.value })}
              className="h-9 w-full rounded-xl border border-[#102a5c]/20 bg-white px-3 text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/75 dark:text-sky-50 dark:focus:border-cyan-400"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#475e84] dark:text-slate-300">Wi-Fi Password</label>
            <input
              type="password"
              value={form.wifi_password}
              onChange={(e) => setForm({ ...form, wifi_password: e.target.value })}
              className="h-9 w-full rounded-xl border border-[#102a5c]/20 bg-white px-3 text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/75 dark:text-sky-50 dark:focus:border-cyan-400"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#475e84] dark:text-slate-300">
              Backend URL for ESP32 (Use LAN IP on Ubuntu, never localhost)
            </label>
            <input
              type="text"
              value={form.backend_url}
              onChange={(e) => setForm({ ...form, backend_url: e.target.value })}
              placeholder="http://192.168.1.100:5000"
              className="h-9 w-full rounded-xl border border-[#102a5c]/20 bg-white px-3 font-mono text-xs text-[#102a5c] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/75 dark:text-cyan-200 dark:focus:border-cyan-400"
            />
          </div>

          <div className="rounded-xl border border-[#102a5c]/20 dark:border-slate-800 bg-[#0b1f44] dark:bg-slate-950/80 p-3">
            <div className="mb-1.5 flex items-center justify-between text-[11px] text-blue-200 dark:text-slate-400">
              <span>Firmware Snippet (TreeckoBot.ino)</span>
              <button
                type="button"
                onClick={copySnippet}
                className="flex items-center gap-1 text-cyan-300 hover:underline"
              >
                {copiedSnippet ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedSnippet ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="overflow-x-auto font-mono text-[11px] text-emerald-300">
              {firmwareSnippet}
            </pre>
          </div>
        </div>

        {/* Functional Module Toggles */}
        <div className="glass-panel rounded-2xl p-5 sm:p-6 lg:col-span-7">
          <h3 className="font-display mb-4 text-base font-semibold text-[#0b1f44] dark:text-sky-50">
            Hardware &amp; Companion Modules
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {toggleItems.map((item) => {
              const active = Boolean(form[item.key]);
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#102a5c]/15 bg-[#f8fafc] p-3.5 dark:border-cyan-400/15 dark:bg-slate-900/55"
                >
                  <div>
                    <div className="text-sm font-medium text-[#0b1f44] dark:text-sky-50">{item.label}</div>
                    <div className="text-xs text-[#475e84] dark:text-slate-400">{item.desc}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggle(item.key, !active)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#102a5c] text-white dark:bg-cyan-500 dark:text-slate-950'
                        : 'bg-[#e2e8f0] text-[#0b1f44] dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {active ? 'ON' : 'OFF'}
                  </button>
                </div>
              );
            })}
          </div>
          <div className="mt-4 rounded-xl border border-[#102a5c]/15 bg-[#f8fafc] p-4 dark:border-cyan-400/15 dark:bg-slate-900/55">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0b1f44] dark:text-sky-50">
                <MapPin className="h-4 w-4 text-[#102a5c] dark:text-cyan-300" />
                <span>Location Ambient Weather</span>
              </div>
              <span className="font-mono text-xs text-[#475e84] dark:text-slate-400 tabular-nums">
                {status.weather?.temperature_c != null && status.weather?.humidity_pct != null
                  ? `${status.weather.location_name || 'Saved'}: ${status.weather.temperature_c.toFixed(1)}°C · ${status.weather.humidity_pct.toFixed(0)}%`
                  : 'No location fetched yet'}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <input
                type="text"
                value={form.weather_location}
                onChange={(e) => setForm({ ...form, weather_location: e.target.value })}
                placeholder="City / Town (e.g. Chennai, Bangalore)"
                className="h-9 flex-1 min-w-[180px] rounded-xl border border-[#102a5c]/20 bg-white px-3 text-xs text-[#0b1f44] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/75 dark:text-sky-50"
              />
              <button
                type="button"
                disabled={fetchingWeather}
                onClick={async () => {
                  setFetchingWeather(true);
                  setWeatherMsg(null);
                  try {
                    await onFetchWeather({ location: form.weather_location });
                    setWeatherMsg('Location weather updated & synced to OLED.');
                  } catch (err) {
                    setWeatherMsg(err instanceof Error ? err.message : 'Unable to fetch location.');
                  } finally {
                    setFetchingWeather(false);
                  }
                }}
                className="h-9 rounded-xl bg-[#102a5c] px-3.5 text-xs font-semibold text-white hover:bg-[#163a7d] dark:bg-cyan-500 dark:text-slate-950 whitespace-nowrap shrink-0"
              >
                {fetchingWeather ? 'Fetching...' : 'Fetch City'}
              </button>
              <button
                type="button"
                disabled={fetchingWeather}
                onClick={() => {
                  if (!navigator.geolocation) {
                    setWeatherMsg('Geolocation not supported in this browser.');
                    return;
                  }
                  setFetchingWeather(true);
                  setWeatherMsg(null);
                  navigator.geolocation.getCurrentPosition(
                    (pos) => {
                      void onFetchWeather({
                        lat: Number(pos.coords.latitude.toFixed(4)),
                        lon: Number(pos.coords.longitude.toFixed(4)),
                      })
                        .then(() => setWeatherMsg('GPS location synced to Dashboard & OLED.'))
                        .catch((err) => setWeatherMsg(err instanceof Error ? err.message : 'GPS fetch failed.'))
                        .finally(() => setFetchingWeather(false));
                    },
                    (geoErr) => {
                      setFetchingWeather(false);
                      setWeatherMsg(`GPS error: ${geoErr.message}`);
                    },
                    { timeout: 6000 },
                  );
                }}
                className="flex h-9 items-center gap-1.5 rounded-xl border border-[#102a5c]/20 bg-white px-3 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-cyan-400/25 dark:bg-slate-950/75 dark:text-cyan-200 whitespace-nowrap shrink-0"
              >
                <LocateFixed className="h-3.5 w-3.5" />
                <span>Use GPS</span>
              </button>
            </div>
            {weatherMsg && (
              <p className="mt-2 text-xs text-[#102a5c] dark:text-cyan-300">{weatherMsg}</p>
            )}
          </div>
        </div>
      </div>

      {/* Intervals, Servo Calibration & Appearance */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="glass-panel space-y-4 rounded-2xl p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#102a5c] dark:text-cyan-300" />
            <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
              Sensor Intervals, Serial &amp; Appearance
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[#475e84] dark:text-slate-300">
                DHT11 Refresh Interval (seconds)
              </label>
              <input
                type="number"
                min={2}
                max={120}
                value={form.temp_interval_sec}
                onChange={(e) => setForm({ ...form, temp_interval_sec: Number(e.target.value) })}
                className="h-9 w-full rounded-xl border border-[#102a5c]/20 bg-white px-3 font-mono text-xs text-[#0b1f44] dark:border-cyan-400/20 dark:bg-slate-950/75 dark:text-sky-50"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#475e84] dark:text-slate-300">
                Ultrasonic Distance Threshold (cm)
              </label>
              <input
                type="number"
                min={5}
                max={250}
                value={form.ultrasonic_threshold_cm}
                onChange={(e) =>
                  setForm({ ...form, ultrasonic_threshold_cm: Number(e.target.value) })
                }
                className="h-9 w-full rounded-xl border border-[#102a5c]/20 bg-white px-3 font-mono text-xs text-[#0b1f44] dark:border-cyan-400/20 dark:bg-slate-950/75 dark:text-sky-50"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#475e84] dark:text-slate-300">
                Default Serial Baud Rate
              </label>
              <select
                value={form.serial_baud_rate}
                onChange={(e) => setForm({ ...form, serial_baud_rate: Number(e.target.value) })}
                className="h-9 w-full rounded-xl border border-[#102a5c]/20 bg-white px-3 font-mono text-xs text-[#0b1f44] dark:border-cyan-400/20 dark:bg-slate-950/75 dark:text-sky-50"
              >
                {BAUD_OPTIONS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#475e84] dark:text-slate-300">
                Animation Speed ({form.animation_speed.toFixed(1)}x)
              </label>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.1}
                value={form.animation_speed}
                onChange={(e) => {
                  const speed = Number(e.target.value);
                  setForm({ ...form, animation_speed: speed });
                  void onSaveSettings({ animation_speed: speed });
                }}
                className="mt-2 w-full accent-[#102a5c] dark:accent-cyan-400"
              />
            </div>
          </div>

          {/* Light / Dark Mode Switch */}
          <div>
            <label className="mb-2 block text-xs text-[#475e84] dark:text-slate-300">
              Dashboard Mode (White + Dark Blue Light Mode / Dark Glass Mode)
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'light', label: 'Light Mode (White & Dark Blue)', icon: Sun },
                  { id: 'dark', label: 'Dark Mode (Navy & Cyan)', icon: Moon },
                ] as { id: ColorMode; label: string; icon: typeof Sun }[]
              ).map((m) => {
                const Icon = m.icon;
                const active = form.color_mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setForm({ ...form, color_mode: m.id });
                      void onSaveSettings({ color_mode: m.id });
                    }}
                    className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-cyan-400 dark:bg-cyan-500/20 dark:text-cyan-100'
                        : 'border-[#102a5c]/20 bg-white text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dark Mode Palette Variant */}
          <div>
            <label className="mb-2 block text-xs text-[#475e84] dark:text-slate-300">
              Dark Mode Accent Palette
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'dark-blue-cyan', label: 'Dark Blue Cyan' },
                  { id: 'midnight-emerald', label: 'Midnight Emerald' },
                  { id: 'deep-obsidian', label: 'Deep Obsidian' },
                ] as { id: ThemeId; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setForm({ ...form, theme: t.id });
                    void onSaveSettings({ theme: t.id });
                  }}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    form.theme === t.id
                      ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-cyan-400 dark:bg-cyan-500/20 dark:text-cyan-100'
                      : 'border-[#102a5c]/20 bg-white text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Servo Calibration */}
        <div className="glass-panel space-y-4 rounded-2xl p-5 sm:p-6 lg:col-span-6">
          <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
            SG90 Servo Calibration &amp; Live Test
          </h3>
          <p className="text-xs text-[#475e84] dark:text-slate-400">
            Set neutral center angles for Head (GPIO 18) and Bottom (GPIO 19). Test live movement below.
          </p>

          <div className="space-y-4">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-[#0b1f44] dark:text-slate-300">Head Servo Center Angle (GPIO 18)</span>
                <span className="font-mono tabular-nums font-medium text-[#102a5c] dark:text-cyan-300">
                  {form.head_center_angle}°
                </span>
              </div>
              <input
                type="range"
                min={30}
                max={150}
                value={form.head_center_angle}
                onChange={(e) => setForm({ ...form, head_center_angle: Number(e.target.value) })}
                className="w-full accent-[#102a5c] dark:accent-cyan-400"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-[#0b1f44] dark:text-slate-300">Bottom Servo Center Angle (GPIO 19)</span>
                <span className="font-mono tabular-nums font-medium text-[#102a5c] dark:text-cyan-300">
                  {form.bottom_center_angle}°
                </span>
              </div>
              <input
                type="range"
                min={30}
                max={150}
                value={form.bottom_center_angle}
                onChange={(e) => setForm({ ...form, bottom_center_angle: Number(e.target.value) })}
                className="w-full accent-[#102a5c] dark:accent-cyan-400"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2 border-t border-[#102a5c]/15 dark:border-cyan-400/15 pt-4">
            <button
              type="button"
              onClick={() =>
                void onServoCommand({
                  action: 'set',
                  head_angle: form.head_center_angle,
                  bottom_angle: form.bottom_center_angle,
                })
              }
              className="rounded-xl border border-[#102a5c] bg-[#102a5c] px-3 py-2 text-xs font-medium text-white hover:bg-[#163a7d] dark:border-cyan-400/35 dark:bg-cyan-500/15 dark:text-cyan-200 dark:hover:bg-cyan-500/25 whitespace-nowrap shrink-0"
            >
              Move to Center
            </button>
            <button
              type="button"
              onClick={() =>
                void onServoCommand({
                  action: 'set',
                  head_angle: Math.max(0, form.head_center_angle - 30),
                })
              }
              className="rounded-xl border border-[#102a5c]/20 bg-white px-3 py-2 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:border-cyan-400/40 whitespace-nowrap shrink-0"
            >
              Test Head Left (-30°)
            </button>
            <button
              type="button"
              onClick={() =>
                void onServoCommand({
                  action: 'set',
                  head_angle: Math.min(180, form.head_center_angle + 30),
                })
              }
              className="rounded-xl border border-[#102a5c]/20 bg-white px-3 py-2 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:border-cyan-400/40 whitespace-nowrap shrink-0"
            >
              Test Head Right (+30°)
            </button>
            <button
              type="button"
              onClick={() =>
                void onServoCommand({
                  action: 'set',
                  bottom_angle: Math.min(180, form.bottom_center_angle + 25),
                })
              }
              className="rounded-xl border border-[#102a5c]/20 bg-white px-3 py-2 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:border-cyan-400/40 whitespace-nowrap shrink-0"
            >
              Test Bottom React
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
