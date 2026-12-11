import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import type { ChatMessage, ColorMode, ExpressionType, RobotSettings, ThemeId } from '../src/types/treecko.ts';

export const DEFAULT_SETTINGS: RobotSettings = {
  wifi_ssid: 'YOUR_WIFI_SSID',
  wifi_password: 'YOUR_WIFI_PASSWORD',
  backend_url: 'http://192.168.1.100:5000',
  oled_enabled: true,
  webcam_enabled: true,
  dht11_enabled: true,
  location_weather_enabled: true,
  weather_location: '',
  weather_lat: null,
  weather_lon: null,
  pir_enabled: true,
  ultrasonic_enabled: true,
  servo_auto_scan: true,
  speaker_enabled: true,
  auto_emotion_mode: true,
  serial_baud_rate: 115200,
  temp_interval_sec: 5,
  ultrasonic_threshold_cm: 35,
  head_center_angle: 90,
  bottom_center_angle: 90,
  animation_speed: 1.0,
  theme: 'dark-blue-cyan',
  color_mode: 'dark',
};

const DB_PATH = path.resolve(process.cwd(), 'treecko.db');
const db = new DatabaseSync(DB_PATH);

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender TEXT NOT NULL CHECK (sender IN ('user', 'bot')),
      text TEXT NOT NULL,
      intent TEXT NOT NULL,
      expression_suggested TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sensor_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      temperature_c REAL,
      humidity_pct REAL,
      distance_cm REAL,
      motion_detected INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL
    );
  `);

  const insertStmt = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insertStmt.run(key, JSON.stringify(value));
  }
}

export function getSettings(): RobotSettings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    try {
      merged[row.key] = JSON.parse(row.value);
    } catch {
      merged[row.key] = row.value;
    }
  }
  return {
    wifi_ssid: String(merged.wifi_ssid ?? DEFAULT_SETTINGS.wifi_ssid),
    wifi_password: String(merged.wifi_password ?? DEFAULT_SETTINGS.wifi_password),
    backend_url: String(merged.backend_url ?? DEFAULT_SETTINGS.backend_url),
    oled_enabled: Boolean(merged.oled_enabled),
    webcam_enabled: Boolean(merged.webcam_enabled),
    dht11_enabled: Boolean(merged.dht11_enabled),
    location_weather_enabled: merged.location_weather_enabled !== false,
    weather_location: String(merged.weather_location ?? DEFAULT_SETTINGS.weather_location),
    weather_lat: typeof merged.weather_lat === 'number' && Number.isFinite(merged.weather_lat) ? merged.weather_lat : null,
    weather_lon: typeof merged.weather_lon === 'number' && Number.isFinite(merged.weather_lon) ? merged.weather_lon : null,
    pir_enabled: Boolean(merged.pir_enabled),
    ultrasonic_enabled: Boolean(merged.ultrasonic_enabled),
    servo_auto_scan: Boolean(merged.servo_auto_scan),
    speaker_enabled: Boolean(merged.speaker_enabled),
    auto_emotion_mode: Boolean(merged.auto_emotion_mode),
    serial_baud_rate: Number(merged.serial_baud_rate) || 115200,
    temp_interval_sec: Math.max(2, Math.min(120, Number(merged.temp_interval_sec) || 5)),
    ultrasonic_threshold_cm: Math.max(5, Math.min(250, Number(merged.ultrasonic_threshold_cm) || 35)),
    head_center_angle: Math.max(0, Math.min(180, Number(merged.head_center_angle) ?? 90)),
    bottom_center_angle: Math.max(0, Math.min(180, Number(merged.bottom_center_angle) ?? 90)),
    animation_speed: Number(merged.animation_speed) || 1.0,
    theme: (['dark-blue-cyan', 'midnight-emerald', 'deep-obsidian'].includes(String(merged.theme))
      ? String(merged.theme)
      : 'dark-blue-cyan') as ThemeId,
    color_mode: (merged.color_mode === 'light' ? 'light' : 'dark') as ColorMode,
  };
}

export function updateSettings(partial: Partial<RobotSettings>): RobotSettings {
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  const current = getSettings();
  const next: RobotSettings = { ...current };

  if (partial.wifi_ssid !== undefined) next.wifi_ssid = String(partial.wifi_ssid).slice(0, 64);
  if (partial.wifi_password !== undefined) next.wifi_password = String(partial.wifi_password).slice(0, 64);
  if (partial.backend_url !== undefined) next.backend_url = String(partial.backend_url).slice(0, 200);
  if (partial.oled_enabled !== undefined) next.oled_enabled = Boolean(partial.oled_enabled);
  if (partial.webcam_enabled !== undefined) next.webcam_enabled = Boolean(partial.webcam_enabled);
  if (partial.dht11_enabled !== undefined) next.dht11_enabled = Boolean(partial.dht11_enabled);
  if (partial.location_weather_enabled !== undefined) {
    next.location_weather_enabled = Boolean(partial.location_weather_enabled);
  }
  if (partial.weather_location !== undefined) {
    next.weather_location = String(partial.weather_location).slice(0, 100);
  }
  if (partial.weather_lat !== undefined) {
    next.weather_lat =
      typeof partial.weather_lat === 'number' && Number.isFinite(partial.weather_lat)
        ? Number(partial.weather_lat.toFixed(4))
        : null;
  }
  if (partial.weather_lon !== undefined) {
    next.weather_lon =
      typeof partial.weather_lon === 'number' && Number.isFinite(partial.weather_lon)
        ? Number(partial.weather_lon.toFixed(4))
        : null;
  }
  if (partial.pir_enabled !== undefined) next.pir_enabled = Boolean(partial.pir_enabled);
  if (partial.ultrasonic_enabled !== undefined) next.ultrasonic_enabled = Boolean(partial.ultrasonic_enabled);
  if (partial.servo_auto_scan !== undefined) next.servo_auto_scan = Boolean(partial.servo_auto_scan);
  if (partial.speaker_enabled !== undefined) next.speaker_enabled = Boolean(partial.speaker_enabled);
  if (partial.auto_emotion_mode !== undefined) next.auto_emotion_mode = Boolean(partial.auto_emotion_mode);
  if (partial.serial_baud_rate !== undefined) next.serial_baud_rate = Number(partial.serial_baud_rate) || 115200;
  if (partial.temp_interval_sec !== undefined) {
    next.temp_interval_sec = Math.max(2, Math.min(120, Math.round(Number(partial.temp_interval_sec) || 5)));
  }
  if (partial.ultrasonic_threshold_cm !== undefined) {
    next.ultrasonic_threshold_cm = Math.max(5, Math.min(250, Math.round(Number(partial.ultrasonic_threshold_cm) || 35)));
  }
  if (partial.head_center_angle !== undefined) {
    next.head_center_angle = Math.max(0, Math.min(180, Math.round(Number(partial.head_center_angle))));
  }
  if (partial.bottom_center_angle !== undefined) {
    next.bottom_center_angle = Math.max(0, Math.min(180, Math.round(Number(partial.bottom_center_angle))));
  }
  if (partial.animation_speed !== undefined) {
    next.animation_speed = Math.max(0.5, Math.min(2.0, Number(partial.animation_speed) || 1.0));
  }
  if (partial.theme !== undefined && ['dark-blue-cyan', 'midnight-emerald', 'deep-obsidian'].includes(partial.theme)) {
    next.theme = partial.theme;
  }
  if (partial.color_mode === 'light' || partial.color_mode === 'dark') {
    next.color_mode = partial.color_mode;
  }

  for (const [key, value] of Object.entries(next)) {
    upsert.run(key, JSON.stringify(value));
  }
  return next;
}

export function resetSettings(): RobotSettings {
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    upsert.run(key, JSON.stringify(value));
  }
  return getSettings();
}

export function addChatMessage(
  sender: 'user' | 'bot',
  text: string,
  intent: string,
  expressionSuggested: ExpressionType | null = null,
): ChatMessage {
  const createdAt = new Date().toISOString();
  const res = db
    .prepare(
      'INSERT INTO chat_history (sender, text, intent, expression_suggested, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(sender, text, intent, expressionSuggested, createdAt);

  return {
    id: Number(res.lastInsertRowid),
    sender,
    text,
    intent,
    expression_suggested: expressionSuggested,
    created_at: createdAt,
  };
}

export function getChatHistory(limit = 50): ChatMessage[] {
  const rows = db
    .prepare(
      'SELECT id, sender, text, intent, expression_suggested, created_at FROM chat_history ORDER BY id DESC LIMIT ?',
    )
    .all(limit) as unknown as ChatMessage[];
  return rows.reverse();
}

export function clearChatHistory(): void {
  db.exec('DELETE FROM chat_history');
}

export function logSensorReading(
  temperatureC: number | null,
  humidityPct: number | null,
  distanceCm: number | null,
  motionDetected: boolean,
): void {
  db.prepare(
    'INSERT INTO sensor_logs (temperature_c, humidity_pct, distance_cm, motion_detected, recorded_at) VALUES (?, ?, ?, ?, ?)',
  ).run(temperatureC, humidityPct, distanceCm, motionDetected ? 1 : 0, new Date().toISOString());
}

export function getSensorLogs(limit = 20): {
  id: number;
  temperature_c: number | null;
  humidity_pct: number | null;
  distance_cm: number | null;
  motion_detected: number;
  recorded_at: string;
}[] {
  const rows = db
    .prepare(
      'SELECT id, temperature_c, humidity_pct, distance_cm, motion_detected, recorded_at FROM sensor_logs ORDER BY id DESC LIMIT ?',
    )
    .all(limit) as unknown as {
    id: number;
    temperature_c: number | null;
    humidity_pct: number | null;
    distance_cm: number | null;
    motion_detected: number;
    recorded_at: string;
  }[];
  return rows;
}

