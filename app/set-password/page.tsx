import type { Metadata } from "next";
import AuthLayout from "../components/AuthLayout";
import SetPasswordForm from "./SetPasswordForm";

export const metadata: Metadata = { title: "Choose your password" };

export default function SetPasswordPage() {
  return (
    <AuthLayout
      badge="First sign-in"
      headline="Make your account"
      accent="yours."
      intro="You signed in with your hospital's shared starter key. Choose your own password now, so only you can open your account."
      items={[
        { title: "At least 12 characters", text: "A short phrase of unrelated words works well." },
        { title: "The shared key stops working for you", text: "From now on you sign in with your ID and your own password." },
        { title: "Keep it private", text: "Staff will never ask you for your password." },
      ]}
      backLink={{ href: "/portals", label: "All portals" }}
    >
      <SetPasswordForm />
    </AuthLayout>
  );
}
