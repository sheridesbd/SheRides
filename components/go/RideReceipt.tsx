"use client";

import { formatTaka, formatWhen, type GoRide } from "@/lib/go";
import { useLocale } from "@/lib/locale";

export function RideReceipt({
  ride,
  riderName,
}: {
  ride: GoRide;
  passengerName?: string | null;
  riderName: string | null;
}) {
  const { t } = useLocale();
  if (ride.status !== "completed") return null;
  const pay = ride.payment_method === "bkash" ? "bKash" : ride.payment_method === "nagad" ? "Nagad" : "Cash";
  const rows = [
    [t("receipt.date"), ride.completed_at ? formatWhen(ride.completed_at) : "—"],
    [t("receipt.from"), ride.pickup_text],
    [t("receipt.to"), ride.drop_text || "—"],
    [t("receipt.captain"), riderName || "—"],
    [t("receipt.pay"), pay],
  ] as const;

  return (
    <section className="card-surface p-4" aria-label={t("receipt.title")}>
      <h2 className="text-base font-bold">{t("receipt.title")}</h2>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="opacity-70">{label}</dt>
            <dd className="text-right">{value}</dd>
          </div>
        ))}
        <dt className="font-semibold">{t("receipt.total")}</dt>
        <dd className="text-right text-lg font-bold">{formatTaka(ride.fare)}</dd>
      </dl>
    </section>
  );
}
