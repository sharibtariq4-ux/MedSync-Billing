import type { Metadata } from "next";
import Alert from "../components/ui/Alert";
import ContactForm from "../components/landing/ContactForm";
import MarketingShell from "../components/landing/MarketingShell";
import { FaqSection, PageHero } from "../components/landing/blocks";
import { GENERAL_FAQS } from "../components/landing/site";

export const metadata: Metadata = {
  title: "Ask a question",
  description: "Ask the MedSync Billing team a question and get a reply by email.",
};

export default function AskPage() {
  return (
    <MarketingShell>
      <PageHero
        eyebrow="Ask a question"
        title="What would you"
        highlight="like to know?"
        intro="Send us your question and we'll reply by email."
      />
      <section className="mx-auto max-w-2xl px-5 py-16 lg:py-20">
        <div className="medsync-premium-card p-6 sm:p-8">
          <div className="mb-6">
            <Alert tone="info" title="Please don't include medical or payment details">
              This form isn&apos;t for health questions. Patients should contact their clinic directly. In an emergency, call 911 or your local emergency number.
            </Alert>
          </div>
          <ContactForm question />
        </div>
      </section>
      <FaqSection title="Common questions" faqs={GENERAL_FAQS} />
    </MarketingShell>
  );
}
