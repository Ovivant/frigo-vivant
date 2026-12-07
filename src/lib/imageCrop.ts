export interface ImageCrop { left: number; right: number; top: number; bottom: number }
export const fullImageCrop: ImageCrop = { left: 0, right: 100, top: 0, bottom: 100 };

export function cropPixelBounds(width: number, height: number, crop: ImageCrop) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 || Object.values(crop).some((value) => !Number.isFinite(value) || value < 0 || value > 100) || crop.right - crop.left < 5 || crop.bottom - crop.top < 5) throw new Error('Zone de recadrage invalide.');
  const x = Math.floor(width * crop.left / 100);
  const y = Math.floor(height * crop.top / 100);
  const right = Math.min(width, Math.ceil(width * crop.right / 100));
  const bottom = Math.min(height, Math.ceil(height * crop.bottom / 100));
  return { x, y, width: right - x, height: bottom - y };
}

export async function cropTicketImage(file: File, crop: ImageCrop): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const bounds = cropPixelBounds(image.naturalWidth, image.naturalHeight, crop);
    const canvas = document.createElement('canvas');
    canvas.width = bounds.width;
    canvas.height = bounds.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Recadrage indisponible.');
    context.drawImage(image, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Recadrage impossible.')), 'image/jpeg', 0.95));
    return new File([blob], 'ticket-recadré.jpg', { type: 'image/jpeg' });
  } finally { URL.revokeObjectURL(url); }
}
