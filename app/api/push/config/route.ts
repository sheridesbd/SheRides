import { NextResponse } from "next/server";
import { readVapidConfig } from "@/lib/nearby-push";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public key only. Missing VAPID settings return null so the app stays quiet. */
export function GET() {
  const vapid = readVapidConfig();
  return NextResponse.json(
    { publicKey: vapid?.publicKey ?? null },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
