# Treecko Bot — Complete Desktop Companion Robot

**Treecko Bot** is a full-stack desktop companion robot platform combining a React + Vite dashboard, a Python Flask + SQLite backend, ESP32 DevKit V1 Arduino firmware, an SSD1306 128×64 OLED display, DHT11 temperature/humidity sensing, PIR + HC-SR04 proximity greeting triggers, two SG90 servos, browser webcam face tracking, USB Web Serial monitor, and an offline rule-based chatbot (**Treecko Assistant**).

---

## 1. Architecture: Local Hardware Operation vs. Render Cloud Hosting

It is critical to understand what runs **locally** versus what runs on **Render**:

| Capability | Runs Locally on Your Laptop / LAN | Runs on Render Cloud Web Service |
|---|---|---|
| React Dashboard UI | Served by Flask (`http://localhost:5000`) | Served by Flask (`https://your-app.onrender.com`) |
| Offline Rule-Based Chatbot & SQLite | Runs on your Ubuntu laptop | Runs in Render container |
| Laptop Webcam (`getUserMedia`) | Runs inside your browser | Runs inside your browser (never uploaded to cloud) |
| USB Serial Monitor (`Web Serial API`) | Runs inside Chrome/Edge over `localhost` | Runs inside Chrome/Edge over `https://` |
| ESP32 Wi-Fi Sync (Offline LAN Mode) | Works with **zero internet** on same Wi-Fi (`http://<LAN_IP>:5000`) | Requires internet; ESP32 posts to `https://your-app.onrender.com` |
| Python OpenCV Haar Face Detection | Runs on local Flask `/api/vision/detect` | Optional if `opencv-python-headless` is installed |

> **Important:** A cloud-hosted Flask server on Render **cannot** physically read a USB cable plugged into your laptop or open your laptop's webcam directly. Browser APIs (`Web Serial` and `getUserMedia`) bridge your laptop's local USB and webcam inside the browser, while the ESP32 communicates over Wi-Fi HTTP polling (`POST /api/esp32/heartbeat` and `POST /api/esp32/sensors`).

### Why HTTP Polling for ESP32 Communication?
The ESP32 uses deterministic HTTP `POST` polling every ~1.2 seconds (`/api/esp32/heartbeat`) with a `sync_seq` and `servo_command_seq` counter instead of persistent WebSockets because:
1. It survives Render HTTPS reverse-proxy idle timeouts and free-tier sleep wakeups cleanly.
2. It works reliably across home Wi-Fi routers without mDNS or NAT traversal headaches.
3. The firmware uses a dirty-flag (`oledNeedsRedraw`) so the OLED only redraws when the expression, blink frame, temperature, or summary actually changes.

---

## 2. Complete Project Folder Structure

```text
Treecko-Bot/
├── backend/
│   ├── app.py              # Flask server + static React serving + OpenCV /api/vision/detect
│   ├── chatbot.py          # Offline rule-based Treecko Assistant (no external AI APIs)
│   ├── database.py         # SQLite schema & helpers (settings, chat_history, sensor_logs)
│   ├── robot_manager.py    # Thread-safe robot state, 2s greeting timer, ESP32 sync payload
│   ├── requirements.txt    # Flask, flask-cors, gunicorn, opencv-python-headless, numpy
│   └── static/             # Populated by `npm run build` -> `cp -r dist/* backend/static/`
├── esp32/
│   └── TreeckoBot.ino      # Complete Arduino IDE 1.8.19 firmware for ESP32 DevKit V1
├── src/
│   ├── components/         # StartupSplash, TreeckoCharacter, OledPreview, ChatPanel, Views
│   ├── services/api.ts     # Frontend REST client
│   ├── types/treecko.ts    # Shared TypeScript interfaces
│   ├── App.tsx             # Root application & Web Serial coordinator
│   └── index.css           # Dark-blue & cyan glassmorphism + theme variants
├── server.ts               # Node/Express + SQLite development preview server
├── package.json            # React + Vite dependencies & scripts
├── render.yaml             # Single Render Web Service deployment blueprint
└── README.md               # Setup, wiring, API docs, Render & troubleshooting guide
```

---

## 3. Complete Hardware Wiring Table (ESP32 DevKit V1)

| Component | Module Pin | ESP32 GPIO / Rail | Critical Safety & Wiring Notes |
|---|---|---|---|
| **SSD1306 OLED (0.96", 128×64, I2C, 0x3C)** | `VCC` | `3.3V` | Do not feed 5V if module is 3.3V-only |
| | `GND` | `GND` | Common ground |
| | `SDA` | `GPIO 21` | Default ESP32 I2C SDA |
| | `SCL` | `GPIO 22` | Default ESP32 I2C SCL |
| **Head SG90 Servo** | `Signal (Orange/Yellow)` | `GPIO 18` | PWM via `ESP32Servo` |
| | `VCC (Red)` | **External 5V PSU** | Never power servos from ESP32 3.3V/USB pin |
| | `GND (Brown)` | **Common GND** | Connect external 5V GND to ESP32 GND |
| **Bottom SG90 Servo** | `Signal (Orange/Yellow)` | `GPIO 19` | PWM via `ESP32Servo` |
| | `VCC (Red)` | **External 5V PSU** | Share regulated 5V rail with Head servo |
| | `GND (Brown)` | **Common GND** | Connect external 5V GND to ESP32 GND |
| **HC-SR04 Ultrasonic** | `VCC` | `5V (VIN)` | Requires 5V supply |
| | `GND` | `GND` | Common ground |
| | `TRIG` | `GPIO 25` | 3.3V output triggers HC-SR04 reliably |
| | `ECHO` | `GPIO 26` **(via Voltage Divider)** | **MANDATORY:** Use 1kΩ (ECHO→GPIO26) + 2kΩ (GPIO26→GND) to step 5V down to 3.3V |
| **PIR Motion Sensor (HC-SR501)** | `VCC` | `5V (VIN)` | Most HC-SR501 modules have onboard 3.3V regulator |
| | `GND` | `GND` | Common ground |
| | `OUT` | `GPIO 27` | Outputs 3.3V HIGH on motion |
| **DHT11 Temp & Humidity** | `VCC` | `3.3V` | Works on 3.3V |
| | `GND` | `GND` | Common ground |
| | `DATA` | `GPIO 4` | Configurable in `TreeckoBot.ino` (`DHT_PIN`) |

> **Sensor Accuracy Note:** HC-SR04 and PIR detect **proximity and motion only**—they cannot identify a specific person.

---

## 4. Ubuntu Linux Installation & Local Testing

### Step 1: Install System Prerequisites (Ubuntu 22.04 / 24.04)
```bash
sudo apt update
sudo apt install -y git python3 python3-venv python3-pip nodejs npm screen
```

Grant USB serial permissions so Ubuntu can access `/dev/ttyUSB0`:
```bash
sudo usermod -aG dialout $USER
# Log out and log back in (or reboot) for group membership to take effect
```

### Step 2: Build the React Frontend into Flask `backend/static`
```bash
npm install
npm run build
mkdir -p backend/static
cp -r dist/* backend/static/
```

### Step 3: Set Up Python Virtual Environment & Run Flask Locally
```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python app.py
```
Open **`http://localhost:5000`** in Chrome or Edge.

### Step 4: Find Your Ubuntu LAN IP for Offline Wi-Fi Operation
Do **not** put `localhost` or `127.0.0.1` inside `TreeckoBot.ino`—the ESP32 would try to connect to itself! Find your laptop's LAN IP:
```bash
hostname -I
# Example output: 192.168.1.100
```
Set `BACKEND_URL` in `esp32/TreeckoBot.ino` to `"http://192.168.1.100:5000"`. If Ubuntu UFW firewall is enabled, allow port 5000 on LAN:
```bash
sudo ufw allow 5000/tcp
```

---

## 5. Arduino IDE 1.8.19 Setup & Firmware Upload

1. Open **Arduino IDE 1.8.19**.
2. Go to **File → Preferences**, and add to *Additional Boards Manager URLs*:
   `https://raw.githubusercontent.com/espressif/arduino-esp32/gh-pages/package_esp32_index.json`
3. Open **Tools → Board → Boards Manager**, search **esp32**, and install **esp32 by Espressif Systems**.
4. Open **Sketch → Include Library → Manage Libraries** and install:
   - `Adafruit GFX Library`
   - `Adafruit SSD1306`
   - `ArduinoJson`
   - `ESP32Servo`
   - `DHT sensor library` (plus `Adafruit Unified Sensor`)
5. Open `esp32/TreeckoBot.ino`, edit `WIFI_SSID`, `WIFI_PASSWORD`, and `BACKEND_URL`.
6. Select **Tools → Board → DOIT ESP32 DEVKIT V1**, **Port → `/dev/ttyUSB0`**, **Upload Speed → `115200`**, and click **Upload**.

---

## 6. GitHub Publishing & Single-Service Render Deployment

### Step 1: Push Project to GitHub
```bash
git init
git add .
git commit -m "Initial Treecko Bot full-stack & ESP32 release"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/treecko-bot.git
git push -u origin main
```

### Step 2: Deploy One Render Web Service
1. Log in to [Render](https://dashboard.render.com) → **New + → Web Service**.
2. Connect your GitHub repository (`treecko-bot`).
3. Configure exact service settings (or use `render.yaml` Blueprint):
   - **Root Directory:** `.` (leave blank / project root)
   - **Runtime:** `Python 3`
   - **Build Command:**
     ```bash
     npm install && npm run build && mkdir -p backend/static && cp -r dist/* backend/static/ && pip install -r backend/requirements.txt
     ```
   - **Start Command:**
     ```bash
     cd backend && gunicorn app:app --bind 0.0.0.0:$PORT --workers 1 --threads 4
     ```
   - **Environment Variables:**
     - `PYTHON_VERSION` = `3.11.9`
     - `NODE_VERSION` = `20.18.0`
4. Click **Create Web Service** and wait for the build to complete.
5. Open your single public Render URL (`https://treecko-bot.onrender.com`).
6. To connect your ESP32 to the Render URL over the internet, set `BACKEND_URL = "https://treecko-bot.onrender.com"` in `TreeckoBot.ino`.

### Render Free Tier Limitations
- **Service Sleep:** Render free Web Services spin down after 15 minutes of inactivity; the first request takes ~30–50 seconds to wake up.
- **Ephemeral Disk:** On the free plan, `treecko.db` resets when the container redeploys or restarts. Attach a Render Persistent Disk mounted at `/data` and set `TREECKO_DB_PATH=/data/treecko.db` on paid tiers if you need permanent cloud retention.
- **Always Use `--workers 1`:** Keeps the SQLite state and in-memory `RobotManager` synchronized across all threads.

---

## 7. Backend REST API Contract

| Endpoint | Method | Request JSON | Response JSON |
|---|---|---|---|
| `/api/health` | `GET` | — | `{"status":"ok","service":"treecko-bot","opencv_available":true,"timestamp":"..."}` |
| `/api/status` | `GET` | — | Full `RobotStatus` (`expression`, `greeting`, `sensors`, `servos`, `oled`, `esp32`, `webcam`, `settings`) |
| `/api/esp32/heartbeat` | `POST` | `{"device_id":"esp32-treecko-01","ip":"192.168.1.42","rssi":-58,"firmware_version":"1.0.0"}` | Command sync payload (`desired_face`, `oled_enabled`, `oled_summary`, `sync_seq`, `greeting_active`, `head_angle`, `bottom_angle`, `servo_command_seq`, sensor toggles & intervals) |
| `/api/esp32/sensors` | `POST` | `{"temperature":26.4,"humidity":58,"dht_valid":true,"distance_cm":22.5,"motion_detected":true}` | Command sync payload (auto-triggers 2s greeting if PIR or ultrasonic threshold crossed) |
| `/api/face` | `POST` | `{"expression":"happy","source":"dashboard"}` | `{"ok":true,"expression":"happy","sync_seq":4,"status":{...}}` |
| `/api/greeting` | `POST` | `{"message":"Vanakkam!","duration_ms":2000,"trigger":"manual"}` | `{"ok":true,"greeting":{...},"status":{...}}` |
| `/api/servo` | `POST` | `{"action":"set","head_angle":120,"bottom_angle":90}` | `{"ok":true,"servos":{...},"status":{...}}` |
| `/api/oled` | `POST` | `{"enabled":true,"summary_text":"Treecko Ready!"}` | `{"ok":true,"oled":{...},"status":{...}}` |
| `/api/chat` | `GET/POST/DELETE` | `POST {"message":"Tell me a joke"}` | `{"ok":true,"user_message":{...},"bot_message":{...},"status":{...}}` |
| `/api/settings` | `GET/POST` | `POST {"temp_interval_sec":5,"theme":"dark-blue-cyan"}` | `{"ok":true,"settings":{...},"status":{...}}` |
| `/api/settings/reset` | `POST` | `{}` | `{"ok":true,"settings":{...},"status":{...}}` |
| `/api/emotion` | `POST` | `{"webcam_active":true,"faces_detected":1,"detected_emotion":"happy","force_apply":false}` | `{"ok":true,"status":{...}}` |
| `/api/vision/detect` | `POST` | `{"image":"data:image/jpeg;base64,..."}` | `{"ok":true,"faces":[{"x":40,"y":30,"w":90,"h":90,"smile_detected":true}],"suggested_emotion":"happy"}` |

---

## 8. Step-by-Step Hardware Testing & Troubleshooting

1. **Test Power & OLED First:** Wire only OLED (`3.3V`, `GND`, `GPIO 21`, `GPIO 22`). Upload `TreeckoBot.ino` and verify `"Treecko Bot Boot"` appears on the 0.96" OLED. If blank, run an I2C scanner sketch to verify address `0x3C` (some modules use `0x3D`).
2. **Test USB Serial Monitor:** Open the **Serial Monitor** tab in Chrome/Edge over `http://localhost:5000` (or `https://`), select `115200` baud, connect `/dev/ttyUSB0`, and type `STATUS`, `FACE:lovely`, and `GREET`.
3. **Test Wi-Fi & Dashboard Sync:** Confirm `WF:OK` appears in the OLED top-left bar and the dashboard **ESP32 Wi-Fi** card switches to **Online**. Click each of the 7 faces in **Face Studio** and verify the OLED changes immediately.
4. **Test Sensors:** Wave your hand in front of PIR (`GPIO 27`) or HC-SR04 (`< 35 cm`)—OLED and dashboard should display a 2-second greeting and revert automatically.
5. **Test Servos:** Ensure external 5V servo supply is ON with common GND connected. Head servo scans `-30°` / `+30°` every 30s and returns to center; bottom servo reacts on greeting and returns to idle.
6. **Common Issues:**
   - *ESP32 brownout / reboot when servo moves:* Servos are drawing too much current from USB. Move servos to an external 5V 2A power supply with common GND.
   - *`Web Serial` button disabled:* You must use desktop Chrome or Edge on `http://localhost` or `https://` (not inside a sandboxed iframe). Use `screen /dev/ttyUSB0 115200` on Ubuntu as fallback.
   - *ESP32 cannot reach Flask on Ubuntu:* Check `hostname -I` and open port 5000 (`sudo ufw allow 5000/tcp`).
