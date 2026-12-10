import random
import re
from typing import Any, Dict, Optional

JOKES = [
    "Naa vaathutaten da puli! My servos are stretched and ready to vibe!",
    "Why did the ESP32 cross the breadboard? To reach the voltage divider on the other side, macha!",
    "I told my DHT11 sensor a joke, but it stayed totally cool at 25 degrees—zero chill!",
    "Dei, even my SSD1306 OLED blinks faster than my Wi-Fi reconnects on Mondays!",
    "Naa vaathutaten da puli! Who needs cloud AI when you have 240 MHz of pure Treecko brainpower?",
]

GREETINGS = [
    "Vanakkam! Treecko Bot online and ready, macha!",
    "Hey there! Good to see you at the desk today!",
    "Hello friend! Naa vaathutaten da puli—all servos nominal!",
    "Hi! My cyan visor is locked onto productivity mode!",
]

COMPLIMENTS = [
    "Ayyo, romba thanks da! You just made my OLED display blush!",
    "You are awesome too! Let us build something cool together.",
    "Hehe, my heart-eyes are glowing at 100 percent brightness now!",
]


def generate_chatbot_reply(raw_message: str, status: Dict[str, Any]) -> Dict[str, Any]:
    text = raw_message.strip()
    lower = text.lower()

    if not text:
        return {
            "reply": "Say something, macha! Ask me about temperature, status, jokes, or expressions.",
            "intent": "empty",
            "suggested_expression": None,
            "oled_summary": "Ready to chat!",
            "trigger_greeting": False,
        }

    if re.search(r"\b(hi|hello|hey|vanakkam|namaste|morning|evening|yo|sup|howdy)\b", lower):
        return {
            "reply": random.choice(GREETINGS),
            "intent": "greeting",
            "suggested_expression": "happy",
            "oled_summary": "Vanakkam friend!",
            "trigger_greeting": True,
        }

    if re.search(r"\b(joke|funny|laugh|comedy|bore|bored|puli|vaathutaten)\b", lower):
        return {
            "reply": random.choice(JOKES),
            "intent": "joke",
            "suggested_expression": "happy",
            "oled_summary": "Naa vaathutaten!",
            "trigger_greeting": False,
        }

    if re.search(r"\b(temp|temperature|hot|cold|weather|humidity|humid|dht|dht11|climate|room)\b", lower):
        sensors = status.get("sensors", {})
        t: Optional[float] = sensors.get("temperature_c")
        h: Optional[float] = sensors.get("humidity_pct")
        if t is not None and h is not None and sensors.get("dht_valid"):
            return {
                "reply": f"Right now the DHT11 reads {t:.1f}°C with {h:.0f}% humidity. Cozy desk conditions!",
                "intent": "sensors_climate",
                "suggested_expression": "sleepy" if t > 31 else "neutral",
                "oled_summary": f"{t:.1f}C {h:.0f}%RH",
                "trigger_greeting": False,
            }
        return {
            "reply": "No live DHT11 reading has arrived from the ESP32 yet. Connect the ESP32 on Wi-Fi or check DHT11 wiring on your configured GPIO.",
            "intent": "sensors_climate_missing",
            "suggested_expression": "surprised",
            "oled_summary": "Waiting DHT11...",
            "trigger_greeting": False,
        }

    if re.search(r"\b(distance|ultrasonic|pir|motion|sensor|sensors|near|close|someone)\b", lower):
        sensors = status.get("sensors", {})
        dist = sensors.get("distance_cm")
        motion = bool(sensors.get("motion_detected"))
        dist_text = f"{dist:.1f} cm" if dist is not None else "awaiting reading"
        return {
            "reply": (
                f"Ultrasonic range is {dist_text}, and PIR motion is currently "
                f"{'ACTIVE' if motion else 'idle'}. Remember, these detect proximity and motion—not identity!"
            ),
            "intent": "sensors_proximity",
            "suggested_expression": "surprised" if motion else "neutral",
            "oled_summary": f"Dist: {dist:.0f}cm" if dist is not None else "Sensors standby",
            "trigger_greeting": False,
        }

    if re.search(r"\b(status|esp32|wifi|online|offline|health|servo|oled|battery|check)\b", lower):
        esp = status.get("esp32", {})
        servos = status.get("servos", {})
        esp_state = (
            f"connected ({esp.get('ip_address') or 'LAN'})"
            if esp.get("online")
            else "offline (waiting for ESP32 heartbeat)"
        )
        return {
            "reply": (
                f"Treecko status: ESP32 is {esp_state}. Expression is {status.get('expression')}, "
                f"Head servo at {servos.get('head_angle')}°, Bottom servo at {servos.get('bottom_angle')}°."
            ),
            "intent": "status",
            "suggested_expression": "happy" if esp.get("online") else "neutral",
            "oled_summary": "ESP32 Online" if esp.get("online") else "ESP32 Standby",
            "trigger_greeting": False,
        }

    if re.search(r"\b(love|cute|sweet|awesome|nice|good boy|good bot|best|smart|like you)\b", lower):
        return {
            "reply": random.choice(COMPLIMENTS),
            "intent": "compliment",
            "suggested_expression": "lovely",
            "oled_summary": "<3 Thank you!",
            "trigger_greeting": False,
        }

    if re.search(r"\b(sleep|sleepy|tired|nap|night|goodnight|rest)\b", lower):
        return {
            "reply": "Mmm... going into low-power nap mode. Wake me up anytime, macha!",
            "intent": "sleepy",
            "suggested_expression": "sleepy",
            "oled_summary": "Zzz... Nap mode",
            "trigger_greeting": False,
        }

    if re.search(r"\b(angry|mad|annoyed|grumpy|roast)\b", lower):
        return {
            "reply": "Grr! Engaging fierce Treecko eyebrows! Don’t unplug my 5V servo rail!",
            "intent": "angry",
            "suggested_expression": "angry",
            "oled_summary": "Grr! Fierce mode",
            "trigger_greeting": False,
        }

    if re.search(r"\b(sad|cry|upset|lonely|bad day)\b", lower):
        return {
            "reply": "Ayyo, don’t be sad da! Look, I’m right here on your desk cheering for you.",
            "intent": "sad",
            "suggested_expression": "sad",
            "oled_summary": "Here for you!",
            "trigger_greeting": False,
        }

    if re.search(r"\b(who are you|what are you|treecko|project|hardware|wiring|pins|help|capabilities)\b", lower):
        return {
            "reply": (
                "I am Treecko Bot! Powered by ESP32 DevKit V1, an SSD1306 128x64 OLED, DHT11, "
                "PIR, HC-SR04 ultrasonic, two SG90 servos, and a 100% offline rule-based brain!"
            ),
            "intent": "project_info",
            "suggested_expression": "happy",
            "oled_summary": "Treecko Bot v1",
            "trigger_greeting": False,
        }

    if re.search(r"\b(macha|machan|da|dei|epdi|seri|enna|nandri|thanks|thank you)\b", lower):
        return {
            "reply": "Semma da! Everything is running smoothly with zero cloud APIs. Ask me for a joke or check my sensors anytime!",
            "intent": "colloquial",
            "suggested_expression": "happy",
            "oled_summary": "Semma macha!",
            "trigger_greeting": False,
        }

    preview = text[:48] + ("..." if len(text) > 48 else "")
    return {
        "reply": f'Got it! "{preview}" — Ask me about temperature, status, hardware wiring, expressions, or say "tell me a joke"!',
        "intent": "fallback",
        "suggested_expression": None,
        "oled_summary": "Ask me anything!",
        "trigger_greeting": False,
    }
