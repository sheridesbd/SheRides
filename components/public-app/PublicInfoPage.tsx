import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/ui/Logo";

/** Seeded SheRides account address in supabase/seed.sql. No other contact email is published in the app. */
export const SHERIDES_CONTACT_EMAIL = "admin@sherides.com";

const PAGES = [
  { href: "/about", label: "About" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/contact", label: "Contact" },
  { href: "/admin-login", label: "Staff login" },
] as const;

export const infoLinkClass =
  "font-semibold text-[#FFB804] underline decoration-[#FFB804]/70 underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFB804]";

export function PublicInfoPage({
  kicker,
  title,
  children,
}: {
  kicker: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="panda-app-bg min-h-dvh px-3 py-4 text-on-surface sm:px-4 sm:py-6">
      <article className="sherides-card mx-auto w-full max-w-3xl break-words p-4 sm:p-5">
        <Link
          href="/"
          aria-label="SheRides home"
          className="inline-block max-w-full rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFB804]"
        >
          <Logo variant="lockup" height={64} priority />
        </Link>
        <p className="mt-3 font-label-caps text-label-caps text-primary">{kicker}</p>
        <h1 className="mt-1 text-2xl font-semibold leading-tight text-on-surface">{title}</h1>
        <div className="mt-3 flex flex-col gap-3 text-sm leading-relaxed text-secondary">{children}</div>
        <p className="mt-4 font-body-sm text-secondary">Last updated November 19, 2026.</p>
        <nav aria-label="Site information" className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
          <Link className={infoLinkClass} href="/">
            Home
          </Link>
          {PAGES.map((page) => (
            <Link key={page.href} className={infoLinkClass} href={page.href}>
              {page.label}
            </Link>
          ))}
        </nav>
      </article>
    </main>
  );
}

export function InfoSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-headline-md text-xl text-on-surface sm:text-headline-md">{title}</h2>
      {children}
    </section>
  );
}

export function InfoList({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
