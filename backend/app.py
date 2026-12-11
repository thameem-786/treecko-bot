import base64
import io
import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

from flask import Flask, jsonify, request, send_file, send_from_directory
from flask_cors import CORS

from chatbot import generate_chatbot_reply
from database import add_chat_message, clear_chat_history, get_chat_history, get_sensor_logs, get_settings, init_database
from robot_manager import VALID_EXPRESSIONS, RobotManager

# Optional local OpenCV face + smile cascade detection (no cloud APIs)
try:
    import cv2
    import numpy as np

    _FACE_CASCADE = cv2.CascadeClassifier(
        cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    )
    _SMILE_CASCADE = cv2.CascadeClassifier(
        cv2.data.haarcascades + "haarcascade_smile.xml"
    )
    OPENCV_AVAILABLE = not _FACE_CASCADE.empty()
except Exception:
    OPENCV_AVAILABLE = False
    _FACE_CASCADE = None
    _SMILE_CASCADE = None

# Optional cloud text-to-speech used when the browser has no speech voices (e.g. Linux without speech-dispatcher)
try:
    from gtts import gTTS

    TTS_AVAILABLE = True
except Exception:
    gTTS = None
    TTS_AVAILABLE = False

STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
init_database()
robot = RobotManager()

app = Flask(__name__, static_folder=STATIC_DIR, static_url_path="")
CORS(app)


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify(
        {
            "status": "ok",
            "service": "treecko-bot",
            "runtime": "python-flask",
            "opencv_available": OPENCV_AVAILABLE,
            "gemini_key_set": bool(os.environ.get("GEMINI_API_KEY", "").strip()),
            "gemini_model": os.environ.get("GEMINI_MODEL", "gemini-3.1-flash-lite"),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    )


@app.route("/api/status", methods=["GET"])
def get_status():
    return jsonify(robot.get_status())


@app.route("/api/esp32/heartbeat", methods=["POST"])
def esp32_heartbeat():
    data = request.get_json(silent=True) or {}
    return jsonify(robot.record_heartbeat(data, request.remote_addr))


@app.route("/api/esp32/sensors", methods=["POST"])
def esp32_sensors():
    data = request.get_json(silent=True) or {}
    return jsonify(robot.record_sensors(data, request.remote_addr))


@app.route("/api/face", methods=["POST"])
def update_face():
    data = request.get_json(silent=True) or {}
    expr = str(data.get("expression", "")).strip().lower()
    source = str(data.get("source", "dashboard"))
    if expr not in VALID_EXPRESSIONS:
        return (
            jsonify(
                {
                    "error": f"Invalid expression '{expr}'. Allowed: {sorted(VALID_EXPRESSIONS)}"
                }
            ),
            400,
        )
    status = robot.set_expression(expr, source)
    return jsonify(
        {
            "ok": True,
            "expression": status["expression"],
            "sync_seq": status["oled"]["sync_seq"],
            "status": status,
        }
    )


@app.route("/api/greeting", methods=["POST"])
def trigger_greeting():
    data = request.get_json(silent=True) or {}
    message = str(data.get("message") or "Vanakkam! Hello!").strip()
    duration_ms = int(data.get("duration_ms") or 2000)
    trigger = str(data.get("trigger") or "manual")
    status = robot.trigger_greeting(message, duration_ms, trigger)
    return jsonify({"ok": True, "greeting": status["greeting"], "status": status})


@app.route("/api/servo", methods=["POST"])
def control_servo():
    data = request.get_json(silent=True) or {}
    action = str(data.get("action") or "set")
    head_angle = data.get("head_angle")
    bottom_angle = data.get("bottom_angle")
    status = robot.set_servos(action, head_angle, bottom_angle)
    return jsonify({"ok": True, "servos": status["servos"], "status": status})


@app.route("/api/oled", methods=["POST"])
def control_oled():
    data = request.get_json(silent=True) or {}
    enabled = data.get("enabled") if isinstance(data.get("enabled"), bool) else None
    summary_text = (
        str(data.get("summary_text")) if isinstance(data.get("summary_text"), str) else None
    )
    status = robot.set_oled(enabled, summary_text)
    return jsonify({"ok": True, "oled": status["oled"], "status": status})


@app.route("/api/chat", methods=["GET", "POST", "DELETE"])
def chat_endpoint():
    if request.method == "GET":
        return jsonify({"messages": get_chat_history(60)})
    if request.method == "DELETE":
        clear_chat_history()
        return jsonify({"ok": True})

    data = request.get_json(silent=True) or {}
    message = str(data.get("message") or "").strip()
    if not message:
        return jsonify({"error": "Message text is required."}), 400

    current_status = robot.get_status()
    user_msg = add_chat_message("user", message, "user_input", None)
    bot_output = generate_chatbot_reply(message, current_status)
    # Rule-based bot handles sensors/greetings/jokes; anything else goes to Gemini (if a key is set)
    if bot_output.get("intent") == "fallback" and os.environ.get("GEMINI_API_KEY", "").strip():
        ai_output = gemini_chat_reply(message, current_status)
        if ai_output:
            bot_output = ai_output
    bot_msg = add_chat_message(
        "bot",
        bot_output["reply"],
        bot_output["intent"],
        bot_output["suggested_expression"],
    )
    updated_status = robot.apply_chatbot_side_effects(bot_output)
    return jsonify(
        {
            "ok": True,
            "user_message": user_msg,
            "bot_message": bot_msg,
            "status": updated_status,
        }
    )


@app.route("/api/settings", methods=["GET", "POST"])
def settings_endpoint():
    if request.method == "GET":
        return jsonify({"settings": get_settings()})
    data = request.get_json(silent=True) or {}
    status = robot.update_settings_state(data)
    return jsonify({"ok": True, "settings": status["settings"], "status": status})


@app.route("/api/settings/reset", methods=["POST"])
def reset_settings_endpoint():
    status = robot.reset_settings_state()
    return jsonify({"ok": True, "settings": status["settings"], "status": status})


@app.route("/api/sensors/history", methods=["GET"])
def sensor_history_endpoint():
    return jsonify({"logs": get_sensor_logs(20)})


@app.route("/api/weather/fetch", methods=["POST"])
def weather_fetch_endpoint():
    data = request.get_json(silent=True) or {}
    location = data.get("location") if isinstance(data.get("location"), str) else None
    lat = float(data["lat"]) if isinstance(data.get("lat"), (int, float)) else None
    lon = float(data["lon"]) if isinstance(data.get("lon"), (int, float)) else None
    try:
        status = robot.fetch_weather(location=location, lat=lat, lon=lon)
        return jsonify({"ok": True, "weather": status["weather"], "status": status})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc), "status": robot.get_status()}), 400


@app.route("/api/emotion", methods=["POST"])
def emotion_endpoint():
    data = request.get_json(silent=True) or {}
    webcam_active = bool(data.get("webcam_active", True))
    faces_detected = int(data.get("faces_detected") or 0)
    detected_emotion = data.get("detected_emotion")
    if isinstance(detected_emotion, str):
        detected_emotion = detected_emotion.strip().lower()
    else:
        detected_emotion = None
    confidence = int(data.get("confidence") or 100)
    force_apply = bool(data.get("force_apply", False))
    engine = str(data.get("engine") or "browser-canvas")
    status = robot.record_webcam_emotion(
        webcam_active, faces_detected, detected_emotion, force_apply, engine, confidence
    )
    return jsonify({"ok": True, "status": status})


@app.route("/api/vision/detect", methods=["POST"])
def vision_detect():
    """Local OpenCV Haar cascade face & smile detection (no external APIs)."""
    if not OPENCV_AVAILABLE:
        return jsonify(
            {
                "ok": False,
                "opencv_available": False,
                "faces": [],
                "message": "OpenCV is not installed on this server; using browser-side tracking.",
            }
        )

    data = request.get_json(silent=True) or {}
    image_b64 = str(data.get("image") or "")
    if "," in image_b64:
        image_b64 = image_b64.split(",", 1)[1]
    if not image_b64:
        return jsonify({"error": "Missing base64 image payload."}), 400

    try:
        raw = base64.b64decode(image_b64)
        arr = np.frombuffer(raw, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if frame is None:
            return jsonify({"error": "Could not decode image frame."}), 400

        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces_rect = _FACE_CASCADE.detectMultiScale(
            gray, scaleFactor=1.15, minNeighbors=6, minSize=(54, 54)
        )
        faces = []
        for (x, y, w, h) in faces_rect:
            roi_gray = gray[y : y + h, x : x + w]
            smiles = _SMILE_CASCADE.detectMultiScale(
                roi_gray, scaleFactor=1.7, minNeighbors=20, minSize=(22, 22)
            )
            has_smile = len(smiles) > 0
            faces.append(
                {
                    "x": int(x),
                    "y": int(y),
                    "w": int(w),
                    "h": int(h),
                    "smile_detected": has_smile,
                }
            )

        suggested = "happy" if len(faces) > 0 else None
        status = robot.record_webcam_emotion(
            True, len(faces), suggested, False, "opencv-haar", 100 if len(faces) > 0 else 0
        )
        return jsonify(
            {
                "ok": True,
                "opencv_available": True,
                "faces": faces,
                "suggested_emotion": suggested,
                "note": "Haar cascade detects faces and strong smiles only; it is not a full emotion classifier.",
                "status": status,
            }
        )
    except Exception as exc:
        return jsonify({"error": f"OpenCV processing error: {exc}"}), 500


# ---------------------------------------------------------------------------
# Gemini AI (free tier): voice-assistant answers + chatbot fallback.
# Set GEMINI_API_KEY in Render -> Environment (free key: https://aistudio.google.com/apikey).
# Optional: GEMINI_MODEL (default gemini-3.1-flash-lite).
# Uses the same Gemini REST API that the `google-genai` SDK (from google import genai) calls.
# ---------------------------------------------------------------------------
_ai_calls: list = []
AI_MAX_PER_MINUTE = 12  # protects the free-tier quota

ROBOT_PERSONA = (
    "You are Treecko Bot, a friendly small desk companion robot with an OLED face, an ESP32 brain, "
    "a DHT11 temperature sensor, an ultrasonic sensor, a PIR motion sensor and two servos. "
    "Answer in at most two short sentences, plain text only: no markdown, no lists, no emojis. "
    "Be simple, warm and clear. You may use a little friendly Tamil-English if the user does."
)


class GeminiError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.message = message
        self.status = status


def gemini_generate(contents: list, system_text: str = ROBOT_PERSONA, max_tokens: int = 400) -> str:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise GeminiError("AI is not set up. Add GEMINI_API_KEY in Render > Environment.", 503)

    now = time.time()
    _ai_calls[:] = [t for t in _ai_calls if now - t < 60]
    if len(_ai_calls) >= AI_MAX_PER_MINUTE:
        raise GeminiError("Too many questions. Please wait a minute.", 429)
    _ai_calls.append(now)

    model = os.environ.get("GEMINI_MODEL", "gemini-3.1-flash-lite").strip()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "systemInstruction": {"parts": [{"text": system_text}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.7, "maxOutputTokens": max_tokens},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = json.loads(exc.read().decode("utf-8")).get("error", {}).get("message", "")
        except Exception:
            pass
        raise GeminiError(f"Gemini error {exc.code}: {detail or exc.reason}") from exc
    except Exception as exc:
        raise GeminiError(f"Could not reach Gemini: {exc}") from exc

    try:
        parts = payload["candidates"][0]["content"]["parts"]
        answer = " ".join(str(p.get("text", "")) for p in parts if not p.get("thought")).strip()
    except Exception:
        answer = ""
    if not answer:
        raise GeminiError("Gemini returned no answer.")
    return answer[:400]


@app.route("/api/ask", methods=["POST"])
def ask_ai():
    data = request.get_json(silent=True) or {}
    question = str(data.get("question") or "").strip()[:300]
    if not question:
        return jsonify({"error": "Question is required."}), 400
    try:
        answer = gemini_generate([{"role": "user", "parts": [{"text": question}]}])
    except GeminiError as exc:
        return jsonify({"error": exc.message}), exc.status
    return jsonify({"answer": answer})


def _sensor_context(status: dict) -> str:
    s = status.get("sensors", {}) or {}
    bits = []
    if s.get("dht_valid") and s.get("temperature_c") is not None:
        bits.append(f"room temperature {s['temperature_c']:.1f} C")
        if s.get("humidity_pct") is not None:
            bits.append(f"humidity {s['humidity_pct']:.0f} percent")
    if s.get("distance_cm") is not None:
        bits.append(f"nearest object {s['distance_cm']:.0f} cm away")
    return ("Live sensor readings: " + ", ".join(bits) + ".") if bits else ""


def gemini_chat_reply(message: str, status: dict):
    """Multi-turn chat with memory (last 8 messages). Returns a chatbot output dict or None."""
    history = get_chat_history(9)[:-1]  # exclude the message that was just saved
    contents = []
    for m in history[-8:]:
        role = "user" if m.get("sender") == "user" else "model"
        text = str(m.get("text") or "").strip()
        if text:
            contents.append({"role": role, "parts": [{"text": text}]})
    contents.append({"role": "user", "parts": [{"text": message}]})
    # Gemini needs the conversation to start with a user turn
    while contents and contents[0]["role"] != "user":
        contents.pop(0)
    system = ROBOT_PERSONA + " " + _sensor_context(status)
    try:
        reply = gemini_generate(contents, system)
    except GeminiError:
        return None
    return {
        "reply": reply,
        "intent": "ai_chat",
        "suggested_expression": "happy",
        "oled_summary": reply[:20],
        "trigger_greeting": False,
    }


@app.route("/api/tts", methods=["POST"])
def text_to_speech():
    """Return an MP3 of the given text so the dashboard can play it on ANY laptop speaker."""
    if not TTS_AVAILABLE:
        return jsonify({"error": "gTTS is not installed on the server."}), 503
    data = request.get_json(silent=True) or {}
    text = str(data.get("text") or "").strip()[:400]
    if not text:
        return jsonify({"error": "Text is required."}), 400
    try:
        buf = io.BytesIO()
        gTTS(text=text, lang="en", tld="co.in").write_to_fp(buf)
        buf.seek(0)
        return send_file(buf, mimetype="audio/mpeg", max_age=3600)
    except Exception as exc:  # network / rate-limit problems
        return jsonify({"error": f"Text-to-speech failed: {exc}"}), 502


@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def serve_frontend(path: str):
    if path and os.path.exists(os.path.join(STATIC_DIR, path)):
        return send_from_directory(STATIC_DIR, path)
    index_path = os.path.join(STATIC_DIR, "index.html")
    if os.path.exists(index_path):
        return send_from_directory(STATIC_DIR, "index.html")
    return jsonify(
        {
            "message": "Treecko Bot Flask API is running. Build the React frontend into backend/static to serve the UI."
        }
    )


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=False)
