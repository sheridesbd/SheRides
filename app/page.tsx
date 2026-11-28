import { Suspense } from "react";
import { HomeScreen } from "@/components/public-app/HomeScreen";
import { PublicApp } from "@/components/public-app/PublicApp";

// The home screen ships as HTML, so it paints before any JavaScript arrives.
// Booking and rider URLs (?flow=...) hide it while their own screen loads.
const HIDE_ON_FLOW_URLS = "if(/[?&]flow=(ride|partner)(&|$)/.test(location.search))document.currentScript.parentNode.hidden=true";

export default function EntryPage() {
  return (
    <Suspense
      fallback={
        <div>
          <script dangerouslySetInnerHTML={{ __html: HIDE_ON_FLOW_URLS }} />
          <HomeScreen />
        </div>
      }
    >
      <PublicApp />
    </Suspense>
  );
}
