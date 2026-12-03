import type { Metadata } from "next";
import MarketingShell from "../components/landing/MarketingShell";
import { PageHero } from "../components/landing/blocks";
import FirstAidGuide from "./FirstAidGuide";

export const metadata: Metadata = {
  title: "First aid & common illnesses",
  description: "MedSync's general first-aid and minor-illness guide: what to do, what not to do, and when to call emergency services or see a doctor.",
};

export default function FirstAidPage() {
  return (
    <MarketingShell>
      <PageHero
        eyebrow="First aid"
        title="What to do,"
        highlight="and when to get help."
        intro="General first-aid information for common injuries and minor illnesses. It isn't a diagnosis. In an emergency, call your local emergency number first."
      />
      <FirstAidGuide />
    </MarketingShell>
  );
}
