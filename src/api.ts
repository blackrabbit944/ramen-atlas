import { createAuthClient } from 'better-auth/react';
import { usernameClient } from 'better-auth/client/plugins';
export const auth = createAuthClient({ plugins: [usernameClient()] });
export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
  ) {
    super(code);
  }
}
export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) {
    const failure = body as { error?: string; code?: string };
    throw new ApiError(failure.error || failure.code || 'SERVER_ERROR', response.status);
  }
  return body as T;
}
// Re-encode browser uploads to discard EXIF/GPS metadata and bound pixel dimensions.
export async function preparePhoto(file: File): Promise<File> {
  if (file.size > 5 * 1024 * 1024) throw new ApiError('PHOTO_TOO_LARGE', 413);
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new ApiError('INVALID_PHOTO', 400);
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new ApiError('INVALID_PHOTO', 400);
  }
  const scale = Math.min(1, 2048 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    image.close();
    throw new ApiError('INVALID_PHOTO', 400);
  }
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.88),
  );
  if (!blob) throw new ApiError('INVALID_PHOTO', 400);
  return new File([blob], 'bowl.webp', { type: 'image/webp' });
}
