import json
import os
import sqlite3
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

DEFAULT_SETTINGS: Dict[str, Any] = {
    "wifi_ssid": "YOUR_WIFI_SSID",
    "wifi_password": "YOUR_WIFI_PASSWORD",
    "backend_url": "http://192.168.1.100:5000",
    "oled_enabled": True,
    "webcam_enabled": True,
    "dht11_enabled": True,
    "location_weather_enabled": True,
    "weather_location": "",
    "weather_lat": None,
    "weather_lon": None,
    "pir_enabled": True,
    "ultrasonic_enabled": True,
    "servo_auto_scan": True,
    "speaker_enabled": True,
    "auto_emotion_mode": True,
    "serial_baud_rate": 115200,
    "temp_interval_sec": 5,
    "ultrasonic_threshold_cm": 35,
    "head_center_angle": 90,
    "bottom_center_angle": 90,
    "animation_speed": 1.0,
    "theme": "dark-blue-cyan",
    "color_mode": "dark",
}

DB_PATH = os.environ.get(
    "TREECKO_DB_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "treecko.db"),
)


def _get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_database() -> None:
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    with _get_conn() as conn:
        conn.executescript(
            """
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
            """
        )
        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (key, json.dumps(value)),
            )
        conn.commit()


def get_settings() -> Dict[str, Any]:
    merged = dict(DEFAULT_SETTINGS)
    with _get_conn() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
    for row in rows:
        try:
            merged[row["key"]] = json.loads(row["value"])
        except (json.JSONDecodeError, TypeError):
            merged[row["key"]] = row["value"]

    merged["temp_interval_sec"] = max(2, min(120, int(merged.get("temp_interval_sec", 5))))
    merged["ultrasonic_threshold_cm"] = max(5, min(250, int(merged.get("ultrasonic_threshold_cm", 35))))
    merged["head_center_angle"] = max(0, min(180, int(merged.get("head_center_angle", 90))))
    merged["bottom_center_angle"] = max(0, min(180, int(merged.get("bottom_center_angle", 90))))
    merged["animation_speed"] = max(0.5, min(2.0, float(merged.get("animation_speed", 1.0))))
    if merged.get("theme") not in ("dark-blue-cyan", "midnight-emerald", "deep-obsidian"):
        merged["theme"] = "dark-blue-cyan"
    if merged.get("color_mode") not in ("dark", "light"):
        merged["color_mode"] = "dark"
    merged["location_weather_enabled"] = bool(merged.get("location_weather_enabled", True))
    merged["weather_location"] = str(merged.get("weather_location") or "")[:100]
    lat = merged.get("weather_lat")
    lon = merged.get("weather_lon")
    merged["weather_lat"] = round(float(lat), 4) if isinstance(lat, (int, float)) else None
    merged["weather_lon"] = round(float(lon), 4) if isinstance(lon, (int, float)) else None
    return merged


def update_settings(partial: Dict[str, Any]) -> Dict[str, Any]:
    current = get_settings()
    for key in DEFAULT_SETTINGS:
        if key not in partial:
            continue
        val = partial[key]
        if key in (
            "oled_enabled",
            "webcam_enabled",
            "dht11_enabled",
            "location_weather_enabled",
            "pir_enabled",
            "ultrasonic_enabled",
            "servo_auto_scan",
            "speaker_enabled",
            "auto_emotion_mode",
        ):
            current[key] = bool(val)
        elif key == "weather_location":
            current[key] = str(val)[:100]
        elif key in ("weather_lat", "weather_lon"):
            current[key] = round(float(val), 4) if isinstance(val, (int, float)) else None
        elif key == "serial_baud_rate":
            current[key] = int(val)
        elif key == "temp_interval_sec":
            current[key] = max(2, min(120, int(val)))
        elif key == "ultrasonic_threshold_cm":
            current[key] = max(5, min(250, int(val)))
        elif key in ("head_center_angle", "bottom_center_angle"):
            current[key] = max(0, min(180, int(val)))
        elif key == "animation_speed":
            current[key] = max(0.5, min(2.0, float(val)))
        elif key == "theme" and val in ("dark-blue-cyan", "midnight-emerald", "deep-obsidian"):
            current[key] = str(val)
        elif key == "color_mode" and val in ("dark", "light"):
            current[key] = str(val)
        elif key in ("wifi_ssid", "wifi_password", "backend_url"):
            current[key] = str(val)[:200]

    with _get_conn() as conn:
        for key, value in current.items():
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, json.dumps(value)),
            )
        conn.commit()
    return current


def reset_settings() -> Dict[str, Any]:
    with _get_conn() as conn:
        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, json.dumps(value)),
            )
        conn.commit()
    return get_settings()


def add_chat_message(
    sender: str,
    text: str,
    intent: str,
    expression_suggested: Optional[str] = None,
) -> Dict[str, Any]:
    created_at = datetime.now(timezone.utc).isoformat()
    with _get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO chat_history (sender, text, intent, expression_suggested, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (sender, text, intent, expression_suggested, created_at),
        )
        conn.commit()
        msg_id = cur.lastrowid
    return {
        "id": msg_id,
        "sender": sender,
        "text": text,
        "intent": intent,
        "expression_suggested": expression_suggested,
        "created_at": created_at,
    }


def get_chat_history(limit: int = 60) -> List[Dict[str, Any]]:
    with _get_conn() as conn:
        rows = conn.execute(
            "SELECT id, sender, text, intent, expression_suggested, created_at "
            "FROM chat_history ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(row) for row in reversed(rows)]


def clear_chat_history() -> None:
    with _get_conn() as conn:
        conn.execute("DELETE FROM chat_history")
        conn.commit()


def log_sensor_reading(
    temperature_c: Optional[float],
    humidity_pct: Optional[float],
    distance_cm: Optional[float],
    motion_detected: bool,
) -> None:
    recorded_at = datetime.now(timezone.utc).isoformat()
    with _get_conn() as conn:
        conn.execute(
            "INSERT INTO sensor_logs (temperature_c, humidity_pct, distance_cm, motion_detected, recorded_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (temperature_c, humidity_pct, distance_cm, 1 if motion_detected else 0, recorded_at),
        )
        conn.commit()


def get_sensor_logs(limit: int = 20) -> List[Dict[str, Any]]:
    with _get_conn() as conn:
        rows = conn.execute(
            "SELECT id, temperature_c, humidity_pct, distance_cm, motion_detected, recorded_at "
            "FROM sensor_logs ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(row) for row in rows]

