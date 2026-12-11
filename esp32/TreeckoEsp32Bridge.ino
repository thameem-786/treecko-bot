/*
 * ============================================================================
 * Treecko Bot — ESP32 Wi-Fi + OLED Bridge (Paired with Arduino Uno)
 * Compatible with Arduino IDE 1.8.19+ / 2.x (ArduinoJson v6 & v7)
 *
 * Use this sketch when sensors (DHT11, PIR, HC-SR04) & SG90 servos are wired
 * to an Arduino Uno running `TreeckoUnoBridge.ino`, while the ESP32 handles:
 *   1. SSD1306 0.96" 128x64 I2C OLED (SDA -> GPIO 21, SCL -> GPIO 22, 0x3C / 0x3D)
 *   2. Wi-Fi & HTTPS/HTTP sync with Flask/Render Dashboard
 *   3. UART2 Bridge to Arduino Uno (GPIO 16 RX2, GPIO 17 TX2 @ 9600 baud)
 *   4. USB Serial Monitor commands (115200 baud) for live face & OLED sync
 *
 * Required Libraries:
 *   Adafruit GFX Library, Adafruit SSD1306, ArduinoJson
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

#if defined(ARDUINOJSON_VERSION_MAJOR) && ARDUINOJSON_VERSION_MAJOR >= 7
  #define TREECKO_JSON_DOC(size) JsonDocument doc
#else
  #define TREECKO_JSON_DOC(size) StaticJsonDocument<size> doc
#endif

const char* DEFAULT_WIFI_SSID     = "YOUR_WIFI_SSID";
const char* DEFAULT_WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

String BACKEND_URL        = "https://your-treecko-bot.onrender.com";
String wifiSsid = DEFAULT_WIFI_SSID;
String wifiPass = DEFAULT_WIFI_PASSWORD;

const char* DEVICE_ID        = "esp32-uno-bridge-01";
const char* FIRMWARE_VERSION = "1.2.0-uno-bridge";

#define OLED_SDA_PIN       21
#define OLED_SCL_PIN       22
#define OLED_I2C_PRIMARY   0x3C
#define OLED_I2C_SECONDARY 0x3D
#define SCREEN_WIDTH       128
#define SCREEN_HEIGHT      64

#define UNO_RX2_PIN    16  // Connect via 1k/2k divider from Uno Pin 1 (TX)
#define UNO_TX2_PIN    17  // Connect directly to Uno Pin 0 (RX)

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);
Preferences prefs;
WebServer localServer(80);
bool wasWifiConnected   = false;
bool oledInitialized    = false;
uint8_t activeOledAddr  = OLED_I2C_PRIMARY;
bool usbTelemetryStream = true;

enum FaceExpression {
  FACE_NEUTRAL = 0,
  FACE_HAPPY,
  FACE_SAD,
  FACE_ANGRY,
  FACE_LOVELY,
  FACE_SURPRISED,
  FACE_SLEEPY
};

FaceExpression currentFace = FACE_NEUTRAL;
FaceExpression previousFace = FACE_NEUTRAL;

bool oledEnabled         = true;
String oledSummaryText   = "Treecko Bridge";
bool greetingActive      = false;
String greetingMessage   = "";
unsigned long greetingEndMs = 0;

unsigned long lastOledSyncSeq = 0;
unsigned long lastServoCmdSeq = 0;

float lastTempC       = 0.0f;
float lastHumidity    = 0.0f;
bool dhtValid         = false;
float ambientTempC    = NAN;
float ambientHum      = NAN;
bool ambientValid     = false;
float lastDistanceCm  = -1.0f;
bool motionDetected   = false;
int headAngle         = 90;
int bottomAngle       = 90;

unsigned long tempIntervalMs    = 5000;
float animationSpeed            = 1.0f;
unsigned long lastWifiAttemptMs = 0;
unsigned long lastHeartbeatMs   = 0;
unsigned long lastSensorPostMs  = 0;
unsigned long lastUsbTelemMs    = 0;
unsigned long nextBlinkAtMs     = 3200;
unsigned long blinkEndMs        = 0;
bool isBlinking                 = false;
unsigned long lastAnimFrameMs   = 0;
uint8_t animPhase               = 0;
bool oledNeedsRedraw            = true;

String unoRxBuffer = "";
String usbRxBuffer = "";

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
  return (FaceExpression)(((int)f + 1) % 7);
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
  Serial2.println("CMD:FACE=" + faceToString(currentFace));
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
    headAngle,
    bottomAngle,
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
  display.setCursor(10, 22);
  display.println("Treecko Uno Bridge");
  display.setCursor(20, 36);
  display.printf("OLED 0x%02X OK", activeOledAddr);
  display.display();
  Serial.printf("[OLED] Initialized SSD1306 at 0x%02X\n", activeOledAddr);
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
    Serial.println("[I2C] No I2C devices found on GPIO21/22.");
  }
}

void runOledDiagnosticTest() {
  if (!oledInitialized && !initOledDisplay()) return;
  display.clearDisplay();
  display.drawRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT, SSD1306_WHITE);
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(16, 14);
  display.println("TREECKO OLED OK!");
  display.setCursor(14, 28);
  display.printf("Addr: 0x%02X Bridge", activeOledAddr);
  display.setCursor(18, 42);
  display.println("USB Serial Sync");
  display.display();
  Serial.printf("[OLED] Test pattern rendered at 0x%02X\n", activeOledAddr);
}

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
  doc["head_angle"] = headAngle;
  doc["bottom_angle"] = bottomAngle;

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
    previousFace = currentFace;
    setFaceWithBlink(FACE_HAPPY, "Vanakkam! Hello!");
    greetingActive = true;
    greetingMessage = "Vanakkam! Hello!";
    greetingEndMs = millis() + 2000;
    Serial2.println("CMD:GREET");
  }
  if (localServer.hasArg("head")) {
    headAngle = localServer.arg("head").toInt();
    Serial2.printf("CMD:HEAD=%d\n", headAngle);
  }
  if (localServer.hasArg("bottom")) {
    bottomAngle = localServer.arg("bottom").toInt();
    Serial2.printf("CMD:BOTTOM=%d\n", bottomAngle);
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

void drawHeart(int cx, int cy, int r) {
  display.fillCircle(cx - r / 2, cy - r / 3, r / 2, SSD1306_WHITE);
  display.fillCircle(cx + r / 2, cy - r / 3, r / 2, SSD1306_WHITE);
  display.fillTriangle(cx - r, cy - r / 6, cx + r, cy - r / 6, cx, cy + r, SSD1306_WHITE);
}

void drawOled() {
  if (!oledInitialized) return;
  if (!oledEnabled) {
    display.clearDisplay();
    display.display();
    return;
  }

  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.print(WiFi.status() == WL_CONNECTED ? "WF:OK " : "USB   ");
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

  const int lx = 44, rx = 84, ey = 29;
  if (isBlinking && currentFace != FACE_SLEEPY) {
    display.fillRoundRect(lx - 11, ey - 1, 22, 3, 1, SSD1306_WHITE);
    display.fillRoundRect(rx - 11, ey - 1, 22, 3, 1, SSD1306_WHITE);
  } else {
    switch (currentFace) {
      case FACE_HAPPY:
        display.drawCircle(lx, ey + 4, 10, SSD1306_WHITE);
        display.fillRect(lx - 11, ey + 4, 22, 12, SSD1306_BLACK);
        display.drawCircle(rx, ey + 4, 10, SSD1306_WHITE);
        display.fillRect(rx - 11, ey + 4, 22, 12, SSD1306_BLACK);
        display.drawCircle(64, 38, 7, SSD1306_WHITE);
        display.fillRect(55, 30, 18, 9, SSD1306_BLACK);
        break;
      case FACE_SAD:
        display.fillRoundRect(lx - 9, ey - 4, 18, 11, 4, SSD1306_WHITE);
        display.fillRoundRect(rx - 9, ey - 4, 18, 11, 4, SSD1306_WHITE);
        {
          int tearY = ey + 10 + (animPhase % 3) * 3;
          display.fillCircle(lx - 4, tearY, 2, SSD1306_WHITE);
          display.fillCircle(rx + 4, tearY, 2, SSD1306_WHITE);
        }
        break;
      case FACE_ANGRY:
        display.fillRoundRect(lx - 9, ey - 2, 18, 10, 3, SSD1306_WHITE);
        display.fillRoundRect(rx - 9, ey - 2, 18, 10, 3, SSD1306_WHITE);
        display.fillTriangle(lx - 12, ey - 7, lx + 11, ey - 7, lx + 11, ey + 2, SSD1306_BLACK);
        display.fillTriangle(rx - 11, ey - 7, rx + 12, ey - 7, rx - 11, ey + 2, SSD1306_BLACK);
        display.drawLine(56, 45, 72, 45, SSD1306_WHITE);
        break;
      case FACE_LOVELY:
        drawHeart(lx, ey, (animPhase % 2 == 0) ? 8 : 9);
        drawHeart(rx, ey, (animPhase % 2 == 0) ? 8 : 9);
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
        display.setCursor(106, 16 - (animPhase % 3) * 2);
        display.print("Zz");
        break;
      default:
        display.fillRoundRect(lx - 9, ey - 8, 18, 16, 5, SSD1306_WHITE);
        display.fillRoundRect(rx - 9, ey - 8, 18, 16, 5, SSD1306_WHITE);
        display.fillCircle(lx + 2, ey - 1, 2, SSD1306_BLACK);
        display.fillCircle(rx + 2, ey - 1, 2, SSD1306_BLACK);
        display.drawLine(59, 44, 69, 44, SSD1306_WHITE);
        break;
    }
  }

  display.drawFastHLine(0, 52, SCREEN_WIDTH, SSD1306_WHITE);
  display.setCursor(0, 55);
  display.print((greetingActive && greetingMessage.length() > 0 ? greetingMessage : oledSummaryText).substring(0, 21));
  display.display();
}

void updateAnimations() {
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

  if (now - lastAnimFrameMs >= (unsigned long)(420.0f / animationSpeed)) {
    lastAnimFrameMs = now;
    if (currentFace != FACE_NEUTRAL && currentFace != FACE_HAPPY) {
      animPhase = (animPhase + 1) % 6;
      oledNeedsRedraw = true;
    }
  }

  if (oledNeedsRedraw) {
    oledNeedsRedraw = false;
    drawOled();
  }
}

void parseUnoLine(String line) {
  line.trim();
  if (!line.startsWith("SENSORS:")) return;
  String payload = line.substring(8);

  auto extractVal = [&](const String& key) -> String {
    int p = payload.indexOf(key + "=");
    if (p < 0) return "";
    int start = p + key.length() + 1;
    int comma = payload.indexOf(',', start);
    return comma < 0 ? payload.substring(start) : payload.substring(start, comma);
  };

  lastTempC      = extractVal("temp").toFloat();
  lastHumidity   = extractVal("hum").toFloat();
  dhtValid       = (extractVal("dht").toInt() == 1);
  lastDistanceCm = extractVal("dist").toFloat();
  motionDetected = (extractVal("pir").toInt() == 1);
  headAngle      = extractVal("head").toInt();
  bottomAngle    = extractVal("bot").toInt();
  oledNeedsRedraw = true;
}

void pollUnoSerial() {
  while (Serial2.available() > 0) {
    char c = (char)Serial2.read();
    if (c == '\n' || c == '\r') {
      if (unoRxBuffer.length() > 0) {
        parseUnoLine(unoRxBuffer);
        unoRxBuffer = "";
      }
    } else if (unoRxBuffer.length() < 160) {
      unoRxBuffer += c;
    }
  }
}

void applyBackendPayload(const String& payload) {
  TREECKO_JSON_DOC(1024);
  if (deserializeJson(doc, payload)) return;

  bool newOled = doc["oled_enabled"] | true;
  if (newOled != oledEnabled) {
    oledEnabled = newOled;
    oledNeedsRedraw = true;
  }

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

  Serial2.printf(
    "CMD:CFG=%d,%d,%d,%d,%d,%d,%d,%d\n",
    (doc["dht11_enabled"] | true) ? 1 : 0,
    (doc["pir_enabled"] | true) ? 1 : 0,
    (doc["ultrasonic_enabled"] | true) ? 1 : 0,
    (doc["servo_auto_scan"] | true) ? 1 : 0,
    (int)(doc["head_center"] | 90),
    (int)(doc["bottom_center"] | 90),
    (int)(doc["ultrasonic_threshold_cm"] | 35),
    intervalSec
  );

  unsigned long syncSeq = doc["sync_seq"] | 0;
  FaceExpression desired = parseFaceName(doc["desired_face"] | "neutral");
  String summary = doc["oled_summary"] | "Treecko Bridge";
  bool greet = doc["greeting_active"] | false;
  String greetMsg = doc["greeting_message"] | "";

  if (syncSeq != lastOledSyncSeq || desired != currentFace || summary != oledSummaryText) {
    lastOledSyncSeq = syncSeq;
    if (greet) {
      greetingActive = true;
      greetingMessage = greetMsg;
      greetingEndMs = millis() + 2000;
      Serial2.println("CMD:GREET");
    }
    setFaceWithBlink(desired, summary);
  }

  unsigned long servoSeq = doc["servo_command_seq"] | 0;
  if (servoSeq != lastServoCmdSeq) {
    lastServoCmdSeq = servoSeq;
    headAngle = doc["head_angle"] | 90;
    bottomAngle = doc["bottom_angle"] | 90;
    Serial2.printf("CMD:HEAD=%d\n", headAngle);
    Serial2.printf("CMD:BOTTOM=%d\n", bottomAngle);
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
  doc["head_angle"] = headAngle;
  doc["bottom_angle"] = bottomAngle;

  String jsonStr, resp;
  serializeJson(doc, jsonStr);
  if (postJsonToBackend("/api/esp32/heartbeat", jsonStr, resp) == 200) {
    applyBackendPayload(resp);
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
  if (lastDistanceCm > 0) doc["distance_cm"] = lastDistanceCm;
  doc["motion_detected"] = motionDetected;

  String jsonStr, resp;
  serializeJson(doc, jsonStr);
  if (postJsonToBackend("/api/esp32/sensors", jsonStr, resp) == 200) {
    applyBackendPayload(resp);
  }
}

void handleUsbCommand(String cmd) {
  cmd.trim();
  if (cmd.length() == 0) return;

  String upper = cmd;
  upper.toUpperCase();

  if (upper == "HELP") {
    Serial.println("=== Treecko ESP32+Uno Bridge Commands (115200 baud) ===");
    Serial.println("  FACE:<neutral|happy|sad|angry|lovely|surprised|sleepy|NEXT>");
    Serial.println("  OLED:<ON|OFF|TEXT:<msg>> | BLINK | TEST:OLED | I2C_SCAN");
    Serial.println("  AMBIENT:<temp>|<hum> | SYNC:<face>|<temp>|<hum>|<msg>");
    Serial.println("  GREET | SCAN | HEAD:<0-180> | BOTTOM:<0-180> | CENTER");
    Serial.println("  STATUS | PING | WIFI:<ssid>|<pass>|<url> | WIFI_RESET");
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
  } else if (upper == "CENTER") {
    headAngle = 90;
    bottomAngle = 90;
    Serial2.println("CMD:HEAD=90");
    Serial2.println("CMD:BOTTOM=90");
    Serial.println("[SERVO] Centered Head=90 Bottom=90");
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
    FaceExpression nextF = parseFaceName(cmd.substring(5));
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
    previousFace = currentFace;
    setFaceWithBlink(FACE_HAPPY, "Vanakkam! Hello!");
    greetingActive = true;
    greetingMessage = "Vanakkam! Hello!";
    greetingEndMs = millis() + 2000;
    Serial2.println("CMD:GREET");
    Serial.println("[GREETING] Forwarded to Uno & OLED");
  } else if (upper == "SCAN") {
    Serial2.println("CMD:SCAN");
    Serial.println("[SERVO] Forwarded head scan to Uno");
  } else if (upper.startsWith("HEAD:")) {
    headAngle = constrain(cmd.substring(5).toInt(), 0, 180);
    Serial2.printf("CMD:HEAD=%d\n", headAngle);
    Serial.printf("[SERVO] Head -> %d\n", headAngle);
  } else if (upper.startsWith("BOTTOM:")) {
    bottomAngle = constrain(cmd.substring(7).toInt(), 0, 180);
    Serial2.printf("CMD:BOTTOM=%d\n", bottomAngle);
    Serial.printf("[SERVO] Bottom -> %d\n", bottomAngle);
  } else if (upper == "OLED:ON") {
    oledEnabled = true;
    oledNeedsRedraw = true;
    Serial.println("[OLED] Enabled");
  } else if (upper == "OLED:OFF") {
    oledEnabled = false;
    oledNeedsRedraw = true;
    Serial.println("[OLED] Disabled");
  } else if (upper.startsWith("OLED:TEXT:")) {
    oledSummaryText = cmd.substring(10).substring(0, 21);
    oledEnabled = true;
    oledNeedsRedraw = true;
    Serial.println("[OLED] Text -> " + oledSummaryText);
  } else {
    Serial.println("[SERIAL] Unknown command '" + cmd + "'. Type HELP");
  }
}

void pollUsbSerialCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (usbRxBuffer.length() > 0) {
        handleUsbCommand(usbRxBuffer);
        usbRxBuffer = "";
      }
    } else if (usbRxBuffer.length() < 250) {
      usbRxBuffer += c;
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n=== Treecko Uno+ESP32 Bridge Starting ===");
  Serial2.begin(9600, SERIAL_8N1, UNO_RX2_PIN, UNO_TX2_PIN);

  initOledDisplay();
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
  pollUsbSerialCommands();
  pollUnoSerial();
  updateAnimations();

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
