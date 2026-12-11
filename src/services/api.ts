import type { ChatMessage, ExpressionType, RobotSettings, RobotStatus, SensorLogEntry } from '../types/treecko';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }
      throw new Error('Unexpected non-JSON response from backend.');
    }
  }

  if (!res.ok) {
    throw new Error(String(parsed.error || `Request failed (${res.status})`));
  }
  return parsed as T;
}

export interface Esp32DirectStatus {
  online: boolean;
  device_id?: string;
  ip?: string;
  rssi?: number;
  temperature?: number | null;
  humidity?: number | null;
  dht_valid?: boolean;
  distance_cm?: number | null;
  motion_detected?: boolean;
  current_face?: ExpressionType;
  head_angle?: number;
  bottom_angle?: number;
}

export const api = {
  getStatus: () => request<RobotStatus>('/api/status'),

  setFace: (expression: ExpressionType, source = 'dashboard') =>
    request<{ ok: boolean; expression: ExpressionType; sync_seq: number; status: RobotStatus }>(
      '/api/face',
      {
        method: 'POST',
        body: JSON.stringify({ expression, source }),
      },
    ),

  triggerGreeting: (message = 'Vanakkam! Hello!', duration_ms = 2000, trigger = 'manual') =>
    request<{ ok: boolean; status: RobotStatus }>('/api/greeting', {
      method: 'POST',
      body: JSON.stringify({ message, duration_ms, trigger }),
    }),

  controlServo: (payload: { action?: 'set' | 'center' | 'scan'; head_angle?: number; bottom_angle?: number }) =>
    request<{ ok: boolean; status: RobotStatus }>('/api/servo', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  controlOled: (payload: { enabled?: boolean; summary_text?: string }) =>
    request<{ ok: boolean; status: RobotStatus }>('/api/oled', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Gemini-powered answer for questions outside the preset list
  askAi: async (question: string): Promise<string> => {
    const res = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    });
    const j = (await res.json().catch(() => ({}))) as { answer?: string; error?: string };
    if (!res.ok || !j.answer) throw new Error(j.error || `AI request failed (HTTP ${res.status})`);
    return j.answer;
  },

  // Server-side text-to-speech (MP3) used when the browser has no speech voices
  fetchTtsAudio: async (text: string): Promise<Blob> => {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      let msg = `Cloud voice failed (HTTP ${res.status})`;
      try {
        const j = (await res.json()) as { error?: string };
        if (j.error) msg = j.error;
      } catch {
        /* ignore */
      }
      throw new Error(msg);
    }
    return res.blob();
  },

  getChatHistory: () => request<{ messages: ChatMessage[] }>('/api/chat'),

  sendChatMessage: (message: string) =>
    request<{
      ok: boolean;
      user_message: ChatMessage;
      bot_message: ChatMessage;
      status: RobotStatus;
    }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),

  clearChatHistory: () =>
    request<{ ok: boolean }>('/api/chat', {
      method: 'DELETE',
    }),

  getSettings: () => request<{ settings: RobotSettings }>('/api/settings'),

  updateSettings: (partial: Partial<RobotSettings>) =>
    request<{ ok: boolean; settings: RobotSettings; status: RobotStatus }>('/api/settings', {
      method: 'POST',
      body: JSON.stringify(partial),
    }),

  resetSettings: () =>
    request<{ ok: boolean; settings: RobotSettings; status: RobotStatus }>('/api/settings/reset', {
      method: 'POST',
    }),

  sendEmotionUpdate: (payload: {
    webcam_active: boolean;
    faces_detected: number;
    detected_emotion: ExpressionType | null;
    confidence?: number;
    force_apply?: boolean;
    engine?: string;
  }) =>
    request<{ ok: boolean; status: RobotStatus }>('/api/emotion', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSensorHistory: () => request<{ logs: SensorLogEntry[] }>('/api/sensors/history'),

  fetchLocationWeather: (payload: { location?: string; lat?: number; lon?: number }) =>
    request<{ ok: boolean; weather: RobotStatus['weather']; status: RobotStatus }>(
      '/api/weather/fetch',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  pushEsp32SensorsToBackend: (payload: {
    device_id?: string;
    ip?: string;
    temperature?: number | null;
    humidity?: number | null;
    dht_valid?: boolean;
    distance_cm?: number | null;
    motion_detected?: boolean;
  }) =>
    request<Record<string, unknown>>('/api/esp32/sensors', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  fetchDirectEsp32Status: async (esp32Ip: string): Promise<Esp32DirectStatus> => {
    const cleanIp = esp32Ip.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(`http://${cleanIp}/status`, { signal: controller.signal });
      if (!res.ok) throw new Error(`ESP32 returned HTTP ${res.status}`);
      return (await res.json()) as Esp32DirectStatus;
    } finally {
      window.clearTimeout(timer);
    }
  },

  sendDirectEsp32Cmd: async (
    esp32Ip: string,
    cmd: {
      face?: ExpressionType;
      greet?: boolean;
      head?: number;
      bottom?: number;
      oled?: boolean;
      summary?: string;
    },
  ): Promise<void> => {
    const cleanIp = esp32Ip.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    const params = new URLSearchParams();
    if (cmd.face) params.set('face', cmd.face);
    if (cmd.greet) params.set('greet', '1');
    if (cmd.head !== undefined) params.set('head', String(cmd.head));
    if (cmd.bottom !== undefined) params.set('bottom', String(cmd.bottom));
    if (cmd.oled !== undefined) params.set('oled', cmd.oled ? '1' : '0');
    if (cmd.summary !== undefined) params.set('summary', cmd.summary);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    try {
      await fetch(`http://${cleanIp}/cmd?${params.toString()}`, {
        method: 'GET',
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timer);
    }
  },
};
