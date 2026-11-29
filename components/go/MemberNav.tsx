"use client";

import Link from "next/link";
import { PushToggle } from "@/components/notifications/PushToggle";
import { Icon } from "@/components/ui/Icon";
import { useInboxNotifications } from "@/lib/notifications";

/** The links a signed-in member needs from the booking screen. */
export function MemberNav({ flow, view }: { flow: "ride" | "partner"; view?: "bookings" }) {
  const { unread } = useInboxNotifications();
  const links = [
    ...(flow === "ride"
      ? [
          { href: "/?flow=ride", label: "Book", icon: "electric_moped", on: view !== "bookings" },
          { href: "/?flow=ride&view=bookings", label: "My bookings", icon: "history", on: view === "bookings" },
        ]
      : []),
    { href: "/notifications", label: unread ? `Alerts (${unread})` : "Alerts", icon: "notifications", on: false },
    { href: "/places", label: "Places", icon: "bookmark", on: false },
  ];
  return (
    <div className="flex flex-col gap-2">
    <nav aria-label="Your SheRides" className="flex flex-wrap gap-2">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={link.on ? "page" : undefined}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-bold ${
            link.on ? "border-[#7044f5] bg-[#7044f5] text-white" : "border-[#e4d8ff] bg-white text-[#251b3a]"
          }`}
        >
          <Icon name={link.icon} size={18} />
          {link.label}
        </Link>
      ))}
    </nav>
    <PushToggle />
    </div>
  );
}
