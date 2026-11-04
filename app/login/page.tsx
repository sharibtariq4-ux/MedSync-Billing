import Link from "next/link";
import AuthLayout from "../components/AuthLayout";
import LoginForm from "../components/auth/LoginForm";
import { allDemoAccounts } from "../lib/demo-accounts";

/** General sign-in for any role; also where expired sessions return to (with ?next=). */
export default function LoginPage() {
  return (
    <AuthLayout
      badge="Healthcare, thoughtfully connected"
      headline="A clearer way to manage"
      accent="healthcare operations."
      intro="Patient care, scheduling, insurance, coding and billing in one secure workspace built for each member of your team."
      items={[
        { title: "Your role, your workspace", text: "Every team member sees the tools and records their role allows." },
        { title: "Connected revenue cycle", text: "From registration and encounters to claims, payments and reconciliation." },
        { title: "MedBot assistance", text: "An AI assistant that works only with data you are authorized to see." },
      ]}
      backLink={{ href: "/portals", label: "All portals" }}
      topAside={
        <>
          <span className="text-ink-muted">New patient?</span>
          <Link href="/portal/patient/register" className="font-semibold text-brand-blue hover:text-teal">
            Create your portal account →
          </Link>
        </>
      }
    >
      <LoginForm
        demoAccounts={allDemoAccounts()}
        footer={
          <p>
            New to MedSync?{" "}
            <Link href="/portals" className="font-semibold text-brand-blue hover:text-teal">Choose your portal</Link> to
            sign up.
          </p>
        }
      />
    </AuthLayout>
  );
}
