import { useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../services/api';

const WIRING_ROWS = [
  { component: 'SSD1306 OLED (0.96" I2C, 0x3C)', pin: 'VCC / GND / SDA / SCL', esp32: '3.3V / GND / GPIO 21 / GPIO 22', notes: 'Default I2C bus' },
  { component: 'Head SG90 Servo', pin: 'Signal / VCC / GND', esp32: 'GPIO 18 / Ext 5V / Common GND', notes: 'Use external regulated 5V supply' },
  { component: 'Bottom SG90 Servo', pin: 'Signal / VCC / GND', esp32: 'GPIO 19 / Ext 5V / Common GND', notes: 'Share GND with ESP32' },
  { component: 'HC-SR04 Ultrasonic', pin: 'VCC / GND / TRIG / ECHO', esp32: '5V / GND / GPIO 25 / GPIO 26', notes: 'ECHO MUST use 1kΩ + 2kΩ voltage divider (5V to 3.3V)' },
  { component: 'PIR Motion Sensor', pin: 'VCC / GND / OUT', esp32: '5V (or 3.3V) / GND / GPIO 27', notes: '3.3V logic output' },
  { component: 'DHT11 Temp & Humidity', pin: 'VCC / GND / DATA', esp32: '3.3V / GND / GPIO 4', notes: 'Configurable in TreeckoBot.ino' },
];

export function HardwareGuideView() {
  const [dlError, setDlError] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0b1f44] dark:text-sky-50">
              ESP32 DevKit V1 Complete Wiring Table
            </h2>
            <p className="mt-1 text-xs text-[#475e84] dark:text-slate-400">
              All GPIO assignments avoid strapping pins and ADC2 Wi-Fi conflicts. Always connect external 5V servo ground to ESP32 GND.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDlError(null);
              void api.downloadProjectZip().catch((err) => {
                setDlError(err instanceof Error ? err.message : 'ZIP download failed.');
              });
            }}
            className="flex items-center gap-2 rounded-xl bg-[#102a5c] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#163a7d] dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>Download Full Project (.zip)</span>
          </button>
        </div>
        {dlError && (
          <p className="mt-3 rounded-xl border border-rose-500/40 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
            {dlError}
          </p>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#102a5c]/15 dark:border-cyan-400/20 text-[#475e84] dark:text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Module</th>
                <th className="py-2.5 pr-4 font-medium">Module Pins</th>
                <th className="py-2.5 pr-4 font-medium">ESP32 Connection</th>
                <th className="py-2.5 font-medium">Important Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#102a5c]/10 dark:divide-slate-800/80 text-[#0b1f44] dark:text-slate-200">
              {WIRING_ROWS.map((row) => (
                <tr key={row.component} className="hover:bg-[#102a5c]/5 dark:hover:bg-cyan-500/5">
                  <td className="py-3 pr-4 font-semibold text-[#0b1f44] dark:text-sky-100">{row.component}</td>
                  <td className="py-3 pr-4 font-mono text-[#102a5c] dark:text-cyan-200">{row.pin}</td>
                  <td className="py-3 pr-4 font-mono text-[#1d4ed8] dark:text-emerald-300">{row.esp32}</td>
                  <td className="py-3 text-[#475e84] dark:text-slate-400">{row.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="glass-panel rounded-2xl p-5 sm:p-6">
          <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
            Local Hardware vs. Render Cloud Architecture
          </h3>
          <p className="mt-2 text-xs leading-relaxed text-[#475e84] dark:text-slate-300">
            A Flask app hosted on Render runs inside a cloud container—it cannot physically access your laptop&apos;s USB serial port or laptop webcam directly. Instead:
          </p>
          <ul className="mt-3 space-y-2 text-xs text-[#475e84] dark:text-slate-400 list-disc pl-4">
            <li>
              <strong className="text-[#0b1f44] dark:text-sky-100">Browser Handles Laptop Hardware:</strong> Your browser accesses the webcam (<code className="text-[#102a5c] dark:text-cyan-200">getUserMedia</code>), speech APIs, and USB Serial (<code className="text-[#102a5c] dark:text-cyan-200">Web Serial API</code> over HTTPS/localhost).
            </li>
            <li>
              <strong className="text-[#0b1f44] dark:text-sky-100">Offline LAN Mode (No Internet):</strong> Run Flask locally on Ubuntu (<code className="text-[#102a5c] dark:text-cyan-200">python app.py</code>) and point ESP32 <code className="text-[#102a5c] dark:text-cyan-200">BACKEND_URL</code> to your laptop&apos;s LAN IP (e.g. <code className="text-[#102a5c] dark:text-cyan-200">http://192.168.1.100:5000</code>).
            </li>
            <li>
              <strong className="text-[#0b1f44] dark:text-sky-100">Render Cloud Mode:</strong> Point ESP32 <code className="text-[#102a5c] dark:text-cyan-200">BACKEND_URL</code> to your public <code className="text-[#102a5c] dark:text-cyan-200">https://...onrender.com</code> URL for remote control over the internet.
            </li>
          </ul>
        </div>

        <div className="glass-panel rounded-2xl p-5 sm:p-6">
          <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
            ESP32 Sync &amp; Quick Ubuntu Setup
          </h3>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-[#102a5c]/20 dark:border-slate-800 bg-[#0b1f44] dark:bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-cyan-200">
{`# 1. Find your Ubuntu LAN IP for ESP32 BACKEND_URL
hostname -I

# 2. Build React UI into backend/static
npm install && npm run build
cp -r dist/* backend/static/

# 3. Start Flask backend locally (port 5000)
cd backend && python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
python app.py`}
          </pre>
        </div>
      </div>
    </div>
  );
}
