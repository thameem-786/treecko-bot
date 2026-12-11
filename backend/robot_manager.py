import threading
import time
import json
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from database import get_settings, log_sensor_reading, reset_settings, update_settings

VALID_EXPRESSIONS = {"neutral", "happy", "sad", "angry", "lovely", "surprised", "sleepy"}
ESP32_OFFLINE_TIMEOUT_SEC = 10.0
GREETING_COOLDOWN_SEC = 6.0


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class RobotManager:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        initial = get_settings()
        self._last_greeting_mono = 0.0
        self._last_heartbeat_mono = 0.0
        self._greeting_expires_mono: Optional[float] = None

        self.state: Dict[str, Any] = {
            "expression": "neutral",
            "previous_expression": "neutral",
            "expression_source": "startup",
            "greeting": {
                "active": False,
                "message": "",
                "expires_at": None,
                "trigger": None,
            },
            "sensors": {
                "temperature_c": None,
                "humidity_pct": None,
                "dht_valid": False,
                "distance_cm": None,
                "motion_detected": False,
                "last_sensor_at": None,
            },
            "weather": {
                "enabled": initial.get("location_weather_enabled", True),
                "location_name": initial.get("weather_location") or None,
                "latitude": initial.get("weather_lat"),
                "longitude": initial.get("weather_lon"),
                "temperature_c": None,
                "humidity_pct": None,
                "fetched_at": None,
                "source": "none",
                "error": None,
            },
            "servos": {
                "head_angle": initial["head_center_angle"],
                "bottom_angle": initial["bottom_center_angle"],
                "auto_scan_active": initial["servo_auto_scan"],
                "last_command_at": None,
                "command_seq": 1,
            },
            "oled": {
                "enabled": initial["oled_enabled"],
                "summary_text": "Treecko Ready!",
                "last_synced_at": _iso_now(),
                "sync_seq": 1,
            },
            "esp32": {
                "online": False,
                "device_id": None,
                "ip_address": None,
                "rssi": None,
                "firmware_version": None,
                "last_heartbeat_at": None,
            },
            "webcam": {
                "active": False,
                "faces_detected": 0,
                "last_emotion": None,
                "engine": "opencv-haar",
            },
            "settings": initial,
            "server_time": _iso_now(),
        }

    def _refresh_locked(self) -> Dict[str, Any]:
        now_mono = time.monotonic()
        if (
            self.state["greeting"]["active"]
            and self._greeting_expires_mono is not None
            and now_mono >= self._greeting_expires_mono
        ):
            self.state["greeting"] = {
                "active": False,
                "message": "",
                "expires_at": None,
                "trigger": None,
            }
            self._greeting_expires_mono = None
            self.state["expression"] = self.state["previous_expression"]
            self.state["expression_source"] = "greeting-revert"
            self.state["oled"]["sync_seq"] += 1
            self.state["oled"]["last_synced_at"] = _iso_now()

        if self._last_heartbeat_mono > 0:
            self.state["esp32"]["online"] = (now_mono - self._last_heartbeat_mono) < ESP32_OFFLINE_TIMEOUT_SEC
        else:
            self.state["esp32"]["online"] = False

        settings = get_settings()
        self.state["settings"] = settings
        self.state["oled"]["enabled"] = settings["oled_enabled"]
        self.state["servos"]["auto_scan_active"] = settings["servo_auto_scan"]
        self.state["weather"]["enabled"] = settings.get("location_weather_enabled", True)
        self.state["server_time"] = _iso_now()
        return self.state

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            return dict(self._refresh_locked())

    def esp32_command_payload(self) -> Dict[str, Any]:
        with self._lock:
            s = self._refresh_locked()
            cfg = s["settings"]
            use_dht = cfg["dht11_enabled"] and s["sensors"]["dht_valid"] and s["sensors"]["temperature_c"] is not None
            use_weather = (
                not use_dht
                and cfg.get("location_weather_enabled", True)
                and s["weather"]["temperature_c"] is not None
                and s["weather"]["humidity_pct"] is not None
            )
            ambient_temp = (
                s["sensors"]["temperature_c"]
                if use_dht
                else (
                    s["weather"]["temperature_c"]
                    if use_weather
                    else (s["sensors"]["temperature_c"] if s["sensors"]["temperature_c"] is not None else s["weather"]["temperature_c"])
                )
            )
            ambient_hum = (
                s["sensors"]["humidity_pct"]
                if use_dht
                else (
                    s["weather"]["humidity_pct"]
                    if use_weather
                    else (s["sensors"]["humidity_pct"] if s["sensors"]["humidity_pct"] is not None else s["weather"]["humidity_pct"])
                )
            )
            return {
                "ok": True,
                "desired_face": s["expression"],
                "oled_enabled": cfg["oled_enabled"],
                "oled_summary": s["oled"]["summary_text"],
                "sync_seq": s["oled"]["sync_seq"],
                "greeting_active": s["greeting"]["active"],
                "greeting_message": s["greeting"]["message"],
                "head_angle": s["servos"]["head_angle"],
                "bottom_angle": s["servos"]["bottom_angle"],
                "servo_command_seq": s["servos"]["command_seq"],
                "servo_auto_scan": cfg["servo_auto_scan"],
                "head_center": cfg["head_center_angle"],
                "bottom_center": cfg["bottom_center_angle"],
                "dht11_enabled": cfg["dht11_enabled"],
                "pir_enabled": cfg["pir_enabled"],
                "ultrasonic_enabled": cfg["ultrasonic_enabled"],
                "ultrasonic_threshold_cm": cfg["ultrasonic_threshold_cm"],
                "temp_interval_sec": cfg["temp_interval_sec"],
                "animation_speed": cfg["animation_speed"],
                "ambient_temp": ambient_temp,
                "ambient_hum": ambient_hum,
                "ambient_valid": ambient_temp is not None and ambient_hum is not None,
            }

    def record_heartbeat(self, data: Dict[str, Any], remote_ip: Optional[str]) -> Dict[str, Any]:
        with self._lock:
            self._last_heartbeat_mono = time.monotonic()
            self.state["esp32"] = {
                "online": True,
                "device_id": data.get("device_id") or "esp32-treecko-01",
                "ip_address": data.get("ip") or remote_ip,
                "rssi": data.get("rssi") if isinstance(data.get("rssi"), (int, float)) else self.state["esp32"]["rssi"],
                "firmware_version": data.get("firmware_version") or "1.0.0",
                "last_heartbeat_at": _iso_now(),
            }
        return self.esp32_command_payload()

    def record_sensors(self, data: Dict[str, Any], remote_ip: Optional[str]) -> Dict[str, Any]:
        with self._lock:
            settings = get_settings()
            self._last_heartbeat_mono = time.monotonic()
            self.state["esp32"]["online"] = True
            self.state["esp32"]["last_heartbeat_at"] = _iso_now()
            if isinstance(data.get("ip"), str):
                self.state["esp32"]["ip_address"] = data["ip"]
            elif remote_ip and not self.state["esp32"]["ip_address"]:
                self.state["esp32"]["ip_address"] = remote_ip

            temp = data.get("temperature")
            hum = data.get("humidity")
            temp_val = round(float(temp), 1) if isinstance(temp, (int, float)) else None
            hum_val = round(float(hum), 1) if isinstance(hum, (int, float)) else None
            dht_valid = bool(data.get("dht_valid", temp_val is not None and hum_val is not None))

            dist = data.get("distance_cm")
            dist_val = round(float(dist), 1) if isinstance(dist, (int, float)) and dist >= 0 else None
            motion = bool(data.get("motion_detected", False))

            self.state["sensors"] = {
                "temperature_c": temp_val if (settings["dht11_enabled"] and dht_valid) else self.state["sensors"]["temperature_c"],
                "humidity_pct": hum_val if (settings["dht11_enabled"] and dht_valid) else self.state["sensors"]["humidity_pct"],
                "dht_valid": dht_valid if settings["dht11_enabled"] else False,
                "distance_cm": dist_val if settings["ultrasonic_enabled"] else None,
                "motion_detected": motion if settings["pir_enabled"] else False,
                "last_sensor_at": _iso_now(),
            }

            log_sensor_reading(temp_val, hum_val, dist_val, motion)

            now_mono = time.monotonic()
            proximity_hit = (
                settings["ultrasonic_enabled"]
                and dist_val is not None
                and 1.0 < dist_val <= settings["ultrasonic_threshold_cm"]
            )
            motion_hit = settings["pir_enabled"] and motion
            if (proximity_hit or motion_hit) and (now_mono - self._last_greeting_mono) > GREETING_COOLDOWN_SEC:
                trigger = "ultrasonic" if proximity_hit else "pir"
                msg = f"Hi! Object at {dist_val:.0f}cm" if proximity_hit and dist_val is not None else "Motion detected! Hi!"
                self._trigger_greeting_locked(msg, 2000, trigger)

        return self.esp32_command_payload()

    def _trigger_greeting_locked(self, message: str, duration_ms: int, trigger: str) -> None:
        safe_ms = max(500, min(8000, duration_ms))
        if not self.state["greeting"]["active"]:
            self.state["previous_expression"] = self.state["expression"]
        self._greeting_expires_mono = time.monotonic() + (safe_ms / 1000.0)
        self._last_greeting_mono = time.monotonic()
        self.state["greeting"] = {
            "active": True,
            "message": message[:64],
            "expires_at": int((time.time() * 1000) + safe_ms),
            "trigger": trigger,
        }
        self.state["expression"] = "happy"
        self.state["expression_source"] = f"greeting:{trigger}"
        self.state["oled"]["summary_text"] = message[:20]
        self.state["oled"]["sync_seq"] += 1
        self.state["oled"]["last_synced_at"] = _iso_now()

    def set_expression(self, expr: str, source: str = "dashboard") -> Dict[str, Any]:
        with self._lock:
            self.state["greeting"] = {"active": False, "message": "", "expires_at": None, "trigger": None}
            self._greeting_expires_mono = None
            self.state["previous_expression"] = self.state["expression"]
            self.state["expression"] = expr
            self.state["expression_source"] = source
            self.state["oled"]["summary_text"] = f"Face: {expr.capitalize()}"
            self.state["oled"]["sync_seq"] += 1
            self.state["oled"]["last_synced_at"] = _iso_now()
            return dict(self._refresh_locked())

    def trigger_greeting(self, message: str, duration_ms: int = 2000, trigger: str = "manual") -> Dict[str, Any]:
        with self._lock:
            self._trigger_greeting_locked(message, duration_ms, trigger)
            return dict(self._refresh_locked())

    def set_servos(self, action: str, head_angle: Any, bottom_angle: Any) -> Dict[str, Any]:
        with self._lock:
            settings = get_settings()
            if action == "center":
                self.state["servos"]["head_angle"] = settings["head_center_angle"]
                self.state["servos"]["bottom_angle"] = settings["bottom_center_angle"]
                self.state["oled"]["summary_text"] = (
                    f"Centered H:{self.state['servos']['head_angle']} B:{self.state['servos']['bottom_angle']}"
                )
            elif action == "scan":
                self.state["servos"]["head_angle"] = max(0, settings["head_center_angle"] - 30)
                self.state["oled"]["summary_text"] = "Head Scan Active"
            else:
                if isinstance(head_angle, (int, float)):
                    self.state["servos"]["head_angle"] = max(0, min(180, round(head_angle)))
                if isinstance(bottom_angle, (int, float)):
                    self.state["servos"]["bottom_angle"] = max(0, min(180, round(bottom_angle)))
                self.state["oled"]["summary_text"] = (
                    f"Servo H:{self.state['servos']['head_angle']} B:{self.state['servos']['bottom_angle']}"
                )

            self.state["servos"]["last_command_at"] = _iso_now()
            self.state["servos"]["command_seq"] += 1
            self.state["oled"]["sync_seq"] += 1
            self.state["oled"]["last_synced_at"] = _iso_now()
            return dict(self._refresh_locked())

    def set_oled(self, enabled: Optional[bool], summary_text: Optional[str]) -> Dict[str, Any]:
        with self._lock:
            if enabled is not None:
                update_settings({"oled_enabled": bool(enabled)})
            if summary_text is not None:
                self.state["oled"]["summary_text"] = summary_text[:64]
            self.state["oled"]["sync_seq"] += 1
            self.state["oled"]["last_synced_at"] = _iso_now()
            return dict(self._refresh_locked())

    def apply_chatbot_side_effects(self, bot_output: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            if bot_output.get("trigger_greeting"):
                self._trigger_greeting_locked(bot_output["oled_summary"], 2000, "chatbot")
            elif bot_output.get("suggested_expression") in VALID_EXPRESSIONS:
                self.state["previous_expression"] = self.state["expression"]
                self.state["expression"] = bot_output["suggested_expression"]
                self.state["expression_source"] = "chatbot"
            self.state["oled"]["summary_text"] = bot_output["oled_summary"][:64]
            self.state["oled"]["sync_seq"] += 1
            self.state["oled"]["last_synced_at"] = _iso_now()
            return dict(self._refresh_locked())

    def update_settings_state(self, partial: Dict[str, Any]) -> Dict[str, Any]:
        updated = update_settings(partial)
        with self._lock:
            self.state["settings"] = updated
            self.state["oled"]["enabled"] = updated["oled_enabled"]
            self.state["servos"]["auto_scan_active"] = updated["servo_auto_scan"]
            self.state["weather"]["enabled"] = updated.get("location_weather_enabled", True)
            if updated.get("weather_location"):
                self.state["weather"]["location_name"] = updated["weather_location"]
            self.state["oled"]["sync_seq"] += 1
            self.state["servos"]["command_seq"] += 1
            return dict(self._refresh_locked())

    def reset_settings_state(self) -> Dict[str, Any]:
        reset = reset_settings()
        with self._lock:
            self.state["settings"] = reset
            self.state["servos"]["head_angle"] = reset["head_center_angle"]
            self.state["servos"]["bottom_angle"] = reset["bottom_center_angle"]
            self.state["weather"]["enabled"] = reset.get("location_weather_enabled", True)
            self.state["oled"]["sync_seq"] += 1
            self.state["servos"]["command_seq"] += 1
            return dict(self._refresh_locked())

    def fetch_weather(
        self,
        location: Optional[str] = None,
        lat: Optional[float] = None,
        lon: Optional[float] = None,
    ) -> Dict[str, Any]:
        settings = get_settings()
        resolved_lat = lat if isinstance(lat, (int, float)) else settings.get("weather_lat")
        resolved_lon = lon if isinstance(lon, (int, float)) else settings.get("weather_lon")
        resolved_name = (location if location is not None else settings.get("weather_location") or "").strip()

        if location and location.strip():
            q = urllib.parse.quote(location.strip())
            geo_url = f"https://geocoding-api.open-meteo.com/v1/search?name={q}&count=1&language=en&format=json"
            with urllib.request.urlopen(geo_url, timeout=5) as resp:
                geo_data = json.loads(resp.read().decode("utf-8"))
            results = geo_data.get("results") or []
            if not results:
                raise ValueError(f"Location '{location.strip()}' was not found.")
            match = results[0]
            resolved_lat = round(float(match["latitude"]), 4)
            resolved_lon = round(float(match["longitude"]), 4)
            parts = [p for p in (match.get("name"), match.get("admin1"), match.get("country")) if p]
            resolved_name = ", ".join(parts[:2])
        elif resolved_lat is not None and resolved_lon is not None and not resolved_name:
            try:
                rev_url = f"https://nominatim.openstreetmap.org/reverse?format=json&lat={resolved_lat}&lon={resolved_lon}"
                req = urllib.request.Request(rev_url, headers={"User-Agent": "TreeckoBot/1.0"})
                with urllib.request.urlopen(req, timeout=3.5) as resp:
                    rev_data = json.loads(resp.read().decode("utf-8"))
                addr = rev_data.get("address") or {}
                place = addr.get("city") or addr.get("town") or addr.get("village") or addr.get("state")
                if place:
                    parts = [p for p in (place, addr.get("country")) if p]
                    resolved_name = ", ".join(parts)
            except Exception:
                pass
            if not resolved_name:
                resolved_name = f"{resolved_lat:.2f}, {resolved_lon:.2f}"

        if resolved_lat is None or resolved_lon is None:
            raise ValueError("Enter a city name or click Use GPS to set your location.")

        w_url = (
            f"https://api.open-meteo.com/v1/forecast?latitude={resolved_lat}&longitude={resolved_lon}"
            "&current=temperature_2m,relative_humidity_2m&timezone=auto"
        )
        with urllib.request.urlopen(w_url, timeout=5) as resp:
            w_data = json.loads(resp.read().decode("utf-8"))
        current = w_data.get("current") or {}
        temp = current.get("temperature_2m")
        hum = current.get("relative_humidity_2m")
        if not isinstance(temp, (int, float)) or not isinstance(hum, (int, float)):
            raise ValueError("Weather API response missing temperature or humidity.")

        updated = update_settings(
            {
                "weather_location": resolved_name,
                "weather_lat": resolved_lat,
                "weather_lon": resolved_lon,
            }
        )
        with self._lock:
            self.state["weather"] = {
                "enabled": updated.get("location_weather_enabled", True),
                "location_name": resolved_name or f"{resolved_lat:.2f}, {resolved_lon:.2f}",
                "latitude": resolved_lat,
                "longitude": resolved_lon,
                "temperature_c": round(float(temp), 1),
                "humidity_pct": round(float(hum)),
                "fetched_at": _iso_now(),
                "source": "open-meteo",
                "error": None,
            }
            self.state["oled"]["sync_seq"] += 1
            self.state["oled"]["last_synced_at"] = _iso_now()
            return dict(self._refresh_locked())

    def record_webcam_emotion(
        self,
        webcam_active: bool,
        faces_detected: int,
        detected_emotion: Optional[str],
        force_apply: bool,
        engine: str,
        confidence: int = 100,
    ) -> Dict[str, Any]:
        with self._lock:
            settings = get_settings()
            self.state["webcam"]["active"] = webcam_active
            self.state["webcam"]["faces_detected"] = max(0, faces_detected)
            self.state["webcam"]["engine"] = engine
            if not webcam_active or self.state["webcam"]["faces_detected"] == 0 or detected_emotion not in VALID_EXPRESSIONS:
                self.state["webcam"]["last_emotion"] = None
            else:
                self.state["webcam"]["last_emotion"] = detected_emotion
                if force_apply or settings["auto_emotion_mode"]:
                    next_summary = (
                        "Happy 100% :D"
                        if detected_emotion == "happy" and confidence >= 95
                        else f"Cam: {detected_emotion.capitalize()}"
                    )
                    if (
                        self.state["expression"] != detected_emotion
                        or self.state["oled"]["summary_text"] != next_summary
                    ):
                        self.state["previous_expression"] = self.state["expression"]
                        self.state["expression"] = detected_emotion
                        self.state["expression_source"] = "camera"
                        self.state["oled"]["summary_text"] = next_summary
                        self.state["oled"]["sync_seq"] += 1
                        self.state["oled"]["last_synced_at"] = _iso_now()
            return dict(self._refresh_locked())

