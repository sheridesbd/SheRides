import type { Metadata } from "next";
import { InfoSection, PublicInfoPage } from "@/components/public-app/PublicInfoPage";

export const metadata: Metadata = {
  title: "Contact SheRides",
  description: "Contact SheRides about the women-only ride service, your account, or the privacy policy.",
  alternates: { canonical: "/contact" },
  openGraph: {
    title: "Contact SheRides",
    description: "Contact SheRides about the service, your account, or privacy.",
    url: "/contact",
  },
};

export default function ContactPage() {
  return (
    <PublicInfoPage kicker="CONTACT" title="Contact">
      <p>Questions about the service, a ride, your account, or the privacy policy are welcome.</p>
      <InfoSection title="যোগাযোগ / Get in touch">
        <p>যোগাযোগের তথ্য শিগগিরই এখানে যোগ করা হবে।</p>
        <p>Contact details will be added here soon.</p>
      </InfoSection>
    </PublicInfoPage>
  );
}
