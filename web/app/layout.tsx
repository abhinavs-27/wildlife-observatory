import type { Metadata, Viewport } from "next";
import "@fontsource/atkinson-hyperlegible/latin-400.css";
import "@fontsource/atkinson-hyperlegible/latin-700.css";
import Link from "next/link";
import StatusPill from "@/components/StatusPill";
import Navigation from "@/components/Navigation";
import "./globals.css";

export const metadata: Metadata = {
  title: "Wildwood · Wildlife Observatory",
  description: "Backyard camera-trap sightings, identified with MegaDetector and SpeciesNet.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <header className="topbar">
            <Link href="/" className="brand">
              <svg aria-hidden width="39" height="39" viewBox="0 0 48 48">
                <circle cx="32" cy="12" r="8" fill="#df824a" />
                <path fill="currentColor" d="M17 3 8 19l5-2-9 13 6-2-9 12h32l-9-12 6 2-9-13 5 2z"/>
                <path fill="#729178" d="M34 16l-7 12 4-1-8 13h23l-9-13 4 1z"/>
              </svg>Wildwood
            </Link>
            <Navigation />
            <StatusPill />
          </header>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
