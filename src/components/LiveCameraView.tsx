import { detectEmotions, emotionModelReady, loadEmotionModel } from '../services/emotionAI';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CameraOff, CheckCircle2, Sparkles } from 'lucide-react';
import { EXPRESSIONS, type ExpressionType, type RobotStatus } from '../types/treecko';
import { OledPreview } from './OledPreview';

interface LiveCameraViewProps {
  status: RobotStatus;
  directLanConnected?: boolean;
  serialConnected?: boolean;
  onSelectFace: (expr: ExpressionType) => Promise<void>;
  onReportVision: (payload: {
    webcam_active: boolean;
    faces_detected: number;
    detected_emotion: ExpressionType | null;
    confidence?: number;
    force_apply?: boolean;
    engine?: string;
  }) => Promise<void>;
  onToggleAutoEmotion: (enabled: boolean) => Promise<void>;
  onEnableWebcamSetting: () => Promise<void>;
}

interface FaceBox {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

interface BrowserFaceDetector {
  detect: (source: HTMLVideoElement) => Promise<Array<{ boundingBox: DOMRectReadOnly }>>;
}

interface DetectedRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

function detectFaceRegionsYCbCr(data: Uint8ClampedArray, w: number, h: number): DetectedRegion[] {
  const cell = 8;
  const cols = Math.floor(w / cell);
  const rows = Math.floor(h / cell);
  const activeGrid = new Uint8Array(cols * rows);
  const lumGrid = new Float32Array(w * h);

  // Build luminance & strict YCbCr skin mask per 8x8 cell
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let skinCount = 0;
      for (let dy = 0; dy < cell; dy++) {
        const py = cy * cell + dy;
        for (let dx = 0; dx < cell; dx++) {
          const px = cx * cell + dx;
          const idx = (py * w + px) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];

          const yLum = 0.299 * r + 0.587 * g + 0.114 * b;
          lumGrid[py * w + px] = yLum;

          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

          if (yLum > 60 && yLum < 240 && cb >= 78 && cb <= 126 && cr >= 134 && cr <= 173 && r > b + 12) {
            skinCount += 1;
          }
        }
      }
      if (skinCount >= cell * cell * 0.45) {
        activeGrid[cy * cols + cx] = 1;
      }
    }
  }

  // BFS connected components to isolate compact face clusters
  const visited = new Uint8Array(cols * rows);
  const candidates: DetectedRegion[] = [];

  for (let start = 0; start < cols * rows; start++) {
    if (!activeGrid[start] || visited[start]) continue;
    const queue = [start];
    visited[start] = 1;
    let minCx = cols;
    let maxCx = 0;
    let minCy = rows;
    let maxCy = 0;
    let cellCount = 0;

    while (queue.length > 0) {
      const cur = queue.pop() as number;
      const cx = cur % cols;
      const cy = Math.floor(cur / cols);
      cellCount += 1;
      if (cx < minCx) minCx = cx;
      if (cx > maxCx) maxCx = cx;
      if (cy < minCy) minCy = cy;
      if (cy > maxCy) maxCy = cy;

      const neighbors = [
        [cx - 1, cy],
        [cx + 1, cy],
        [cx, cy - 1],
        [cx, cy + 1],
      ];
      for (const [nx, ny] of neighbors) {
        if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) {
          const nIdx = ny * cols + nx;
          if (activeGrid[nIdx] && !visited[nIdx]) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }
    }

    const bx = minCx * cell;
    const by = minCy * cell;
    const bw = (maxCx - minCx + 1) * cell;
    const bh = (maxCy - minCy + 1) * cell;
    const boxCells = (maxCx - minCx + 1) * (maxCy - minCy + 1);
    const fillRatio = cellCount / Math.max(1, boxCells);
    const aspect = bw / Math.max(1, bh);

    // Reject tiny noise, huge full-frame walls, and non-face aspect ratios
    if (bw < 24 || bh < 28 || bw > w * 0.78 || bh > h * 0.92) continue;
    if (aspect < 0.58 || aspect > 1.35 || fillRatio < 0.42) continue;

    // Verify internal facial structure: upper eye-band (22%..48% Y) has darker eye pits vs cheeks (52%..72% Y)
    let eyeBandMin = 255;
    let eyeBandSum = 0;
    let eyeBandSq = 0;
    let eyeCount = 0;
    const eyeY0 = Math.floor(by + bh * 0.22);
    const eyeY1 = Math.floor(by + bh * 0.48);
    const innerX0 = Math.floor(bx + bw * 0.18);
    const innerX1 = Math.floor(bx + bw * 0.82);

    for (let py = eyeY0; py < eyeY1; py++) {
      for (let px = innerX0; px < innerX1; px++) {
        const lum = lumGrid[py * w + px];
        if (lum < eyeBandMin) eyeBandMin = lum;
        eyeBandSum += lum;
        eyeBandSq += lum * lum;
        eyeCount += 1;
      }
    }

    let cheekSum = 0;
    let cheekCount = 0;
    const cheekY0 = Math.floor(by + bh * 0.52);
    const cheekY1 = Math.floor(by + bh * 0.74);
    for (let py = cheekY0; py < cheekY1; py++) {
      for (let px = innerX0; px < innerX1; px++) {
        cheekSum += lumGrid[py * w + px];
        cheekCount += 1;
      }
    }

    if (eyeCount === 0 || cheekCount === 0) continue;
    const eyeMean = eyeBandSum / eyeCount;
    const eyeVar = Math.max(0, eyeBandSq / eyeCount - eyeMean * eyeMean);
    const eyeStd = Math.sqrt(eyeVar);
    const cheekMean = cheekSum / cheekCount;

    // Require distinct facial contrast (eye shadows + luminance variation — rejects blank walls/palms)
    if (eyeStd >= 11 && cheekMean - eyeBandMin >= 16) {
      candidates.push({ x: bx, y: by, w: bw, h: bh });
    }
  }

  return candidates.slice(0, 3);
}

export function LiveCameraView({
  status,
  directLanConnected = false,
  serialConnected = false,
  onSelectFace,
  onReportVision,
  onToggleAutoEmotion,
  onEnableWebcamSetting,
}: LiveCameraViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastAppliedKeyRef = useRef<string>('');

  const [cameraOn, setCameraOn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [facesCount, setFacesCount] = useState(0);
  const [emotionStatus, setEmotionStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const [detectedEmotion, setDetectedEmotion] = useState<ExpressionType | null>(null);
  const [confidencePct, setConfidencePct] = useState(0);
  const [engineLabel, setEngineLabel] = useState<'browser-faceapi' | 'browser-facedetector' | 'browser-canvas' | 'opencv-haar'>('browser-canvas');
  const [openCvAvailable, setOpenCvAvailable] = useState(false);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => {
        if (d.opencv_available) {
          setOpenCvAvailable(true);
          setEngineLabel('opencv-haar');
        }
      })
      .catch(() => {});
  }, []);

  const stopCamera = useCallback(async () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
    setFacesCount(0);
    setDetectedEmotion(null);
    setConfidencePct(0);
    lastAppliedKeyRef.current = '';
    await onReportVision({
      webcam_active: false,
      faces_detected: 0,
      detected_emotion: null,
      confidence: 0,
      engine: engineLabel,
    }).catch(() => {});
  }, [engineLabel, onReportVision]);

  const startCamera = async () => {
    setErrorMsg(null);
    if (!status.settings.webcam_enabled) {
      setErrorMsg('Webcam is currently turned OFF in Settings. Enable it below or in Settings.');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Your browser does not support webcam access (navigator.mediaDevices.getUserMedia).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open webcam.';
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')) {
        setErrorMsg('Camera permission denied. Allow webcam access in your browser site settings and retry.');
      } else {
        setErrorMsg(`Webcam error: ${msg}`);
      }
    }
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (!status.settings.webcam_enabled && cameraOn) {
      void stopCamera();
    }
  }, [status.settings.webcam_enabled, cameraOn, stopCamera]);

  useEffect(() => {
    if (!cameraOn) return;

    const FaceDetectorCtor = (window as unknown as Record<string, unknown>).FaceDetector as
      | (new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => BrowserFaceDetector)
      | undefined;
    const nativeDetector = FaceDetectorCtor ? new FaceDetectorCtor({ fastMode: true, maxDetectedFaces: 3 }) : null;
    if (nativeDetector && !openCvAvailable) {
      setEngineLabel('browser-facedetector');
    }

    const workCanvas = document.createElement('canvas');
    workCanvas.width = 160;
    workCanvas.height = 120;
    const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });

    let cancelled = false;
    let faceConfirmStreak = 0;
    setEmotionStatus(emotionModelReady() ? 'ready' : 'loading');
    void loadEmotionModel().then((ok) => {
      if (cancelled) return;
      setEmotionStatus(ok ? 'ready' : 'failed');
      if (ok) setEngineLabel('browser-faceapi');
    });
    let emotionBusy = false;

    const drawBoxes = (boxes: FaceBox[], vw: number, vh: number) => {
      const overlay = overlayRef.current;
      if (!overlay) return;
      if (overlay.width !== vw || overlay.height !== vh) {
        overlay.width = vw;
        overlay.height = vh;
      }
      const ctx = overlay.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, vw, vh);

      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.5;
      ctx.font = '600 13px "JetBrains Mono", monospace';

      for (const box of boxes) {
        ctx.strokeRect(box.x, box.y, box.w, box.h);
        const tagW = ctx.measureText(box.label).width + 16;
        ctx.fillStyle = 'rgba(6, 18, 36, 0.85)';
        ctx.fillRect(box.x, Math.max(0, box.y - 24), tagW, 22);
        ctx.fillStyle = '#67e8f9';
        ctx.fillText(box.label, box.x + 8, Math.max(15, box.y - 8));
      }
    };

    const reportDetected = async (
      faces: number,
      emotion: ExpressionType | null,
      confidence: number,
      engine: string,
    ) => {
      setFacesCount(faces);
      setDetectedEmotion(emotion);
      setConfidencePct(confidence);
      const syncKey = `${faces}:${emotion ?? 'none'}:${confidence}:${status.settings.auto_emotion_mode}`;
      if (syncKey === lastAppliedKeyRef.current) return;
      lastAppliedKeyRef.current = syncKey;
      await onReportVision({
        webcam_active: true,
        faces_detected: faces,
        detected_emotion: emotion,
        confidence,
        force_apply: status.settings.auto_emotion_mode,
        engine,
      });
    };

    const runDetection = async () => {
      if (cancelled) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      const vw = video.videoWidth;
      const vh = video.videoHeight;

      // 1) Real emotion classifier (happy / sad / angry / surprised / neutral)
      if (emotionModelReady()) {
        if (emotionBusy) return;
        emotionBusy = true;
        try {
          const found = await detectEmotions(video);
          if (found) {
            const boxes: FaceBox[] = found.map((f) => ({
              x: f.x,
              y: f.y,
              w: f.w,
              h: f.h,
              label: `${f.emotion.charAt(0).toUpperCase()}${f.emotion.slice(1)} ${f.confidence}%`,
            }));
            drawBoxes(boxes, vw, vh);
            // robot copies the biggest (closest) face
            const main = [...found].sort((a, b) => b.w * b.h - a.w * a.h)[0];
            await reportDetected(
              found.length,
              main ? main.emotion : null,
              main ? main.confidence : 0,
              'browser-faceapi',
            );
            return;
          }
        } catch {
          // fall through to basic detectors
        } finally {
          emotionBusy = false;
        }
      }

      if (openCvAvailable && workCtx) {
        const sendCanvas = document.createElement('canvas');
        sendCanvas.width = 320;
        sendCanvas.height = 240;
        const sCtx = sendCanvas.getContext('2d');
        if (sCtx) {
          sCtx.drawImage(video, 0, 0, 320, 240);
          const dataUrl = sendCanvas.toDataURL('image/jpeg', 0.65);
          try {
            const resp = await fetch('/api/vision/detect', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ image: dataUrl }),
            });
            const data = await resp.json();
            if (data.ok && Array.isArray(data.faces)) {
              const scaleX = vw / 320;
              const scaleY = vh / 240;
              const hasFace = data.faces.length > 0;
              const nextEmotion: ExpressionType | null = hasFace ? 'happy' : null;
              const nextConf = hasFace ? 100 : 0;
              const boxes: FaceBox[] = data.faces.map(
                (f: { x: number; y: number; w: number; h: number }) => ({
                  x: f.x * scaleX,
                  y: f.y * scaleY,
                  w: f.w * scaleX,
                  h: f.h * scaleY,
                  label: 'Face Detected · Happy 100%',
                }),
              );
              drawBoxes(boxes, vw, vh);
              await reportDetected(boxes.length, nextEmotion, nextConf, 'opencv-haar');
              return;
            }
          } catch {
            // Fall through to browser detection
          }
        }
      }

      if (nativeDetector) {
        try {
          const detected = await nativeDetector.detect(video);
          const validFaces = detected.filter(
            (d) => d.boundingBox.width >= 40 && d.boundingBox.height >= 40,
          );
          const hasFace = validFaces.length > 0;
          const boxes: FaceBox[] = validFaces.map((d) => ({
            x: d.boundingBox.x,
            y: d.boundingBox.y,
            w: d.boundingBox.width,
            h: d.boundingBox.height,
            label: 'Face Detected · Happy 100%',
          }));
          drawBoxes(boxes, vw, vh);
          await reportDetected(
            boxes.length,
            hasFace ? 'happy' : null,
            hasFace ? 100 : 0,
            'browser-facedetector',
          );
          return;
        } catch {
          // Fall back to YCbCr facial cluster verification
        }
      }

      if (workCtx) {
        workCtx.drawImage(video, 0, 0, workCanvas.width, workCanvas.height);
        const img = workCtx.getImageData(0, 0, workCanvas.width, workCanvas.height);
        const regions = detectFaceRegionsYCbCr(img.data, workCanvas.width, workCanvas.height);

        if (regions.length > 0) {
          faceConfirmStreak = Math.min(3, faceConfirmStreak + 1);
        } else {
          faceConfirmStreak = 0;
        }

        const confirmed = faceConfirmStreak >= 2;
        const sx = vw / workCanvas.width;
        const sy = vh / workCanvas.height;
        const boxes: FaceBox[] = confirmed
          ? regions.map((r) => ({
              x: r.x * sx,
              y: r.y * sy,
              w: r.w * sx,
              h: r.h * sy,
              label: 'Face Detected · Happy 100%',
            }))
          : [];

        drawBoxes(boxes, vw, vh);
        await reportDetected(
          boxes.length,
          confirmed ? 'happy' : null,
          confirmed ? 100 : 0,
          'browser-canvas',
        );
      }
    };

    const intervalId = window.setInterval(() => {
      void runDetection();
    }, 450);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [cameraOn, openCvAvailable, status.settings.auto_emotion_mode, onReportVision]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Live Camera Stream */}
        <div className="glass-panel flex flex-col rounded-2xl p-5 sm:p-6 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#102a5c]/15 dark:border-cyan-400/15 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0b1f44] dark:text-sky-50">
                Live Camera &amp; Emotion Sync
              </h2>
              <p className="text-xs text-[#475e84] dark:text-slate-400">
                Tracked faces:{' '}
                <span className="font-mono tabular-nums font-medium text-[#0b1f44] dark:text-sky-100">{facesCount}</span>
                {' · '}
                Detected:{' '}
                <span className="font-semibold capitalize text-[#102a5c] dark:text-cyan-300">
                  {cameraOn && detectedEmotion ? `${detectedEmotion} ${confidencePct}%` : 'Standby'}
                </span>
              </p>
              {cameraOn && emotionStatus !== 'idle' && (
                <p className="mt-1 text-[11px] font-medium">
                  {emotionStatus === 'loading' && (
                    <span className="text-amber-600 dark:text-amber-300">Emotion AI: loading model… (first start takes a few seconds)</span>
                  )}
                  {emotionStatus === 'ready' && (
                    <span className="text-emerald-600 dark:text-emerald-300">Emotion AI: ready — real faces only (not emoji or drawings)</span>
                  )}
                  {emotionStatus === 'failed' && (
                    <span className="text-rose-600 dark:text-rose-300">Emotion AI: could not load — basic face detection only (always shows Happy)</span>
                  )}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              {!cameraOn ? (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="flex items-center gap-2 rounded-xl bg-[#102a5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a7d] dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
                >
                  <Camera className="h-4 w-4" />
                  <span>Start Camera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void stopCamera()}
                  className="flex items-center gap-2 rounded-xl border border-rose-500/50 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-400/40 dark:bg-rose-500/15 dark:text-rose-200 dark:hover:bg-rose-500/25 whitespace-nowrap shrink-0"
                >
                  <CameraOff className="h-4 w-4" />
                  <span>Stop Camera</span>
                </button>
              )}
            </div>
          </div>

          {errorMsg && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-400/35 dark:bg-rose-950/40 dark:text-rose-200">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              {!status.settings.webcam_enabled && (
                <button
                  type="button"
                  onClick={() => void onEnableWebcamSetting()}
                  className="rounded-lg bg-[#102a5c] px-3 py-1 font-semibold text-white hover:bg-[#163a7d] dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 whitespace-nowrap shrink-0"
                >
                  Enable Webcam Setting
                </button>
              )}
            </div>
          )}

          <div className="relative mt-4 flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl border border-[#102a5c]/20 dark:border-cyan-400/20 bg-[#f8fafc] dark:bg-slate-950">
            <video
              ref={videoRef}
              muted
              playsInline
              className={`h-full w-full object-cover ${cameraOn ? 'block' : 'hidden'}`}
            />
            <canvas
              ref={overlayRef}
              className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${
                cameraOn ? 'block' : 'hidden'
              }`}
            />

            {cameraOn && detectedEmotion && (
              <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-400/35 bg-slate-950/80 px-4 py-2.5 text-xs text-sky-50 backdrop-blur-md">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span className="font-semibold capitalize">
                    Face Detected · {detectedEmotion} ({confidencePct}%)
                  </span>
                </div>
                <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
                  {status.settings.auto_emotion_mode
                    ? `OLED Synced #${status.oled.sync_seq}`
                    : 'Auto-Sync OFF'}
                </span>
              </div>
            )}

            {!cameraOn && (
              <div className="flex flex-col items-center px-6 text-center">
                <Camera className="h-10 w-10 text-[#102a5c]/40 dark:text-slate-600" />
                <p className="mt-3 text-sm font-medium text-[#0b1f44] dark:text-slate-300">
                  Webcam stream is currently stopped
                </p>
                <p className="mt-1 max-w-md text-xs text-[#475e84] dark:text-slate-400">
                  Click Start Camera to detect faces and automatically sync expressions to both the Dashboard and ESP32 OLED.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Emotion Controls & Live OLED Preview */}
        <div className="glass-panel flex flex-col justify-between gap-5 rounded-2xl p-5 sm:p-6 lg:col-span-4">
          <div className="space-y-4">
            <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
              Detection Result &amp; OLED Sync
            </h3>

            {/* Live Emotion Score Readout */}
            <div className="rounded-xl border border-[#102a5c]/20 bg-[#f8fafc] p-3.5 dark:border-cyan-400/20 dark:bg-slate-900/60">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#475e84] dark:text-slate-400">Detected Emotion</span>
                <span className="font-mono tabular-nums font-semibold text-[#102a5c] dark:text-cyan-300">
                  {cameraOn && detectedEmotion ? `${detectedEmotion.toUpperCase()} ${confidencePct}%` : 'IDLE 0%'}
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#102a5c]/15 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-[#102a5c] transition-all duration-300 dark:bg-cyan-400"
                  style={{ width: `${cameraOn && detectedEmotion ? confidencePct : 0}%` }}
                />
              </div>
            </div>

            {/* Live OLED Hardware Mirror */}
            <OledPreview
              status={status}
              directLanConnected={directLanConnected}
              serialConnected={serialConnected}
            />

            <div className="flex items-center justify-between rounded-xl border border-[#102a5c]/20 bg-[#f8fafc] p-3.5 dark:border-cyan-400/20 dark:bg-slate-900/60">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-medium text-[#0b1f44] dark:text-sky-50">
                  <Sparkles className="h-4 w-4 text-[#102a5c] dark:text-cyan-300" />
                  <span>Auto Sync Camera → OLED</span>
                </div>
                <p className="mt-0.5 text-xs text-[#475e84] dark:text-slate-400">
                  Updates dashboard face and ESP32 OLED immediately when face is detected.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onToggleAutoEmotion(!status.settings.auto_emotion_mode)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  status.settings.auto_emotion_mode
                    ? 'bg-[#102a5c] text-white dark:bg-emerald-500 dark:text-slate-950'
                    : 'bg-[#e2e8f0] text-[#0b1f44] dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {status.settings.auto_emotion_mode ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-[#0b1f44] dark:text-slate-300">
              Manual Face Override (Immediate OLED Sync)
            </p>
            <div className="grid grid-cols-2 gap-2">
              {EXPRESSIONS.map((item) => {
                const active = status.expression === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void onSelectFace(item.id)}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-[#102a5c] bg-[#102a5c] text-white dark:border-cyan-400 dark:bg-cyan-500/20 dark:text-cyan-100'
                        : 'border-[#102a5c]/20 bg-white text-[#102a5c] hover:bg-[#102a5c]/10 dark:border-slate-700/80 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:border-cyan-400/40'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
