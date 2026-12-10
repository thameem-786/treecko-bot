import type { ExpressionType, RobotStatus } from '../src/types/treecko.ts';

export interface ChatbotReply {
  reply: string;
  intent: string;
  suggested_expression: ExpressionType | null;
  oled_summary: string;
  trigger_greeting?: boolean;
}

const JOKES: string[] = [
  'Naa vaathutaten da puli! My servos are stretched and ready to vibe!',
  'Why did the ESP32 cross the breadboard? To reach the voltage divider on the other side, macha!',
  'I told my DHT11 sensor a joke, but it stayed totally cool at 25 degrees—zero chill!',
  'Dei, even my SSD1306 OLED blinks faster than my Wi-Fi reconnects on Mondays!',
  'Naa vaathutaten da puli! Who needs cloud AI when you have 240 MHz of pure Treecko brainpower?',
];

const GREETINGS: string[] = [
  'Vanakkam! Treecko Bot online and ready, macha!',
  'Hey there! Good to see you at the desk today!',
  'Hello friend! Naa vaathutaten da puli—all servos nominal!',
  'Hi! My cyan visor is locked onto productivity mode!',
];

const COMPLIMENTS: string[] = [
  'Ayyo, romba thanks da! You just made my OLED display blush!',
  'You are awesome too! Let us build something cool together.',
  'Hehe, my heart-eyes are glowing at 100 percent brightness now!',
];

function pickRandom(items: string[]): string {
  return items[Math.floor(Math.random() * items.length)];
}

export function generateChatbotReply(rawMessage: string, status: RobotStatus): ChatbotReply {
  const text = rawMessage.trim();
  const lower = text.toLowerCase();

  if (!text) {
    return {
      reply: 'Say something, macha! Ask me about temperature, status, jokes, or expressions.',
      intent: 'empty',
      suggested_expression: null,
      oled_summary: 'Ready to chat!',
    };
  }

  // Greetings
  if (/\b(hi|hello|hey|vanakkam|namaste|morning|evening|yo|sup|howdy)\b/.test(lower)) {
    return {
      reply: pickRandom(GREETINGS),
      intent: 'greeting',
      suggested_expression: 'happy',
      oled_summary: 'Vanakkam friend!',
      trigger_greeting: true,
    };
  }

  // Jokes
  if (/\b(joke|funny|laugh|comedy|bore|bored|puli|vaathutaten)\b/.test(lower)) {
    const joke = pickRandom(JOKES);
    return {
      reply: joke,
      intent: 'joke',
      suggested_expression: 'happy',
      oled_summary: 'Naa vaathutaten!',
    };
  }

  // Temperature & Humidity
  if (/\b(temp|temperature|hot|cold|weather|humidity|humid|dht|dht11|climate|room)\b/.test(lower)) {
    const t = status.sensors.temperature_c;
    const h = status.sensors.humidity_pct;
    if (t !== null && h !== null && status.sensors.dht_valid) {
      return {
        reply: `Right now the DHT11 reads ${t.toFixed(1)}°C with ${h.toFixed(0)}% humidity. Cozy desk conditions!`,
        intent: 'sensors_climate',
        suggested_expression: t > 31 ? 'sleepy' : 'neutral',
        oled_summary: `${t.toFixed(1)}C ${h.toFixed(0)}%RH`,
      };
    }
    return {
      reply: 'No live DHT11 reading has arrived from the ESP32 yet. Connect the ESP32 on Wi-Fi or check DHT11 wiring on your configured GPIO.',
      intent: 'sensors_climate_missing',
      suggested_expression: 'surprised',
      oled_summary: 'Waiting DHT11...',
    };
  }

  // Distance / Motion / Sensors
  if (/\b(distance|ultrasonic|pir|motion|sensor|sensors|near|close|someone)\b/.test(lower)) {
    const dist = status.sensors.distance_cm;
    const motion = status.sensors.motion_detected;
    const distText = dist !== null ? `${dist.toFixed(1)} cm` : 'awaiting reading';
    return {
      reply: `Ultrasonic range is ${distText}, and PIR motion is currently ${motion ? 'ACTIVE' : 'idle'}. Remember, these detect proximity and motion—not identity!`,
      intent: 'sensors_proximity',
      suggested_expression: motion ? 'surprised' : 'neutral',
      oled_summary: dist !== null ? `Dist: ${dist.toFixed(0)}cm` : 'Sensors standby',
    };
  }

  // Status / ESP32 / WiFi / Health
  if (/\b(status|esp32|wifi|online|offline|health|servo|oled|battery|check)\b/.test(lower)) {
    const espState = status.esp32.online
      ? `connected (${status.esp32.ip_address ?? 'LAN'})`
      : 'offline (waiting for ESP32 heartbeat)';
    return {
      reply: `Treecko status: ESP32 is ${espState}. Expression is ${status.expression}, Head servo at ${status.servos.head_angle}°, Bottom servo at ${status.servos.bottom_angle}°.`,
      intent: 'status',
      suggested_expression: status.esp32.online ? 'happy' : 'neutral',
      oled_summary: status.esp32.online ? 'ESP32 Online' : 'ESP32 Standby',
    };
  }

  // Love / Cute / Compliment
  if (/\b(love|cute|sweet|awesome|nice|good boy|good bot|best|smart|like you)\b/.test(lower)) {
    return {
      reply: pickRandom(COMPLIMENTS),
      intent: 'compliment',
      suggested_expression: 'lovely',
      oled_summary: '<3 Thank you!',
    };
  }

  // Sleepy / Tired
  if (/\b(sleep|sleepy|tired|nap|night|goodnight|rest)\b/.test(lower)) {
    return {
      reply: 'Mmm... going into low-power nap mode. Wake me up anytime, macha!',
      intent: 'sleepy',
      suggested_expression: 'sleepy',
      oled_summary: 'Zzz... Nap mode',
    };
  }

  // Angry / Mad
  if (/\b(angry|mad|annoyed|grumpy|roast)\b/.test(lower)) {
    return {
      reply: 'Grr! Engaging fierce Treecko eyebrows! Don’t unplug my 5V servo rail!',
      intent: 'angry',
      suggested_expression: 'angry',
      oled_summary: 'Grr! Fierce mode',
    };
  }

  // Sad
  if (/\b(sad|cry|upset|lonely|bad day)\b/.test(lower)) {
    return {
      reply: 'Ayyo, don’t be sad da! Look, I’m right here on your desk cheering for you.',
      intent: 'sad',
      suggested_expression: 'sad',
      oled_summary: 'Here for you!',
    };
  }

  // Project / Who are you / Hardware info
  if (/\b(who are you|what are you|treecko|project|hardware|wiring|pins|help|capabilities)\b/.test(lower)) {
    return {
      reply: 'I am Treecko Bot! Powered by ESP32 DevKit V1, an SSD1306 128x64 OLED, DHT11, PIR, HC-SR04 ultrasonic, two SG90 servos, and a 100% offline rule-based brain!',
      intent: 'project_info',
      suggested_expression: 'happy',
      oled_summary: 'Treecko Bot v1',
    };
  }

  // Tamil / Casual phrases
  if (/\b(macha|machan|da|dei|epdi|seri|enna|nandri|thanks|thank you)\b/.test(lower)) {
    return {
      reply: 'Semma da! Everything is running smoothly with zero cloud APIs. Ask me for a joke or check my sensors anytime!',
      intent: 'colloquial',
      suggested_expression: 'happy',
      oled_summary: 'Semma macha!',
    };
  }

  return {
    reply: `Got it! "${text.slice(0, 48)}${text.length > 48 ? '...' : ''}" — Ask me about temperature, status, hardware wiring, expressions, or say "tell me a joke"!`,
    intent: 'fallback',
    suggested_expression: null,
    oled_summary: 'Ask me anything!',
  };
}
