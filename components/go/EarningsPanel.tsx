"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/locale";
import { formatTaka } from "@/lib/go";
import { summarizeEarnings, type EarningsSummary } from "@/lib/ride-extras";
import { createClient } from "@/lib/supabase/client";

const EMPTY: EarningsSummary = { today: 0, week: 0, total: 0, completed: 0 };

export function EarningsPanel() {
  const { user } = useAuth();
  const { t } = useLocale();
  const [summary, setSummary] = useState<EarningsSummary>(EMPTY);

  useEffect(() => {
    const supabase = createClient();
    if (!supabase || !user) return;
    void supabase
      .from("go_rides")
      .select("status, fare, completed_at")
      .eq("rider_id", user.id)
      .eq("status", "completed")
      .order("completed_at", { ascending: false })
      .limit(400)
      .then(({ data }) => {
        if (!data) return;
        setSummary(summarizeEarnings(data as { status: string; fare: number; completed_at: string | null }[]));
      });
  }, [user]);

  const cells = [
    [t("earnings.today"), summary.today],
    [t("earnings.week"), summary.week],
    [t("earnings.total"), summary.total],
  ] as const;

  return (
    <section className="card-surface p-5" aria-label={t("earnings.title")}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-bold">{t("earnings.title")}</h3>
        <p className="text-sm text-white/60">{summary.completed} completed</p>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {cells.map(([label, amount]) => (
          <div key={label} className="rounded-2xl bg-black/25 px-2 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#ffb95f]">{label}</p>
            <p className="mt-1 text-base font-bold text-[#ddb7ff]">{formatTaka(amount)}</p>
          </div>
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2">
        {[
          ["Fare collected", summary.total],
          ["Commission due", 0],
          ["Confirmed deposits", 0],
          ["Outstanding balance", 0],
        ].map(([label, amount]) => (
          <div key={label} className="rounded-2xl bg-black/25 px-3 py-2">
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#ffb95f]">{label}</dt>
            <dd className="text-base font-bold text-[#ddb7ff]">{formatTaka(Number(amount))}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-white/50">Fare collected is the total of your completed rides (latest 400). SheRides is not charging commission yet, so nothing is due. This is not a payout.</p>
    </section>
  );
}
