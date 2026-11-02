
import MedSyncMark from "./components/MedSyncMark";
import { ForceLightTheme } from "./components/ThemeSync";

const features = [
  {
    number: "01",
    icon: "✳",
    title: "Intelligent Billing",
    description:
      "Validate claims, identify missing information, and reduce avoidable billing errors before submission.",
    color: "blue",
  },
  {
    number: "02",
    icon: "◷",
    title: "Connected Healthcare",
    description:
      "Bring patients, providers, appointments, insurance, and billing workflows into one platform.",
    color: "teal",
  },
  {
    number: "03",
    icon: "↗",
    title: "Actionable Insights",
    description:
      "Understand revenue, outstanding claims, denials, and operational performance in one place.",
    color: "violet",
  },
];

const metrics = [
  { label: "Total claims", value: "248", change: "Illustrative" },
  { label: "Pending review", value: "32", change: "Needs attention" },
  { label: "Paid claims", value: "216", change: "Illustrative" },
];

function Brand() {
  return (
    <a href="#home" className="flex items-center gap-3" aria-label="MedSync Billing home">
      <MedSyncMark />
      <span>
        <span className="block text-lg font-bold tracking-tight text-slate-900">
          MedSync <span className="text-blue-600">Billing</span>
        </span>
        <span className="block text-xs text-slate-500">
          Smarter billing. Better care.
        </span>
      </span>
    </a>
  );
}

function Arrow() {
  return <span aria-hidden="true">↗</span>;
}

function DashboardPreview() {
  return (
    <div className="relative mx-auto w-full max-w-xl">
      <div className="absolute -inset-8 rounded-full bg-linear-to-br from-blue-100 via-cyan-50 to-teal-100 opacity-80 blur-3xl" />

      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-300/50">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <MedSyncMark compact />
            <div>
              <p className="text-sm font-bold text-slate-800">MedSync</p>
              <p className="text-xs text-slate-400">Practice overview</p>
            </div>
          </div>
          <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700">
            Preview
          </span>
        </div>

        <div className="grid grid-cols-[104px_1fr] sm:grid-cols-[132px_1fr]">
          <aside className="border-r border-slate-100 bg-slate-50/80 p-3">
            {["Overview", "Patients", "Appointments", "Claims", "Payments", "Reports"].map(
              (item, index) => (
                <div
                  key={item}
                  className={`mb-2 rounded-lg px-2 py-2 text-xs ${
                    index === 0
                      ? "bg-blue-600 font-semibold text-white"
                      : "text-slate-500"
                  }`}
                >
                  {item}
                </div>
              ),
            )}
          </aside>

          <div className="min-w-0 p-3 sm:p-5">
            <p className="text-xs text-slate-500">Wednesday · Workspace preview</p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">
              Revenue overview
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              A clearer picture of your billing workflow.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {metrics.map((metric) => (
                <div
                  key={metric.label}
                  className="rounded-xl border border-slate-100 bg-white p-3"
                >
                  <p className="text-xs text-slate-500">{metric.label}</p>
                  <p className="mt-2 text-2xl font-bold text-slate-900">
                    {metric.value}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-400">
                    {metric.change}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-xl border border-slate-100 p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-800">
                  Billing activity
                </p>
                <span className="text-xs text-slate-400">Illustrative</span>
              </div>

              <div className="mt-5 flex h-28 items-end gap-2">
                {[38, 55, 43, 70, 60, 84, 66, 94, 76, 100, 80, 91].map(
                  (height, index) => (
                    <div
                      key={index}
                      className="flex-1 rounded-t-md bg-linear-to-t from-blue-600 to-teal-400"
                      style={{ height: `${height}%` }}
                    />
                  ),
                )}
              </div>
              <div className="mt-2 flex justify-between text-[10px] text-slate-400">
                <span>Week 1</span>
                <span>Week 2</span>
                <span>Week 3</span>
                <span>Week 4</span>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-3 rounded-xl bg-blue-50 p-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-lg text-blue-600">
                ✳
              </span>
              <div>
                <p className="text-xs font-semibold text-slate-800">
                  MedSync AI Assistant
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Ask about claims, schedules, or billing activity.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="absolute -bottom-5 -left-3 hidden rounded-2xl border border-slate-100 bg-white p-4 shadow-xl sm:block">
        <p className="text-xs text-slate-500">One connected workspace</p>
        <p className="mt-1 text-sm font-bold text-slate-800">
          Healthcare + AI
        </p>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <main id="home" className="min-h-screen overflow-hidden bg-white text-slate-800">
      <ForceLightTheme />
      <header className="sticky top-0 z-50 border-b border-slate-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 lg:px-8">
          <Brand />

          <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex">
            <a className="text-blue-600" href="#home">Home</a>
            <a className="transition hover:text-blue-600" href="#features">Features</a>
            <a className="transition hover:text-blue-600" href="#about">About</a>
            <a className="transition hover:text-blue-600" href="#contact">Contact</a>
          </nav>

          <a
            href="#get-started"
            className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-100 transition hover:bg-blue-700 sm:px-5"
          >
            Explore MedSync <Arrow />
          </a>
        </div>
      </header>

      <section className="relative">
        <div className="pointer-events-none absolute -right-40 -top-24 h-96 w-96 rounded-full bg-blue-50 blur-3xl" />
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 py-16 sm:py-20 lg:grid-cols-2 lg:gap-16 lg:px-8 lg:py-24">
          <div className="relative z-10">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700">
              <span className="h-2 w-2 rounded-full bg-teal-500" />
              Intelligent healthcare operations
            </div>

            <h1 className="mt-7 max-w-2xl text-4xl font-bold leading-tight tracking-tight text-slate-950 sm:text-5xl lg:text-6xl">
              Medical billing,
              <span className="mt-2 block bg-linear-to-r from-blue-700 via-blue-600 to-teal-500 bg-clip-text text-transparent">
                reimagined with AI.
              </span>
            </h1>

            <p className="mt-6 max-w-xl text-base leading-8 text-slate-600 sm:text-lg">
              Connect patient care, insurance workflows, claims, and revenue
              management in one thoughtfully designed healthcare platform.
              Work smarter with AI-assisted insights at every step.
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <a
                href="#features"
                className="inline-flex items-center gap-3 rounded-xl bg-blue-600 px-6 py-3.5 font-semibold text-white shadow-lg shadow-blue-200 transition hover:-translate-y-0.5 hover:bg-blue-700"
              >
                Discover the platform <Arrow />
              </a>
              <a
                href="#about"
                className="rounded-xl border border-slate-200 bg-white px-6 py-3.5 font-semibold text-slate-700 transition hover:border-blue-200 hover:bg-slate-50"
              >
                Our approach
              </a>
            </div>

            <div className="mt-9 flex flex-wrap gap-x-6 gap-y-3 text-sm text-slate-500">
              <span>✓ Connected workflows</span>
              <span>✓ Role-aware AI</span>
              <span>✓ Designed for clarity</span>
            </div>
          </div>

          <div className="relative py-4 sm:px-4">
            <DashboardPreview />
          </div>
        </div>
      </section>

      <section id="features" className="border-y border-slate-100 bg-slate-50/70">
        <div className="mx-auto max-w-7xl px-5 py-16 lg:px-8 lg:py-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-bold uppercase tracking-[0.18em] text-blue-600">
              One connected platform
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
              Less complexity. More clarity.
            </h2>
            <p className="mt-4 leading-7 text-slate-600">
              Purposeful tools for healthcare teams, supported by AI and
              designed around real operational workflows.
            </p>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {features.map((feature) => (
              <article
                key={feature.number}
                className="group rounded-2xl border border-slate-200/80 bg-white p-7 transition duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-100/50"
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`flex h-12 w-12 items-center justify-center rounded-2xl text-2xl ${
                      feature.color === "blue"
                        ? "bg-blue-50 text-blue-600"
                        : feature.color === "teal"
                          ? "bg-teal-50 text-teal-600"
                          : "bg-violet-50 text-violet-600"
                    }`}
                  >
                    {feature.icon}
                  </span>
                  <span className="text-sm font-medium text-slate-300">
                    {feature.number}
                  </span>
                </div>
                <h3 className="mt-6 text-xl font-bold text-slate-900">
                  {feature.title}
                </h3>
                <p className="mt-3 leading-7 text-slate-600">
                  {feature.description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="about" className="mx-auto max-w-7xl px-5 py-16 lg:px-8 lg:py-20">
        <div className="grid gap-10 rounded-3xl bg-slate-950 p-8 text-white sm:p-12 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-300">
              Built around your workflow
            </p>
            <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
              Technology should make healthcare simpler.
            </h2>
            <p className="mt-5 max-w-2xl leading-8 text-slate-300">
              MedSync Billing is being developed to bring clinical,
              administrative, and financial workflows together, with carefully
              controlled AI assistance and secure access for every role.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[
              ["Patients", "Connected care"],
              ["Providers", "Clearer workflows"],
              ["Billing teams", "Claim visibility"],
              ["Administrators", "Operational insights"],
            ].map(([title, description]) => (
              <div key={title} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <p className="font-semibold">{title}</p>
                <p className="mt-2 text-sm leading-6 text-slate-400">
                  {description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="get-started" className="px-5 pb-16 lg:px-8 lg:pb-20">
        <div className="mx-auto max-w-4xl rounded-3xl border border-blue-100 bg-linear-to-br from-blue-50 via-white to-teal-50 px-6 py-12 text-center sm:px-12">
          <h2 className="text-3xl font-bold tracking-tight text-slate-950">
            A smarter healthcare workflow starts here.
          </h2>
          <p className="mx-auto mt-4 max-w-2xl leading-7 text-slate-600">
            Explore the MedSync Billing vision as we build a connected
            platform for patients, providers, and healthcare operations.
          </p>
          <a
            href="#contact"
            className="mt-7 inline-flex items-center gap-3 rounded-xl bg-blue-600 px-6 py-3.5 font-semibold text-white transition hover:bg-blue-700"
          >
            Explore our approach <Arrow />
          </a>
        </div>
      </section>

      <footer id="contact" className="border-t border-slate-100 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-7 sm:flex-row sm:items-center sm:justify-between lg:px-8">
          <Brand />
          <p className="text-sm text-slate-500">
            © 2026 MedSync Billing. Built with purpose. Made by M.Shary
          </p>
        </div>
      </footer>
    </main>
  );
}
