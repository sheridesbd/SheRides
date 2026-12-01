import type { SupabaseClient } from "@supabase/supabase-js";
import { prepareUpload } from "./image-policy";

export async function uploadPublicImage(
  supabase: SupabaseClient,
  bucket: "avatars",
  userId: string,
  file: File,
  onProgress?: (percent: number) => void
) {
  onProgress?.(15);
  const blob = await prepareUpload(file, "avatar");
  onProgress?.(45);
  const ext = blob.type === "image/png" ? "png" : "jpg";
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  onProgress?.(60);
  const { error } = await supabase.storage.from(bucket).upload(path, blob, {
    contentType: blob.type,
    upsert: false,
  });
  if (error) throw new Error(error.message);
  onProgress?.(90);
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  onProgress?.(100);
  return data.publicUrl;
}
