import { animalCount, visitCount, visitName } from "@/lib/review";
import Link from "next/link";
import type { EncounterSummary, ReplayFrame, SpeciesSummary } from "@/lib/api";
import { localTime, pct } from "@/lib/format";

import { portraitStyle } from "@/lib/portrait";
import LitImage, { Portrait } from "./LitImage";
import Replay from "./Replay";

const frameSrc = (id: number | null) => (id == null ? null : `/frames/${id}/file`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Hero({ e, frames = [] }: { e: EncounterSummary; frames?: ReplayFrame[] }) {
  const title = visitName(e.species);
  const score = e.species.length === 1 && !e.species[0].corrected && !e.species[0].uncertain && e.species[0].confidence;
  return <section className="hero" aria-label="Latest visit">
    <Replay key={e.id} frames={frames} alt={title} hidePeople fallbackFrameId={e.best_frame_id} fallbackBox={e.best_bbox} className="fill" />
    <div className="shade" aria-hidden />
    <span className="stamp"><i/>Latest visit</span>
    <div className="cap">
      <div><h2>{title}</h2><p>{localTime(e.start_at)}{score ? " · Model score " + pct(score) : ""}</p></div>
      <Link href={`/encounters/${e.id}`} className="open-visit" aria-label="Open latest visit"><svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 19 19 5M5 5h14v14"/></svg></Link>
    </div>
  </section>;
}

export function Regulars({ species, active }: { species: SpeciesSummary[]; active?: string }) {
  const newest = species.reduce<string | null>((best, s) => (!best || s.last_seen > (species.find((x) => x.species === best)?.last_seen ?? "") ? s.species : best), null);
  return (
    <ul className="regulars">
      {species.map((s) => (
        <li key={s.species}>
          <Link href={`/species/${encodeURIComponent(s.species)}`} aria-current={active === s.species}>
            {s.best_frame_id != null && s.best_bbox ? (
              <Portrait
                src={frameSrc(s.best_frame_id)}
                style={portraitStyle(s.best_bbox)}
                className={`portrait ${s.species === newest ? "newest" : ""} ${s.any_uncertain ? "unsure" : ""}`}
              />
            ) : (
              <i className={`portrait initial ${s.any_uncertain ? "unsure" : ""}`} aria-hidden>
                {s.species.charAt(0).toUpperCase()}
              </i>
            )}
            <b>{s.species==="unknown" ? "Unidentified" : cap(s.species)}{s.any_uncertain && s.species !== "unknown" ? " ?" : ""}</b>
            <span>
              {visitCount(s.encounters)}
              {s.encounters === 1 && s.animals > 1 && <> · {animalCount(s.animals, Boolean(s.any_uncertain))}</>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function RecentGrid({ items }: { items: EncounterSummary[] }) {
  return (
    <div className="bento">
      {items.map((e) => (
        <Link key={e.id} href={`/encounters/${e.id}`} className="tile">
          <div className="thumb">{e.best_frame_id != null ? <LitImage src={`/frames/${e.best_frame_id}/file`} alt={visitName(e.species)} /> : <div className="withheld">Photo withheld</div>}</div>
          <div className="lab">
            <b>{visitName(e.species)}</b>
            <span>{localTime(e.start_at)}</span>
          </div>
        </Link>
      ))}
    </div>
  );
}
