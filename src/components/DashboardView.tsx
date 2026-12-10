import {
  Camera,
  Cpu,
  Droplets,
  Hand,
  Radar,
  RotateCcw,
  Smile,
  Thermometer,
  Usb,
  Wifi,
} from 'lucide-react';
import { EXPRESSIONS, type ChatMessage, type ExpressionType, type RobotStatus } from '../types/treecko';
import { TreeckoCharacter } from './TreeckoCharacter';
import { OledPreview } from './OledPreview';
import { ChatPanel } from './ChatPanel';

interface DashboardViewProps {
  status: RobotStatus;
  serialConnected: boolean;
  serialPortLabel: string;
  messages: ChatMessage[];
  onSelectFace: (expr: ExpressionType) => Promise<void>;
  onTriggerGreeting: () => Promise<void>;
  onServoCommand: (payload: { action?: 'set' | 'center'; head_angle?: number; bottom_angle?: number }) => Promise<void>;
  onSendChat: (text: string) => Promise<void>;
  onClearChat: () => Promise<void>;
  onToggleSpeaker: () => Promise<void>;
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
  onSelectFace,
  onTriggerGreeting,
  onServoCommand,
  onSendChat,
  onClearChat,
  onToggleSpeaker,
  onNavigateTab,
  onOpenWifiConnect,
  directLanConnected,
  directLanIp,
}: DashboardViewProps) {
  const { sensors, esp32, servos, webcam, settings } = status;

  return (
    <div className="space-y-6">
      {/* Top 4-column Telemetry & Hardware Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Temperature Card */}
        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
            <span>DHT11 Temperature</span>
            <Thermometer className="h-4 w-4 text-[#102a5c] dark:text-cyan-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-[#0b1f44] dark:text-sky-50 tabular-nums">
              {settings.dht11_enabled && sensors.dht_valid && sensors.temperature_c !== null
                ? `${sensors.temperature_c.toFixed(1)}°C`
                : '—'}
            </span>
            <span className="text-xs text-[#475e84] dark:text-slate-400">
              {!settings.dht11_enabled
                ? 'Disabled in Settings'
                : sensors.dht_valid
                ? 'Live reading'
                : 'Waiting for ESP32'}
            </span>
          </div>
        </div>

        {/* Humidity Card */}
        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
            <span>DHT11 Humidity</span>
            <Droplets className="h-4 w-4 text-[#1d4ed8] dark:text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-[#0b1f44] dark:text-sky-50 tabular-nums">
              {settings.dht11_enabled && sensors.dht_valid && sensors.humidity_pct !== null
                ? `${sensors.humidity_pct.toFixed(0)}%`
                : '—'}
            </span>
            <span className="text-xs text-[#475e84] dark:text-slate-400">
              {!settings.dht11_enabled
                ? 'Disabled in Settings'
                : sensors.dht_valid
                ? `Interval ${settings.temp_interval_sec}s`
                : 'Waiting for ESP32'}
            </span>
          </div>
        </div>

        {/* Proximity & PIR Sensor Status */}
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

        {/* Current Emotion Card */}
        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
            <span>Current Emotion</span>
            <Smile className="h-4 w-4 text-[#102a5c] dark:text-cyan-300" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-semibold capitalize text-[#102a5c] dark:text-cyan-300">
              {status.expression}
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('face-studio')}
              className="text-xs font-semibold text-[#102a5c] dark:text-cyan-300 underline-offset-4 hover:underline whitespace-nowrap shrink-0"
            >
              Open Face Studio
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Center Companion Character + Chat & Hardware Controls */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Left/Center Companion Stage (7 cols) */}
        <div className="glass-panel flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0b1f44] dark:text-sky-50">
                Companion Stage
              </h2>
              <p className="text-xs text-[#475e84] dark:text-slate-400">
                Synchronized live with ESP32 OLED · Source: {status.expression_source}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onTriggerGreeting()}
              className="flex items-center gap-2 rounded-xl border border-[#102a5c] bg-[#102a5c] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#163a7d] dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-200 dark:hover:bg-emerald-500/25 whitespace-nowrap shrink-0"
            >
              <Hand className="h-4 w-4" />
              <span>Trigger 2s Greeting</span>
            </button>
          </div>

          <div className="my-4 grid grid-cols-1 items-center gap-6 md:grid-cols-12">
            <div className="flex justify-center md:col-span-7">
              <TreeckoCharacter
                expression={status.expression}
                headAngle={servos.head_angle}
                bottomAngle={servos.bottom_angle}
                headCenter={settings.head_center_angle}
                bottomCenter={settings.bottom_center_angle}
                animationSpeed={settings.animation_speed}
                greetingActive={status.greeting.active}
                greetingMessage={status.greeting.message}
              />
            </div>
            <div className="md:col-span-5">
              <OledPreview status={status} />
            </div>
          </div>

          {/* Quick 7-Face Selector */}
          <div className="border-t border-[#102a5c]/15 dark:border-cyan-400/15 pt-4">
            <div className="mb-2.5 flex items-center justify-between text-xs text-[#475e84] dark:text-slate-400">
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
          </div>
        </div>

        {/* Right Column: Treecko Assistant Chat (5 cols) */}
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

      {/* Bottom Hardware & Connection Matrix */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {/* ESP32 Wi-Fi Status */}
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
                ? `Connected Direct (${directLanIp})`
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

        {/* USB Serial Status */}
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
            className="mt-2 text-xs font-semibold text-[#102a5c] dark:text-cyan-300 hover:underline"
          >
            Manage USB Serial ({settings.serial_baud_rate} baud)
          </button>
        </div>

        {/* Webcam Status */}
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
              {webcam.active ? `Active · ${webcam.faces_detected} face(s)` : 'Standby'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('live-camera')}
            className="mt-2 text-xs font-semibold text-[#102a5c] dark:text-cyan-300 hover:underline"
          >
            {settings.auto_emotion_mode ? 'Auto Emotion: ON' : 'Open Live Camera'}
          </button>
        </div>

        {/* Servo Status & Quick Controls */}
        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[#0b1f44] dark:text-sky-50">SG90 Servos</span>
            <Cpu className="h-4 w-4 text-[#102a5c] dark:text-cyan-400" />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs font-mono tabular-nums text-[#0b1f44] dark:text-slate-300">
            <span>Head: {servos.head_angle}°</span>
            <span>Bottom: {servos.bottom_angle}°</span>
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onServoCommand({ action: 'center' })}
              className="flex items-center gap-1 rounded-lg border border-[#102a5c] bg-[#102a5c] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#163a7d] dark:border-cyan-400/25 dark:bg-slate-900/70 dark:text-cyan-200 dark:hover:bg-cyan-500/15 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Center</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void onServoCommand({
                  action: 'set',
                  head_angle: Math.max(0, settings.head_center_angle - 30),
                })
              }
              className="rounded-lg border border-[#102a5c]/25 bg-white px-2 py-1 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:border-cyan-400/40 whitespace-nowrap shrink-0"
            >
              -30°
            </button>
            <button
              type="button"
              onClick={() =>
                void onServoCommand({
                  action: 'set',
                  head_angle: Math.min(180, settings.head_center_angle + 30),
                })
              }
              className="rounded-lg border border-[#102a5c]/25 bg-white px-2 py-1 text-xs font-medium text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:border-cyan-400/40 whitespace-nowrap shrink-0"
            >
              +30°
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
