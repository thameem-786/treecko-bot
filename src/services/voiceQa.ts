import type { ExpressionType, RobotStatus } from '../types/treecko';

export interface VoiceAnswer {
  text: string;
  expression: ExpressionType;
  matchedId: string | null;
}

interface QaEntry {
  id: string;
  question: string; // shown as a quick-ask button
  keywords: string[][]; // any inner group whose words ALL appear => match
  expression: ExpressionType;
  answer: (status: RobotStatus | null) => string;
}

function tempText(status: RobotStatus | null): string {
  if (!status) return 'I cannot read the temperature right now.';
  const s = status.sensors;
  if (status.settings.dht11_enabled && s.dht_valid && s.temperature_c != null) {
    const hum = s.humidity_pct != null ? ` and humidity is ${Math.round(s.humidity_pct)} percent` : '';
    return `The room temperature is ${s.temperature_c.toFixed(1)} degrees Celsius${hum}.`;
  }
  if (status.weather?.temperature_c != null) {
    const place = status.weather.location_name ? ` in ${status.weather.location_name}` : '';
    return `The outside temperature${place} is ${status.weather.temperature_c.toFixed(1)} degrees Celsius.`;
  }
  return 'My temperature sensor is not ready yet. Please connect the D H T 11 sensor.';
}

// The 10 predefined questions
export const QA_LIST: QaEntry[] = [
  {
    id: 'name',
    question: 'What is your name?',
    keywords: [['your', 'name'], ['who', 'are', 'you'], ['introduce']],
    expression: 'happy',
    answer: () => 'My name is Treecko Bot. I am your friendly companion robot.',
  },
  {
    id: 'creator',
    question: 'Who made you?',
    keywords: [['who', 'made'], ['who', 'built'], ['who', 'created'], ['your', 'creator'], ['your', 'maker']],
    expression: 'lovely',
    answer: () => 'I was designed and built by Thameem using an ESP32, sensors and a lot of love.',
  },
  {
    id: 'how-are-you',
    question: 'How are you?',
    keywords: [['how', 'are', 'you'], ['how', 'you', 'doing'], ['how', 'do', 'you', 'feel']],
    expression: 'happy',
    answer: () => 'I am doing great, thank you for asking! How are you?',
  },
  {
    id: 'abilities',
    question: 'What can you do?',
    keywords: [['what', 'can', 'you', 'do'], ['your', 'features'], ['your', 'abilities'], ['help', 'me']],
    expression: 'surprised',
    answer: () =>
      'I can show faces on my screen, read temperature and humidity, detect people nearby, move my head, and answer your questions.',
  },
  {
    id: 'time',
    question: 'What time is it?',
    keywords: [['time'], ['clock']],
    expression: 'neutral',
    answer: () => {
      const t = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
      return `The time is ${t}.`;
    },
  },
  {
    id: 'date',
    question: "What is today's date?",
    keywords: [['date'], ['what', 'day'], ['today', 'date']],
    expression: 'neutral',
    answer: () => {
      const d = new Date().toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
      return `Today is ${d}.`;
    },
  },
  {
    id: 'temperature',
    question: 'What is the temperature?',
    keywords: [['temperature'], ['how', 'hot'], ['how', 'cold'], ['humidity'], ['weather']],
    expression: 'neutral',
    answer: (status) => tempText(status),
  },
  {
    id: 'joke',
    question: 'Tell me a joke',
    keywords: [['joke'], ['make', 'me', 'laugh'], ['funny']],
    expression: 'happy',
    answer: () => 'Why did the robot go on a holiday? Because it needed to recharge its batteries!',
  },
  {
    id: 'esp32',
    question: 'What is ESP32?',
    keywords: [['esp32'], ['esp', '32'], ['what', 'is', 'iot'], ['microcontroller']],
    expression: 'surprised',
    answer: () =>
      'The ESP32 is a small, powerful chip with built in Wi Fi and Bluetooth. It is the brain that controls my screen, sensors and servo motors.',
  },
  {
    id: 'hello',
    question: 'Say hello',
    keywords: [['hello'], ['hi'], ['hey'], ['vanakkam'], ['namaste'], ['good', 'morning'], ['good', 'evening'], ['say', 'hello']],
    expression: 'lovely',
    answer: () => 'Vanakkam! Hello! It is so nice to meet you.',
  },
];

export const FALLBACK_ANSWER: VoiceAnswer = {
  text: 'Sorry, I do not know that yet. Try asking my name, the time, the temperature, or tell me a joke.',
  expression: 'sad',
  matchedId: null,
};

function normalize(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function findAnswer(question: string, status: RobotStatus | null): VoiceAnswer {
  const words = new Set(normalize(question));
  if (words.size === 0) return FALLBACK_ANSWER;

  let best: { entry: QaEntry; score: number } | null = null;
  for (const entry of QA_LIST) {
    for (const group of entry.keywords) {
      if (group.every((w) => words.has(w))) {
        // longer keyword groups are more specific
        if (!best || group.length > best.score) best = { entry, score: group.length };
      }
    }
  }
  if (!best) return FALLBACK_ANSWER;
  return {
    text: best.entry.answer(status),
    expression: best.entry.expression,
    matchedId: best.entry.id,
  };
}

// Split text into <=21 character lines so it fits the 0.96" OLED status bar.
export function toOledChunks(text: string, maxLen = 21): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    const w = word.length > maxLen ? word.slice(0, maxLen) : word;
    if (!current) {
      current = w;
    } else if ((current + ' ' + w).length <= maxLen) {
      current += ' ' + w;
    } else {
      chunks.push(current);
      current = w;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
