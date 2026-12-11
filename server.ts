import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  addChatMessage,
  clearChatHistory,
  getChatHistory,
  getSensorLogs,
  getSettings,
  initDatabase,
  logSensorReading,
  resetSettings,
  updateSettings,
} from './server/database.ts';
import { generateChatbotReply } from './server/chatbot.ts';
import type { ExpressionType, RobotStatus } from './src/types/treecko.ts';

const VALID_EXPRESSIONS = new Set<ExpressionType>([
  'neutral',
  'happy',
  'sad',
  'angry',
  'lovely',
  'surprised',
  'sleepy',
]);

const ESP32_OFFLINE_TIMEOUT_MS = 10000;
const GREETING_COOLDOWN_MS = 6000;

initDatabase();
const initialSettings = getSettings();

const state: RobotStatus = {
  expression: 'neutral',
  previous_expression: 'neutral',
  expression_source: 'startup',
  greeting: {
    active: false,
    message: '',
    expires_at: null,
    trigger: null,
  },
  sensors: {
    temperature_c: null,
    humidity_pct: null,
    dht_valid: false,
    distance_cm: null,
    motion_detected: false,
    last_sensor_at: null,
  },
  weather: {
    enabled: initialSettings.location_weather_enabled,
    location_name: initialSettings.weather_location || null,
    latitude: initialSettings.weather_lat,
    longitude: initialSettings.weather_lon,
    temperature_c: null,
    humidity_pct: null,
    fetched_at: null,
    source: 'none',
    error: null,
  },
  servos: {
    head_angle: initialSettings.head_center_angle,
    bottom_angle: initialSettings.bottom_center_angle,
    auto_scan_active: initialSettings.servo_auto_scan,
    last_command_at: null,
    command_seq: 1,
  },
  oled: {
    enabled: initialSettings.oled_enabled,
    summary_text: 'Treecko Ready!',
    last_synced_at: new Date().toISOString(),
    sync_seq: 1,
  },
  esp32: {
    online: false,
    device_id: null,
    ip_address: null,
    rssi: null,
    firmware_version: null,
    last_heartbeat_at: null,
  },
  webcam: {
    active: false,
    faces_detected: 0,
    last_emotion: null,
    engine: 'browser-canvas',
  },
  settings: initialSettings,
  server_time: new Date().toISOString(),
};

let lastGreetingTriggerMs = 0;

function refreshTransientState(): RobotStatus {
  const nowMs = Date.now();
  if (state.greeting.active && state.greeting.expires_at !== null && nowMs >= state.greeting.expires_at) {
    state.greeting.active = false;
    state.greeting.message = '';
    state.greeting.expires_at = null;
    state.greeting.trigger = null;
    state.expression = state.previous_expression;
    state.expression_source = 'greeting-revert';
    state.oled.sync_seq += 1;
    state.oled.last_synced_at = new Date().toISOString();
  }

  if (state.esp32.last_heartbeat_at) {
    const hbTime = Date.parse(state.esp32.last_heartbeat_at);
    state.esp32.online = !Number.isNaN(hbTime) && nowMs - hbTime < ESP32_OFFLINE_TIMEOUT_MS;
  } else {
    state.esp32.online = false;
  }

  state.settings = getSettings();
  state.oled.enabled = state.settings.oled_enabled;
  state.servos.auto_scan_active = state.settings.servo_auto_scan;
  state.weather.enabled = state.settings.location_weather_enabled;
  state.server_time = new Date().toISOString();
  return state;
}

function buildEsp32CommandPayload() {
  refreshTransientState();
  const useDht = state.settings.dht11_enabled && state.sensors.dht_valid && state.sensors.temperature_c !== null;
  const useWeather =
    !useDht &&
    state.settings.location_weather_enabled &&
    state.weather.temperature_c !== null &&
    state.weather.humidity_pct !== null;
  const ambientTemp = useDht
    ? state.sensors.temperature_c
    : useWeather
    ? state.weather.temperature_c
    : state.sensors.temperature_c ?? state.weather.temperature_c;
  const ambientHum = useDht
    ? state.sensors.humidity_pct
    : useWeather
    ? state.weather.humidity_pct
    : state.sensors.humidity_pct ?? state.weather.humidity_pct;

  return {
    ok: true,
    desired_face: state.expression,
    oled_enabled: state.settings.oled_enabled,
    oled_summary: state.oled.summary_text,
    sync_seq: state.oled.sync_seq,
    greeting_active: state.greeting.active,
    greeting_message: state.greeting.message,
    head_angle: state.servos.head_angle,
    bottom_angle: state.servos.bottom_angle,
    servo_command_seq: state.servos.command_seq,
    servo_auto_scan: state.settings.servo_auto_scan,
    head_center: state.settings.head_center_angle,
    bottom_center: state.settings.bottom_center_angle,
    dht11_enabled: state.settings.dht11_enabled,
    pir_enabled: state.settings.pir_enabled,
    ultrasonic_enabled: state.settings.ultrasonic_enabled,
    ultrasonic_threshold_cm: state.settings.ultrasonic_threshold_cm,
    temp_interval_sec: state.settings.temp_interval_sec,
    animation_speed: state.settings.animation_speed,
    ambient_temp: ambientTemp,
    ambient_hum: ambientHum,
    ambient_valid: ambientTemp !== null && ambientHum !== null,
  };
}

async function fetchOpenMeteoWeather(opts: {
  location?: string;
  lat?: number;
  lon?: number;
}): Promise<RobotStatus['weather']> {
  const settings = getSettings();
  let lat = typeof opts.lat === 'number' && Number.isFinite(opts.lat) ? opts.lat : settings.weather_lat;
  let lon = typeof opts.lon === 'number' && Number.isFinite(opts.lon) ? opts.lon : settings.weather_lon;
  let resolvedName = (opts.location ?? settings.weather_location ?? '').trim();

  if (opts.location && opts.location.trim()) {
    const q = encodeURIComponent(opts.location.trim());
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${q}&count=1&language=en&format=json`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!geoRes.ok) {
      throw new Error(`Location lookup failed (${geoRes.status})`);
    }
    const geoJson = (await geoRes.json()) as {
      results?: Array<{ name: string; country?: string; admin1?: string; latitude: number; longitude: number }>;
    };
    const match = geoJson.results?.[0];
    if (!match) {
      throw new Error(`Location '${opts.location.trim()}' was not found.`);
    }
    lat = Number(match.latitude.toFixed(4));
    lon = Number(match.longitude.toFixed(4));
    resolvedName = [match.name, match.admin1, match.country].filter(Boolean).slice(0, 2).join(', ');
  } else if (lat !== null && lon !== null && !resolvedName) {
    try {
      const revRes = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`,
        {
          headers: { 'User-Agent': 'TreeckoBot/1.0' },
          signal: AbortSignal.timeout(3500),
        },
      );
      if (revRes.ok) {
        const revJson = (await revRes.json()) as {
          address?: { city?: string; town?: string; village?: string; state?: string; country?: string };
        };
        const place =
          revJson.address?.city ||
          revJson.address?.town ||
          revJson.address?.village ||
          revJson.address?.state;
        if (place) {
          resolvedName = [place, revJson.address?.country].filter(Boolean).join(', ');
        }
      }
    } catch {
      // Fallback to coordinate label below
    }
    if (!resolvedName) {
      resolvedName = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
    }
  }

  if (lat === null || lon === null) {
    throw new Error('Enter a city name or click Use GPS to set your location.');
  }

  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m&timezone=auto`;
  const wRes = await fetch(weatherUrl, { signal: AbortSignal.timeout(5000) });
  if (!wRes.ok) {
    throw new Error(`Weather API returned HTTP ${wRes.status}`);
  }
  const wJson = (await wRes.json()) as {
    current?: { temperature_2m?: number; relative_humidity_2m?: number };
  };
  const temp = wJson.current?.temperature_2m;
  const hum = wJson.current?.relative_humidity_2m;
  if (typeof temp !== 'number' || typeof hum !== 'number') {
    throw new Error('Weather API response missing temperature or humidity.');
  }

  updateSettings({
    weather_location: resolvedName,
    weather_lat: lat,
    weather_lon: lon,
  });

  state.weather = {
    enabled: getSettings().location_weather_enabled,
    location_name: resolvedName || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
    latitude: lat,
    longitude: lon,
    temperature_c: Number(temp.toFixed(1)),
    humidity_pct: Number(hum.toFixed(0)),
    fetched_at: new Date().toISOString(),
    source: 'open-meteo',
    error: null,
  };
  state.oled.sync_seq += 1;
  state.oled.last_synced_at = new Date().toISOString();
  return state.weather;
}

function triggerGreeting(message: string, durationMs = 2000, trigger = 'manual'): void {
  const safeDuration = Math.max(500, Math.min(8000, durationMs));
  if (!state.greeting.active) {
    state.previous_expression = state.expression;
  }
  state.greeting = {
    active: true,
    message: message.slice(0, 64),
    expires_at: Date.now() + safeDuration,
    trigger,
  };
  state.expression = 'happy';
  state.expression_source = `greeting:${trigger}`;
  state.oled.summary_text = message.slice(0, 20);
  state.oled.sync_seq += 1;
  state.oled.last_synced_at = new Date().toISOString();
  lastGreetingTriggerMs = Date.now();
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '1mb' }));

  // Simple CORS headers for local LAN ESP32 & browser clients
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'treecko-bot',
      runtime: 'express-sqlite-mirror',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/status', (_req, res) => {
    res.json(refreshTransientState());
  });

  app.post('/api/esp32/heartbeat', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    state.esp32 = {
      online: true,
      device_id: typeof body.device_id === 'string' ? body.device_id : 'esp32-treecko-01',
      ip_address: typeof body.ip === 'string' ? body.ip : req.ip || null,
      rssi: typeof body.rssi === 'number' ? body.rssi : state.esp32.rssi,
      firmware_version:
        typeof body.firmware_version === 'string' ? body.firmware_version : '1.0.0',
      last_heartbeat_at: new Date().toISOString(),
    };
    if (typeof body.head_angle === 'number' && !state.servos.last_command_at) {
      state.servos.head_angle = Math.max(0, Math.min(180, Math.round(body.head_angle)));
    }
    if (typeof body.bottom_angle === 'number' && !state.servos.last_command_at) {
      state.servos.bottom_angle = Math.max(0, Math.min(180, Math.round(body.bottom_angle)));
    }
    res.json(buildEsp32CommandPayload());
  });

  app.post('/api/esp32/sensors', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const settings = getSettings();

    const temp =
      typeof body.temperature === 'number' && Number.isFinite(body.temperature)
        ? Number(body.temperature.toFixed(1))
        : null;
    const hum =
      typeof body.humidity === 'number' && Number.isFinite(body.humidity)
        ? Number(body.humidity.toFixed(1))
        : null;
    const dhtValid = Boolean(body.dht_valid ?? (temp !== null && hum !== null));
    const distance =
      typeof body.distance_cm === 'number' && Number.isFinite(body.distance_cm) && body.distance_cm >= 0
        ? Number(body.distance_cm.toFixed(1))
        : null;
    const motion = Boolean(body.motion_detected);

    state.esp32.online = true;
    state.esp32.last_heartbeat_at = new Date().toISOString();
    if (typeof body.ip === 'string') {
      state.esp32.ip_address = body.ip;
    }

    state.sensors = {
      temperature_c: settings.dht11_enabled && dhtValid ? temp : state.sensors.temperature_c,
      humidity_pct: settings.dht11_enabled && dhtValid ? hum : state.sensors.humidity_pct,
      dht_valid: settings.dht11_enabled ? dhtValid : false,
      distance_cm: settings.ultrasonic_enabled ? distance : null,
      motion_detected: settings.pir_enabled ? motion : false,
      last_sensor_at: new Date().toISOString(),
    };

    logSensorReading(temp, hum, distance, motion);

    // Trigger ~2-second greeting on PIR motion or Ultrasonic proximity within threshold
    const nowMs = Date.now();
    const proximityHit =
      settings.ultrasonic_enabled &&
      distance !== null &&
      distance > 1 &&
      distance <= settings.ultrasonic_threshold_cm;
    const motionHit = settings.pir_enabled && motion;

    if ((proximityHit || motionHit) && nowMs - lastGreetingTriggerMs > GREETING_COOLDOWN_MS) {
      const triggerSource = proximityHit ? 'ultrasonic' : 'pir';
      const msg = proximityHit
        ? `Hi! Object at ${distance?.toFixed(0)}cm`
        : 'Motion detected! Hi!';
      triggerGreeting(msg, 2000, triggerSource);
    }

    res.json(buildEsp32CommandPayload());
  });

  app.post('/api/face', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const expr = String(body.expression ?? '').toLowerCase() as ExpressionType;
    const source = typeof body.source === 'string' ? body.source : 'dashboard';

    if (!VALID_EXPRESSIONS.has(expr)) {
      res.status(400).json({ error: `Invalid expression '${expr}'. Must be one of: ${Array.from(VALID_EXPRESSIONS).join(', ')}` });
      return;
    }

    state.greeting.active = false;
    state.greeting.expires_at = null;
    state.previous_expression = state.expression;
    state.expression = expr;
    state.expression_source = source;
    state.oled.summary_text = `Face: ${expr.charAt(0).toUpperCase()}${expr.slice(1)}`;
    state.oled.sync_seq += 1;
    state.oled.last_synced_at = new Date().toISOString();

    res.json({
      ok: true,
      expression: state.expression,
      sync_seq: state.oled.sync_seq,
      status: refreshTransientState(),
    });
  });

  app.post('/api/greeting', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const message = typeof body.message === 'string' && body.message.trim()
      ? body.message.trim()
      : 'Vanakkam! Hello!';
    const durationMs = typeof body.duration_ms === 'number' ? body.duration_ms : 2000;
    const trigger = typeof body.trigger === 'string' ? body.trigger : 'manual';

    triggerGreeting(message, durationMs, trigger);
    res.json({
      ok: true,
      greeting: state.greeting,
      status: refreshTransientState(),
    });
  });

  app.post('/api/servo', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const settings = getSettings();
    const action = typeof body.action === 'string' ? body.action : 'set';

    if (action === 'center') {
      state.servos.head_angle = settings.head_center_angle;
      state.servos.bottom_angle = settings.bottom_center_angle;
      state.oled.summary_text = `Centered H:${state.servos.head_angle} B:${state.servos.bottom_angle}`;
    } else if (action === 'scan') {
      state.servos.head_angle = Math.max(0, settings.head_center_angle - 30);
      state.oled.summary_text = 'Head Scan Active';
    } else {
      if (typeof body.head_angle === 'number' && Number.isFinite(body.head_angle)) {
        state.servos.head_angle = Math.max(0, Math.min(180, Math.round(body.head_angle)));
      }
      if (typeof body.bottom_angle === 'number' && Number.isFinite(body.bottom_angle)) {
        state.servos.bottom_angle = Math.max(0, Math.min(180, Math.round(body.bottom_angle)));
      }
      state.oled.summary_text = `Servo H:${state.servos.head_angle} B:${state.servos.bottom_angle}`;
    }

    state.servos.last_command_at = new Date().toISOString();
    state.servos.command_seq += 1;
    state.oled.sync_seq += 1;
    state.oled.last_synced_at = new Date().toISOString();

    res.json({
      ok: true,
      servos: state.servos,
      status: refreshTransientState(),
    });
  });

  app.get('/api/sensors/history', (_req, res) => {
    res.json({ logs: getSensorLogs(20) });
  });

  app.post('/api/oled', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.enabled === 'boolean') {
      updateSettings({ oled_enabled: body.enabled });
    }
    if (typeof body.summary_text === 'string') {
      state.oled.summary_text = body.summary_text.slice(0, 64);
    }
    state.oled.sync_seq += 1;
    state.oled.last_synced_at = new Date().toISOString();

    res.json({
      ok: true,
      oled: state.oled,
      status: refreshTransientState(),
    });
  });

  app.get('/api/chat', (_req, res) => {
    res.json({ messages: getChatHistory(60) });
  });

  app.post('/api/chat', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }

    const currentStatus = refreshTransientState();
    const userMsg = addChatMessage('user', message, 'user_input', null);
    const botOutput = generateChatbotReply(message, currentStatus);
    const botMsg = addChatMessage(
      'bot',
      botOutput.reply,
      botOutput.intent,
      botOutput.suggested_expression,
    );

    if (botOutput.trigger_greeting) {
      triggerGreeting(botOutput.oled_summary, 2000, 'chatbot');
    } else if (botOutput.suggested_expression) {
      state.previous_expression = state.expression;
      state.expression = botOutput.suggested_expression;
      state.expression_source = 'chatbot';
    }

    state.oled.summary_text = botOutput.oled_summary;
    state.oled.sync_seq += 1;
    state.oled.last_synced_at = new Date().toISOString();

    res.json({
      ok: true,
      user_message: userMsg,
      bot_message: botMsg,
      status: refreshTransientState(),
    });
  });

  app.delete('/api/chat', (_req, res) => {
    clearChatHistory();
    res.json({ ok: true });
  });

  app.get('/api/settings', (_req, res) => {
    res.json({ settings: getSettings() });
  });

  app.post('/api/weather/fetch', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const location = typeof body.location === 'string' ? body.location : undefined;
    const lat = typeof body.lat === 'number' ? body.lat : undefined;
    const lon = typeof body.lon === 'number' ? body.lon : undefined;
    try {
      const weather = await fetchOpenMeteoWeather({ location, lat, lon });
      res.json({ ok: true, weather, status: refreshTransientState() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch location weather.';
      state.weather.error = message;
      res.status(400).json({ ok: false, error: message, status: refreshTransientState() });
    }
  });

  app.post('/api/settings', (req, res) => {
    const updated = updateSettings((req.body ?? {}) as Record<string, unknown>);
    state.settings = updated;
    state.oled.enabled = updated.oled_enabled;
    state.servos.auto_scan_active = updated.servo_auto_scan;
    state.weather.enabled = updated.location_weather_enabled;
    state.weather.location_name = updated.weather_location || state.weather.location_name;
    state.oled.sync_seq += 1;
    state.servos.command_seq += 1;
    res.json({ ok: true, settings: updated, status: refreshTransientState() });
  });

  app.post('/api/settings/reset', (_req, res) => {
    const reset = resetSettings();
    state.settings = reset;
    state.servos.head_angle = reset.head_center_angle;
    state.servos.bottom_angle = reset.bottom_center_angle;
    state.weather.enabled = reset.location_weather_enabled;
    state.oled.sync_seq += 1;
    state.servos.command_seq += 1;
    res.json({ ok: true, settings: reset, status: refreshTransientState() });
  });

  app.post('/api/emotion', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const settings = getSettings();
    state.webcam.active = body.webcam_active !== undefined ? Boolean(body.webcam_active) : true;
    if (typeof body.faces_detected === 'number') {
      state.webcam.faces_detected = Math.max(0, Math.round(body.faces_detected));
    }
    if (typeof body.engine === 'string') {
      state.webcam.engine = body.engine;
    }

    const detected = typeof body.detected_emotion === 'string'
      ? (body.detected_emotion.toLowerCase() as ExpressionType)
      : null;
    const confidence = typeof body.confidence === 'number' ? Math.round(body.confidence) : 100;

    if (!state.webcam.active || state.webcam.faces_detected === 0 || !detected || !VALID_EXPRESSIONS.has(detected)) {
      state.webcam.last_emotion = null;
    } else {
      state.webcam.last_emotion = detected;
      const shouldApply = body.force_apply === true || settings.auto_emotion_mode;
      if (shouldApply) {
        const nextSummary =
          detected === 'happy' && confidence >= 95
            ? 'Happy 100% :D'
            : `Cam: ${detected.charAt(0).toUpperCase()}${detected.slice(1)}`;
        if (state.expression !== detected || state.oled.summary_text !== nextSummary) {
          state.previous_expression = state.expression;
          state.expression = detected;
          state.expression_source = 'camera';
          state.oled.summary_text = nextSummary;
          state.oled.sync_seq += 1;
          state.oled.last_synced_at = new Date().toISOString();
        }
      }
    }

    res.json({ ok: true, status: refreshTransientState() });
  });

  // Vite dev middleware in development, static dist serving in production
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const distPath = path.resolve(__dirname, 'dist');

  if (process.env.NODE_ENV === 'production' && fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Treecko Bot server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Treecko Bot server:', err);
  process.exit(1);
});
