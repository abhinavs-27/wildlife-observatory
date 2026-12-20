import Woodland from "@/components/Woodland";
import Link from "next/link";
import Offline from "@/components/Offline";
import LitImage from "@/components/LitImage";
import VisitViewer, { VisitState } from "@/components/VisitViewer";
import { edge, EdgeUnavailable, qs, type EncounterDetail, type EncounterSummary } from "@/lib/api";
import { displayName, visitMedia } from "@/lib/review";
import { TZ, localTime } from "@/lib/format";
import { lastNightWindow } from "@/lib/night";

export const dynamic = "force-dynamic";

type Search = Promise<{ species?: string; uncertain?: string; night?: string; page?: string; visit?: string }>;
const size=20;

export default async function Home({ searchParams }: { searchParams: Search }) {
  const {species,uncertain,night,page,visit}=await searchParams;
  const n=Math.min(100000,Math.max(1,Math.floor(Number(page))||1));
  const last=night==="1" ? lastNightWindow(new Date(),TZ) : null;
  const url=(p:number,id?:number)=>"/"+qs({species,uncertain,night,page:p>1?String(p):undefined,visit:id?String(id):undefined});
  let items:EncounterSummary[];
  let detail:EncounterDetail|undefined;
  try {
    items=await edge<EncounterSummary[]>("/api/encounters"+qs({species,uncertain,date_from:last?.from,date_to:last?.to,limit:String(size+1),offset:String((n-1)*size)}));
  } catch(e){return <Offline message={e instanceof EdgeUnavailable?e.message:undefined}/>;}
  const rows=items.slice(0,size);
  const selected=rows.find(e=>e.id===Number(visit))??rows[0];
  if(selected) detail=await edge<EncounterDetail>("/api/encounters/"+selected.id).catch(()=>undefined);
  const filtered=species || uncertain || last || n>1;
  return <>
    <div className="sightings-header">
    <Woodland/>
    <div className="inbox-head"><h1>{species ? "Visits · "+species : "Sightings"}</h1>
      <Link href="/digest">This week →</Link></div>
    <div className="switcher" role="group" aria-label="Filter sightings">
      <Link href="/" aria-current={!species && !uncertain && !last}>All visits</Link>
      <Link href="/?night=1" aria-current={!!last}>Last night</Link>
      <Link href="/?uncertain=true" aria-current={!!uncertain}>Needs review</Link>
    </div>
    </div>
    {!selected ? <div className="notice">
      <h2>{last?"No sightings last night":uncertain?"Nothing waiting for review":filtered?"No matching visits":"Waiting for wildlife"}</h2>
      <p>{last?"From 6 pm to 7 am in New Jersey.":"You can also browse camera captures in the gallery."}</p>
      {filtered?<Link href="/">Show all visits</Link>:<Link href="/gallery">Open gallery</Link>}
    </div> :
    <div className="inbox">
      <div className="featured" id="viewer">
        {detail ? <VisitViewer key={detail.id} encounter={selected} media={visitMedia(detail.media,detail.best_frame_id)}
          suggestions={Array.from(new Set(rows.flatMap(e=>e.species.map(s=>s.species)))).filter(s=>!["unknown","pending"].includes(s))}/> :
          <div className="notice">Couldn’t load this visit. <Link href={"/encounters/"+selected.id}>Try again</Link></div>}
      </div>
      <section className="timeline">
        <div className="section-head"><h2>{last?"Last night":uncertain?"Needs review":n>1?"Earlier visits":"Recent visits"}</h2>
          <Link href="/gallery">Gallery →</Link></div>
        {rows.map(e=><Link key={e.id} href={url(n,e.id)+"#viewer"} replace prefetch={false} className="entry" aria-current={e.id===selected.id}>
          {e.best_frame_id!=null?<LitImage src={"/frames/"+e.best_frame_id+"/file"} alt=""/>:<span className="no-thumb">—</span>}
          <span><b>{displayName(e.species)}</b><small>{localTime(e.start_at)}</small><VisitState encounter={e}/></span>
          <span aria-hidden>›</span>
        </Link>)}
        <div className="pager">
          {n>1 && <Link href={url(n-1)}>← Newer visits</Link>}
          {items.length>size && <Link href={url(n+1)}>Older visits →</Link>}
        </div>
      </section>
    </div>}
  </>;
}
