import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { persistentCookie } from "@/lib/session-cookie";
import { isSupabaseConfigured } from "./config";

export async function createServerSupabase() {
  if (!isSupabaseConfigured()) return null;
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, persistentCookie(value, options));
            });
          } catch {
            /* ignore when called from a Server Component */
          }
        },
      },
    }
  );
}
