/*
 * ============================================================================
 * Treecko Bot — ESP32 Wi-Fi + OLED Bridge (Paired with Arduino Uno)
 * Compatible with Arduino IDE 1.8.19+
 *
 * Use this sketch when sensors (DHT11, PIR, HC-SR04) & SG90 servos are wired
 * to an Arduino Uno running `TreeckoUnoBridge.ino`, while the ESP32 handles:
 *   1. SSD1306 0.96" 128x64 I2C OLED (SDA -> GPIO 21, SCL -> GPIO 22, 0x3C)
 *   2. Wi-Fi & HTTPS/HTTP sync with Flask/Render Dashboard
 *   3. UART2 Bridge to Arduino Uno (GPIO 16 RX2, GPIO 17 TX2 @ 9600 baud)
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

// ============================================================================
// USER CONFIGURATION (Can also be updated live from Dashboard USB Wi-Fi modal)
// ============================================================================
const char* DEFAULT_WIFI_SSID     = "YOUR_WIFI_SSID";
const char* DEFAULT_WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

// Local Ubuntu Flask: "http://192.168.1.100:5000"
// Render Cloud URL:   "https://your-treecko-bot.onrender.com"
String BACKEND_URL        = "https://your-treecko-bot.onrender.com";

String wifiSsid = DEFAULT_WIFI_SSID;
String wifiPass = DEFAULT_WIFI_PASSWORD;

const char* DEVICE_ID        = "esp32-uno-bridge-01";
const char* FIRMWARE_VERSION = "1.1.0-uno-bridge";

#define OLED_SDA_PIN   21
#define OLED_SCL_PIN   22
#define OLED_I2C_ADDR  0x3C
#define SCREEN_WIDTH   128
#define SCREEN_HEIGHT  64

#define UNO_RX2_PIN    16  // Connect via 1k/2k divider from Uno Pin 1 (TX)
#define UNO_TX2_PIN    17  // Connect directly to Uno Pin 0 (RX)

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);
Preferences prefs;
WebServer localServer(80);
bool wasWifiConnected = false;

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

// Latest sensor telemetry received from Arduino Uno
float lastTempC       = 0.0f;
float lastHumidity    = 0.0f;
bool dhtValid         = false;
float lastDistanceCm  = -1.0f;
bool motionDetected   = false;
int headAngle         = 90;
int bottomAngle       = 90;

unsigned long tempIntervalMs    = 5000;
float animationSpeed            = 1.0f;
unsigned long lastWifiAttemptMs = 0;
unsigned long lastHeartbeatMs   = 0;
unsigned long lastSensorPostMs  = 0;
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
  doc["head_angle"] = headAngle;
  doc["bottom_angle"] = bottomAngle;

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
    previousFace = currentFace;
    currentFace = FACE_HAPPY;
    greetingActive = true;
    greetingMessage = "Vanakkam! Hello!";
    greetingEndMs = millis() + 2000;
    oledNeedsRedraw = true;
    Serial2.println("CMD:GREET");
  }
  if (localServer.hasArg("head")) {
    Serial2.printf("CMD:HEAD=%d\n", localServer.arg("head").toInt());
  }
  if (localServer.hasArg("bottom")) {
    Serial2.printf("CMD:BOTTOM=%d\n", localServer.arg("bottom").toInt());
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

void drawHeart(int cx, int cy, int r) {
  display.fillCircle(cx - r / 2, cy - r / 3, r / 2, SSD1306_WHITE);
  display.fillCircle(cx + r / 2, cy - r / 3, r / 2, SSD1306_WHITE);
  display.fillTriangle(cx - r, cy - r / 6, cx + r, cy - r / 6, cx, cy + r, SSD1306_WHITE);
}

void drawOled() {
  if (!oledEnabled) {
    display.clearDisplay();
    display.display();
    return;
  }

  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.print(WiFi.status() == WL_CONNECTED ? "WF:OK " : "WF:-- ");
  if (dhtValid) {
    display.print((int)round(lastTempC));
    display.print("C ");
    display.print((int)round(lastHumidity));
    display.print("%");
  } else {
    display.print("--C --%");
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
    } else {
      unoRxBuffer += c;
    }
  }
}

void applyBackendPayload(const String& payload) {
  StaticJsonDocument<1024> doc;
  if (deserializeJson(doc, payload)) return;

  bool newOled = doc["oled_enabled"] | true;
  if (newOled != oledEnabled) {
    oledEnabled = newOled;
    oledNeedsRedraw = true;
  }

  int intervalSec = doc["temp_interval_sec"] | 5;
  tempIntervalMs = (unsigned long)max(2, intervalSec) * 1000UL;
  animationSpeed = doc["animation_speed"] | 1.0f;

  // Push config down to Arduino Uno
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
    currentFace = desired;
    oledSummaryText = summary;
    oledNeedsRedraw = true;
  }

  unsigned long servoSeq = doc["servo_command_seq"] | 0;
  if (servoSeq != lastServoCmdSeq) {
    lastServoCmdSeq = servoSeq;
    Serial2.printf("CMD:HEAD=%d\n", (int)(doc["head_angle"] | 90));
    Serial2.printf("CMD:BOTTOM=%d\n", (int)(doc["bottom_angle"] | 90));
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
  StaticJsonDocument<256> body;
  body["device_id"] = DEVICE_ID;
  body["ip"] = WiFi.localIP().toString();
  body["rssi"] = WiFi.RSSI();
  body["firmware_version"] = FIRMWARE_VERSION;
  body["current_face"] = faceToString(currentFace);
  body["head_angle"] = headAngle;
  body["bottom_angle"] = bottomAngle;

  String jsonStr, resp;
  serializeJson(body, jsonStr);
  if (postJsonToBackend("/api/esp32/heartbeat", jsonStr, resp) == 200) {
    applyBackendPayload(resp);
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
  if (lastDistanceCm > 0) body["distance_cm"] = lastDistanceCm;
  body["motion_detected"] = motionDetected;

  String jsonStr, resp;
  serializeJson(body, jsonStr);
  if (postJsonToBackend("/api/esp32/sensors", jsonStr, resp) == 200) {
    applyBackendPayload(resp);
  }
}

void pollUsbSerialCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      usbRxBuffer.trim();
      if (usbRxBuffer.length() > 0) {
        String upper = usbRxBuffer;
        upper.toUpperCase();
        if (upper.startsWith("WIFI:")) {
          String payload = usbRxBuffer.substring(5);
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
        } else if (upper.startsWith("FACE:")) {
          currentFace = parseFaceName(usbRxBuffer.substring(5));
          oledNeedsRedraw = true;
        } else if (upper == "GREET") {
          Serial2.println("CMD:GREET");
        } else if (upper == "SCAN") {
          Serial2.println("CMD:SCAN");
        } else if (upper.startsWith("HEAD:")) {
          Serial2.println("CMD:HEAD=" + usbRxBuffer.substring(5));
        } else if (upper.startsWith("BOTTOM:")) {
          Serial2.println("CMD:BOTTOM=" + usbRxBuffer.substring(7));
        } else if (upper == "OLED:ON") {
          oledEnabled = true;
          oledNeedsRedraw = true;
        } else if (upper == "OLED:OFF") {
          oledEnabled = false;
          oledNeedsRedraw = true;
        } else if (upper == "STATUS") {
          Serial.printf("WiFi=%s IP=%s Temp=%.1f Hum=%.0f Dist=%.1f PIR=%d\n",
            WiFi.status() == WL_CONNECTED ? "OK" : "DOWN",
            WiFi.localIP().toString().c_str(),
            lastTempC, lastHumidity, lastDistanceCm, motionDetected ? 1 : 0);
        }
        usbRxBuffer = "";
      }
    } else {
      usbRxBuffer += c;
    }
  }
}

void setup() {
  Serial.begin(115200);
  Serial2.begin(9600, SERIAL_8N1, UNO_RX2_PIN, UNO_TX2_PIN);

  Wire.begin(OLED_SDA_PIN, OLED_SCL_PIN);
  if (display.begin(SSD1306_SWITCHCAPVCC, OLED_I2C_ADDR)) {
    display.clearDisplay();
    display.setTextSize(1);
    display.setTextColor(SSD1306_WHITE);
    display.setCursor(12, 26);
    display.println("Treecko Uno Bridge");
    display.display();
  }

  loadWifiCredentials();
  setupLocalWebServer();
  ensureWifiConnected();
}

void loop() {
  unsigned long now = millis();
  ensureWifiConnected();
  localServer.handleClient();
  pollUsbSerialCommands();
  pollUnoSerial();
  updateAnimations();

  if (now - lastHeartbeatMs >= 1200) {
    lastHeartbeatMs = now;
    sendHeartbeat();
  }
  if (now - lastSensorPostMs >= tempIntervalMs) {
    lastSensorPostMs = now;
    sendSensorData();
  }
}
