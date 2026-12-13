import type { Metadata, Viewport } from "next";
import "@fontsource/barlow-condensed/latin-500.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource/atkinson-hyperlegible/latin-400.css";
import "@fontsource/atkinson-hyperlegible/latin-700.css";
import Link from "next/link";
import StatusPill from "@/components/StatusPill";
import "./globals.css";

export const metadata: Metadata = {
  title: "Wildlife Observatory",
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
              Wildlife Observatory<small>backyard, NJ</small>
            </Link>
            <nav className="nav" aria-label="Main">
              <Link href="/">Sightings</Link>
              <Link href="/gallery">Photos</Link>
              <Link href="/activity">Activity</Link>
              <Link href="/digest">This week</Link>
              <Link href="/ask">Ask</Link>
              <Link href="/status">System</Link>
            </nav>
            <StatusPill />
          </header>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
