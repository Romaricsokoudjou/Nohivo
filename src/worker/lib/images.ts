import type { Context } from "hono";
import { ApiError } from "./http";

/** Image types accepted for profile photos and banners. */
export const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const MAX_AVATAR_BYTES = 3 * 1024 * 1024;
export const MAX_BANNER_BYTES = 5 * 1024 * 1024;

/** True when the first bytes match the announced image type (JPEG, PNG or WebP). */
function looksLike(type: string, b: Uint8Array) {
  if (type === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === "image/png") return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (type === "image/webp") return String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP";
  return false;
}

/** Reads the "file" field of a multipart upload and checks that it is a real JPEG, PNG or WebP image under the size limit. */
export async function readImage(c: Context, maxBytes: number) {
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new ApiError(422, "image_type_not_allowed");
  if (file.size > maxBytes) throw new ApiError(422, "file_too_large");
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!looksLike(file.type, head)) throw new ApiError(422, "image_type_not_allowed");
  return { file, ext };
}
