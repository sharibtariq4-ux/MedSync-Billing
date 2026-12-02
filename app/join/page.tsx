import type { Metadata } from "next";
import AuthLayout from "../components/AuthLayout";
import JoinChoices from "./JoinChoices";

export const metadata: Metadata = { title: "Join your hospital", robots: { index: false } };

/** Where a phone's camera app opens a patient's QR code. The private code is after the # in the link. */
export default function JoinPage() {
  return (
    <AuthLayout
      badge="Patient portal"
      headline="Join your hospital"
      accent="with your QR code."
      intro="Your QR code links your account to the right hospital, patient record and appointment."
      items={[
        { title: "Private", text: "The code is only for you. Don't share it." },
        { title: "Used once", text: "After it's used, nobody else can use it." },
        { title: "Lost it?", text: "Ask the receptionist for a new one. The old one stops working." },
      ]}
      backLink={{ href: "/portals", label: "All portals" }}
    >
      <JoinChoices />
    </AuthLayout>
  );
}
