export interface OcrProgress {
  status: string;
  progress: number; // 0 à 1
}

export type OcrMode = 'normal' | 'renforce';

type TextDetectorLike = new () => {
  detect: (source: HTMLImageElement) => Promise<Array<{ rawValue: string }>>;
};

interface TesseractWorker {
  setParameters: (parameters: Record<string, string>) => Promise<void>;
  recognize: (image: File | Blob | HTMLImageElement) => Promise<{ data: { text: string } }>;
  terminate: () => Promise<void>;
}

interface TesseractModule {
  createWorker: (
    lang: string,
    oem?: number,
    options?: Record<string, unknown>,
  ) => Promise<TesseractWorker>;
}

let tesseractPromise: Promise<TesseractModule> | null = null;

const loadImage = async (file: File | Blob) => {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { image, url };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
};

const toBlob = (canvas: HTMLCanvasElement, type = 'image/jpeg', quality = 0.92) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Image OCR impossible à préparer.'));
    }, type, quality);
  });

const findTicketBounds = (context: CanvasRenderingContext2D, width: number, height: number) => {
  const imageData = context.getImageData(0, 0, width, height);
  const data = imageData.data;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let darkPixels = 0;

  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const index = (y * width + x) * 4;
      const gray = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
      const isDarkTextOrEdge = gray < 215;
      if (!isDarkTextOrEdge) continue;

      darkPixels += 1;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  const boxWidth = maxX - minX;
  const boxHeight = maxY - minY;
  const hasEnoughSignal = darkPixels > 80 && boxWidth > width * 0.25 && boxHeight > height * 0.25;
  if (!hasEnoughSignal) return null;

  const padding = Math.round(Math.min(width, height) * 0.035);
  const x = Math.max(0, minX - padding);
  const y = Math.max(0, minY - padding);
  const right = Math.min(width, maxX + padding);
  const bottom = Math.min(height, maxY + padding);

  return {
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, bottom - y),
  };
};

const cropCanvas = (source: HTMLCanvasElement, bounds: { x: number; y: number; width: number; height: number }) => {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return source;

  canvas.width = bounds.width;
  canvas.height = bounds.height;
  context.drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
  return canvas;
};

const prepareImageForOcr = async (file: File, mode: OcrMode) => {
  const { image, url } = await loadImage(file);
  try {
    const maxSide = mode === 'renforce' ? 3200 : 2600;
    const ratio = Math.min(2, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * ratio));
    const height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return file;

    canvas.width = width;
    canvas.height = height;
    context.drawImage(image, 0, 0, width, height);

    // Keep the full receipt: automatic dark-pixel cropping can cut off faint prices.
    const workingCanvas = canvas;
    const workingContext = workingCanvas.getContext('2d', { willReadFrequently: true });
    if (!workingContext) return file;

    const imageData = workingContext.getImageData(0, 0, workingCanvas.width, workingCanvas.height);
    const data = imageData.data;
    const contrast = mode === 'renforce' ? 1.55 : 1.25;
    const brightness = mode === 'renforce' ? 10 : 4;

    for (let index = 0; index < data.length; index += 4) {
      const gray = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
      let value = (gray - 128) * contrast + 128 + brightness;
      value = Math.max(0, Math.min(255, value));
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
    }

    workingContext.putImageData(imageData, 0, 0);
    return toBlob(workingCanvas);
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** Charge tesseract.js à la demande (code applicatif inclus dans le bundle, assets servis en local). */
const loadTesseract = (): Promise<TesseractModule> => {
  tesseractPromise ??= import('tesseract.js') as unknown as Promise<TesseractModule>;
  return tesseractPromise;
};

/** OCR natif (API TextDetector, Chrome Android principalement). Rapide quand disponible. */
const tryNativeOcr = async (file: File): Promise<string | null> => {
  const Detector = (window as unknown as { TextDetector?: TextDetectorLike }).TextDetector;
  if (!Detector) return null;

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const detections = await new Detector().detect(image);
    const text = detections.map((item) => item.rawValue).join('\n').trim();
    return text || null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
};

/**
 * Reconnaît le texte d'une photo de ticket.
 * 1. Essaie l'OCR natif du navigateur (instantané quand présent).
 * 2. Sinon bascule sur tesseract.js en français (fonctionne partout, y compris Safari iOS).
 * Le moteur (~4 Mo) et le modèle français sont téléchargés à la première utilisation puis mis en cache.
 */
export const recognizeTicketImage = async (
  file: File,
  onProgress?: (p: OcrProgress) => void,
  options: { mode?: OcrMode } = {},
): Promise<string> => {
  const mode = options.mode ?? 'normal';

  if (mode === 'normal') {
    const native = await tryNativeOcr(file);
    if (native) return native;
  }

  onProgress?.({ status: 'Téléchargement du moteur OCR (première fois seulement)...', progress: 0 });
  const { createWorker } = await loadTesseract();
  const imageForOcr = await prepareImageForOcr(file, mode);

  const worker = await createWorker('fra', 1, {
    workerPath: '/tesseract/worker.min.js',
    corePath: '/tesseract/tesseract-core-simd-lstm.wasm.js',
    langPath: '/tesseract',
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') {
        onProgress?.({ status: 'Lecture du ticket...', progress: m.progress });
      } else if (m.status === 'loading language traineddata') {
        onProgress?.({ status: 'Chargement du modèle français...', progress: m.progress });
      }
    },
  });

  try {
    await worker.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300' });
    const { data } = await worker.recognize(imageForOcr);
    return data.text.trim();
  } finally {
    await worker.terminate();
  }
};
