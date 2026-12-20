"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  ["/", "Sightings", "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"],
  ["/gallery", "Gallery", "M3 4h18v16H3z M3 16l5-5 5 5 3-3 5 5 M15 8a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0"],
  ["/activity", "Activity", "M3 12h4l3-9 4 18 3-9h4"],
  ["/species", "Species", "M3 20 16 7M6 17C0 6 12 4 21 3c-1 10-3 20-15 14Z"],
  ["/ask", "Ask", "M20 20l-5-5M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0"],
];

export default function Navigation() {
  const path = usePathname();
  return <nav className="nav" aria-label="Main">{links.map(([href, label, icon]) => {
    const active = path === href || (path.startsWith("/digest") && href==="/activity") || (href === "/" ? /^\/encounters\//.test(path) : path.startsWith(href + "/"));
    return <Link key={href} href={href} aria-current={active ? "page" : undefined}>
      <svg aria-hidden width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round"><path d={icon}/></svg>
      {label}
    </Link>;
  })}</nav>;
}
