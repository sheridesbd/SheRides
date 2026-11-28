import type { Metadata } from "next";
import { InstallSheRides } from "@/components/pwa/InstallSheRides";
import "@/components/public-app/public-app.css";

export const metadata: Metadata = {
  title: "Install SheRides — যেকোনো ফোনে",
  description: "SheRides হোম স্ক্রিনে যোগ করুন, অথবা ব্রাউজারেই ব্যবহার করুন। Play Store লাগবে না।",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "SheRides", statusBarStyle: "default" },
  alternates: { canonical: "/install" },
  openGraph: {
    title: "SheRides ফোনে install করুন",
    description: "নারীদের জন্য নারীদের রাইড — ব্রাউজারেই ব্যবহার করুন, চাইলে হোম স্ক্রিনে রাখুন।",
    url: "https://sherides.online/install",
    images: [{ url: "/brand/violet-mint/share.jpg", width: 1200, height: 630, alt: "SheRides" }],
  },
};

export default function DownloadPage() {
  return <InstallSheRides />;
}
