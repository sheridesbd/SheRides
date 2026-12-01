import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** The live build id. The installed app compares it with its own and refreshes silently when they differ. */
export function GET() {
  return NextResponse.json(
    { id: process.env.VERCEL_GIT_COMMIT_SHA ?? "dev" },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
