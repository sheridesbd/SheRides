import { createECDH } from "node:crypto";
import { readVapidConfig } from "@/lib/nearby-push";

/**
 * True when VAPID_PRIVATE_KEY really produces VAPID_PUBLIC_KEY (P-256), false when they do not match,
 * null when keys are missing. Never returns or logs the keys.
 */
export function vapidPairMatches(env: Record<string, string | undefined> = process.env): boolean | null {
  const vapid = readVapidConfig(env);
  if (!vapid) return null;
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(Buffer.from(vapid.privateKey, "base64url"));
    const derived = ecdh.getPublicKey().toString("base64url");
    return derived === vapid.publicKey.replace(/=+$/, "");
  } catch {
    return false;
  }
}
