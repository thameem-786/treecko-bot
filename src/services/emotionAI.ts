import type { ExpressionType } from '../types/treecko';

// Real facial-expression classifier (runs fully in the browser, no cloud).
// Models live in /public/models and are loaded only when the camera starts.

export interface EmotionFace {
  x: number;
  y: number;
  w: number;
  h: number;
  emotion: ExpressionType;
  confidence: number; // 0-100
}

type FaceApi = typeof import('@vladmandic/face-api');

let api: FaceApi | null = null;
let loadPromise: Promise<boolean> | null = null;

// face-api labels -> Treecko expressions
const MAP: Record<string, ExpressionType> = {
  neutral: 'neutral',
  happy: 'happy',
  sad: 'sad',
  angry: 'angry',
  disgusted: 'angry',
  fearful: 'surprised',
  surprised: 'surprised',
};

export function loadEmotionModel(): Promise<boolean> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const faceapi = await import('@vladmandic/face-api');
      const tf = faceapi.tf as unknown as {
        setBackend: (name: string) => Promise<boolean>;
        ready: () => Promise<void>;
      };
      await tf.setBackend('webgl').catch(() => tf.setBackend('cpu'));
      await tf.ready();
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
        faceapi.nets.faceExpressionNet.loadFromUri('/models'),
      ]);
      api = faceapi;
      return true;
    } catch (err) {
      console.warn('Emotion model failed to load, falling back to basic face detection', err);
      loadPromise = null;
      return false;
    }
  })();
  return loadPromise;
}

export function emotionModelReady(): boolean {
  return api !== null;
}

export async function detectEmotions(video: HTMLVideoElement): Promise<EmotionFace[] | null> {
  if (!api) return null;
  const results = await api
    .detectAllFaces(video, new api.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.35 }))
    .withFaceExpressions();

  return results.map((r) => {
    const entries = Object.entries(r.expressions) as Array<[string, number]>;
    // sum probabilities per Treecko expression (fearful+surprised, angry+disgusted)
    const totals: Partial<Record<ExpressionType, number>> = {};
    for (const [label, p] of entries) {
      const mapped = MAP[label];
      if (!mapped) continue;
      totals[mapped] = (totals[mapped] ?? 0) + p;
    }
    let best: ExpressionType = 'neutral';
    let bestP = 0;
    for (const [expr, p] of Object.entries(totals) as Array<[ExpressionType, number]>) {
      if (p > bestP) {
        best = expr;
        bestP = p;
      }
    }
    const b = r.detection.box;
    return { x: b.x, y: b.y, w: b.width, h: b.height, emotion: best, confidence: Math.round(bestP * 100) };
  });
}
