/**
 * One upload rule for every photo and document on SheRides.
 *
 * Phone cameras make 3-12 MB images, and Vercel rejects a request body above ~4.5 MB.
 * Every image is therefore resized in the browser BEFORE it is uploaded, so a larger phone
 * camera in the future can never break registration. The server re-checks the same limits.
 */

export type UploadKind = "document" | "photo" | "avatar";

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const DOCUMENT_TYPES = [...IMAGE_TYPES, "application/pdf"] as const;

export const UPLOAD_POLICY: Record<UploadKind, { maxEdge: number; quality: number; targetBytes: number }> = {
  // NID / licence / selfie: readable text, small file.
  document: { maxEdge: 1600, quality: 0.8, targetBytes: 600 * 1024 },
  // Landmark and ride photos.
  photo: { maxEdge: 1280, quality: 0.8, targetBytes: 450 * 1024 },
  // Profile pictures and covers.
  avatar: { maxEdge: 1600, quality: 0.82, targetBytes: 500 * 1024 },
};

/** Largest file we accept from a user's device before shrinking (anything bigger is refused). */
export const MAX_INPUT_BYTES = 25 * 1024 * 1024;
/** Largest PDF accepted: PDFs cannot be shrunk in the browser. */
export const MAX_PDF_BYTES = 1.2 * 1024 * 1024;
/** Hard ceiling for any single file that reaches the server after shrinking. */
export const MAX_SERVER_FILE_BYTES = 1.5 * 1024 * 1024;
const MAX_PIXELS = 60_000_000;

export class UploadRuleError extends Error {}

export function isAllowedDocumentType(type: string) {
  return (DOCUMENT_TYPES as readonly string[]).includes(type);
}

function toBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/**
 * Validates and shrinks one file. Images come back as JPEG (EXIF/location data is dropped),
 * PDFs are only size-checked. Throws UploadRuleError with a message that is safe to show.
 */
export async function prepareUpload(file: File, kind: UploadKind = "document"): Promise<File> {
  if (file.size > MAX_INPUT_BYTES) throw new UploadRuleError("ফাইলটি খুব বড়। ছোট ছবি বেছে নিন।");

  if (file.type === "application/pdf") {
    if (kind !== "document") throw new UploadRuleError("এখানে শুধু ছবি দেওয়া যাবে।");
    if (file.size > MAX_PDF_BYTES) throw new UploadRuleError("PDF বড় (১ MB-এর বেশি)। ছবি তুলে দিন।");
    return file;
  }
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type) && file.type !== "image/heic" && file.type !== "image/heif") {
    throw new UploadRuleError("JPG, PNG বা WebP ছবি দিন।");
  }

  const policy = UPLOAD_POLICY[kind];
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new UploadRuleError("ছবিটি খোলা যায়নি। JPG বা PNG ছবি দিন।");
  }
  if (bitmap.width * bitmap.height > MAX_PIXELS) {
    bitmap.close();
    throw new UploadRuleError("ছবির মাপ অনেক বড়। আবার ছবি তুলুন।");
  }

  try {
    let edge = policy.maxEdge;
    let quality = policy.quality;
    let blob: Blob | null = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new UploadRuleError("ছবিটি তৈরি করা যায়নি। আবার চেষ্টা করুন।");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      blob = await toBlob(canvas, quality);
      if (blob && blob.size <= policy.targetBytes) break;
      // Too big: first lower quality, then lower resolution.
      if (quality > 0.55) quality -= 0.1;
      else edge = Math.round(edge * 0.85);
    }
    if (!blob || blob.size < 1000) throw new UploadRuleError("ছবিটি তৈরি করা যায়নি। আবার চেষ্টা করুন।");
    if (blob.size > MAX_SERVER_FILE_BYTES) throw new UploadRuleError("ছবি এখনো বড়। ছোট ছবি দিন।");
    const base = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
