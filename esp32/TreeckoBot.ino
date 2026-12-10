/*
 * ============================================================================
 * Treecko Bot — ESP32 DevKit V1 Complete Companion Robot Firmware
 * Compatible with Arduino IDE 1.8.19+
 *
 * Required Arduino Libraries (Install via Library Manager):
 *   1. Adafruit GFX Library
 *   2. Adafruit SSD1306
 *   3. ArduinoJson (v6.x or v7.x)
 *   4. ESP32Servo
 *   5. DHT sensor library (by Adafruit) + Adafruit Unified Sensor
 *
 * Wiring Summary:
 *   OLED SSD1306 (0.96" 128x64 I2C, 0x3C): VCC->3.3V, GND->GND, SDA->GPIO21, SCL->GPIO22
 *   Head SG90 Servo:   Signal->GPIO18, VCC->External 5V, GND->Common GND
 *   Bottom SG90 Servo: Signal->GPIO19, VCC->External 5V, GND->Common GND
 *   HC-SR04:           VCC->5V, GND->GND, TRIG->GPIO25, ECHO->GPIO26 (via 1k/2k voltage divider!)
 *   PIR Motion Sensor: VCC->5V/3.3V, GND->GND, OUT->GPIO27
 *   DHT11 Sensor:      VCC->3.3V, GND->GND, DATA->GPIO4 (configurable below, with 10k pull-up if bare sensor)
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

// ============================================================================
// USER CONFIGURATION — DEFAULT FALLBACKS (Can be updated live via Dashboard USB)
// ============================================================================
const char* DEFAULT_WIFI_SSID     = "YOUR_WIFI_SSID";
const char* DEFAULT_WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

// IMPORTANT: Do NOT use localhost or 127.0.0.1 here!
// On Ubuntu Linux, run `hostname -I` in Terminal to get your laptop's LAN IP.
// Example for local Flask backend: "http://192.168.1.100:5000"
// Example for Render HTTPS service: "https://your-treecko-bot.onrender.com"
String BACKEND_URL = "http://192.168.1.100:5000";

String wifiSsid = DEFAULT_WIFI_SSID;
String wifiPass = DEFAULT_WIFI_PASSWORD;

const char* DEVICE_ID        = "esp32-treecko-01";
const char* FIRMWARE_VERSION = "1.1.0";

// ============================================================================
// CONFIGURABLE GPIO PINS (Zero Pin Conflicts)
// ============================================================================
#define OLED_SDA_PIN        21
#define OLED_SCL_PIN        22
#define OLED_I2C_ADDR       0x3C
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

// ============================================================================
// RUNTIME STATE & SETTINGS SYNCHRONIZED WITH FLASK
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
unsigned long lastBlinkCheckMs      = 0;
unsigned long nextBlinkAtMs         = 3200;
unsigned long blinkEndMs            = 0;
bool isBlinking                     = false;
unsigned long lastAnimFrameMs       = 0;
uint8_t animPhase                   = 0;
bool oledNeedsRedraw                = true;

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
  if (lower == "happy")     return FACE_HAPPY;
  if (lower == "sad")       return FACE_SAD;
  if (lower == "angry")     return FACE_ANGRY;
  if (lower == "lovely")    return FACE_LOVELY;
  if (lower == "surprised") return FACE_SURPRISED;
  if (lower == "sleepy")    return FACE_SLEEPY;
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
  currentFace = FACE_HAPPY;
  oledSummaryText = msg;
  oledNeedsRedraw = true;

  // Bottom servo playful reaction (returns to idle automatically)
  int reactAngle = clampAngle(bottomCenterAngle + 28);
  moveBottomServo(reactAngle);
  bottomReacting = true;
  bottomReactEndMs = now + 1400;

  Serial.println("[GREETING] " + msg);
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
  StaticJsonDocument<320> doc;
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
    currentFace = parseFaceName(localServer.arg("face"));
    oledNeedsRedraw = true;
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
    oledSummaryText = localServer.arg("summary");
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

  // 25ms timeout (~420 cm max range) prevents blocking the main loop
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
      Serial.println("[DHT11] Invalid reading or sensor disconnected");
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

  // Return bottom servo to center idle position after reaction
  if (bottomReacting && now >= bottomReactEndMs) {
    bottomReacting = false;
    moveBottomServo(bottomCenterAngle);
  }

  // Head servo automatic 30-second scan: center -> left 30 -> hold -> right 30 -> center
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
  if (!oledEnabled) {
    display.clearDisplay();
    display.display();
    return;
  }

  display.clearDisplay();

  // Top Status Bar (y: 0..11)
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  if (WiFi.status() == WL_CONNECTED) {
    display.print("WF:OK ");
  } else {
    display.print("WF:-- ");
  }

  if (dht11Enabled && dhtValid) {
    display.print((int)round(lastTempC));
    display.print("C ");
    display.print((int)round(lastHumidity));
    display.print("%");
  } else {
    display.print("--C --%");
  }

  display.drawFastHLine(0, 10, SCREEN_WIDTH, SSD1306_WHITE);

  // Face Region (y: 12..50)
  const int lx = 44;
  const int rx = 84;
  const int ey = 29;

  if (isBlinking && currentFace != FACE_SLEEPY) {
    // Natural blink line for both eyes
    display.fillRoundRect(lx - 11, ey - 1, 22, 3, 1, SSD1306_WHITE);
    display.fillRoundRect(rx - 11, ey - 1, 22, 3, 1, SSD1306_WHITE);
  } else {
    switch (currentFace) {
      case FACE_HAPPY:
        // Cute curved happy eyes
        display.drawCircle(lx, ey + 4, 10, SSD1306_WHITE);
        display.drawCircle(lx, ey + 5, 10, SSD1306_WHITE);
        display.fillRect(lx - 11, ey + 4, 22, 12, SSD1306_BLACK);
        display.drawCircle(rx, ey + 4, 10, SSD1306_WHITE);
        display.drawCircle(rx, ey + 5, 10, SSD1306_WHITE);
        display.fillRect(rx - 11, ey + 4, 22, 12, SSD1306_BLACK);
        // Happy smile
        display.drawCircle(64, 38, 7, SSD1306_WHITE);
        display.fillRect(55, 30, 18, 9, SSD1306_BLACK);
        break;

      case FACE_SAD:
        // Droopy eyes + animated falling tears
        display.fillRoundRect(lx - 9, ey - 4, 18, 11, 4, SSD1306_WHITE);
        display.fillRoundRect(rx - 9, ey - 4, 18, 11, 4, SSD1306_WHITE);
        display.drawLine(lx - 10, ey - 8, lx + 6, ey - 11, SSD1306_WHITE);
        display.drawLine(rx - 6, ey - 11, rx + 10, ey - 8, SSD1306_WHITE);
        {
          int tearY = ey + 10 + (animPhase % 3) * 3;
          display.fillCircle(lx - 4, tearY, 2, SSD1306_WHITE);
          display.fillCircle(rx + 4, tearY, 2, SSD1306_WHITE);
        }
        // Sad frown
        display.drawCircle(64, 48, 6, SSD1306_WHITE);
        display.fillRect(56, 48, 16, 8, SSD1306_BLACK);
        break;

      case FACE_ANGRY:
        // Angry slanted eyebrows & sharp eyes
        display.fillRoundRect(lx - 9, ey - 2, 18, 10, 3, SSD1306_WHITE);
        display.fillRoundRect(rx - 9, ey - 2, 18, 10, 3, SSD1306_WHITE);
        // Slanted top masks to form angry brow cut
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
        // Heart eyes with subtle pulse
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
        // Wide eyes + O mouth
        display.drawCircle(lx, ey, 10, SSD1306_WHITE);
        display.fillCircle(lx, ey, 4, SSD1306_WHITE);
        display.drawCircle(rx, ey, 10, SSD1306_WHITE);
        display.fillCircle(rx, ey, 4, SSD1306_WHITE);
        display.drawCircle(64, 44, (animPhase % 2 == 0) ? 5 : 4, SSD1306_WHITE);
        break;

      case FACE_SLEEPY:
        // Half-closed lids + Zzz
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
        // Cute rounded Treecko visor eyes
        display.fillRoundRect(lx - 9, ey - 8, 18, 16, 5, SSD1306_WHITE);
        display.fillRoundRect(rx - 9, ey - 8, 18, 16, 5, SSD1306_WHITE);
        display.fillCircle(lx + 2, ey - 1, 2, SSD1306_BLACK);
        display.fillCircle(rx + 2, ey - 1, 2, SSD1306_BLACK);
        display.drawLine(59, 44, 69, 44, SSD1306_WHITE);
        break;
    }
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

  // Revert local greeting after duration
  if (greetingActive && now >= greetingEndMs) {
    greetingActive = false;
    greetingMessage = "";
    currentFace = previousFace;
    oledNeedsRedraw = true;
  }

  // Natural blinking scheduler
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

  // Periodic animation frame tick only for dynamic expressions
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
// FLASK BACKEND HTTP SYNC (HEARTBEAT + SENSORS)
// ============================================================================
void applyBackendPayload(const String& payload) {
  StaticJsonDocument<1024> doc;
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

  // Expression & OLED sync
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
    currentFace = desiredFace;
    oledSummaryText = summary;
    oledNeedsRedraw = true;
  }

  // Servo command sync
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
    if (!http.begin(secureClient, fullUrl)) {
      return -10;
    }
    http.addHeader("Content-Type", "application/json");
    int code = http.POST(jsonStr);
    if (code == 200) {
      responseBody = http.getString();
    }
    http.end();
    return code;
  }

  WiFiClient plainClient;
  if (!http.begin(plainClient, fullUrl)) {
    return -10;
  }
  http.addHeader("Content-Type", "application/json");
  int code = http.POST(jsonStr);
  if (code == 200) {
    responseBody = http.getString();
  }
  http.end();
  return code;
}

void sendHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) return;

  StaticJsonDocument<256> body;
  body["device_id"] = DEVICE_ID;
  body["ip"] = WiFi.localIP().toString();
  body["rssi"] = WiFi.RSSI();
  body["firmware_version"] = FIRMWARE_VERSION;
  body["current_face"] = faceToString(currentFace);
  body["head_angle"] = currentHeadAngle;
  body["bottom_angle"] = currentBottomAngle;

  String jsonStr;
  serializeJson(body, jsonStr);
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

  StaticJsonDocument<256> body;
  body["device_id"] = DEVICE_ID;
  body["ip"] = WiFi.localIP().toString();
  if (dhtValid) {
    body["temperature"] = lastTempC;
    body["humidity"] = lastHumidity;
  }
  body["dht_valid"] = dhtValid;
  if (lastDistanceCm > 0) {
    body["distance_cm"] = lastDistanceCm;
  }
  body["motion_detected"] = motionDetected;

  String jsonStr;
  serializeJson(body, jsonStr);
  String resp;
  int code = postJsonToBackend("/api/esp32/sensors", jsonStr, resp);
  if (code == 200) {
    applyBackendPayload(resp);
  } else {
    Serial.printf("[HTTP] Sensor post failed, code=%d\n", code);
  }
}

// ============================================================================
// USB SERIAL COMMAND INTERFACE (FOR SERIAL MONITOR TAB)
// ============================================================================
void handleSerialCommand(String cmd) {
  cmd.trim();
  if (cmd.length() == 0) return;

  String upper = cmd;
  upper.toUpperCase();

  if (upper == "HELP") {
    Serial.println("Commands: STATUS | FACE:<name> | GREET | SCAN | HEAD:<0-180> | BOTTOM:<0-180> | OLED:<ON/OFF> | WIFI:<ssid>|<pass>|<url> | WIFI_RESET");
  } else if (upper == "STATUS") {
    Serial.printf(
      "[STATUS] WiFi=%s IP=%s Face=%s Temp=%.1fC Hum=%.0f%% Dist=%.1fcm PIR=%d Head=%d Bottom=%d\n",
      WiFi.status() == WL_CONNECTED ? "OK" : "DOWN",
      WiFi.localIP().toString().c_str(),
      faceToString(currentFace).c_str(),
      dhtValid ? lastTempC : -1.0f,
      dhtValid ? lastHumidity : -1.0f,
      lastDistanceCm,
      motionDetected ? 1 : 0,
      currentHeadAngle,
      currentBottomAngle
    );
  } else if (upper.startsWith("WIFI:")) {
    // Format: WIFI:<ssid>|<password>|<backend_url>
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
    Serial.println("[WIFI] NVS credentials cleared; reverted to firmware defaults.");
  } else if (upper.startsWith("FACE:")) {
    String faceName = cmd.substring(5);
    currentFace = parseFaceName(faceName);
    oledNeedsRedraw = true;
    Serial.println("[SERIAL] Face set to " + faceToString(currentFace));
  } else if (upper == "GREET") {
    triggerLocalGreeting("Hello from USB!", 2000);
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
  } else {
    Serial.println("[SERIAL] Unknown command. Type HELP");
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
    } else {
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
  Serial.println("\n=== Treecko Bot ESP32 Starting ===");

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(PIR_PIN, INPUT);

  Wire.begin(OLED_SDA_PIN, OLED_SCL_PIN);
  if (!display.begin(SSD1306_SWITCHCAPVCC, OLED_I2C_ADDR)) {
    Serial.println("[OLED] SSD1306 allocation failed at 0x3C!");
  } else {
    display.clearDisplay();
    display.setTextSize(1);
    display.setTextColor(SSD1306_WHITE);
    display.setCursor(16, 26);
    display.println("Treecko Bot Boot");
    display.display();
  }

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
}

void loop() {
  unsigned long now = millis();

  ensureWifiConnected();
  localServer.handleClient();
  pollSerialCommands();
  updateSensors();
  updateServos();
  updateAnimationsAndOled();

  if (now - lastHeartbeatMs >= 1200) {
    lastHeartbeatMs = now;
    sendHeartbeat();
  }

  if (now - lastSensorSendMs >= tempIntervalMs) {
    lastSensorSendMs = now;
    sendSensorData();
  }
}
