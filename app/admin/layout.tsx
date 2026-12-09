import { AdminShell } from "@/components/admin/AdminShell";
import { requireStaff } from "@/lib/supabase/require-admin";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { profile, supabase, role, permissions } = await requireStaff();
  const [members, riders, signups] = await Promise.all([
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("verified", false).not("role", "in", "(admin,moderator)"),
    supabase.from("go_applications").select("id", { count: "exact", head: true }).eq("role", "rider").eq("status", "pending"),
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", profile?.id ?? "").eq("kind", "membership_review").eq("read", false),
  ]);
  const queueCount = (riders.count ?? 0) + (members.count ?? 0) + (signups.count ?? 0);
  return (
    <AdminShell adminName={profile?.full_name} role={role} queueCount={queueCount} permissions={permissions}>
      {children}
    </AdminShell>
  );
}
