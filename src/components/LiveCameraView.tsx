import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CameraOff, Info, Sparkles } from 'lucide-react';
import { EXPRESSIONS, type ExpressionType, type RobotStatus } from '../types/treecko';

interface LiveCameraViewProps {
  status: RobotStatus;
  onSelectFace: (expr: ExpressionType) => Promise<void>;
  onReportVision: (payload: {
    webcam_active: boolean;
    faces_detected: number;
    detected_emotion: ExpressionType | null;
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

export function LiveCameraView({
  status,
  onSelectFace,
  onReportVision,
  onToggleAutoEmotion,
  onEnableWebcamSetting,
}: LiveCameraViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevGrayRef = useRef<Uint8ClampedArray | null>(null);

  const [cameraOn, setCameraOn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [facesCount, setFacesCount] = useState(0);
  const [engineLabel, setEngineLabel] = useState<'browser-facedetector' | 'browser-canvas' | 'opencv-haar'>('browser-canvas');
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
    await onReportVision({
      webcam_active: false,
      faces_detected: 0,
      detected_emotion: null,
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
        const tagW = ctx.measureText(box.label).width + 14;
        ctx.fillStyle = 'rgba(6, 18, 36, 0.82)';
        ctx.fillRect(box.x, Math.max(0, box.y - 24), tagW, 22);
        ctx.fillStyle = '#67e8f9';
        ctx.fillText(box.label, box.x + 7, Math.max(15, box.y - 8));
      }
    };

    const runDetection = async () => {
      if (cancelled) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      const vw = video.videoWidth;
      const vh = video.videoHeight;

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
              const boxes: FaceBox[] = data.faces.map((f: { x: number; y: number; w: number; h: number; smile_detected: boolean }) => ({
                x: f.x * scaleX,
                y: f.y * scaleY,
                w: f.w * scaleX,
                h: f.h * scaleY,
                label: f.smile_detected ? 'OpenCV: Face + Smile' : 'OpenCV: Face',
              }));
              drawBoxes(boxes, vw, vh);
              setFacesCount(boxes.length);
              if (data.suggested_emotion) {
                await onReportVision({
                  webcam_active: true,
                  faces_detected: boxes.length,
                  detected_emotion: data.suggested_emotion,
                  engine: 'opencv-haar',
                });
              }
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
          const boxes: FaceBox[] = detected.map((d, i) => ({
            x: d.boundingBox.x,
            y: d.boundingBox.y,
            w: d.boundingBox.width,
            h: d.boundingBox.height,
            label: `Face #${i + 1}`,
          }));
          drawBoxes(boxes, vw, vh);
          setFacesCount(boxes.length);
          await onReportVision({
            webcam_active: true,
            faces_detected: boxes.length,
            detected_emotion: null,
            engine: 'browser-facedetector',
          });
          return;
        } catch {
          // Fall back to canvas region tracking
        }
      }

      if (workCtx) {
        workCtx.drawImage(video, 0, 0, workCanvas.width, workCanvas.height);
        const img = workCtx.getImageData(0, 0, workCanvas.width, workCanvas.height);
        const data = img.data;
        const currGray = new Uint8ClampedArray(workCanvas.width * workCanvas.height);

        let minX = workCanvas.width;
        let maxX = 0;
        let minY = workCanvas.height;
        let maxY = 0;
        let skinPixels = 0;

        for (let y = 0; y < workCanvas.height; y++) {
          for (let x = 0; x < workCanvas.width; x++) {
            const idx = (y * workCanvas.width + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            currGray[y * workCanvas.width + x] = (r * 3 + g * 6 + b) / 10;

            const isSkin =
              r > 85 &&
              g > 40 &&
              b > 20 &&
              Math.max(r, g, b) - Math.min(r, g, b) > 15 &&
              Math.abs(r - g) > 12 &&
              r > g &&
              r > b;

            if (isSkin) {
              skinPixels += 1;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        prevGrayRef.current = currGray;

        const boxes: FaceBox[] = [];
        if (skinPixels > 180 && maxX - minX > 16 && maxY - minY > 18) {
          const sx = vw / workCanvas.width;
          const sy = vh / workCanvas.height;
          boxes.push({
            x: minX * sx,
            y: minY * sy,
            w: (maxX - minX) * sx,
            h: (maxY - minY) * sy,
            label: 'Face Region Tracked',
          });
        }
        drawBoxes(boxes, vw, vh);
        setFacesCount(boxes.length);
        await onReportVision({
          webcam_active: true,
          faces_detected: boxes.length,
          detected_emotion: null,
          engine: 'browser-canvas',
        });
      }
    };

    const intervalId = window.setInterval(() => {
      void runDetection();
    }, 650);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [cameraOn, openCvAvailable, onReportVision]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Live Camera Stream */}
        <div className="glass-panel flex flex-col rounded-2xl p-5 sm:p-6 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#102a5c]/15 dark:border-cyan-400/15 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0b1f44] dark:text-sky-50">
                Live Camera &amp; Face Tracking
              </h2>
              <p className="text-xs text-[#475e84] dark:text-slate-400">
                Engine: <span className="font-mono font-medium text-[#102a5c] dark:text-cyan-300">{engineLabel}</span> · Tracked faces:{' '}
                <span className="font-mono tabular-nums font-medium text-[#0b1f44] dark:text-sky-100">{facesCount}</span>
              </p>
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

            {!cameraOn && (
              <div className="flex flex-col items-center px-6 text-center">
                <Camera className="h-10 w-10 text-[#102a5c]/40 dark:text-slate-600" />
                <p className="mt-3 text-sm font-medium text-[#0b1f44] dark:text-slate-300">
                  Webcam stream is currently stopped
                </p>
                <p className="mt-1 max-w-md text-xs text-[#475e84] dark:text-slate-400">
                  Click Start Camera to access your laptop webcam locally in the browser. Video never leaves your local network.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Emotion Controls & Architecture Note */}
        <div className="glass-panel flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-4">
          <div className="space-y-4">
            <h3 className="font-display text-base font-semibold text-[#0b1f44] dark:text-sky-50">
              Emotion &amp; OLED Sync
            </h3>

            <div className="flex items-center justify-between rounded-xl border border-[#102a5c]/20 bg-[#f8fafc] p-3.5 dark:border-cyan-400/20 dark:bg-slate-900/60">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-medium text-[#0b1f44] dark:text-sky-50">
                  <Sparkles className="h-4 w-4 text-[#102a5c] dark:text-cyan-300" />
                  <span>Automatic Emotion Mode</span>
                </div>
                <p className="mt-0.5 text-xs text-[#475e84] dark:text-slate-400">
                  Applies local OpenCV smile/face state to dashboard &amp; OLED when available.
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

            <div>
              <p className="mb-2 text-xs font-medium text-[#0b1f44] dark:text-slate-300">
                Manual Emotion Fallback (Immediate OLED Sync)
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

          <div className="mt-5 rounded-xl border border-[#102a5c]/15 bg-[#f8fafc] p-3.5 text-xs leading-relaxed text-[#475e84] dark:border-cyan-400/20 dark:bg-slate-950/60 dark:text-slate-300">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-[#102a5c] dark:text-cyan-300">
              <Info className="h-3.5 w-3.5" />
              <span>Browser vs Python Architecture</span>
            </div>
            <p className="text-[#475e84] dark:text-slate-400">
              Your browser captures the laptop webcam via <code className="text-[#102a5c] dark:text-cyan-200">getUserMedia</code> and runs local face-box tracking. When running the local Python Flask backend with <code className="text-[#102a5c] dark:text-cyan-200">opencv-python-headless</code>, <code className="text-[#102a5c] dark:text-cyan-200">/api/vision/detect</code> runs Haar Cascade face &amp; smile detection. Basic face detection alone cannot classify angry, sad, or surprised emotions accurately—use manual selection or add a dedicated local expression model if needed.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
