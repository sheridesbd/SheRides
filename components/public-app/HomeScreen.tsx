import Link from "next/link";
import { Logo } from "@/components/ui/Logo";
import "./public-app.css";
import "./home.css";

// Inline icons: the first screen must not wait for the icon font.
const PATHS = {
  ride: "M12 21s7-5.6 7-11.2A7 7 0 0 0 5 9.8C5 15.4 12 21 12 21Zm0-8.6a2.6 2.6 0 1 1 0-5.2 2.6 2.6 0 0 1 0 5.2Z",
  rider: "M5.5 19a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm13 0a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM5.5 15.5 9 9h5l4.5 6.5M9 9H7m7 0-1-3h3",
  install: "M12 4v10m0 0-4-4m4 4 4-4M5 19h14",
  arrow: "M5 12h14m0 0-6-6m6 6-6 6",
};

function Glyph({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function HomeScreen({ installed = false }: { installed?: boolean }) {
  return (
    <main className="public-app home" lang="bn">
      <div className="home-column">
        <header className="home-hero">
          <Logo variant="lockup" tone="light" height={148} />
          <h1 className="home-title">
            নারীদের জন্য<br />
            <span>নারীদের রাইড</span>
          </h1>
          <p className="home-sub">বাংলাদেশে শুধু নারীদের জন্য। এখনই বা আগে থেকে বুক করুন।</p>
        </header>

        <Link className="home-book" href="/?flow=ride" prefetch={false}>
          <span className="home-book-icon"><Glyph name="ride" /></span>
          <span className="home-book-text">
            রাইড বুক করুন
            <small lang="en">Book a ride</small>
          </span>
          <Glyph name="arrow" />
        </Link>

        <div className="home-more">
          <Link className="home-card home-card-rider" href="/?flow=partner" prefetch={false}>
            <span className="home-card-icon"><Glyph name="rider" /></span>
            রাইডার হন
            <small lang="en">Become a rider</small>
          </Link>
          {installed ? null : (
            <Link className="home-card home-card-install" href="/download" prefetch={false}>
              <span className="home-card-icon"><Glyph name="install" /></span>
              অ্যাপ ইনস্টল করুন
              <small lang="en">Install the app</small>
            </Link>
          )}
        </div>

        <footer className="home-footer" lang="en">
          <nav aria-label="Site information">
            <Link href="/about" prefetch={false}>About</Link>
            <Link href="/privacy" prefetch={false}>Privacy Policy</Link>
            <Link href="/contact" prefetch={false}>Contact</Link>
          </nav>
          <div className="bl-family">
            <a href="https://www.brandlinkerbd.com/" className="bl-brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/brandlinker-mark.webp" alt="BrandLinker logo" width={36} height={36} loading="lazy" decoding="async" />
              <span>A BrandLinker company<small>brandlinkerbd.com</small></span>
            </a>
            <p>
              Also from BrandLinker: <a href="https://brandlinkerdubai.com/">BrandLinker Dubai</a>{" · "}
              <a href="https://www.brandlinkerspark.com/">BrandLinker Spark</a>{" · "}
              <a href="https://brandlinkerstudio.com/">BrandLinker Studio</a>{" · "}
              <a href="https://cheapticketfinder.site/">Cheap Ticket Finder</a>
            </p>
            <p>Founder &amp; owner: <a href="https://rslina.com/">RS Lina</a></p>
          </div>
        </footer>
      </div>
    </main>
  );
}
