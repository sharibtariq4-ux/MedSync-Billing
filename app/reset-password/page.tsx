import type { Metadata } from "next";
import { Suspense } from "react";
import AuthLayout from "../components/AuthLayout";
import ResetPasswordForm from "./ResetPasswordForm";

export const metadata: Metadata = { title: "Choose a new password" };

export default function ResetPasswordPage() {
  return (
    <AuthLayout
      badge="Account recovery"
      headline="Set a new password for"
      accent="your workspace."
      intro="Choose a strong password you haven't used before. A short phrase of unrelated words works well."
      items={[
        { title: "At least 12 characters", text: "Length matters more than symbols." },
        { title: "Every session ends", text: "Anyone signed in with the old password is signed out." },
        { title: "Then log in", text: "You'll return to your portal's login page." },
      ]}
      backLink={{ href: "/portals", label: "All portals" }}
    >
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </AuthLayout>
  );
}
