import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Square, Trash2, Volume2, VolumeX } from 'lucide-react';
import type { ExpressionType, RobotStatus } from '../types/treecko';
import { QA_LIST, findAnswer, toOledChunks } from '../services/voiceQa';
import { voiceState } from '../services/voiceState';
import { api } from '../services/api';
import { OledPreview } from './OledPreview';

interface VoiceAssistantViewProps {
  status: RobotStatus;
  serialConnected: boolean;
  directLanConnected: boolean;
  onSetFace: (expr: ExpressionType) => Promise<void> | void;
  onOledText: (text: string) => Promise<void> | void;
  onSpeakingChange: (speaking: boolean) => void;
  onToggleSpeaker: () => Promise<void> | void;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

interface LogEntry {
  id: number;
  time: string;
  question: string;
  answer: string;
  source: 'typed' | 'mic' | 'preset';
  viaAi?: boolean;
}

export function VoiceAssistantView({
  status,
  serialConnected,
  directLanConnected,
  onSetFace,
  onOledText,
  onSpeakingChange,
  onToggleSpeaker,
}: VoiceAssistantViewProps) {
  const speakerOn = status.settings.speaker_enabled;
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [currentQ, setCurrentQ] = useState('');
  const [currentA, setCurrentA] = useState('');
  const [micMessage, setMicMessage] = useState('');
  const [audioMessage, setAudioMessage] = useState('');
  const [thinking, setThinking] = useState(false);
  const [aiMessage, setAiMessage] = useState('');
  const [engineLabel, setEngineLabel] = useState('checking…');
  const [log, setLog] = useState<LogEntry[]>([]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const idRef = useRef(1);
  const statusRef = useRef(status);
  const speakerRef = useRef(speakerOn);
  const chunkTimerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const watchdogRef = useRef<number | null>(null);
  const runTokenRef = useRef(0);
  statusRef.current = status;
  speakerRef.current = speakerOn;

  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
      : null;
  const micSupported = Boolean(SpeechRecognitionCtor);

  // Warm up the browser voice list (Chrome loads voices asynchronously) and show which engine will be used
  useEffect(() => {
    if (!ttsSupported) {
      setEngineLabel('Cloud voice (browser has no speech engine)');
      return;
    }
    const refresh = () => {
      const n = window.speechSynthesis.getVoices().length;
      setEngineLabel(n > 0 ? `Browser voice (${n} voices found)` : 'Cloud voice (no browser voices installed)');
    };
    refresh();
    window.speechSynthesis.addEventListener?.('voiceschanged', refresh);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', refresh);
  }, [ttsSupported]);

  const clearWatchdog = () => {
    if (watchdogRef.current !== null) {
      window.clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
  };

  const stopAudioElement = () => {
    const a = audioRef.current;
    if (a) {
      a.onplay = null;
      a.onended = null;
      a.onerror = null;
      a.pause();
      audioRef.current = null;
    }
  };

  const clearChunkTimer = () => {
    if (chunkTimerRef.current !== null) {
      window.clearInterval(chunkTimerRef.current);
      chunkTimerRef.current = null;
    }
  };

  const finishSpeaking = useCallback(
    (token: number) => {
      if (token !== runTokenRef.current) return;
      clearChunkTimer();
      clearWatchdog();
      stopAudioElement();
      voiceState.setSpeaking(false);
      setSpeaking(false);
      onSpeakingChange(false);
      void onSetFace('neutral');
      void onOledText('Treecko Ready!');
    },
    [onOledText, onSetFace, onSpeakingChange],
  );

  const stopSpeaking = useCallback(() => {
    runTokenRef.current += 1;
    if (ttsSupported) window.speechSynthesis.cancel();
    clearChunkTimer();
    clearWatchdog();
    stopAudioElement();
    voiceState.setSpeaking(false);
    setSpeaking(false);
    onSpeakingChange(false);
    void onOledText('Treecko Ready!');
  }, [onOledText, onSpeakingChange, ttsSupported]);

  useEffect(
    () => () => {
      // leaving the tab: stop audio and mouth animation
      runTokenRef.current += 1;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
      if (chunkTimerRef.current !== null) window.clearInterval(chunkTimerRef.current);
      if (watchdogRef.current !== null) window.clearTimeout(watchdogRef.current);
      if (audioRef.current) audioRef.current.pause();
      voiceState.setSpeaking(false);
    },
    [],
  );

  const markStarted = useCallback(
    (token: number) => {
      if (token !== runTokenRef.current) return;
      clearWatchdog();
      voiceState.setSpeaking(true);
      setSpeaking(true);
      onSpeakingChange(true);
    },
    [onSpeakingChange],
  );

  // Cloud voice: server makes an MP3, the browser plays it through the laptop speaker (works without installed voices)
  const playCloudVoice = useCallback(
    async (text: string, token: number) => {
      try {
        const blob = await api.fetchTtsAudio(text);
        if (token !== runTokenRef.current) return;
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.volume = 1;
        audioRef.current = audio;
        audio.onplay = () => markStarted(token);
        audio.onended = () => {
          URL.revokeObjectURL(url);
          finishSpeaking(token);
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          setAudioMessage('Could not play the audio. Check the laptop volume / output device.');
          finishSpeaking(token);
        };
        await audio.play();
        setEngineLabel('Cloud voice (server MP3)');
        setAudioMessage('');
      } catch (err) {
        if (token !== runTokenRef.current) return;
        const msg = err instanceof Error ? err.message : 'unknown error';
        setAudioMessage(
          `Speaker problem: ${msg}. Ubuntu fix: sudo apt install speech-dispatcher espeak-ng, then restart the browser.`,
        );
        finishSpeaking(token);
      }
    },
    [finishSpeaking, markStarted],
  );

  const speakOnLaptop = useCallback(
    (text: string, token: number) => {
      setAudioMessage('');
      const voices = ttsSupported ? window.speechSynthesis.getVoices() : [];
      if (!ttsSupported || voices.length === 0) {
        void playCloudVoice(text, token);
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-IN';
      utter.rate = 0.95;
      utter.pitch = 1.05;
      utter.volume = 1; // full volume (use laptop volume keys for more)
      const voice =
        voices.find((v) => v.lang === 'en-IN') || voices.find((v) => v.lang.startsWith('en')) || voices[0];
      if (voice) utter.voice = voice;
      utter.onstart = () => markStarted(token);
      utter.onend = () => finishSpeaking(token);
      utter.onerror = () => {
        // browser engine failed silently -> use the cloud voice instead
        if (token !== runTokenRef.current) return;
        clearWatchdog();
        void playCloudVoice(text, token);
      };
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
      window.speechSynthesis.speak(utter);
      // Watchdog: some Linux browsers accept speak() but never produce sound or fire onstart
      clearWatchdog();
      watchdogRef.current = window.setTimeout(() => {
        if (token !== runTokenRef.current || voiceState.isSpeaking()) return;
        window.speechSynthesis.cancel();
        void playCloudVoice(text, token);
      }, 1800);
    },
    [finishSpeaking, markStarted, playCloudVoice, ttsSupported],
  );

  const ask = useCallback(
    async (rawQuestion: string, source: LogEntry['source']) => {
      const question = rawQuestion.trim();
      if (!question) return;

      const token = ++runTokenRef.current;
      clearChunkTimer();
      if (ttsSupported) window.speechSynthesis.cancel();

      stopAudioElement();
      clearWatchdog();
      setAiMessage('');
      let result = findAnswer(question, statusRef.current);
      let viaAi = false;
      if (!result.matchedId) {
        // Not one of the 10 presets -> ask Gemini (free API key set on the server)
        setCurrentQ(question);
        setCurrentA('');
        setThinking(true);
        void onOledText('Thinking...');
        try {
          const aiText = (await api.askAi(question))
            .replace(/[*_#`>]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 300);
          if (token !== runTokenRef.current) return;
          result = { text: aiText, expression: 'happy', matchedId: 'ai' };
          viaAi = true;
        } catch (err) {
          if (token !== runTokenRef.current) return;
          setAiMessage(err instanceof Error ? err.message : 'AI is not available.');
        }
        setThinking(false);
      }
      setCurrentQ(question);
      setCurrentA(result.text);
      setLog((prev) => [
        ...prev.slice(-39),
        {
          id: idRef.current++,
          time: new Date().toLocaleTimeString('en-US', { hour12: false }),
          question,
          answer: result.text,
          source,
          viaAi,
        },
      ]);

      // 1) face + OLED text (scrolls in 21-char lines on the 0.96" OLED)
      void onSetFace(result.expression);
      const chunks = toOledChunks(result.text);
      let idx = 0;
      void onOledText(chunks[0] ?? result.text.slice(0, 21));
      if (chunks.length > 1) {
        chunkTimerRef.current = window.setInterval(() => {
          idx = (idx + 1) % chunks.length;
          void onOledText(chunks[idx]);
        }, 1800);
      }

      // 2) audio from the laptop speaker + mouth animation
      if (speakerRef.current) {
        speakOnLaptop(result.text, token);
      } else {
        // speaker is OFF: text only, show the answer for a few seconds then reset
        window.setTimeout(() => {
          if (token === runTokenRef.current) finishSpeaking(token);
        }, Math.max(3500, chunks.length * 1800));
      }
    },
    [finishSpeaking, onOledText, onSetFace, speakOnLaptop, ttsSupported],
  );

  const startMic = () => {
    if (!SpeechRecognitionCtor) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    setMicMessage('');
    stopSpeaking(); // don't let the robot hear itself
    try {
      const Ctor = SpeechRecognitionCtor as new () => SpeechRecognitionInstance;
      const rec = new Ctor();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput(transcript);
          void ask(transcript, 'mic');
          setInput('');
        }
      };
      rec.onerror = (event) => {
        setListening(false);
        const code = event?.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setMicMessage('Microphone blocked. Click the lock icon in the address bar and allow the microphone.');
        } else if (code === 'network') {
          setMicMessage(
            'Speech recognition needs Google speech servers. It does not work in Brave — use Chrome or Edge, or type your question.',
          );
        } else if (code === 'no-speech') {
          setMicMessage('I did not hear anything. Tap the mic and try again.');
        } else if (code === 'audio-capture') {
          setMicMessage('No microphone found on this laptop.');
        }
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setMicMessage('Could not start the microphone.');
    }
  };

  const submitTyped = () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    void ask(text, 'typed');
  };

  const linkLabel = serialConnected
    ? 'USB serial connected — answers also show on the robot OLED'
    : directLanConnected
      ? 'Wi-Fi linked — answers also show on the robot OLED'
      : 'Robot OLED updates through Wi-Fi/backend, or connect USB in Serial Monitor for instant OLED text';

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        {/* Header + speaker setting */}
        <div className="glass-panel rounded-2xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0b1f44] dark:text-sky-50">
                Voice Assistant
              </h2>
              <p className="mt-1 text-xs text-[#475e84] dark:text-slate-400">
                Ask with the microphone or type. Treecko answers on the dashboard, on the OLED, and out loud through the
                laptop speaker.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (speakerOn) stopSpeaking();
                  void onToggleSpeaker();
                }}
                role="switch"
                aria-checked={speakerOn}
                className={`flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors ${
                  speakerOn
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-[#102a5c]/20 bg-white text-[#475e84] dark:border-slate-700/80 dark:bg-slate-900/60 dark:text-slate-400'
                }`}
              >
                {speakerOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                Speaker {speakerOn ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => void ask('Say hello', 'preset')}
                disabled={!speakerOn}
                className="flex h-10 items-center gap-1.5 rounded-xl border border-[#102a5c]/20 bg-white px-3 text-sm font-semibold text-[#102a5c] hover:bg-[#102a5c]/5 disabled:cursor-not-allowed disabled:opacity-40 dark:border-cyan-400/20 dark:bg-slate-900/60 dark:text-cyan-200"
              >
                <Volume2 className="h-4 w-4" /> Test speaker
              </button>
              {speaking && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="flex h-10 items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 text-sm font-semibold text-rose-600 dark:text-rose-300"
                >
                  <Square className="h-3.5 w-3.5" /> Stop
                </button>
              )}
            </div>
          </div>
          <p className="mt-3 text-[11px] text-[#475e84] dark:text-slate-400">Voice engine: {engineLabel}</p>
          {!speakerOn && (
            <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              Speaker is OFF — answers are shown as text only. Click “Speaker OFF” above to turn the sound on.
            </p>
          )}
          {audioMessage && (
            <p className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {audioMessage}
            </p>
          )}
        </div>

        {/* Ask box */}
        <div className="glass-panel rounded-2xl p-5 sm:p-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitTyped();
            }}
            className="flex items-center gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type your question… e.g. What is your name?"
              className="h-11 flex-1 rounded-xl border border-[#102a5c]/20 bg-white px-3.5 text-sm text-[#0b1f44] placeholder-[#64748b] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/70 dark:text-sky-50 dark:placeholder-slate-500 dark:focus:border-cyan-400"
            />
            <button
              type="button"
              onClick={startMic}
              disabled={!micSupported}
              title={micSupported ? 'Ask with microphone' : 'Microphone input needs Chrome or Edge'}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                listening
                  ? 'animate-pulse border-rose-500/60 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                  : 'border-[#102a5c]/20 bg-white text-[#102a5c] hover:bg-[#102a5c]/5 dark:border-cyan-400/20 dark:bg-slate-900/60 dark:text-cyan-200'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button
              type="submit"
              disabled={!input.trim()}
              className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#102a5c] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#163a7d] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
            >
              <Send className="h-4 w-4" /> Ask
            </button>
          </form>
          {listening && (
            <p className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-300">Listening… speak your question now.</p>
          )}
          {micMessage && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{micMessage}</p>}
          {!micSupported && (
            <p className="mt-2 text-xs text-[#475e84] dark:text-slate-400">
              Microphone input is not available in this browser. Type your question instead.
            </p>
          )}

          {/* Answer display */}
          <div className="mt-4 min-h-[110px] rounded-xl border border-[#102a5c]/15 bg-[#f8fafc] p-4 dark:border-cyan-400/20 dark:bg-slate-950/60">
            {thinking ? (
              <p className="text-sm font-medium text-[#475e84] dark:text-slate-300">
                <span className="animate-pulse">Thinking…</span>
              </p>
            ) : currentA ? (
              <>
                <p className="text-xs font-medium text-[#475e84] dark:text-slate-400">You asked: {currentQ}</p>
                <p className="mt-2 text-base font-semibold leading-relaxed text-[#0b1f44] dark:text-sky-50">
                  {currentA}
                </p>
                {aiMessage && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">AI answer unavailable: {aiMessage}</p>
                )}
                {speaking && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-300">
                    <Volume2 className="h-3.5 w-3.5 animate-pulse" /> Speaking…
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-[#475e84] dark:text-slate-400">
                The answer will appear here. Pick one of the 10 questions below, or type / speak any other question and Gemini AI will answer.
              </p>
            )}
          </div>
        </div>

        {/* 10 predefined questions */}
        <div className="glass-panel rounded-2xl p-5 sm:p-6">
          <h3 className="font-display text-sm font-semibold text-[#0b1f44] dark:text-sky-50">
            10 questions Treecko knows
          </h3>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {QA_LIST.map((qa, i) => (
              <button
                key={qa.id}
                type="button"
                onClick={() => void ask(qa.question, 'preset')}
                className="flex items-center gap-2.5 rounded-xl border border-[#102a5c]/20 bg-[#f8fafc] px-3 py-2.5 text-left text-sm font-medium text-[#102a5c] transition-colors hover:bg-[#102a5c] hover:text-white dark:border-cyan-400/20 dark:bg-slate-900/60 dark:text-cyan-200 dark:hover:border-cyan-400/45 dark:hover:bg-cyan-500/15 dark:hover:text-cyan-100"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#102a5c]/10 text-xs font-bold dark:bg-cyan-400/15">
                  {i + 1}
                </span>
                {qa.question}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-6">
        {/* OLED mirror with animated mouth */}
        <div className="glass-panel rounded-2xl p-5 sm:p-6">
          <h3 className="font-display text-sm font-semibold text-[#0b1f44] dark:text-sky-50">Robot face</h3>
          <div className="mt-3 overflow-hidden rounded-xl">
            <OledPreview status={status} serialConnected={serialConnected} directLanConnected={directLanConnected} />
          </div>
          <p className="mt-2 text-[11px] text-[#475e84] dark:text-slate-400">{linkLabel}</p>
        </div>

        {/* History */}
        <div className="glass-panel rounded-2xl p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#0b1f44] dark:text-sky-50">Conversation</h3>
            <button
              type="button"
              onClick={() => setLog([])}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#102a5c]/20 text-[#475e84] hover:text-rose-600 dark:border-slate-700/80 dark:text-slate-400"
              aria-label="Clear conversation"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-3 max-h-[320px] space-y-2.5 overflow-y-auto pr-1">
            {log.length === 0 && <p className="text-xs text-[#475e84] dark:text-slate-400">No questions yet.</p>}
            {[...log].reverse().map((entry) => (
              <div key={entry.id} className="rounded-xl border border-[#102a5c]/10 p-3 dark:border-slate-800/80">
                <p className="text-[11px] font-mono text-[#475e84] dark:text-slate-500">
                  {entry.time} · {entry.source === 'mic' ? 'mic' : entry.source === 'typed' ? 'typed' : 'preset'}{entry.viaAi ? ' · Gemini AI' : ''}
                </p>
                <p className="mt-1 text-sm font-medium text-[#0b1f44] dark:text-sky-100">{entry.question}</p>
                <p className="mt-1 text-sm text-[#475e84] dark:text-slate-300">{entry.answer}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
