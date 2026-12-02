
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Suspense } from "react";
import NavigationProgress from "./components/effects/NavigationProgress";
import SparkleLayer from "./components/effects/SparkleLayer";
import { PageTranslator } from "./lib/page-translate";
import { THEME_BOOT_SCRIPT } from "./lib/theme";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "MedSync Billing | Intelligent Healthcare Management",
    template: "%s | MedSync Billing",
  },
  description:
    "MedSync Billing brings healthcare operations, medical billing, claims management, and AI-powered assistance together in one connected platform.",
  applicationName: "MedSync Billing",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      // Smooth scrolling for in-page links; Next.js turns it off during route changes.
      data-scroll-behavior="smooth"
      // The boot script sets data-theme/data-density before hydration.
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        {children}
        <SparkleLayer />
        <PageTranslator />
      </body>
    </html>
  );
}
