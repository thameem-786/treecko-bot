export type ExpressionType =
  | 'neutral'
  | 'happy'
  | 'sad'
  | 'angry'
  | 'lovely'
  | 'surprised'
  | 'sleepy';

export const EXPRESSIONS: {
  id: ExpressionType;
  label: string;
  description: string;
  oledTag: string;
}[] = [
  {
    id: 'neutral',
    label: 'Neutral',
    description: 'Calm watchful cyan eyes with natural blinking.',
    oledTag: 'NEUTRAL',
  },
  {
    id: 'happy',
    label: 'Happy',
    description: 'Cheerful curved eyes with joyful bounce and blink.',
    oledTag: 'HAPPY',
  },
  {
    id: 'sad',
    label: 'Sad',
    description: 'Droopy eyes with animated falling tear drops.',
    oledTag: 'SAD',
  },
  {
    id: 'angry',
    label: 'Angry',
    description: 'Furrowed brows and sharp glowing visor eyes.',
    oledTag: 'ANGRY',
  },
  {
    id: 'lovely',
    label: 'Lovely',
    description: 'Warm heart-shaped eyes with floating heart sparks.',
    oledTag: 'LOVELY',
  },
  {
    id: 'surprised',
    label: 'Surprised',
    description: 'Wide dilated pupils and startled mouth animation.',
    oledTag: 'SURPRISED',
  },
  {
    id: 'sleepy',
    label: 'Sleepy',
    description: 'Half-closed drowsy lids with drifting Zzz animation.',
    oledTag: 'SLEEPY',
  },
];

export type ThemeId = 'dark-blue-cyan' | 'midnight-emerald' | 'deep-obsidian';
export type ColorMode = 'dark' | 'light';

export interface RobotSettings {
  wifi_ssid: string;
  wifi_password: string;
  backend_url: string;
  oled_enabled: boolean;
  webcam_enabled: boolean;
  dht11_enabled: boolean;
  location_weather_enabled: boolean;
  weather_location: string;
  weather_lat: number | null;
  weather_lon: number | null;
  pir_enabled: boolean;
  ultrasonic_enabled: boolean;
  servo_auto_scan: boolean;
  speaker_enabled: boolean;
  auto_emotion_mode: boolean;
  serial_baud_rate: number;
  temp_interval_sec: number;
  ultrasonic_threshold_cm: number;
  head_center_angle: number;
  bottom_center_angle: number;
  animation_speed: number;
  theme: ThemeId;
  color_mode: ColorMode;
}

export interface RobotStatus {
  expression: ExpressionType;
  previous_expression: ExpressionType;
  expression_source: string;
  greeting: {
    active: boolean;
    message: string;
    expires_at: number | null;
    trigger: string | null;
  };
  sensors: {
    temperature_c: number | null;
    humidity_pct: number | null;
    dht_valid: boolean;
    distance_cm: number | null;
    motion_detected: boolean;
    last_sensor_at: string | null;
  };
  weather: {
    enabled: boolean;
    location_name: string | null;
    latitude: number | null;
    longitude: number | null;
    temperature_c: number | null;
    humidity_pct: number | null;
    fetched_at: string | null;
    source: 'open-meteo' | 'none';
    error: string | null;
  };
  servos: {
    head_angle: number;
    bottom_angle: number;
    auto_scan_active: boolean;
    last_command_at: string | null;
    command_seq: number;
  };
  oled: {
    enabled: boolean;
    summary_text: string;
    last_synced_at: string | null;
    sync_seq: number;
  };
  esp32: {
    online: boolean;
    device_id: string | null;
    ip_address: string | null;
    rssi: number | null;
    firmware_version: string | null;
    last_heartbeat_at: string | null;
  };
  webcam: {
    active: boolean;
    faces_detected: number;
    last_emotion: ExpressionType | null;
    engine: string;
  };
  settings: RobotSettings;
  server_time: string;
}

export interface ChatMessage {
  id: number;
  sender: 'user' | 'bot';
  text: string;
  intent: string;
  expression_suggested: ExpressionType | null;
  created_at: string;
}

export interface SensorLogEntry {
  id: number;
  temperature_c: number | null;
  humidity_pct: number | null;
  distance_cm: number | null;
  motion_detected: number;
  recorded_at: string;
}

export type ActiveTab =
  | 'dashboard'
  | 'face-studio'
  | 'live-camera'
  | 'voice-assistant'
  | 'serial-monitor'
  | 'settings'
  | 'hardware-guide'
  | 'user-manual';
