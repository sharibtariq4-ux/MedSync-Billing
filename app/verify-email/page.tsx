import type { Metadata } from "next";
import { Suspense } from "react";
import AuthLayout from "../components/AuthLayout";
import VerifyEmailForm from "./VerifyEmailForm";

export const metadata: Metadata = { title: "Verify your email" };

export default function VerifyEmailPage() {
  return (
    <AuthLayout
      badge="Email verification"
      headline="One quick step to"
      accent="secure your account."
      intro="We confirm every new account's email address before it can be used, so your records and messages reach only you."
      items={[
        { title: "A one-time code", text: "Six digits, sent only to the address you signed up with." },
        { title: "Short-lived", text: "Each code expires after 10 minutes and works once." },
        { title: "Protected", text: "Repeated wrong guesses lock the code until you request a new one." },
      ]}
      backLink={{ href: "/portals", label: "All portals" }}
    >
      <Suspense fallback={null}>
        <VerifyEmailForm />
      </Suspense>
    </AuthLayout>
  );
}
