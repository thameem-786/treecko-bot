import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Trash2, Volume2, VolumeX } from 'lucide-react';
import type { ChatMessage } from '../types/treecko';

interface ChatPanelProps {
  messages: ChatMessage[];
  speakerEnabled: boolean;
  onSend: (text: string) => Promise<void>;
  onClear: () => Promise<void>;
  onToggleSpeaker: () => Promise<void>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

const QUICK_PROMPTS = [
  'Hello Treecko!',
  'Tell me a joke',
  'What is the temperature?',
  'Check robot status',
];

export function ChatPanel({
  messages,
  speakerEnabled,
  onSend,
  onClear,
  onToggleSpeaker,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
      : null;

  const speechSupported = Boolean(SpeechRecognitionCtor);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSubmit = async (textToSend?: string) => {
    const clean = (textToSend ?? input).trim();
    if (!clean || sending) return;
    setSending(true);
    if (!textToSend) setInput('');
    try {
      await onSend(clean);
    } finally {
      setSending(false);
    }
  };

  const toggleVoiceInput = () => {
    if (!SpeechRecognitionCtor) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    try {
      const Ctor = SpeechRecognitionCtor as new () => SpeechRecognitionInstance;
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          void handleSubmit(transcript);
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="glass-panel flex h-full flex-col rounded-2xl p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3 border-b border-[#102a5c]/15 dark:border-cyan-400/15 pb-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
            Treecko Assistant
          </h2>
          <p className="text-xs text-[#475e84] dark:text-slate-400">
            Offline rule-based companion · Zero external APIs
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void onToggleSpeaker()}
            title={speakerEnabled ? 'Mute spoken replies' : 'Enable spoken replies'}
            className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
              speakerEnabled
                ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-cyan-400/35 dark:bg-cyan-500/15 dark:text-cyan-300'
                : 'border-[#102a5c]/20 bg-white text-[#475e84] hover:text-[#0b1f44] dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {speakerEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => void onClear()}
            title="Clear chat history"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#102a5c]/20 bg-white text-[#475e84] transition-colors hover:border-rose-500/50 hover:text-rose-600 dark:border-slate-700/80 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:border-rose-400/40 dark:hover:text-rose-300"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Quick intent buttons */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => void handleSubmit(prompt)}
            className="rounded-lg border border-[#102a5c]/20 bg-[#f8fafc] px-2.5 py-1 text-xs font-medium text-[#102a5c] transition-colors hover:bg-[#102a5c] hover:text-white dark:border-cyan-400/20 dark:bg-slate-900/60 dark:text-cyan-200 dark:hover:border-cyan-400/45 dark:hover:bg-cyan-500/15 dark:hover:text-cyan-100 whitespace-nowrap shrink-0"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1 min-h-[220px] max-h-[340px]"
      >
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-[#102a5c]/25 dark:border-cyan-400/20 px-4 text-center">
            <p className="text-sm font-medium text-[#0b1f44] dark:text-slate-300">
              Vanakkam! Say hello to Treecko Assistant.
            </p>
            <p className="mt-1 text-xs text-[#475e84] dark:text-slate-400">
              Ask for a joke, sensor readings, hardware info, or robot status.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  msg.sender === 'user'
                    ? 'bg-[#102a5c] text-white border border-[#102a5c] dark:bg-cyan-500/20 dark:text-sky-50 dark:border-cyan-400/30'
                    : 'bg-[#f1f5f9] text-[#0b1f44] border border-[#102a5c]/15 dark:bg-slate-900/80 dark:text-slate-100 dark:border-slate-700/70'
                }`}
              >
                <p>{msg.text}</p>
                <div
                  className={`mt-1 flex items-center gap-2 text-[11px] font-mono tabular-nums ${
                    msg.sender === 'user'
                      ? 'text-blue-100 dark:text-slate-400'
                      : 'text-[#475e84] dark:text-slate-400'
                  }`}
                >
                  <span>{msg.sender === 'user' ? 'You' : 'Treecko'}</span>
                  {msg.expression_suggested && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          msg.sender === 'user'
                            ? 'text-blue-100 dark:text-cyan-300'
                            : 'text-[#102a5c] font-medium dark:text-cyan-300'
                        }
                      >
                        Face: {msg.expression_suggested}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Input form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
        className="mt-3 flex items-center gap-2 border-t border-[#102a5c]/15 dark:border-cyan-400/15 pt-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Message Treecko Assistant..."
          className="h-10 flex-1 rounded-xl border border-[#102a5c]/20 bg-white px-3.5 text-sm text-[#0b1f44] placeholder-[#64748b] focus:border-[#102a5c] focus:outline-none dark:border-cyan-400/20 dark:bg-slate-950/70 dark:text-sky-50 dark:placeholder-slate-500 dark:focus:border-cyan-400"
        />

        {speechSupported && (
          <button
            type="button"
            onClick={toggleVoiceInput}
            title={listening ? 'Stop listening' : 'Speak message'}
            className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-colors shrink-0 ${
              listening
                ? 'border-rose-500 bg-rose-50 text-rose-600 dark:border-rose-400/60 dark:bg-rose-500/20 dark:text-rose-300'
                : 'border-[#102a5c]/20 bg-white text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-cyan-400/25 dark:bg-slate-900/70 dark:text-cyan-300 dark:hover:bg-cyan-500/15'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}

        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="flex h-10 items-center gap-1.5 rounded-xl bg-[#102a5c] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#163a7d] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
        >
          <Send className="h-4 w-4" />
          <span>Send</span>
        </button>
      </form>
    </div>
  );
}
