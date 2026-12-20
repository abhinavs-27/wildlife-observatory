import Link from "next/link";
import Offline from "@/components/Offline";
import LitImage from "@/components/LitImage";
import { edge, EdgeUnavailable, qs, type MediaItem, type SpeciesSummary } from "@/lib/api";
import { localTime } from "@/lib/format";

export const dynamic = "force-dynamic";

const views = ["Wildlife", "Uncertain", "Empty", "Videos", "Failed", "People", "All captures"];
const pageSize = 48;
type Search = Promise<{ species?: string; view?: string; page?: string; status?: string; kind?: string }>;

function caption(m: MediaItem) {
  const labels: string[] = [];
  if (m.has_person) labels.push("Person" + (m.person_score ? ` · ${(100 * m.person_score).toFixed(1)}%` : ""));
  if (m.status === "detected" || m.animal_score) {
    labels.push((m.status === "detected" ? "Animal" : "Below animal threshold") +
      (m.animal_score ? ` · ${(100 * m.animal_score).toFixed(1)}%` : ""));
  }
  return labels.join(" / ") || ({ empty: "No animal detected", pending: "Processing", failed: "Failed" }[m.status] ?? m.status);
}

export default async function Gallery({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const legacy = params.kind === "video" ? "Videos" : params.status === "empty" ? "Empty" :
    params.status === "failed" ? "Failed" : "Wildlife";
  const view = views.find(v => v.toLowerCase() === params.view) ?? legacy;
  const privateView = view === "People" || view === "All captures";
  const species = view === "Wildlife" ? params.species : undefined;
  const page = Math.max(1, Math.min(1000000, Math.floor(Number(params.page)) || 1));
  const query = {
    status: ({ Wildlife: "detected", Empty: "empty", Failed: "failed" } as Record<string, string>)[view],
    kind: view === "Videos" ? "video" : undefined,
    review: view === "People" || view === "Uncertain" ? view.toLowerCase() : undefined,
    include_person: privateView ? "true" : undefined, species,
    limit: String(pageSize + 1), offset: String((page - 1) * pageSize),
  };
  let media: MediaItem[];
  let summary: SpeciesSummary[];
  try {
    [media, summary] = await Promise.all([
      edge<MediaItem[]>(`/api/media${qs(query)}`),
      view === "Wildlife" ? edge<SpeciesSummary[]>("/api/species") : Promise.resolve([]),
    ]);
  } catch (e) {
    return <Offline message={e instanceof EdgeUnavailable ? e.message : undefined} />;
  }
  const link = (v: string, sp?: string, n = 1) =>
    `/gallery${qs({ view: v.toLowerCase(), species: sp, page: n > 1 ? String(n) : undefined })}`;
  return (
    <>
      <h1>Gallery</h1>
      <p className="muted">
        {privateView ? <>This view includes people. <Link href="/gallery">Hide people</Link></> :
          "Photos and videos · People hidden"}
      </p>
      <div className="filters" role="group" aria-label="Capture filters">
        {views.slice(0,4).map(v => <Link key={v} className="chip" href={link(v)} prefetch={false}
          aria-current={view === v}>{v}</Link>)}
      </div>
      <details className="gallery-more" open={privateView || view==="Failed" || !!species}>
        <summary>More filters{species ? " · "+species : ""}</summary>
        <div className="filters">
          {views.slice(4).map(v=><Link key={v} className="chip" prefetch={false} href={link(v)} aria-current={view===v}>{v}</Link>)}
        </div>
      {summary.length > 0 && <div className="filters" role="group" aria-label="Species">
        {summary.map(s => <Link key={s.species} className="chip" aria-current={species === s.species}
          href={link(view, species === s.species ? undefined : s.species)}>{s.species}</Link>)}
      </div>}
      </details>
      {view === "Uncertain" && <p className="muted">These captures have an animal score below the detection threshold. They do not count as sightings.</p>}
      {view === "Empty" && <p className="muted">No animal reached the threshold. This includes uncertain captures.</p>}
      {!media.length && <div className="notice">{view === "Wildlife" && !species && page === 1 ?
        "No wildlife photos yet. To check a walk-by test, choose People." : "No captures match this filter."}</div>}
      <div className="gallery">
        {media.slice(0, pageSize).map(m => {
          const original = `/media/${m.id}/original`;
          const preview = m.frame_id != null ? `/frames/${m.frame_id}/file` :
            m.kind === "image" && !m.purged_at ? original : null;
          return <figure key={m.id}>
            {preview ? <a href={m.purged_at ? preview : original}>
              <div className="gallery-img">{m.kind==="video" && !m.purged_at && <span className="video-tag">▶ Video</span>}<LitImage src={preview} alt={m.original_name} /></div>
            </a> : <div className="empty-photo">{m.purged_at ? "Original removed" : "No preview"}</div>}
            <figcaption className="capture-caption">
              <strong>{caption(m)}</strong>
              <span>{localTime(m.captured_at)} · #{m.id}</span>
              <span>
                {m.purged_at ? "Original removed" : <a href={original}>{m.kind === "video" ? "Open video" : "Full photo"}</a>}
                {m.encounter_id && <> · <Link href={`/encounters/${m.encounter_id}`}>View sighting</Link></>}
              </span>
            </figcaption>
          </figure>;
        })}
      </div>
      <div className="filters">
        {page > 1 && <Link className="chip" prefetch={false} href={link(view, species, page - 1)}>Newer</Link>}
        {media.length > pageSize && <Link className="chip" prefetch={false} href={link(view, species, page + 1)}>Older</Link>}
      </div>
    </>
  );
}
