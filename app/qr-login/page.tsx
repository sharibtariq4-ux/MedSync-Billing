import type { Metadata } from "next";
import AuthLayout from "../components/AuthLayout";
import QrLoginForm from "./QrLoginForm";

export const metadata: Metadata = { title: "Sign in with a QR code", robots: { index: false, follow: false } };

/** Where a scanned sign-in QR code opens. The code itself stays after "#", so it never reaches a server log. */
export default function QrLoginPage() {
  return (
    <AuthLayout
      badge="QR sign-in"
      headline="Scan, check,"
      accent="sign in."
      intro="A sign-in QR code opens one person's portal in one hospital. It works once and only for a short time."
      items={[
        { title: "No password in the code", text: "The code holds a random, single-use key that expires on its own." },
        { title: "You confirm first", text: "You see whose account and which portal it opens before signing in." },
        { title: "Same security checks", text: "Approval, account status and two-step verification still apply." },
      ]}
      backLink={{ href: "/portals", label: "All portals" }}
    >
      <QrLoginForm />
    </AuthLayout>
  );
}
