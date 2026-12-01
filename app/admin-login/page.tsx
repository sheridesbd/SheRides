import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { StaffLoginPanel } from "@/components/auth/StaffLoginPanel";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Staff Access | SheRides",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage() {
  // Already signed in as staff? Go straight to the dashboard the role is allowed to use.
  const session = await createServerSupabase();
  const { data } = session ? await session.auth.getUser() : { data: { user: null } };
  if (data.user) {
    const admin = createAdminClient();
    const { data: profile } = admin
      ? await admin.from("profiles").select("role").eq("id", data.user.id).maybeSingle()
      : { data: null };
    if (profile?.role === "admin") redirect("/admin");
    if (profile?.role === "moderator") redirect("/admin/go");
  }
  return (
    <Suspense>
      <StaffLoginPanel />
    </Suspense>
  );
}
