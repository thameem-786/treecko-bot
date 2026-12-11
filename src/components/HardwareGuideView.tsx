const ESP32_WIRING_ROWS = [
  { component: 'SSD1306 OLED (0.96" I2C, 0x3C)', pin: 'VCC / GND / SDA / SCL', esp32: '3.3V / GND / GPIO 21 / GPIO 22', notes: 'Default I2C bus' },
  { component: 'Head SG90 Servo', pin: 'Signal / VCC / GND', esp32: 'GPIO 18 / Ext 5V / Common GND', notes: 'Use external regulated 5V supply' },
  { component: 'Bottom SG90 Servo', pin: 'Signal / VCC / GND', esp32: 'GPIO 19 / Ext 5V / Common GND', notes: 'Share GND with ESP32' },
  { component: 'HC-SR04 Ultrasonic', pin: 'VCC / GND / TRIG / ECHO', esp32: '5V / GND / GPIO 25 / GPIO 26', notes: 'ECHO MUST use 1kΩ + 2kΩ voltage divider (5V to 3.3V)' },
  { component: 'PIR Motion Sensor', pin: 'VCC / GND / OUT', esp32: '5V (or 3.3V) / GND / GPIO 27', notes: '3.3V logic output' },
  { component: 'DHT11 Temp & Humidity', pin: 'VCC / GND / DATA', esp32: '3.3V / GND / GPIO 4', notes: 'Configurable in TreeckoBot.ino' },
];

const UNO_BRIDGE_ROWS = [
  { component: 'SSD1306 OLED (Optional on Uno)', uno: 'Pin A4 (SDA) / Pin A5 (SCL)', target: 'Uno 5V or 3.3V / GND', notes: 'Supported directly in TreeckoUnoBridge.ino (0x3C / 0x3D)' },
  { component: 'DHT11 DATA', uno: 'Pin 2', target: 'Uno 5V / GND', notes: 'Add 10kΩ pull-up if using bare 3-pin sensor' },
  { component: 'HC-SR04 TRIG / ECHO', uno: 'Pin 3 / Pin 4', target: 'Uno 5V / GND', notes: 'Uno is 5V native (no divider needed on Pin 4)' },
  { component: 'PIR OUT', uno: 'Pin 5', target: 'Uno 5V / GND', notes: 'Digital motion trigger' },
  { component: 'Head SG90 / Bottom SG90', uno: 'Pin 9 / Pin 10', target: 'External 5V PSU', notes: 'Share common GND between PSU, Uno, and ESP32' },
  { component: 'Uno TX → ESP32 RX2', uno: 'Pin 1 (TX)', target: 'ESP32 GPIO 16 (RX2)', notes: 'MANDATORY 1kΩ + 2kΩ voltage divider (5V → 3.3V)' },
  { component: 'Uno RX ← ESP32 TX2', uno: 'Pin 0 (RX)', target: 'ESP32 GPIO 17 (TX2)', notes: 'Direct wire; unplug Pins 0 & 1 before flashing Uno' },
];

export function HardwareGuideView() {
  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 sm:p-6">
        <h2 className="font-display text-lg font-semibold text-[#0b1f44] dark:text-sky-50">
          Option A — ESP32 DevKit V1 Standalone Wiring
        </h2>
        <p className="mt-1 text-xs text-[#475e84] dark:text-slate-400">
          All GPIO assignments avoid strapping pins and ADC2 Wi-Fi conflicts. Always connect external 5V servo ground to ESP32 GND.
        </p>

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
              {ESP32_WIRING_ROWS.map((row) => (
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

      <div className="glass-panel rounded-2xl p-5 sm:p-6">
        <h2 className="font-display text-lg font-semibold text-[#0b1f44] dark:text-sky-50">
          Option B — Arduino Uno (Sensors, Servos &amp; Optional OLED) + ESP32 (Wi-Fi &amp; OLED)
        </h2>
        <p className="mt-1 text-xs text-[#475e84] dark:text-slate-400">
          Flash <code className="text-[#102a5c] dark:text-cyan-200">arduino_uno/TreeckoUnoBridge.ino</code> onto Uno and{' '}
          <code className="text-[#102a5c] dark:text-cyan-200">esp32/TreeckoEsp32Bridge.ino</code> onto ESP32. Both sketches include SSD1306 0x3C/0x3D OLED rendering and USB Serial face commands.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#102a5c]/15 dark:border-cyan-400/20 text-[#475e84] dark:text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Signal</th>
                <th className="py-2.5 pr-4 font-medium">Arduino Uno Pin</th>
                <th className="py-2.5 pr-4 font-medium">Power / Target</th>
                <th className="py-2.5 font-medium">Safety &amp; Wiring Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#102a5c]/10 dark:divide-slate-800/80 text-[#0b1f44] dark:text-slate-200">
              {UNO_BRIDGE_ROWS.map((row) => (
                <tr key={row.component} className="hover:bg-[#102a5c]/5 dark:hover:bg-cyan-500/5">
                  <td className="py-3 pr-4 font-semibold text-[#0b1f44] dark:text-sky-100">{row.component}</td>
                  <td className="py-3 pr-4 font-mono text-[#102a5c] dark:text-cyan-200">{row.uno}</td>
                  <td className="py-3 pr-4 font-mono text-[#1d4ed8] dark:text-emerald-300">{row.target}</td>
                  <td className="py-3 text-[#475e84] dark:text-slate-400">{row.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="glass-panel rounded-2xl p-5 sm:p-6">
        <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
          Quick Local Ubuntu Run Commands
        </h3>
        <pre className="mt-3 overflow-x-auto rounded-xl border border-[#102a5c]/20 dark:border-slate-800 bg-[#0b1f44] dark:bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-cyan-200">
{`# 1. Find your Ubuntu LAN IP for ESP32 BACKEND_URL
hostname -I

# 2. Build React UI into backend/static
npm install --legacy-peer-deps && npm run build
mkdir -p backend/static && cp -r dist/* backend/static/

# 3. Start Flask backend locally (port 5000)
cd backend && python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
python app.py`}
        </pre>
      </div>
    </div>
  );
}
