import type { Metadata, Viewport } from "next";
import Link from "next/link";
import StatusPill from "@/components/StatusPill";
import Navigation from "@/components/Navigation";
import "./globals.css";
import "./edition.css";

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
              <svg aria-hidden width="54" height="37" viewBox="0 0 100 64" fill="currentColor">
                <path d="M1 24C10 34 22 32 39 23C47 18 53 13 69 17L76 14L75 3L83 11L89 6L88 15L100 23L84 24Q80 30 72 31L88 41L95 55L90 54L84 45L62 35L48 39L34 54L13 57L16 53L31 48L37 37C23 43 7 40 1 24Z"/>
                <path d="M56 37L45 54L25 60L39 54L51 38ZM65 38L74 52L80 55L76 47Z"/>
              </svg><span>Wildwood</span>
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
