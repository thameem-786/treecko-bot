import { useState } from 'react';
import { BookOpen, Camera, Cloud, Cpu, Search, Smile, Terminal, Wifi } from 'lucide-react';

type ManualSectionId = 'all' | 'getting-started' | 'servos-oled' | 'camera' | 'wifi-hardware' | 'serial' | 'render';

const MANUAL_SECTIONS: {
  id: Exclude<ManualSectionId, 'all'>;
  title: string;
  icon: typeof BookOpen;
  summary: string;
  steps: string[];
  code?: string;
}[] = [
  {
    id: 'getting-started',
    title: '01. Dashboard & Companion Overview',
    icon: Smile,
    summary:
      'Control Treecko Bot’s central animated character, OLED mirror, offline rule-based assistant, and hardware modules from a single view.',
    steps: [
      'Use the 7 expression buttons (Neutral, Happy, Sad, Angry, Lovely, Surprised, Sleepy) on Dashboard or Face Studio to immediately update both the screen character and the ESP32 SSD1306 OLED.',
      'Click Trigger 2s Greeting or Wave & Greet to play a 2-second happy reaction with bottom servo wave and OLED greeting banner.',
      'Ask Treecko Assistant for status ("status", "temperature", "humidity"), expressions ("be happy", "be lovely"), jokes, or time—100% offline with zero external API keys.',
      'Toggle Light Mode (pure white with dark blue) or Dark Mode (dark navy with cyan glassmorphism) anytime from the sidebar or top workspace bar.',
    ],
  },
  {
    id: 'servos-oled',
    title: '02. Live Head & Bottom Servo Control + OLED Sync',
    icon: Cpu,
    summary:
      'Adjust Head Pan (GPIO 18 / Uno Pin 9) and Bottom Base (GPIO 19 / Uno Pin 10) angles in real time with mandatory OLED feedback.',
    steps: [
      'Drag the Head Servo (0°–180°) or Bottom Base Servo (0°–180°) slider on the Dashboard to rotate Treecko live on screen and stream angles to your hardware.',
      'Every face selection, servo angle change, quick OLED message, and camera emotion update automatically increments the OLED sync counter and updates the SSD1306 bottom status bar.',
      'Use Quick Routines (Look Around Scan, Happy Bounce, Center All, Sleep Mode) for one-tap coordinated motion and OLED mood updates.',
      'Power SG90 servos from an external regulated 5V supply with a shared common GND to prevent ESP32 brownout resets.',
    ],
  },
  {
    id: 'camera',
    title: '03. Live Camera Emotion Sync',
    icon: Camera,
    summary:
      'Start your laptop webcam locally to detect faces, report Happy 100%, and mirror emotions to the Dashboard and OLED.',
    steps: [
      'Open the Live Camera tab and click Start Camera. Video stays strictly inside your browser or local network.',
      'When Auto Sync Camera → OLED is ON, detecting a smiling/present face reports Happy 100% and immediately updates the Dashboard character and ESP32 OLED.',
      'You can also click any Manual Face Override button in the Live Camera panel at any time.',
    ],
  },
  {
    id: 'wifi-hardware',
    title: '04. Wi-Fi & Hardware Bridge (ESP32 + Arduino Uno)',
    icon: Wifi,
    summary:
      'Configure Wi-Fi directly from the Dashboard without re-flashing firmware, or run Arduino Uno for sensors/servos alongside ESP32 for Wi-Fi/OLED.',
    steps: [
      'Click Connect Wi-Fi in the ESP32 card or top bar, enter your 2.4 GHz Wi-Fi SSID, Password, and Backend URL (click Use Current URL), then push over USB Serial.',
      'The ESP32 saves your credentials in NVS flash (Preferences), reconnects immediately, and prints [WIFI] Connected! IP=... in the Serial Monitor.',
      'If running locally on http://localhost:5000 on the same Wi-Fi, you can also enter the ESP32 IP in Direct Local Wi-Fi Link for instant LAN polling.',
      'If using Arduino Uno (TreeckoUnoBridge.ino) + ESP32 (TreeckoEsp32Bridge.ino), remember to unplug Uno Pins 0 & 1 before flashing the Uno and use a 1kΩ + 2kΩ voltage divider from Uno TX (Pin 1) to ESP32 GPIO 16 (RX2).',
    ],
  },
  {
    id: 'serial',
    title: '05. USB Serial Monitor Commands',
    icon: Terminal,
    summary:
      'Connect Chrome or Edge directly to ESP32 (115200 baud) or Arduino Uno (9600 baud) to test OLED I2C wiring, stream telemetry, and sync faces live.',
    steps: [
      'Wire the SSD1306 OLED (ESP32: SDA GPIO21, SCL GPIO22, 3.3V | Uno: SDA A4, SCL A5) and flash the matching .ino sketch.',
      'Close Arduino IDE Serial Monitor so /dev/ttyUSB0 or COM port is free, then open the Serial Monitor tab in Chrome/Edge.',
      'Click Select USB Port & Connect, then run I2C_SCAN and TEST:OLED to confirm 0x3C/0x3D OLED detection.',
      'Use any FACE:... or OLED command below to update both the Dashboard OLED mirror and physical OLED simultaneously.',
    ],
    code: `HELP
PING
STATUS
I2C_SCAN
TEST:OLED
FACE:happy        # neutral | happy | sad | angry | lovely | surprised | sleepy
FACE:NEXT         # cycle through all 7 faces
BLINK
OLED:ON           # or OLED:OFF
OLED:TEXT:Hello!  # custom bottom OLED banner (max 21 chars)
AMBIENT:28.5|65   # sync room temp & humidity to OLED HUD
GREET
SCAN
HEAD:120          # 0 to 180 degrees
BOTTOM:90         # 0 to 180 degrees
CENTER
WIFI:MySSID|MyPassword|https://your-app.onrender.com`,
  },
  {
    id: 'render',
    title: '06. Updating & Deploying on Render.com',
    icon: Cloud,
    summary:
      'Keep your single Render Web Service synced whenever you pull or push dashboard updates.',
    steps: [
      'Push your updated code to GitHub (git add . && git commit -m "Update dashboard" && git push).',
      'In Render Dashboard → Settings, verify Build Command is: npm install --legacy-peer-deps && npm run build && mkdir -p backend/static && cp -r dist/* backend/static/ && pip install -r backend/requirements.txt',
      'Verify Start Command is: cd backend && gunicorn app:app --bind 0.0.0.0:$PORT --workers 1 --threads 4',
      'In Render Environment, set PYTHON_VERSION = 3.11.9 and NODE_VERSION = 20.18.0, then click Manual Deploy → Deploy latest commit.',
    ],
  },
];

export function UserManualView() {
  const [activeSection, setActiveSection] = useState<ManualSectionId>('all');
  const [query, setQuery] = useState('');

  const normalizedQuery = query.trim().toLowerCase();
  const visibleSections = MANUAL_SECTIONS.filter((sec) => {
    if (activeSection !== 'all' && sec.id !== activeSection) return false;
    if (!normalizedQuery) return true;
    const haystack = `${sec.title} ${sec.summary} ${sec.steps.join(' ')} ${sec.code ?? ''}`.toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#0b1f44] dark:text-sky-50">
              Treecko Bot User Manual
            </h2>
            <p className="mt-1 text-xs text-[#475e84] dark:text-slate-400">
              Complete operational guide for dashboard controls, live servos, camera emotion sync, ESP32/Uno wiring, and Render deployment.
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#475e84] dark:text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search manual..."
              className="h-9 w-full rounded-xl border border-[#102a5c]/20 bg-white pl-9 pr-3 text-xs text-[#0b1f44] placeholder:text-[#64748b] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/75 dark:text-sky-50 dark:focus:border-cyan-400"
            />
          </div>
        </div>

        {/* Topic Filter Bar */}
        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[#102a5c]/15 dark:border-cyan-400/15 pt-4">
          <button
            type="button"
            onClick={() => setActiveSection('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'all'
                ? 'bg-[#102a5c] text-white dark:bg-cyan-500/25 dark:text-cyan-100'
                : 'bg-[#f1f5f9] text-[#475e84] hover:text-[#0b1f44] dark:bg-slate-900/70 dark:text-slate-400 dark:hover:text-sky-100'
            }`}
          >
            All Topics
          </button>
          {MANUAL_SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setActiveSection(s.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeSection === s.id
                  ? 'bg-[#102a5c] text-white dark:bg-cyan-500/25 dark:text-cyan-100'
                  : 'bg-[#f1f5f9] text-[#475e84] hover:text-[#0b1f44] dark:bg-slate-900/70 dark:text-slate-400 dark:hover:text-sky-100'
              }`}
            >
              {s.title.replace(/^\d+\.\s*/, '')}
            </button>
          ))}
        </div>
      </div>

      {visibleSections.length === 0 ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-xs text-[#475e84] dark:text-slate-400">
          No manual topics matched &ldquo;{query}&rdquo;. Clear search to view all chapters.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {visibleSections.map((section) => {
            const Icon = section.icon;
            return (
              <section key={section.id} className="glass-panel flex flex-col justify-between rounded-2xl p-5 sm:p-6">
                <div>
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#102a5c] text-white dark:bg-cyan-500/20 dark:text-cyan-300 shrink-0">
                      <Icon className="h-4 w-4" />
                    </div>
                    <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
                      {section.title}
                    </h3>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-[#475e84] dark:text-slate-300">
                    {section.summary}
                  </p>

                  <ol className="mt-3.5 space-y-2 border-t border-[#102a5c]/10 dark:border-cyan-400/15 pt-3 text-xs leading-relaxed text-[#0b1f44] dark:text-slate-300 list-decimal pl-4">
                    {section.steps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>

                {section.code && (
                  <pre className="mt-4 overflow-x-auto rounded-xl border border-[#102a5c]/20 dark:border-slate-800 bg-[#0b1f44] dark:bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-cyan-200">
                    {section.code}
                  </pre>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
