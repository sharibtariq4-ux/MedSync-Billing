import type { Metadata } from "next";
import AuthLayout from "../components/AuthLayout";
import ResubmitView from "./ResubmitView";

export const metadata: Metadata = { title: "Change your sign-up details" };

export default function ResubmitPage() {
  return (
    <AuthLayout
      badge="Sign-up"
      headline="Fix your details and"
      accent="send them again."
      intro="The Admin looked at your sign-up and asked you to change something. Your ID, hospital, email and password stay the same."
      items={[
        { title: "Read the Admin's note", text: "It says what to change." },
        { title: "Send your changes", text: "Your sign-up goes back to the Admin to check again." },
        { title: "Then log in", text: "You can log in as soon as it's approved." },
      ]}
      backLink={{ href: "/portals", label: "All portals" }}
    >
      <ResubmitView />
    </AuthLayout>
  );
}
