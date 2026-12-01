import { DOCUMENT_TYPES, MAX_SERVER_FILE_BYTES } from "@/lib/image-policy";

/** Server-side re-check of the upload rule (see lib/image-policy.ts). Returns an error message or null. */
export function checkUploadedFile(file: File, label: string): string | null {
  if (!(DOCUMENT_TYPES as readonly string[]).includes(file.type)) return `${label}: JPG, PNG বা PDF দিন।`;
  if (file.size < 1000) return `${label}: পরিষ্কার ছবি দিন।`;
  if (file.size > MAX_SERVER_FILE_BYTES) return `${label}: ফাইল বড়। ছবি আবার বেছে নিন।`;
  return null;
}
