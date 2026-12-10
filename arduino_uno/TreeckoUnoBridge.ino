/*
 * ============================================================================
 * Treecko Bot — Arduino Uno Sensor & Servo Controller (UART Bridge to ESP32)
 * Compatible with Arduino IDE 1.8.19+
 *
 * Required Arduino Libraries:
 *   1. Servo (Built-in)
 *   2. DHT sensor library (by Adafruit) + Adafruit Unified Sensor
 *
 * Wiring (Arduino Uno <-> Sensors & Servos):
 *   DHT11 DATA       -> Pin 2  (VCC -> 5V or 3.3V, GND -> GND)
 *   HC-SR04 TRIG     -> Pin 3  (VCC -> 5V, GND -> GND)
 *   HC-SR04 ECHO     -> Pin 4  (Direct to Uno Pin 4; Uno is 5V native)
 *   PIR OUT          -> Pin 5  (VCC -> 5V, GND -> GND)
 *   Head SG90 Servo  -> Pin 9  (VCC -> External 5V PSU, GND -> Common GND)
 *   Bottom SG90      -> Pin 10 (VCC -> External 5V PSU, GND -> Common GND)
 *
 * Wiring (Arduino Uno <-> ESP32 DevKit V1 UART @ 9600 baud):
 *   Uno TX (Pin 1)   -> 1k Ohm + 2k Ohm Voltage Divider -> ESP32 GPIO 16 (RX2)
 *   Uno RX (Pin 0)   <- Direct Wire <- ESP32 GPIO 17 (TX2)
 *   Uno GND          <-> ESP32 GND <-> External 5V PSU GND
 *
 * IMPORTANT: Unplug Uno Pin 0 (RX) and Pin 1 (TX) wires before uploading
 *            this sketch to the Arduino Uno over USB, then reconnect them!
 * ============================================================================
 */

#include <Servo.h>
#include <DHT.h>

// ============================================================================
// PIN DEFINITIONS
// ============================================================================
#define DHT_PIN           2
#define DHT_TYPE          DHT11
#define TRIG_PIN          3
#define ECHO_PIN          4
#define PIR_PIN           5
#define HEAD_SERVO_PIN    9
#define BOTTOM_SERVO_PIN  10

// ============================================================================
// HARDWARE OBJECTS & CONFIG
// ============================================================================
DHT dht(DHT_PIN, DHT_TYPE);
Servo headServo;
Servo bottomServo;

bool dht11Enabled       = true;
bool pirEnabled         = true;
bool ultrasonicEnabled  = true;
bool servoAutoScan      = true;

int headCenterAngle     = 90;
int bottomCenterAngle   = 90;
int currentHeadAngle    = 90;
int currentBottomAngle  = 90;
int ultrasonicThreshold = 35;       // cm
unsigned long tempIntervalMs = 5000;

// Sensor values
float lastTempC         = 0.0;
float lastHumidity      = 0.0;
bool dhtValid           = false;
float lastDistanceCm    = -1.0;
bool motionDetected     = false;

// Non-blocking timers
unsigned long lastDhtReadMs       = 0;
unsigned long lastProxReadMs      = 0;
unsigned long lastSendPacketMs    = 0;
unsigned long lastLocalGreetMs    = 0;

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

String rxBuffer = "";

int clampAngle(int a) {
  if (a < 0) return 0;
  if (a > 180) return 180;
  return a;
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

float readUltrasonicCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration = pulseIn(ECHO_PIN, HIGH, 25000);
  if (duration <= 0) return -1.0;
  float cm = (duration * 0.0343) / 2.0;
  if (cm < 2.0 || cm > 400.0) return -1.0;
  return cm;
}

void triggerBottomReaction() {
  unsigned long now = millis();
  if (now - lastLocalGreetMs < 6000) return;
  lastLocalGreetMs = now;
  moveBottom(clampAngle(bottomCenterAngle + 28));
  bottomReacting = true;
  bottomReactEndMs = now + 1400;
}

void updateSensors() {
  unsigned long now = millis();

  if (dht11Enabled && (now - lastDhtReadMs >= tempIntervalMs)) {
    lastDhtReadMs = now;
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t) && !isnan(h) && t > -10.0 && t < 80.0 && h >= 0.0 && h <= 100.0) {
      lastTempC = t;
      lastHumidity = h;
      dhtValid = true;
    } else {
      dhtValid = false;
    }
  }

  if (now - lastProxReadMs >= 200) {
    lastProxReadMs = now;

    motionDetected = pirEnabled ? (digitalRead(PIR_PIN) == HIGH) : false;

    if (ultrasonicEnabled) {
      float d = readUltrasonicCm();
      if (d > 0) lastDistanceCm = d;
    } else {
      lastDistanceCm = -1.0;
    }

    bool proxHit = ultrasonicEnabled && (lastDistanceCm > 1.0) && (lastDistanceCm <= ultrasonicThreshold);
    bool pirHit  = pirEnabled && motionDetected;
    if (proxHit || pirHit) {
      triggerBottomReaction();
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

void sendTelemetryToEsp32() {
  unsigned long now = millis();
  if (now - lastSendPacketMs < 500) return;
  lastSendPacketMs = now;

  // Format: SENSORS:temp=26.4,hum=58.0,dht=1,dist=30.5,pir=0,head=90,bot=90
  Serial.print("SENSORS:temp=");
  Serial.print(lastTempC, 1);
  Serial.print(",hum=");
  Serial.print(lastHumidity, 1);
  Serial.print(",dht=");
  Serial.print(dhtValid ? 1 : 0);
  Serial.print(",dist=");
  Serial.print(lastDistanceCm, 1);
  Serial.print(",pir=");
  Serial.print(motionDetected ? 1 : 0);
  Serial.print(",head=");
  Serial.print(currentHeadAngle);
  Serial.print(",bot=");
  Serial.println(currentBottomAngle);
}

void processEsp32Command(String line) {
  line.trim();
  if (line.length() == 0) return;

  if (line.startsWith("CMD:HEAD=")) {
    int angle = line.substring(9).toInt();
    moveHead(angle);
  } else if (line.startsWith("CMD:BOTTOM=")) {
    int angle = line.substring(11).toInt();
    moveBottom(angle);
  } else if (line == "CMD:GREET") {
    triggerBottomReaction();
  } else if (line == "CMD:SCAN") {
    headScanPhase = SCAN_LEFT;
  } else if (line.startsWith("CMD:CFG=")) {
    // Format: CMD:CFG=dht,pir,us,scan,hCenter,bCenter,thresh,intervalSec
    String params = line.substring(8);
    int vals[8];
    int idx = 0;
    int start = 0;
    for (int i = 0; i <= params.length() && idx < 8; i++) {
      if (i == params.length() || params.charAt(i) == ',') {
        vals[idx++] = params.substring(start, i).toInt();
        start = i + 1;
      }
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

void pollEsp32Commands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (rxBuffer.length() > 0) {
        processEsp32Command(rxBuffer);
        rxBuffer = "";
      }
    } else {
      rxBuffer += c;
    }
  }
}

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(PIR_PIN, INPUT);

  dht.begin();

  headServo.attach(HEAD_SERVO_PIN);
  bottomServo.attach(BOTTOM_SERVO_PIN);
  headServo.write(headCenterAngle);
  bottomServo.write(bottomCenterAngle);
}

void loop() {
  pollEsp32Commands();
  updateSensors();
  updateServos();
  sendTelemetryToEsp32();
}
