import Link from "next/link";
import Woodland from "@/components/Woodland";
import { Hero, Regulars, RecentGrid } from "@/components/HomeSections";
import Highlights from "@/components/Highlights";
import Offline from "@/components/Offline";
import { edge, EdgeUnavailable, qs, type Activity, type EncounterSummary, type Insight, type Milestone, type ReplayFrame, type SpeciesSummary } from "@/lib/api";
import { TZ } from "@/lib/format";
import { lastNightWindow, moonPhase } from "@/lib/night";

export const dynamic = "force-dynamic";

type Search = Promise<{ species?: string; uncertain?: string }>;

function hourLabel(h: number) {
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "am" : "pm"}`;
}

export default async function Home({ searchParams }: { searchParams: Search }) {
  const { species, uncertain } = await searchParams;
  const now = new Date();
  const night = lastNightWindow(now, TZ);
  let encounters: EncounterSummary[];
  let summary: SpeciesSummary[];
  let lastNight: EncounterSummary[];
  let act: Activity;
  let insights: Insight[];
  let milestones: Milestone[];
  try {
    [encounters, summary, lastNight, act, insights, milestones] = await Promise.all([
      edge<EncounterSummary[]>(`/api/encounters${qs({ species, uncertain, limit: "60" })}`),
      edge<SpeciesSummary[]>("/api/species"),
      edge<EncounterSummary[]>(`/api/encounters${qs({ date_from: night.from, date_to: night.to, limit: "50" })}`),
      edge<Activity>("/api/activity"),
      edge<Insight[]>("/api/insights"),
      edge<Milestone[]>("/api/milestones?limit=3"),
    ]);
  } catch (e) {
    return <Offline message={e instanceof EdgeUnavailable ? e.message : undefined} />;
  }

  const filtered = Boolean(species || uncertain);
  const peak = [...act.by_hour].sort((a, b) => b.count - a.count)[0];

  const latest = encounters[0];
  const frames = !filtered && latest ? await edge<ReplayFrame[]>(`/api/encounters/${latest.id}/frames`).catch(() => []) : [];
  const today = now.toLocaleDateString("en-US", { weekday:"long", month:"long", day:"numeric", timeZone:TZ });
  return (
    <>
      <section className="mast">
        <Woodland />
        <div>
          <span className="kicker">New Jersey · Backyard observatory</span>
          <h1>Field journal</h1>
          <p>{today} <span>·</span> {moonPhase(now).name}</p>
        </div>
      </section>
      {!filtered && <div className="overview">
        {latest ? <Hero e={latest} frames={frames} /> :
          <div className="notice"><h2>Waiting for the first visit</h2>
            <p>Animal sightings will appear here after the camera uploads a capture and detection finishes.</p>
            <Link href="/status">Check system</Link></div>}
        <section className="guide">
          <div className="section-head"><h2>Field guide</h2><Link href="/activity">{act.total} {act.total===1?"visit":"visits"} →</Link></div>
          <Regulars species={summary} />
          {!summary.length && <p>Species will appear here as visits are identified.</p>}
          <div className="nightline">
            <details><summary>Last night · {lastNight.length === 50 ? "50+" : lastNight.length} {lastNight.length===1?"visit":"visits"}</summary>
              {lastNight.length===0 && <p>No visits recorded between 6 pm and 7 am.</p>}
              <RecentGrid items={lastNight} /></details>
            <Link href="/activity">Peak hour · {peak?.count ? hourLabel(peak.hour) : "–"}</Link>
          </div>
        </section>
      </div>}
      <section className="section" aria-labelledby="recent-h">
        <div className="section-head">
          <h2 id="recent-h">{filtered ? species ? "Visits · " + species : "Needs review" : "Recent visits"}</h2>
          <div className="view-options">
            {filtered ? <Link href="/">Clear filter ×</Link> : <Link href="/?uncertain=true">Needs review</Link>}
            <Link href="/gallery">Gallery →</Link>
          </div>
        </div>
        {!encounters.length ? <div className="notice">No visits match this view.</div> :
          <RecentGrid items={filtered ? encounters : encounters.slice(0, 6)} />}
        {!filtered && encounters.length > 6 && <details><summary>Earlier visits</summary><RecentGrid items={encounters.slice(6)} /></details>}
      </section>
      {!filtered && (milestones.length > 0 || insights.length > 0) && (
        <section className="section" aria-labelledby="hl-h">
          <div className="section-head">
            <h2 id="hl-h">Field notes</h2>
            <Link href="/digest">Weekly summary →</Link>
          </div>
          <Highlights milestones={milestones} insights={insights} limit={6} />
        </section>
      )}
    </>
  );
}
