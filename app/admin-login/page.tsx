import type { Metadata } from "next";
import { Suspense } from "react";
import { StaffLoginPanel } from "@/components/auth/StaffLoginPanel";

export const metadata: Metadata = {
  title: "Staff login | SheRides",
  robots: { index: false, follow: false },
};

export default function AdminLoginPage() {
  return (
    <Suspense>
      <StaffLoginPanel />
    </Suspense>
  );
}
