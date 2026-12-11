/**
 * Shrinks a photo in the browser before sending it: smaller uploads on mobile data, and a light database.
 * Returns a JPEG no larger than maxW x maxH. If the browser cannot read the image, the original file is sent
 * and the server decides (JPG, PNG or WebP only).
 */
export async function shrinkImage(file: File, maxW: number, maxH: number): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxW / bitmap.width, maxH / bitmap.height);
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#ffffff"; // transparent PNG backgrounds become white, not black
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob || (blob.size >= file.size && scale === 1 && /^image\/(jpeg|png|webp)$/.test(file.type))) return file;
    return new File([blob], "image.jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

/** Profile photo: square crop is done on display, 640 px is plenty. */
export const AVATAR_MAX = 640;
/** Banner: wide image, sharp on large screens. */
export const BANNER_MAX_W = 1800;
export const BANNER_MAX_H = 900;
