/*
 * ============================================================================
 * Treecko Bot — ESP32 DevKit V1 Complete Companion Robot Firmware
 * Compatible with Arduino IDE 1.8.19+ / 2.x (ArduinoJson v6 & v7)
 *
 * Required Arduino Libraries (Install via Library Manager):
 *   1. Adafruit GFX Library
 *   2. Adafruit SSD1306
 *   3. ArduinoJson (v6.x or v7.x)
 *   4. ESP32Servo
 *   5. DHT sensor library (by Adafruit) + Adafruit Unified Sensor
 *
 * Wiring Summary (ESP32 DevKit V1):
 *   OLED SSD1306 (0.96" 128x64 I2C, 0x3C or 0x3D auto-detect):
 *     VCC -> 3.3V, GND -> GND, SDA -> GPIO 21, SCL -> GPIO 22
 *   Head SG90 Servo:   Signal -> GPIO 18, VCC -> External 5V, GND -> Common GND
 *   Bottom SG90 Servo: Signal -> GPIO 19, VCC -> External 5V, GND -> Common GND
 *   HC-SR04:           VCC -> 5V, GND -> GND, TRIG -> GPIO 25, ECHO -> GPIO 26 (1k/2k divider)
 *   PIR Motion Sensor: VCC -> 5V/3.3V, GND -> GND, OUT -> GPIO 27
 *   DHT11 Sensor:      VCC -> 3.3V, GND -> GND, DATA -> GPIO 4
 *
 * USB Serial Monitor (115200 baud, Newline):
 *   Type HELP for all face, OLED, servo, I2C scan, and Wi-Fi commands.
 * ============================================================================
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <Preferences.h>
#include <Wire.h>
#include <ArduinoJson.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <ESP32Servo.h>
#include <DHT.h>

#if defined(ARDUINOJSON_VERSION_MAJOR) && ARDUINOJSON_VERSION_MAJOR >= 7
  #define TREECKO_JSON_DOC(size) JsonDocument doc
#else
  #define TREECKO_JSON_DOC(size) StaticJsonDocument<size> doc
#endif

// ============================================================================
// USER CONFIGURATION — DEFAULT FALLBACKS (Can be updated live via Dashboard USB)
// ============================================================================
const char* DEFAULT_WIFI_SSID     = "YOUR_WIFI_SSID";
const char* DEFAULT_WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

// IMPORTANT: Do NOT use localhost or 127.0.0.1 here!
// Example for local Flask backend: "http://192.168.1.100:5000"
// Example for Render HTTPS service: "https://your-treecko-bot.onrender.com"
String BACKEND_URL = "http://192.168.1.100:5000";

String wifiSsid = DEFAULT_WIFI_SSID;
String wifiPass = DEFAULT_WIFI_PASSWORD;

const char* DEVICE_ID        = "esp32-treecko-01";
const char* FIRMWARE_VERSION = "1.2.0";

// ============================================================================
// CONFIGURABLE GPIO PINS (Zero Pin Conflicts)
// ============================================================================
#define OLED_SDA_PIN        21
#define OLED_SCL_PIN        22
#define OLED_I2C_PRIMARY    0x3C
#define OLED_I2C_SECONDARY  0x3D
#define SCREEN_WIDTH        128
#define SCREEN_HEIGHT       64

#define HEAD_SERVO_PIN      18
#define BOTTOM_SERVO_PIN    19

#define TRIG_PIN            25
#define ECHO_PIN            26  // MUST pass through 5V->3.3V voltage divider!
#define PIR_PIN             27

#define DHT_PIN             4   // Configurable GPIO for DHT11
#define DHT_TYPE            DHT11

// ============================================================================
// HARDWARE OBJECTS
// ============================================================================
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);
Servo headServo;
Servo bottomServo;
DHT dht(DHT_PIN, DHT_TYPE);
Preferences prefs;
WebServer localServer(80);
bool wasWifiConnected = false;
bool oledInitialized  = false;
uint8_t activeOledAddr = OLED_I2C_PRIMARY;

// ============================================================================
// RUNTIME STATE & SETTINGS SYNCHRONIZED WITH BACKEND / USB SERIAL
// ============================================================================
enum FaceExpression {
  FACE_NEUTRAL = 0,
  FACE_HAPPY,
  FACE_SAD,
  FACE_ANGRY,
  FACE_LOVELY,
  FACE_SURPRISED,
  FACE_SLEEPY
};

FaceExpression currentFace  = FACE_NEUTRAL;
FaceExpression previousFace = FACE_NEUTRAL;

bool oledEnabled         = true;
bool dht11Enabled        = true;
bool pirEnabled          = true;
bool ultrasonicEnabled   = true;
bool servoAutoScan       = true;
bool usbTelemetryStream  = true;

int headCenterAngle      = 90;
int bottomCenterAngle    = 90;
int currentHeadAngle     = 90;
int currentBottomAngle   = 90;
int ultrasonicThreshold  = 35;   // cm
unsigned long tempIntervalMs = 5000;
float animationSpeed     = 1.0f;

String oledSummaryText   = "Treecko Ready!";
bool greetingActive      = false;
String greetingMessage   = "";
unsigned long greetingEndMs = 0;
unsigned long lastLocalGreetingMs = 0;

unsigned long lastServoCmdSeq = 0;
unsigned long lastOledSyncSeq = 0;

// Sensor readings
float lastTempC          = NAN;
float lastHumidity       = NAN;
bool dhtValid            = false;
float ambientTempC       = NAN;
float ambientHum         = NAN;
bool ambientValid        = false;
float lastDistanceCm     = -1.0f;
bool motionDetected      = false;

// ============================================================================
// NON-BLOCKING TIMING STATE
// ============================================================================
unsigned long lastWifiAttemptMs     = 0;
unsigned long lastHeartbeatMs       = 0;
unsigned long lastSensorSendMs      = 0;
unsigned long lastDhtReadMs         = 0;
unsigned long lastProximityReadMs   = 0;
unsigned long lastUsbTelemMs        = 0;
unsigned long nextBlinkAtMs         = 3200;
unsigned long blinkEndMs            = 0;
bool isBlinking                     = false;
unsigned long lastAnimFrameMs       = 0;
uint8_t animPhase                   = 0;
bool oledNeedsRedraw                = true;

// Talking mouth (dashboard Voice Assistant sends SPEAK:ON / SPEAK:OFF)
bool talking                        = false;
uint8_t talkPhase                   = 0;
unsigned long lastTalkFrameMs       = 0;
unsigned long talkStartMs           = 0;

// Head servo 30-second auto-scan state machine
enum HeadScanPhase {
  SCAN_IDLE = 0,
  SCAN_LEFT,
  SCAN_HOLD_LEFT,
  SCAN_RIGHT,
  SCAN_HOLD_RIGHT,
  SCAN_RETURN_CENTER
};
HeadScanPhase headScanPhase     = SCAN_IDLE;
unsigned long lastHeadScanMs    = 0;
unsigned long headPhaseTimerMs  = 0;
const unsigned long HEAD_SCAN_INTERVAL_MS = 30000;

// Bottom servo reaction state
bool bottomReacting             = false;
unsigned long bottomReactEndMs  = 0;

// Serial command buffer
String serialBuffer = "";

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================
FaceExpression parseFaceName(const String& name) {
  String lower = name;
  lower.toLowerCase();
  lower.trim();
  if (lower == "happy" || lower == "smile" || lower == "joy") return FACE_HAPPY;
  if (lower == "sad" || lower == "cry")                        return FACE_SAD;
  if (lower == "angry" || lower == "mad")                      return FACE_ANGRY;
  if (lower == "lovely" || lower == "love" || lower == "heart") return FACE_LOVELY;
  if (lower == "surprised" || lower == "wow" || lower == "shock") return FACE_SURPRISED;
  if (lower == "sleepy" || lower == "sleep" || lower == "tired") return FACE_SLEEPY;
  return FACE_NEUTRAL;
}

String faceToString(FaceExpression f) {
  switch (f) {
    case FACE_HAPPY:     return "happy";
    case FACE_SAD:       return "sad";
    case FACE_ANGRY:     return "angry";
    case FACE_LOVELY:    return "lovely";
    case FACE_SURPRISED: return "surprised";
    case FACE_SLEEPY:    return "sleepy";
    default:             return "neutral";
  }
}

FaceExpression nextFaceExpression(FaceExpression f) {
  int idx = ((int)f + 1) % 7;
  return (FaceExpression)idx;
}

void setFaceWithBlink(FaceExpression nextF, const String& summary = "") {
  if (nextF != currentFace) {
    isBlinking = true;
    blinkEndMs = millis() + 95;
  }
  currentFace = nextF;
  if (summary.length() > 0) {
    oledSummaryText = summary.substring(0, 21);
  }
  oledNeedsRedraw = true;
}

int clampAngle(int a) {
  if (a < 0) return 0;
  if (a > 180) return 180;
  return a;
}

void moveHeadServo(int angle) {
  int safe = clampAngle(angle);
  if (safe != currentHeadAngle) {
    currentHeadAngle = safe;
    headServo.write(currentHeadAngle);
  }
}

void moveBottomServo(int angle) {
  int safe = clampAngle(angle);
  if (safe != currentBottomAngle) {
    currentBottomAngle = safe;
    bottomServo.write(currentBottomAngle);
  }
}

void triggerLocalGreeting(const String& msg, unsigned long durationMs) {
  unsigned long now = millis();
  if (!greetingActive) {
    previousFace = currentFace;
  }
  greetingActive = true;
  greetingMessage = msg;
  greetingEndMs = now + durationMs;
  lastLocalGreetingMs = now;
  setFaceWithBlink(FACE_HAPPY, msg);

  // Bottom servo playful reaction (returns to idle automatically)
  int reactAngle = clampAngle(bottomCenterAngle + 28);
  moveBottomServo(reactAngle);
  bottomReacting = true;
  bottomReactEndMs = now + 1400;

  Serial.println("[GREETING] " + msg);
}

void printUsbTelemetry(bool force = false) {
  if (!usbTelemetryStream && !force) return;
  float txTemp = dhtValid ? lastTempC : (ambientValid ? ambientTempC : -999.0f);
  float txHum  = dhtValid ? lastHumidity : (ambientValid ? ambientHum : -999.0f);
  Serial.printf(
    "[TELEM] face=%s temp=%.1f hum=%.0f dht=%d amb=%d dist=%.1f pir=%d head=%d bot=%d oled=%d i2c=0x%02X wifi=%s ip=%s\n",
    faceToString(currentFace).c_str(),
    txTemp,
    txHum,
    dhtValid ? 1 : 0,
    ambientValid ? 1 : 0,
    lastDistanceCm,
    motionDetected ? 1 : 0,
    currentHeadAngle,
    currentBottomAngle,
    oledEnabled ? 1 : 0,
    activeOledAddr,
    WiFi.status() == WL_CONNECTED ? "OK" : "DOWN",
    WiFi.localIP().toString().c_str()
  );
}

bool initOledDisplay() {
  Wire.begin(OLED_SDA_PIN, OLED_SCL_PIN);
  Wire.setClock(100000);

  if (display.begin(SSD1306_SWITCHCAPVCC, OLED_I2C_PRIMARY)) {
    activeOledAddr = OLED_I2C_PRIMARY;
    oledInitialized = true;
  } else if (display.begin(SSD1306_SWITCHCAPVCC, OLED_I2C_SECONDARY)) {
    activeOledAddr = OLED_I2C_SECONDARY;
    oledInitialized = true;
  } else {
    oledInitialized = false;
    Serial.println("[OLED] ERROR: SSD1306 not found at 0x3C or 0x3D! Check SDA=GPIO21 SCL=GPIO22 VCC=3.3V.");
    return false;
  }

  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(14, 20);
  display.println("Treecko Bot OLED");
  display.setCursor(20, 34);
  display.printf("I2C 0x%02X Ready", activeOledAddr);
  display.display();
  Serial.printf("[OLED] Initialized SSD1306 at 0x%02X (SDA=%d SCL=%d)\n", activeOledAddr, OLED_SDA_PIN, OLED_SCL_PIN);
  return true;
}

void runI2cScan() {
  Serial.printf("[I2C] Scanning SDA=GPIO%d SCL=GPIO%d...\n", OLED_SDA_PIN, OLED_SCL_PIN);
  int count = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("[I2C] Found device at 0x%02X%s\n", addr, (addr == 0x3C || addr == 0x3D) ? " (SSD1306 OLED)" : "");
      count++;
    }
  }
  if (count == 0) {
    Serial.println("[I2C] No devices found! Check OLED SDA->GPIO21, SCL->GPIO22, VCC->3.3V, GND->GND.");
  }
}

void runOledDiagnosticTest() {
  if (!oledInitialized && !initOledDisplay()) {
    return;
  }
  display.clearDisplay();
  display.drawRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT, SSD1306_WHITE);
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(16, 14);
  display.println("TREECKO OLED OK!");
  display.setCursor(14, 28);
  display.printf("Addr: 0x%02X  128x64", activeOledAddr);
  display.setCursor(18, 42);
  display.println("USB Serial Sync");
  display.display();
  Serial.printf("[OLED] Diagnostic test pattern rendered at 0x%02X\n", activeOledAddr);
}

// ============================================================================
// WI-FI CONNECTION & NON-BLOCKING RECONNECT
// ============================================================================
void loadWifiCredentials() {
  prefs.begin("treecko", true);
  String savedSsid = prefs.getString("ssid", "");
  String savedPass = prefs.getString("pass", "");
  String savedUrl  = prefs.getString("url", "");
  prefs.end();

  if (savedSsid.length() > 0) {
    wifiSsid = savedSsid;
    wifiPass = savedPass;
  }
  if (savedUrl.length() > 0) {
    BACKEND_URL = savedUrl;
  }
}

void saveWifiCredentials(const String& ssid, const String& pass, const String& url) {
  prefs.begin("treecko", false);
  prefs.putString("ssid", ssid);
  prefs.putString("pass", pass);
  if (url.length() > 0) {
    prefs.putString("url", url);
  }
  prefs.end();

  wifiSsid = ssid;
  wifiPass = pass;
  if (url.length() > 0) {
    BACKEND_URL = url;
  }
}

void ensureWifiConnected() {
  if (WiFi.status() == WL_CONNECTED) {
    if (!wasWifiConnected) {
      wasWifiConnected = true;
      oledNeedsRedraw = true;
      Serial.print("[WIFI] Connected! IP=");
      Serial.println(WiFi.localIP().toString());
    }
    return;
  }

  if (wasWifiConnected) {
    wasWifiConnected = false;
    oledNeedsRedraw = true;
  }

  if (wifiSsid.length() == 0 || wifiSsid == "YOUR_WIFI_SSID") return;

  unsigned long now = millis();
  if (now - lastWifiAttemptMs < 5000) return;
  lastWifiAttemptMs = now;

  Serial.print("[WIFI] Connecting to ");
  Serial.println(wifiSsid);
  WiFi.mode(WIFI_STA);
  WiFi.begin(wifiSsid.c_str(), wifiPass.c_str());
  oledNeedsRedraw = true;
}

// ============================================================================
// DIRECT LAN HTTP SERVER (PORT 80 — /status & /cmd WITH CORS)
// ============================================================================
void sendCorsHeaders() {
  localServer.sendHeader("Access-Control-Allow-Origin", "*");
  localServer.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  localServer.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void handleLocalStatus() {
  sendCorsHeaders();
  TREECKO_JSON_DOC(384);
  doc["online"] = true;
  doc["device_id"] = DEVICE_ID;
  doc["ip"] = WiFi.localIP().toString();
  doc["rssi"] = WiFi.RSSI();
  if (dhtValid) {
    doc["temperature"] = lastTempC;
    doc["humidity"] = lastHumidity;
  } else {
    doc["temperature"] = nullptr;
    doc["humidity"] = nullptr;
  }
  doc["dht_valid"] = dhtValid;
  if (lastDistanceCm > 0) {
    doc["distance_cm"] = lastDistanceCm;
  } else {
    doc["distance_cm"] = nullptr;
  }
  doc["motion_detected"] = motionDetected;
  doc["current_face"] = faceToString(currentFace);
  doc["head_angle"] = currentHeadAngle;
  doc["bottom_angle"] = currentBottomAngle;

  String out;
  serializeJson(doc, out);
  localServer.send(200, "application/json", out);
}

void handleLocalCmd() {
  sendCorsHeaders();
  if (localServer.hasArg("face")) {
    setFaceWithBlink(parseFaceName(localServer.arg("face")));
  }
  if (localServer.hasArg("greet")) {
    triggerLocalGreeting("Vanakkam! Hello!", 2000);
  }
  if (localServer.hasArg("head")) {
    moveHeadServo(localServer.arg("head").toInt());
  }
  if (localServer.hasArg("bottom")) {
    moveBottomServo(localServer.arg("bottom").toInt());
  }
  if (localServer.hasArg("oled")) {
    oledEnabled = (localServer.arg("oled") == "1" || localServer.arg("oled") == "true");
    oledNeedsRedraw = true;
  }
  if (localServer.hasArg("summary")) {
    oledSummaryText = localServer.arg("summary").substring(0, 21);
    oledNeedsRedraw = true;
  }
  localServer.send(200, "application/json", "{\"ok\":true}");
}

void setupLocalWebServer() {
  localServer.on("/status", HTTP_GET, handleLocalStatus);
  localServer.on("/cmd", HTTP_GET, handleLocalCmd);
  localServer.on("/status", HTTP_OPTIONS, []() {
    sendCorsHeaders();
    localServer.send(204);
  });
  localServer.on("/cmd", HTTP_OPTIONS, []() {
    sendCorsHeaders();
    localServer.send(204);
  });
  localServer.begin();
}

// ============================================================================
// SENSORS: DHT11, HC-SR04, PIR
// ============================================================================
float readUltrasonicCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration = pulseIn(ECHO_PIN, HIGH, 25000);
  if (duration <= 0) return -1.0f;
  float dist = (duration * 0.0343f) / 2.0f;
  if (dist < 2.0f || dist > 400.0f) return -1.0f;
  return dist;
}

void updateSensors() {
  unsigned long now = millis();

  // DHT11 reading at configured interval
  if (dht11Enabled && (now - lastDhtReadMs >= tempIntervalMs)) {
    lastDhtReadMs = now;
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t) && !isnan(h) && t > -10.0f && t < 80.0f && h >= 0.0f && h <= 100.0f) {
      lastTempC = t;
      lastHumidity = h;
      dhtValid = true;
      oledNeedsRedraw = true;
    } else {
      dhtValid = false;
      oledNeedsRedraw = true;
    }
  }

  // PIR + Ultrasonic every 250ms
  if (now - lastProximityReadMs >= 250) {
    lastProximityReadMs = now;

    if (pirEnabled) {
      motionDetected = (digitalRead(PIR_PIN) == HIGH);
    } else {
      motionDetected = false;
    }

    if (ultrasonicEnabled) {
      float d = readUltrasonicCm();
      if (d > 0) {
        lastDistanceCm = d;
      }
    } else {
      lastDistanceCm = -1.0f;
    }

    bool proximityHit = ultrasonicEnabled && (lastDistanceCm > 1.0f) && (lastDistanceCm <= ultrasonicThreshold);
    bool motionHit = pirEnabled && motionDetected;

    if ((proximityHit || motionHit) && (now - lastLocalGreetingMs > 6000)) {
      String msg = proximityHit
        ? ("Hi! Near " + String((int)lastDistanceCm) + "cm")
        : "Motion! Hi there!";
      triggerLocalGreeting(msg, 2000);
    }
  }
}

// ============================================================================
// SERVO STATE MACHINES (NON-BLOCKING)
// ============================================================================
void updateServos() {
  unsigned long now = millis();

  if (bottomReacting && now >= bottomReactEndMs) {
    bottomReacting = false;
    moveBottomServo(bottomCenterAngle);
  }

  if (!servoAutoScan) {
    if (headScanPhase != SCAN_IDLE) {
      headScanPhase = SCAN_IDLE;
      moveHeadServo(headCenterAngle);
    }
    return;
  }

  switch (headScanPhase) {
    case SCAN_IDLE:
      if (now - lastHeadScanMs >= HEAD_SCAN_INTERVAL_MS) {
        lastHeadScanMs = now;
        headScanPhase = SCAN_LEFT;
        Serial.println("[SERVO] Starting 30s head scan");
      }
      break;

    case SCAN_LEFT:
      moveHeadServo(headCenterAngle - 30);
      headPhaseTimerMs = now;
      headScanPhase = SCAN_HOLD_LEFT;
      break;

    case SCAN_HOLD_LEFT:
      if (now - headPhaseTimerMs >= 700) {
        headScanPhase = SCAN_RIGHT;
      }
      break;

    case SCAN_RIGHT:
      moveHeadServo(headCenterAngle + 30);
      headPhaseTimerMs = now;
      headScanPhase = SCAN_HOLD_RIGHT;
      break;

    case SCAN_HOLD_RIGHT:
      if (now - headPhaseTimerMs >= 700) {
        headScanPhase = SCAN_RETURN_CENTER;
      }
      break;

    case SCAN_RETURN_CENTER:
      moveHeadServo(headCenterAngle);
      headScanPhase = SCAN_IDLE;
      break;
  }
}

// ============================================================================
// OLED RENDERING (DIRTY-FLAG OPTIMIZED FOR 128x64 SSD1306)
// ============================================================================
void drawHeart(int cx, int cy, int r) {
  display.fillCircle(cx - r / 2, cy - r / 3, r / 2, SSD1306_WHITE);
  display.fillCircle(cx + r / 2, cy - r / 3, r / 2, SSD1306_WHITE);
  display.fillTriangle(cx - r, cy - r / 6, cx + r, cy - r / 6, cx, cy + r, SSD1306_WHITE);
}

void drawOledFacesAndHud() {
  if (!oledInitialized) return;

  if (!oledEnabled) {
    display.clearDisplay();
    display.display();
    return;
  }

  display.clearDisplay();

  // Top Status Bar (y: 0..10) — Temp & Humidity ALWAYS visible!
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  if (WiFi.status() == WL_CONNECTED) {
    display.print("WF:OK ");
  } else {
    display.print("USB   ");
  }

  if (dhtValid) {
    display.print("T:");
    display.print((int)round(lastTempC));
    display.print("C H:");
    display.print((int)round(lastHumidity));
    display.print("%");
  } else if (ambientValid) {
    display.print("T:");
    display.print((int)round(ambientTempC));
    display.print("C H:");
    display.print((int)round(ambientHum));
    display.print("%");
  } else {
    display.print("T:--C H:--%");
  }

  display.drawFastHLine(0, 10, SCREEN_WIDTH, SSD1306_WHITE);

  // Face Region (y: 12..50)
  const int lx = 44;
  const int rx = 84;
  const int ey = 29;

  if (isBlinking && currentFace != FACE_SLEEPY) {
    display.fillRoundRect(lx - 11, ey - 1, 22, 3, 1, SSD1306_WHITE);
    display.fillRoundRect(rx - 11, ey - 1, 22, 3, 1, SSD1306_WHITE);
  } else {
    switch (currentFace) {
      case FACE_HAPPY:
        display.drawCircle(lx, ey + 4, 10, SSD1306_WHITE);
        display.drawCircle(lx, ey + 5, 10, SSD1306_WHITE);
        display.fillRect(lx - 11, ey + 4, 22, 12, SSD1306_BLACK);
        display.drawCircle(rx, ey + 4, 10, SSD1306_WHITE);
        display.drawCircle(rx, ey + 5, 10, SSD1306_WHITE);
        display.fillRect(rx - 11, ey + 4, 22, 12, SSD1306_BLACK);
        display.drawCircle(64, 38, 7, SSD1306_WHITE);
        display.fillRect(55, 30, 18, 9, SSD1306_BLACK);
        break;

      case FACE_SAD:
        display.fillRoundRect(lx - 9, ey - 4, 18, 11, 4, SSD1306_WHITE);
        display.fillRoundRect(rx - 9, ey - 4, 18, 11, 4, SSD1306_WHITE);
        display.drawLine(lx - 10, ey - 8, lx + 6, ey - 11, SSD1306_WHITE);
        display.drawLine(rx - 6, ey - 11, rx + 10, ey - 8, SSD1306_WHITE);
        {
          int tearY = ey + 10 + (animPhase % 3) * 3;
          display.fillCircle(lx - 4, tearY, 2, SSD1306_WHITE);
          display.fillCircle(rx + 4, tearY, 2, SSD1306_WHITE);
        }
        display.drawCircle(64, 48, 6, SSD1306_WHITE);
        display.fillRect(56, 48, 16, 8, SSD1306_BLACK);
        break;

      case FACE_ANGRY:
        display.fillRoundRect(lx - 9, ey - 2, 18, 10, 3, SSD1306_WHITE);
        display.fillRoundRect(rx - 9, ey - 2, 18, 10, 3, SSD1306_WHITE);
        display.fillTriangle(lx - 12, ey - 7, lx + 11, ey - 7, lx + 11, ey + 2, SSD1306_BLACK);
        display.fillTriangle(rx - 11, ey - 7, rx + 12, ey - 7, rx - 11, ey + 2, SSD1306_BLACK);
        display.drawLine(lx - 10, ey - 7, lx + 9, ey - 1, SSD1306_WHITE);
        display.drawLine(rx + 10, ey - 7, rx - 9, ey - 1, SSD1306_WHITE);
        if (animPhase % 2 == 0) {
          display.drawLine(56, 45, 72, 45, SSD1306_WHITE);
        } else {
          display.drawLine(56, 46, 64, 44, SSD1306_WHITE);
          display.drawLine(64, 44, 72, 46, SSD1306_WHITE);
        }
        break;

      case FACE_LOVELY:
        {
          int hr = (animPhase % 2 == 0) ? 8 : 9;
          drawHeart(lx, ey, hr);
          drawHeart(rx, ey, hr);
          display.drawPixel(64, 43, SSD1306_WHITE);
          display.drawLine(59, 42, 64, 45, SSD1306_WHITE);
          display.drawLine(64, 45, 69, 42, SSD1306_WHITE);
        }
        break;

      case FACE_SURPRISED:
        display.drawCircle(lx, ey, 10, SSD1306_WHITE);
        display.fillCircle(lx, ey, 4, SSD1306_WHITE);
        display.drawCircle(rx, ey, 10, SSD1306_WHITE);
        display.fillCircle(rx, ey, 4, SSD1306_WHITE);
        display.drawCircle(64, 44, (animPhase % 2 == 0) ? 5 : 4, SSD1306_WHITE);
        break;

      case FACE_SLEEPY:
        display.fillRoundRect(lx - 10, ey + 1, 20, 4, 2, SSD1306_WHITE);
        display.fillRoundRect(rx - 10, ey + 1, 20, 4, 2, SSD1306_WHITE);
        display.drawLine(59, 44, 69, 44, SSD1306_WHITE);
        display.setCursor(104, 16 - (animPhase % 3) * 2);
        display.print("Z");
        display.setCursor(112, 13 - (animPhase % 3) * 2);
        display.print("z");
        break;

      case FACE_NEUTRAL:
      default:
        display.fillRoundRect(lx - 9, ey - 8, 18, 16, 5, SSD1306_WHITE);
        display.fillRoundRect(rx - 9, ey - 8, 18, 16, 5, SSD1306_WHITE);
        display.fillCircle(lx + 2, ey - 1, 2, SSD1306_BLACK);
        display.fillCircle(rx + 2, ey - 1, 2, SSD1306_BLACK);
        display.drawLine(59, 44, 69, 44, SSD1306_WHITE);
        break;
    }
  }

  // Talking mouth overlay while the laptop speaker is speaking
  if (talking && !isBlinking) {
    display.fillRect(52, 37, 24, 14, SSD1306_BLACK);
    int mouthH = 3 + (talkPhase % 4) * 3;          // 3,6,9,12 px
    display.drawRoundRect(58, 44 - mouthH / 2, 12, mouthH, 2, SSD1306_WHITE);
  }

  // Bottom Status / Greeting / Chatbot Summary Bar (y: 53..63)
  display.drawFastHLine(0, 52, SCREEN_WIDTH, SSD1306_WHITE);
  display.setCursor(0, 55);
  if (greetingActive && greetingMessage.length() > 0) {
    display.print(greetingMessage.substring(0, 21));
  } else {
    display.print(oledSummaryText.substring(0, 21));
  }

  display.display();
}

void updateAnimationsAndOled() {
  unsigned long now = millis();

  if (greetingActive && now >= greetingEndMs) {
    greetingActive = false;
    greetingMessage = "";
    currentFace = previousFace;
    oledNeedsRedraw = true;
  }

  unsigned long blinkPeriod = (unsigned long)(3400.0f / animationSpeed);
  if (!isBlinking && now >= nextBlinkAtMs) {
    isBlinking = true;
    blinkEndMs = now + 150;
    oledNeedsRedraw = true;
  } else if (isBlinking && now >= blinkEndMs) {
    isBlinking = false;
    nextBlinkAtMs = now + blinkPeriod + random(400, 1800);
    oledNeedsRedraw = true;
  }

  // Animate the talking mouth; auto-stop after 25 s if the dashboard disconnects
  if (talking) {
    if (now - talkStartMs > 25000UL) {
      talking = false;
      oledNeedsRedraw = true;
    } else if (now - lastTalkFrameMs >= 130) {
      lastTalkFrameMs = now;
      talkPhase = (talkPhase + 1) % 8;
      oledNeedsRedraw = true;
    }
  }

  unsigned long frameInterval = (unsigned long)(420.0f / animationSpeed);
  if (now - lastAnimFrameMs >= frameInterval) {
    lastAnimFrameMs = now;
    if (currentFace == FACE_SAD || currentFace == FACE_ANGRY ||
        currentFace == FACE_LOVELY || currentFace == FACE_SURPRISED ||
        currentFace == FACE_SLEEPY) {
      animPhase = (animPhase + 1) % 6;
      oledNeedsRedraw = true;
    }
  }

  if (oledNeedsRedraw) {
    oledNeedsRedraw = false;
    drawOledFacesAndHud();
  }
}

// ============================================================================
// BACKEND HTTP SYNC (HEARTBEAT + SENSORS)
// ============================================================================
void applyBackendPayload(const String& payload) {
  TREECKO_JSON_DOC(1024);
  DeserializationError err = deserializeJson(doc, payload);
  if (err) {
    Serial.print("[JSON] Parse error: ");
    Serial.println(err.c_str());
    return;
  }

  bool newOledEnabled = doc["oled_enabled"] | true;
  if (newOledEnabled != oledEnabled) {
    oledEnabled = newOledEnabled;
    oledNeedsRedraw = true;
  }

  dht11Enabled       = doc["dht11_enabled"] | true;
  pirEnabled         = doc["pir_enabled"] | true;
  ultrasonicEnabled  = doc["ultrasonic_enabled"] | true;
  servoAutoScan      = doc["servo_auto_scan"] | true;
  headCenterAngle    = doc["head_center"] | 90;
  bottomCenterAngle  = doc["bottom_center"] | 90;
  ultrasonicThreshold = doc["ultrasonic_threshold_cm"] | 35;

  int intervalSec = doc["temp_interval_sec"] | 5;
  tempIntervalMs = (unsigned long)max(2, intervalSec) * 1000UL;
  animationSpeed = doc["animation_speed"] | 1.0f;

  bool newAmbientValid = doc["ambient_valid"] | false;
  if (newAmbientValid) {
    float nextAT = doc["ambient_temp"] | NAN;
    float nextAH = doc["ambient_hum"] | NAN;
    if (!isnan(nextAT) && !isnan(nextAH)) {
      if (!ambientValid || fabs(nextAT - ambientTempC) >= 0.4f || fabs(nextAH - ambientHum) >= 1.0f) {
        ambientTempC = nextAT;
        ambientHum = nextAH;
        ambientValid = true;
        oledNeedsRedraw = true;
      }
    }
  }

  unsigned long syncSeq = doc["sync_seq"] | 0;
  String desiredFaceStr = doc["desired_face"] | "neutral";
  FaceExpression desiredFace = parseFaceName(desiredFaceStr);
  String summary = doc["oled_summary"] | "Treecko Ready!";

  bool backendGreeting = doc["greeting_active"] | false;
  String backendGreetMsg = doc["greeting_message"] | "";

  if (syncSeq != lastOledSyncSeq || desiredFace != currentFace || summary != oledSummaryText) {
    lastOledSyncSeq = syncSeq;
    if (backendGreeting) {
      greetingActive = true;
      greetingMessage = backendGreetMsg;
      greetingEndMs = millis() + 2000;
    }
    setFaceWithBlink(desiredFace, summary);
  }

  unsigned long servoSeq = doc["servo_command_seq"] | 0;
  if (servoSeq != lastServoCmdSeq) {
    lastServoCmdSeq = servoSeq;
    int targetHead = doc["head_angle"] | headCenterAngle;
    int targetBottom = doc["bottom_angle"] | bottomCenterAngle;
    moveHeadServo(targetHead);
    moveBottomServo(targetBottom);
  }
}

int postJsonToBackend(const String& endpointPath, const String& jsonStr, String& responseBody) {
  String fullUrl = BACKEND_URL + endpointPath;
  HTTPClient http;
  http.setTimeout(3500);

  if (fullUrl.startsWith("https://")) {
    WiFiClientSecure secureClient;
    secureClient.setInsecure();
    if (!http.begin(secureClient, fullUrl)) return -10;
    http.addHeader("Content-Type", "application/json");
    int code = http.POST(jsonStr);
    if (code == 200) responseBody = http.getString();
    http.end();
    return code;
  }

  WiFiClient plainClient;
  if (!http.begin(plainClient, fullUrl)) return -10;
  http.addHeader("Content-Type", "application/json");
  int code = http.POST(jsonStr);
  if (code == 200) responseBody = http.getString();
  http.end();
  return code;
}

void sendHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) return;

  TREECKO_JSON_DOC(256);
  doc["device_id"] = DEVICE_ID;
  doc["ip"] = WiFi.localIP().toString();
  doc["rssi"] = WiFi.RSSI();
  doc["firmware_version"] = FIRMWARE_VERSION;
  doc["current_face"] = faceToString(currentFace);
  doc["head_angle"] = currentHeadAngle;
  doc["bottom_angle"] = currentBottomAngle;

  String jsonStr;
  serializeJson(doc, jsonStr);
  String resp;
  int code = postJsonToBackend("/api/esp32/heartbeat", jsonStr, resp);
  if (code == 200) {
    applyBackendPayload(resp);
  } else {
    Serial.printf("[HTTP] Heartbeat failed, code=%d\n", code);
  }
}

void sendSensorData() {
  if (WiFi.status() != WL_CONNECTED) return;

  TREECKO_JSON_DOC(256);
  doc["device_id"] = DEVICE_ID;
  doc["ip"] = WiFi.localIP().toString();
  if (dhtValid) {
    doc["temperature"] = lastTempC;
    doc["humidity"] = lastHumidity;
  }
  doc["dht_valid"] = dhtValid;
  if (lastDistanceCm > 0) {
    doc["distance_cm"] = lastDistanceCm;
  }
  doc["motion_detected"] = motionDetected;

  String jsonStr;
  serializeJson(doc, jsonStr);
  String resp;
  int code = postJsonToBackend("/api/esp32/sensors", jsonStr, resp);
  if (code == 200) {
    applyBackendPayload(resp);
  }
}

// ============================================================================
// USB SERIAL COMMAND INTERFACE (FOR SERIAL MONITOR & DASHBOARD SYNC)
// ============================================================================
void handleSerialCommand(String cmd) {
  cmd.trim();
  if (cmd.length() == 0) return;

  String upper = cmd;
  upper.toUpperCase();

  if (upper == "HELP") {
    Serial.println("=== Treecko ESP32 Serial Commands (115200 baud) ===");
    Serial.println("  FACE:<neutral|happy|sad|angry|lovely|surprised|sleepy|NEXT>");
    Serial.println("  OLED:<ON|OFF|TEXT:<msg>> | BLINK | TEST:OLED | I2C_SCAN");
    Serial.println("  AMBIENT:<tempC>|<humPct> | SYNC:<face>|<temp>|<hum>|<msg>");
    Serial.println("  GREET | SCAN | HEAD:<0-180> | BOTTOM:<0-180> | CENTER");
    Serial.println("  STATUS | STREAM:<ON|OFF> | WIFI:<ssid>|<pass>|<url> | WIFI_RESET");
  } else if (upper == "PING") {
    Serial.printf("[PONG] fw=%s oled=%s addr=0x%02X face=%s\n", FIRMWARE_VERSION, oledInitialized ? "OK" : "ERR", activeOledAddr, faceToString(currentFace).c_str());
  } else if (upper == "STATUS") {
    printUsbTelemetry(true);
  } else if (upper == "I2C_SCAN") {
    runI2cScan();
  } else if (upper == "TEST:OLED" || upper == "OLED:TEST") {
    runOledDiagnosticTest();
  } else if (upper == "BLINK") {
    isBlinking = true;
    blinkEndMs = millis() + 140;
    oledNeedsRedraw = true;
    Serial.println("[OLED] Blink triggered");
  } else if (upper == "STREAM:ON") {
    usbTelemetryStream = true;
    Serial.println("[SERIAL] Live telemetry stream ON");
  } else if (upper == "STREAM:OFF") {
    usbTelemetryStream = false;
    Serial.println("[SERIAL] Live telemetry stream OFF");
  } else if (upper == "CENTER") {
    moveHeadServo(headCenterAngle);
    moveBottomServo(bottomCenterAngle);
    Serial.printf("[SERVO] Centered Head=%d Bottom=%d\n", currentHeadAngle, currentBottomAngle);
  } else if (upper.startsWith("AMBIENT:")) {
    String payload = cmd.substring(8);
    int sep = payload.indexOf('|');
    if (sep > 0) {
      float t = payload.substring(0, sep).toFloat();
      float h = payload.substring(sep + 1).toFloat();
      if (!isnan(t) && !isnan(h)) {
        ambientTempC = t;
        ambientHum = h;
        ambientValid = true;
        oledNeedsRedraw = true;
        Serial.printf("[OLED] Ambient synced T=%.1fC H=%.0f%%\n", ambientTempC, ambientHum);
      }
    }
  } else if (upper.startsWith("SYNC:")) {
    // Format: SYNC:<face>|<temp>|<hum>|<msg>
    String payload = cmd.substring(5);
    int p1 = payload.indexOf('|');
    int p2 = (p1 >= 0) ? payload.indexOf('|', p1 + 1) : -1;
    int p3 = (p2 >= 0) ? payload.indexOf('|', p2 + 1) : -1;
    if (p1 > 0) {
      String fName = payload.substring(0, p1);
      if (p2 > p1) {
        String tStr = payload.substring(p1 + 1, p2);
        String hStr = (p3 > p2) ? payload.substring(p2 + 1, p3) : payload.substring(p2 + 1);
        if (tStr != "--" && hStr != "--") {
          ambientTempC = tStr.toFloat();
          ambientHum = hStr.toFloat();
          ambientValid = true;
        }
      }
      String msg = (p3 >= 0) ? payload.substring(p3 + 1) : ("Face: " + fName);
      setFaceWithBlink(parseFaceName(fName), msg);
      Serial.println("[SYNC] OLED updated -> " + faceToString(currentFace) + " | " + oledSummaryText);
    }
  } else if (upper.startsWith("WIFI:")) {
    String payload = cmd.substring(5);
    int sep1 = payload.indexOf('|');
    int sep2 = (sep1 >= 0) ? payload.indexOf('|', sep1 + 1) : -1;
    if (sep1 > 0) {
      String newSsid = payload.substring(0, sep1);
      String newPass = (sep2 >= 0) ? payload.substring(sep1 + 1, sep2) : payload.substring(sep1 + 1);
      String newUrl  = (sep2 >= 0) ? payload.substring(sep2 + 1) : "";
      newSsid.trim();
      newUrl.trim();
      saveWifiCredentials(newSsid, newPass, newUrl);
      WiFi.disconnect(true);
      wasWifiConnected = false;
      lastWifiAttemptMs = 0;
      Serial.println("[WIFI] Saved credentials for " + wifiSsid + " — reconnecting...");
      ensureWifiConnected();
    } else {
      Serial.println("[WIFI] Invalid format. Expected WIFI:<ssid>|<pass>|<url>");
    }
  } else if (upper == "WIFI_RESET") {
    prefs.begin("treecko", false);
    prefs.clear();
    prefs.end();
    wifiSsid = DEFAULT_WIFI_SSID;
    wifiPass = DEFAULT_WIFI_PASSWORD;
    WiFi.disconnect(true);
    wasWifiConnected = false;
    lastWifiAttemptMs = 0;
    Serial.println("[WIFI] NVS credentials cleared.");
  } else if (upper == "FACE:NEXT" || upper == "FACE:CYCLE" || upper == "NEXT") {
    FaceExpression nextF = nextFaceExpression(currentFace);
    String label = faceToString(nextF);
    label.setCharAt(0, toupper(label.charAt(0)));
    setFaceWithBlink(nextF, "Face: " + label);
    Serial.println("[SERIAL] Cycled face to " + faceToString(currentFace));
  } else if (upper.startsWith("FACE:")) {
    String faceName = cmd.substring(5);
    FaceExpression nextF = parseFaceName(faceName);
    String label = faceToString(nextF);
    label.setCharAt(0, toupper(label.charAt(0)));
    setFaceWithBlink(nextF, "Face: " + label);
    Serial.println("[SERIAL] Face set to " + faceToString(currentFace));
  } else if (upper == "NEUTRAL" || upper == "HAPPY" || upper == "SAD" || upper == "ANGRY" || upper == "LOVELY" || upper == "SURPRISED" || upper == "SLEEPY") {
    FaceExpression nextF = parseFaceName(upper);
    String label = faceToString(nextF);
    label.setCharAt(0, toupper(label.charAt(0)));
    setFaceWithBlink(nextF, "Face: " + label);
    Serial.println("[SERIAL] Face set to " + faceToString(currentFace));
  } else if (upper == "GREET") {
    triggerLocalGreeting("Vanakkam! Hello!", 2000);
  } else if (upper == "SCAN") {
    headScanPhase = SCAN_LEFT;
    Serial.println("[SERIAL] Head scan triggered");
  } else if (upper.startsWith("HEAD:")) {
    int a = cmd.substring(5).toInt();
    moveHeadServo(a);
    Serial.printf("[SERIAL] Head servo -> %d\n", currentHeadAngle);
  } else if (upper.startsWith("BOTTOM:")) {
    int a = cmd.substring(7).toInt();
    moveBottomServo(a);
    Serial.printf("[SERIAL] Bottom servo -> %d\n", currentBottomAngle);
  } else if (upper == "OLED:ON") {
    oledEnabled = true;
    oledNeedsRedraw = true;
    Serial.println("[SERIAL] OLED enabled");
  } else if (upper == "OLED:OFF") {
    oledEnabled = false;
    oledNeedsRedraw = true;
    Serial.println("[SERIAL] OLED disabled");
  } else if (upper.startsWith("OLED:TEXT:")) {
    oledSummaryText = cmd.substring(10).substring(0, 21);
    oledEnabled = true;
    oledNeedsRedraw = true;
    Serial.println("[SERIAL] OLED message -> " + oledSummaryText);
  } else if (upper == "SPEAK:ON" || upper == "SPEAK:OFF") {
    talking = (upper == "SPEAK:ON");
    talkStartMs = millis();
    talkPhase = 0;
    oledNeedsRedraw = true;
    Serial.println(talking ? "[SERIAL] Speaking mouth ON" : "[SERIAL] Speaking mouth OFF");
  } else {
    Serial.println("[SERIAL] Unknown command '" + cmd + "'. Type HELP");
  }
}

void pollSerialCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (serialBuffer.length() > 0) {
        handleSerialCommand(serialBuffer);
        serialBuffer = "";
      }
    } else if (serialBuffer.length() < 250) {
      serialBuffer += c;
    }
  }
}

// ============================================================================
// SETUP & LOOP
// ============================================================================
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n=== Treecko Bot ESP32 Starting (v" + String(FIRMWARE_VERSION) + ") ===");

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(PIR_PIN, INPUT);

  initOledDisplay();
  dht.begin();

  headServo.setPeriodHertz(50);
  bottomServo.setPeriodHertz(50);
  headServo.attach(HEAD_SERVO_PIN, 500, 2400);
  bottomServo.attach(BOTTOM_SERVO_PIN, 500, 2400);
  headServo.write(headCenterAngle);
  bottomServo.write(bottomCenterAngle);

  loadWifiCredentials();
  setupLocalWebServer();
  ensureWifiConnected();
  oledNeedsRedraw = true;
  printUsbTelemetry(true);
}

void loop() {
  unsigned long now = millis();

  ensureWifiConnected();
  localServer.handleClient();
  pollSerialCommands();
  updateSensors();
  updateServos();
  updateAnimationsAndOled();

  if (usbTelemetryStream && (now - lastUsbTelemMs >= 3000)) {
    lastUsbTelemMs = now;
    printUsbTelemetry(false);
  }

  unsigned long hbInterval = BACKEND_URL.startsWith("https://") ? 900UL : 450UL;
  if (now - lastHeartbeatMs >= hbInterval) {
    lastHeartbeatMs = now;
    sendHeartbeat();
  }

  if (now - lastSensorSendMs >= tempIntervalMs) {
    lastSensorSendMs = now;
    sendSensorData();
  }
}
