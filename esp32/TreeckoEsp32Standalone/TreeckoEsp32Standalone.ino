/*
 * ============================================================================
 * Treecko Bot — ESP32 DevKit V1 STANDALONE firmware (ported from Arduino Uno)
 * Same features as TreeckoUnoBridge.ino: OLED faces, DHT11, HC-SR04, PIR,
 * 2x SG90 servos, and the full USB Serial command set (HELP, FACE:happy,
 * HEAD:90, BOTTOM:90, GREET, SCAN, OLED:TEXT:..., I2C_SCAN, CMD:CFG=...).
 *
 * Serial Monitor / Dashboard: 115200 baud, line ending = Newline
 *
 * Required Arduino Libraries (Library Manager):
 *   1. ESP32Servo (by Kevin Harrington)       <- replaces Servo.h
 *   2. DHT sensor library (Adafruit) + Adafruit Unified Sensor
 *   3. Adafruit GFX Library
 *   4. Adafruit SSD1306
 *   Board package: "esp32" by Espressif. Board: "ESP32 Dev Module".
 *
 * Wiring (ESP32 DevKit V1):
 *   OLED SSD1306 128x64 I2C : SDA -> GPIO 21, SCL -> GPIO 22, VCC -> 3.3V, GND
 *   DHT11 DATA              -> GPIO 4   (VCC 3.3V)
 *   HC-SR04 TRIG            -> GPIO 25  (VCC 5V)
 *   HC-SR04 ECHO            -> GPIO 26  THROUGH a 1k + 2k voltage divider (5V -> 3.3V)
 *   PIR OUT                 -> GPIO 27
 *   Head SG90 signal        -> GPIO 18  (VCC -> external 5V, common GND)
 *   Bottom SG90 signal      -> GPIO 19  (VCC -> external 5V, common GND)
 *   All grounds must be common (ESP32, servo supply, sensors).
 * ============================================================================
 */

#include <Wire.h>
#include <ESP32Servo.h>
#include <DHT.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

// Set to 1 to drive a 128x64 SSD1306 OLED on ESP32 GPIO21 (SDA) / GPIO22 (SCL)
#define UNO_ENABLE_OLED     1
#define UNO_SERIAL_BAUD     115200 // ESP32 USB serial speed (set Serial Monitor to 115200)

#define SCREEN_WIDTH        128
#define SCREEN_HEIGHT       64
#define OLED_I2C_PRIMARY    0x3C
#define OLED_I2C_SECONDARY  0x3D

#define OLED_SDA_PIN        21
#define OLED_SCL_PIN        22

#define DHT_PIN             4
#define DHT_TYPE            DHT11
#define TRIG_PIN            25
#define ECHO_PIN            26   // MUST use 5V->3.3V divider
#define PIR_PIN             27
#define HEAD_SERVO_PIN      18
#define BOTTOM_SERVO_PIN    19

#if UNO_ENABLE_OLED
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);
#endif

DHT dht(DHT_PIN, DHT_TYPE);
Servo headServo;
Servo bottomServo;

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

bool oledInitialized    = false;
bool oledEnabled        = true;
uint8_t activeOledAddr  = OLED_I2C_PRIMARY;
bool oledNeedsRedraw    = true;

// Talking mouth (dashboard Voice Assistant sends SPEAK:ON / SPEAK:OFF)
bool talking                        = false;
uint8_t talkPhase                   = 0;
unsigned long lastTalkFrameMs       = 0;
unsigned long talkStartMs           = 0;

bool dht11Enabled       = true;
bool pirEnabled         = true;
bool ultrasonicEnabled  = true;
bool servoAutoScan      = true;

int headCenterAngle     = 90;
int bottomCenterAngle   = 90;
int currentHeadAngle    = 90;
int currentBottomAngle  = 90;
int ultrasonicThreshold = 35;
unsigned long tempIntervalMs = 5000;

// Sensor & ambient weather values
float lastTempC         = 0.0f;
float lastHumidity      = 0.0f;
bool dhtValid           = false;
float ambientTempC      = 0.0f;
float ambientHum        = 0.0f;
bool ambientValid       = false;
float lastDistanceCm    = -1.0f;
bool motionDetected     = false;

// OLED banner & greeting
char oledSummaryText[22] = "Treecko ESP32 OK";
bool greetingActive      = false;
unsigned long greetingEndMs = 0;

// Blinking & expression animation
unsigned long nextBlinkAtMs   = 3200;
unsigned long blinkEndMs      = 0;
bool isBlinking               = false;
unsigned long lastAnimFrameMs = 0;
uint8_t animPhase             = 0;

// Non-blocking sensor timers
unsigned long lastDhtReadMs    = 0;
unsigned long lastProxReadMs   = 0;
unsigned long lastSendPacketMs = 0;
unsigned long lastLocalGreetMs = 0;

// Head servo 30-second scan state machine
enum HeadScanPhase {
  SCAN_IDLE = 0,
  SCAN_LEFT,
  SCAN_HOLD_LEFT,
  SCAN_RIGHT,
  SCAN_HOLD_RIGHT,
  SCAN_RETURN_CENTER
};
HeadScanPhase headScanPhase    = SCAN_IDLE;
unsigned long lastHeadScanMs   = 0;
unsigned long headPhaseTimerMs = 0;
const unsigned long HEAD_SCAN_INTERVAL_MS = 30000;

// Bottom servo reaction timer
bool bottomReacting            = false;
unsigned long bottomReactEndMs = 0;

// Fixed serial command buffer
char rxBuffer[96];
uint8_t rxLen = 0;

int clampAngle(int a) {
  if (a < 0) return 0;
  if (a > 180) return 180;
  return a;
}

const char* faceToName(FaceExpression f) {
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

FaceExpression parseFaceName(const char* name) {
  if (!name) return FACE_NEUTRAL;
  if (strcasecmp(name, "happy") == 0 || strcasecmp(name, "smile") == 0)     return FACE_HAPPY;
  if (strcasecmp(name, "sad") == 0 || strcasecmp(name, "cry") == 0)         return FACE_SAD;
  if (strcasecmp(name, "angry") == 0 || strcasecmp(name, "mad") == 0)       return FACE_ANGRY;
  if (strcasecmp(name, "lovely") == 0 || strcasecmp(name, "love") == 0)     return FACE_LOVELY;
  if (strcasecmp(name, "surprised") == 0 || strcasecmp(name, "wow") == 0)   return FACE_SURPRISED;
  if (strcasecmp(name, "sleepy") == 0 || strcasecmp(name, "sleep") == 0)    return FACE_SLEEPY;
  return FACE_NEUTRAL;
}

void setSummaryText(const char* msg) {
  if (!msg || msg[0] == '\0') return;
  strncpy(oledSummaryText, msg, 21);
  oledSummaryText[21] = '\0';
}

void setFaceWithBlink(FaceExpression nextF, const char* msg = NULL) {
  if (nextF != currentFace) {
    isBlinking = true;
    blinkEndMs = millis() + 95;
  }
  currentFace = nextF;
  if (msg != NULL) {
    setSummaryText(msg);
  } else {
    snprintf(oledSummaryText, sizeof(oledSummaryText), "Face: %s", faceToName(nextF));
  }
  oledNeedsRedraw = true;
}

void moveHead(int angle) {
  int safe = clampAngle(angle);
  if (safe != currentHeadAngle) {
    currentHeadAngle = safe;
    headServo.write(currentHeadAngle);
  }
}

void moveBottom(int angle) {
  int safe = clampAngle(angle);
  if (safe != currentBottomAngle) {
    currentBottomAngle = safe;
    bottomServo.write(currentBottomAngle);
  }
}

void triggerBottomReaction(const char* greetText) {
  unsigned long now = millis();
  if (!greetingActive) {
    previousFace = currentFace;
  }
  greetingActive = true;
  greetingEndMs = now + 2000;
  lastLocalGreetMs = now;
  setFaceWithBlink(FACE_HAPPY, greetText ? greetText : "Vanakkam! Hello!");

  moveBottom(clampAngle(bottomCenterAngle + 28));
  bottomReacting = true;
  bottomReactEndMs = now + 1400;
}

// ============================================================================
// OLED RENDERING ON ESP32 (GPIO21 = SDA, GPIO22 = SCL)
// ============================================================================
bool initUnoOled() {
#if UNO_ENABLE_OLED
  Wire.begin(OLED_SDA_PIN, OLED_SCL_PIN);
  Wire.setClock(400000);
  if (display.begin(SSD1306_SWITCHCAPVCC, OLED_I2C_PRIMARY)) {
    activeOledAddr = OLED_I2C_PRIMARY;
    oledInitialized = true;
  } else if (display.begin(SSD1306_SWITCHCAPVCC, OLED_I2C_SECONDARY)) {
    activeOledAddr = OLED_I2C_SECONDARY;
    oledInitialized = true;
  } else {
    oledInitialized = false;
    Serial.println(F("[OLED] Not found at 0x3C or 0x3D (check SDA=GPIO21 SCL=GPIO22)"));
    return false;
  }
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(16, 22);
  display.println(F("Treecko ESP32 OLED"));
  display.setCursor(26, 36);
  display.print(F("Addr 0x"));
  display.println(activeOledAddr, HEX);
  display.display();
  Serial.print(F("[OLED] ESP32 SSD1306 ready at 0x"));
  Serial.println(activeOledAddr, HEX);
  return true;
#else
  return false;
#endif
}

#if UNO_ENABLE_OLED
void drawHeart(int cx, int cy, int r) {
  display.fillCircle(cx - r / 2, cy - r / 3, r / 2, SSD1306_WHITE);
  display.fillCircle(cx + r / 2, cy - r / 3, r / 2, SSD1306_WHITE);
  display.fillTriangle(cx - r, cy - r / 6, cx + r, cy - r / 6, cx, cy + r, SSD1306_WHITE);
}

void drawUnoOled() {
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
  display.print(F("ESP32 "));

  if (dhtValid) {
    display.print(F("T:"));
    display.print((int)round(lastTempC));
    display.print(F("C H:"));
    display.print((int)round(lastHumidity));
    display.print(F("%"));
  } else if (ambientValid) {
    display.print(F("T:"));
    display.print((int)round(ambientTempC));
    display.print(F("C H:"));
    display.print((int)round(ambientHum));
    display.print(F("%"));
  } else {
    display.print(F("T:--C H:--%"));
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
        display.drawCircle(64, 48, 6, SSD1306_WHITE);
        display.fillRect(56, 48, 16, 8, SSD1306_BLACK);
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
        display.print(F("Zz"));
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

  // Talking mouth overlay while the laptop speaker is speaking
  if (talking && !isBlinking) {
    display.fillRect(52, 37, 24, 14, SSD1306_BLACK);
    int mouthH = 3 + (talkPhase % 4) * 3;          // 3,6,9,12 px
    display.drawRoundRect(58, 44 - mouthH / 2, 12, mouthH, 2, SSD1306_WHITE);
  }

  display.drawFastHLine(0, 52, SCREEN_WIDTH, SSD1306_WHITE);
  display.setCursor(0, 55);
  display.print(oledSummaryText);
  display.display();
}
#endif

void updateAnimationsAndOled() {
  unsigned long now = millis();
  if (greetingActive && now >= greetingEndMs) {
    greetingActive = false;
    setFaceWithBlink(previousFace, "Treecko ESP32 OK");
  }

  if (!isBlinking && now >= nextBlinkAtMs) {
    isBlinking = true;
    blinkEndMs = now + 150;
    oledNeedsRedraw = true;
  } else if (isBlinking && now >= blinkEndMs) {
    isBlinking = false;
    nextBlinkAtMs = now + 3400 + (unsigned long)random(400, 1800);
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

  if (now - lastAnimFrameMs >= 420) {
    lastAnimFrameMs = now;
    if (currentFace != FACE_NEUTRAL && currentFace != FACE_HAPPY) {
      animPhase = (animPhase + 1) % 6;
      oledNeedsRedraw = true;
    }
  }

#if UNO_ENABLE_OLED
  if (oledNeedsRedraw) {
    oledNeedsRedraw = false;
    drawUnoOled();
  }
#else
  oledNeedsRedraw = false;
#endif
}

// ============================================================================
// SENSORS & SERVOS
// ============================================================================
float readUltrasonicCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration = pulseIn(ECHO_PIN, HIGH, 25000);
  if (duration <= 0) return -1.0f;
  float cm = (duration * 0.0343f) / 2.0f;
  if (cm < 2.0f || cm > 400.0f) return -1.0f;
  return cm;
}

void updateSensors() {
  unsigned long now = millis();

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

  if (now - lastProxReadMs >= 200) {
    lastProxReadMs = now;
    motionDetected = pirEnabled ? (digitalRead(PIR_PIN) == HIGH) : false;

    if (ultrasonicEnabled) {
      float d = readUltrasonicCm();
      if (d > 0) lastDistanceCm = d;
    } else {
      lastDistanceCm = -1.0f;
    }

    bool proxHit = ultrasonicEnabled && (lastDistanceCm > 1.0f) && (lastDistanceCm <= ultrasonicThreshold);
    bool pirHit  = pirEnabled && motionDetected;
    if ((proxHit || pirHit) && (now - lastLocalGreetMs > 6000)) {
      triggerBottomReaction("Motion! Hello!");
    }
  }
}

void updateServos() {
  unsigned long now = millis();

  if (bottomReacting && now >= bottomReactEndMs) {
    bottomReacting = false;
    moveBottom(bottomCenterAngle);
  }

  if (!servoAutoScan) {
    if (headScanPhase != SCAN_IDLE) {
      headScanPhase = SCAN_IDLE;
      moveHead(headCenterAngle);
    }
    return;
  }

  switch (headScanPhase) {
    case SCAN_IDLE:
      if (now - lastHeadScanMs >= HEAD_SCAN_INTERVAL_MS) {
        lastHeadScanMs = now;
        headScanPhase = SCAN_LEFT;
      }
      break;
    case SCAN_LEFT:
      moveHead(headCenterAngle - 30);
      headPhaseTimerMs = now;
      headScanPhase = SCAN_HOLD_LEFT;
      break;
    case SCAN_HOLD_LEFT:
      if (now - headPhaseTimerMs >= 700) headScanPhase = SCAN_RIGHT;
      break;
    case SCAN_RIGHT:
      moveHead(headCenterAngle + 30);
      headPhaseTimerMs = now;
      headScanPhase = SCAN_HOLD_RIGHT;
      break;
    case SCAN_HOLD_RIGHT:
      if (now - headPhaseTimerMs >= 700) headScanPhase = SCAN_RETURN_CENTER;
      break;
    case SCAN_RETURN_CENTER:
      moveHead(headCenterAngle);
      headScanPhase = SCAN_IDLE;
      break;
  }
}

void sendTelemetryPacket() {
  unsigned long now = millis();
  if (now - lastSendPacketMs < 1000) return;
  lastSendPacketMs = now;

  Serial.print(F("SENSORS:temp="));
  Serial.print(lastTempC, 1);
  Serial.print(F(",hum="));
  Serial.print(lastHumidity, 1);
  Serial.print(F(",dht="));
  Serial.print(dhtValid ? 1 : 0);
  Serial.print(F(",dist="));
  Serial.print(lastDistanceCm, 1);
  Serial.print(F(",pir="));
  Serial.print(motionDetected ? 1 : 0);
  Serial.print(F(",head="));
  Serial.print(currentHeadAngle);
  Serial.print(F(",bot="));
  Serial.print(currentBottomAngle);
  Serial.print(F(",face="));
  Serial.println(faceToName(currentFace));
}

void processSerialLine(char* line) {
  // Trim trailing/leading spaces
  while (*line == ' ' || *line == '\t') line++;
  int len = strlen(line);
  while (len > 0 && (line[len - 1] == ' ' || line[len - 1] == '\t')) {
    line[--len] = '\0';
  }
  if (len == 0) return;

  if (strcasecmp(line, "HELP") == 0) {
    Serial.println(F("Commands: STATUS | FACE:<name> | FACE:NEXT | BLINK | GREET | SCAN | HEAD:<0-180> | BOTTOM:<0-180> | OLED:ON | OLED:OFF | OLED:TEXT:<msg> | AMBIENT:<t>|<h> | TEST:OLED | I2C_SCAN"));
  } else if (strcasecmp(line, "PING") == 0) {
    Serial.print(F("[PONG] esp32 oled="));
    Serial.print(oledInitialized ? F("OK") : F("ERR"));
    Serial.print(F(" face="));
    Serial.println(faceToName(currentFace));
  } else if (strcasecmp(line, "STATUS") == 0) {
    lastSendPacketMs = 0;
    sendTelemetryPacket();
  } else if (strcasecmp(line, "I2C_SCAN") == 0) {
    Serial.println(F("[I2C] Scanning GPIO21/22..."));
    for (uint8_t a = 1; a < 127; a++) {
      Wire.beginTransmission(a);
      if (Wire.endTransmission() == 0) {
        Serial.print(F("[I2C] Found 0x"));
        Serial.println(a, HEX);
      }
    }
  } else if (strcasecmp(line, "TEST:OLED") == 0 || strcasecmp(line, "OLED:TEST") == 0) {
#if UNO_ENABLE_OLED
    if (!oledInitialized) initUnoOled();
    if (oledInitialized) {
      display.clearDisplay();
      display.drawRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT, SSD1306_WHITE);
      display.setCursor(16, 20);
      display.println(F("ESP32 OLED OK!"));
      display.setCursor(16, 36);
      display.print(F("Addr 0x"));
      display.println(activeOledAddr, HEX);
      display.display();
      Serial.println(F("[OLED] Diagnostic test rendered"));
    }
#endif
  } else if (strcasecmp(line, "BLINK") == 0) {
    isBlinking = true;
    blinkEndMs = millis() + 140;
    oledNeedsRedraw = true;
  } else if (strncasecmp(line, "CMD:HEAD=", 9) == 0 || strncasecmp(line, "HEAD:", 5) == 0) {
    int angle = atoi(line + (strncasecmp(line, "CMD:", 4) == 0 ? 9 : 5));
    moveHead(angle);
    Serial.print(F("[SERVO] Head -> "));
    Serial.println(currentHeadAngle);
  } else if (strncasecmp(line, "CMD:BOTTOM=", 11) == 0 || strncasecmp(line, "BOTTOM:", 7) == 0) {
    int angle = atoi(line + (strncasecmp(line, "CMD:", 4) == 0 ? 11 : 7));
    moveBottom(angle);
    Serial.print(F("[SERVO] Bottom -> "));
    Serial.println(currentBottomAngle);
  } else if (strcasecmp(line, "CENTER") == 0) {
    moveHead(headCenterAngle);
    moveBottom(bottomCenterAngle);
    Serial.println(F("[SERVO] Centered"));
  } else if (strcasecmp(line, "CMD:GREET") == 0 || strcasecmp(line, "GREET") == 0) {
    triggerBottomReaction("Vanakkam! Hello!");
    Serial.println(F("[GREETING] Played on ESP32 & OLED"));
  } else if (strcasecmp(line, "CMD:SCAN") == 0 || strcasecmp(line, "SCAN") == 0) {
    headScanPhase = SCAN_LEFT;
    Serial.println(F("[SERVO] Scan triggered"));
  } else if (strcasecmp(line, "FACE:NEXT") == 0 || strcasecmp(line, "NEXT") == 0) {
    setFaceWithBlink((FaceExpression)(((int)currentFace + 1) % 7));
    Serial.print(F("[SERIAL] Face -> "));
    Serial.println(faceToName(currentFace));
  } else if (strncasecmp(line, "CMD:FACE=", 9) == 0 || strncasecmp(line, "FACE:", 5) == 0) {
    const char* fname = line + (strncasecmp(line, "CMD:", 4) == 0 ? 9 : 5);
    setFaceWithBlink(parseFaceName(fname));
    Serial.print(F("[SERIAL] Face -> "));
    Serial.println(faceToName(currentFace));
  } else if (strcasecmp(line, "NEUTRAL") == 0 || strcasecmp(line, "HAPPY") == 0 || strcasecmp(line, "SAD") == 0 ||
             strcasecmp(line, "ANGRY") == 0 || strcasecmp(line, "LOVELY") == 0 || strcasecmp(line, "SURPRISED") == 0 || strcasecmp(line, "SLEEPY") == 0) {
    setFaceWithBlink(parseFaceName(line));
    Serial.print(F("[SERIAL] Face -> "));
    Serial.println(faceToName(currentFace));
  } else if (strcasecmp(line, "OLED:ON") == 0) {
    oledEnabled = true;
    oledNeedsRedraw = true;
    Serial.println(F("[OLED] ON"));
  } else if (strcasecmp(line, "OLED:OFF") == 0) {
    oledEnabled = false;
    oledNeedsRedraw = true;
    Serial.println(F("[OLED] OFF"));
  } else if (strncasecmp(line, "OLED:TEXT:", 10) == 0) {
    setSummaryText(line + 10);
    oledEnabled = true;
    oledNeedsRedraw = true;
    Serial.print(F("[OLED] Text -> "));
    Serial.println(oledSummaryText);
  } else if (strcasecmp(line, "SPEAK:ON") == 0 || strcasecmp(line, "SPEAK:OFF") == 0) {
    talking = (strcasecmp(line, "SPEAK:ON") == 0);
    talkStartMs = millis();
    talkPhase = 0;
    oledNeedsRedraw = true;
    Serial.println(talking ? F("[SERIAL] Speaking mouth ON") : F("[SERIAL] Speaking mouth OFF"));
  } else if (strncasecmp(line, "AMBIENT:", 8) == 0) {
    char* sep = strchr(line + 8, '|');
    if (sep) {
      *sep = '\0';
      ambientTempC = atof(line + 8);
      ambientHum = atof(sep + 1);
      ambientValid = true;
      oledNeedsRedraw = true;
      Serial.println(F("[OLED] Ambient updated"));
    }
  } else if (strncasecmp(line, "SYNC:", 5) == 0) {
    char* p1 = strchr(line + 5, '|');
    if (p1) {
      *p1 = '\0';
      char* p2 = strchr(p1 + 1, '|');
      char* p3 = p2 ? strchr(p2 + 1, '|') : NULL;
      if (p2 && p3) {
        *p2 = '\0';
        *p3 = '\0';
        if (strcmp(p1 + 1, "--") != 0 && strcmp(p2 + 1, "--") != 0) {
          ambientTempC = atof(p1 + 1);
          ambientHum = atof(p2 + 1);
          ambientValid = true;
        }
        setFaceWithBlink(parseFaceName(line + 5), p3 + 1);
      } else {
        setFaceWithBlink(parseFaceName(line + 5));
      }
      Serial.print(F("[SYNC] ESP32 OLED -> "));
      Serial.println(faceToName(currentFace));
    }
  } else if (strncasecmp(line, "CMD:CFG=", 8) == 0) {
    char* params = line + 8;
    int vals[8];
    int idx = 0;
    char* tok = strtok(params, ",");
    while (tok && idx < 8) {
      vals[idx++] = atoi(tok);
      tok = strtok(NULL, ",");
    }
    if (idx == 8) {
      dht11Enabled        = (vals[0] == 1);
      pirEnabled          = (vals[1] == 1);
      ultrasonicEnabled   = (vals[2] == 1);
      servoAutoScan       = (vals[3] == 1);
      headCenterAngle     = clampAngle(vals[4]);
      bottomCenterAngle   = clampAngle(vals[5]);
      ultrasonicThreshold = max(5, min(250, vals[6]));
      tempIntervalMs      = (unsigned long)max(2, min(120, vals[7])) * 1000UL;
    }
  }
}

void pollSerialCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (rxLen > 0) {
        rxBuffer[rxLen] = '\0';
        processSerialLine(rxBuffer);
        rxLen = 0;
      }
    } else if (rxLen < sizeof(rxBuffer) - 1) {
      rxBuffer[rxLen++] = c;
    }
  }
}

void setup() {
  Serial.begin(UNO_SERIAL_BAUD);
  delay(300);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(PIR_PIN, INPUT);

  initUnoOled();
  dht.begin();

  // ESP32Servo: reserve PWM timers and use standard 50 Hz SG90 timing
  ESP32PWM::allocateTimer(0);
  ESP32PWM::allocateTimer(1);
  headServo.setPeriodHertz(50);
  bottomServo.setPeriodHertz(50);
  headServo.attach(HEAD_SERVO_PIN, 500, 2400);
  bottomServo.attach(BOTTOM_SERVO_PIN, 500, 2400);
  headServo.write(headCenterAngle);
  bottomServo.write(bottomCenterAngle);

  Serial.println(F("=== Treecko ESP32 + OLED Ready ==="));
}

void loop() {
  pollSerialCommands();
  updateSensors();
  updateServos();
  updateAnimationsAndOled();
  sendTelemetryPacket();
}
