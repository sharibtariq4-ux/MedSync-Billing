import type { Metadata } from "next";
import { Suspense } from "react";
import AuthLayout from "../components/AuthLayout";
import ForgotPasswordForm from "./ForgotPasswordForm";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <AuthLayout
      badge="Account recovery"
      headline="Get back into"
      accent="your workspace."
      intro="We'll email a secure, single-use link to the address on your account."
      items={[
        { title: "Single use", text: "Each link works once and expires after 30 minutes." },
        { title: "Signed out everywhere", text: "Resetting your password ends every existing session." },
        { title: "Private", text: "We never confirm whether an email address has an account." },
      ]}
      backLink={{ href: "/portals", label: "All portals" }}
    >
      <Suspense fallback={null}>
        <ForgotPasswordForm />
      </Suspense>
    </AuthLayout>
  );
}
