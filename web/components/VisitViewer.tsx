"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { displayName, focusStyle, visitMedia } from "@/lib/review";
import type { EncounterSummary } from "@/lib/api";
import { localTime } from "@/lib/format";
import LitImage from "./LitImage";
import CorrectionForm from "./CorrectionForm";

type Props = {
  encounter: Pick<EncounterSummary,"id"|"species"|"status"|"start_at">;
  media: ReturnType<typeof visitMedia>;
  suggestions: string[];
  detail?: boolean;
};

export function VisitState({encounter:e}:{encounter:Props["encounter"]}) {
  if (e.status==="rejected") return <span className="flag">Dismissed</span>;
  if (e.status==="pending") return <span className="flag">Identifying</span>;
  if (e.species.some(s=>s.uncertain && s.corrected)) return <span className="flag">Estimate</span>;
  if (e.species.some(s=>s.uncertain || s.species==="unknown")) return <span className="flag">Needs review</span>;
  return null;
}

export default function VisitViewer({encounter:e,media:{shots,clips},suggestions,detail}:Props) {
  const [index,select] = useState(0);
  const [zoom,setZoom] = useState(false);
  const [clip,play] = useState<number|null>(null);
  const [editing,setEditing]=useState(false);
  const [failed,setFailed] = useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const video=useRef<HTMLVideoElement>(null);
  const shot=shots[index] ?? shots[0];
  const name=displayName(e.species);
  const primary=clips.includes(shot?.media) ? shot.media : clips[0];
  const poster=shot && "/frames/"+shot.id+"/file";
  const single=e.species.length===1 ? e.species[0] : undefined;
  function openClip(id:number) {setFailed(false);play(id);}
  return <article className="visit">
    <div className="screen">
      {clip!=null ? <>
        <video ref={video} key={clip} autoPlay controls playsInline src={"/media/"+clip+"/original"}
          onError={()=>setFailed(true)} aria-label="Camera video" />
        {failed && <div className="cannot">This clip couldn’t play. Try the photos or download the video.</div>}
      </> : poster ? <>
        <div className="still" style={zoom && shot.box ? focusStyle(shot.box) : undefined}>
          <LitImage key={poster} src={poster} alt={name} loading="eager"/>
        </div>
        {primary!=null && !zoom && <button className="watch" aria-label="Play video" onClick={()=>openClip(primary)}>
          <svg width="25" height="25" viewBox="0 0 24 24" fill="currentColor"><path d="M6 3v18l15-9Z"/></svg>
        </button>}
        {shot.box && <button className="magnify" aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>
          <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M6 10h8"/>{!zoom && <path d="M10 6v8"/>}</svg>
          {zoom?"Full view":"Zoom in"}</button>}
      </> : primary!=null ? <button onClick={()=>openClip(primary)}>Play clip</button> : <span>No public photo available</span>}
    </div>
    {clip!=null ? <div className="clipbar">
      <button className="secondary" onClick={()=>play(null)}>← Photos</button>
      {clips.length>1 && <button onClick={()=>openClip(clips[(clips.indexOf(clip)+1)%clips.length])}>Next clip</button>}
      <a download href={"/media/"+clip+"/original"}>Download</a>
    </div> : shots.length>1 && <div className="film" role="group" aria-label="Choose a photo">
      {shots.map((s,i)=><button key={s.id} aria-pressed={index===i} aria-label={"Photo "+(i+1)+" at "+s.seconds.toFixed(1)+" seconds"} onClick={()=>{select(i);setZoom(false)}}>
        {/* Native lazy loading keeps long strips from downloading every full-size frame. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img loading="lazy" src={"/frames/"+s.id+"/file"} alt=""/>
      </button>)}
    </div>}
    <div className="visit-info">
      <div><div className="visit-time">{localTime(e.start_at)} <VisitState encounter={e}/></div>
        {detail?<h1>{name}</h1>:<h2><Link href={"/encounters/"+e.id}>{name}</Link></h2>}
      </div>
      <button className="review-button" onClick={()=>{video.current?.pause();setEditing(true);dialog.current?.showModal()}}>
        {e.species.some(s=>s.uncertain)?"Review":"Edit"}
      </button>
    </div>
    <div className="visit-links">
      {detail ? <a href="#evidence" onClick={()=>document.getElementById("evidence")?.setAttribute("open","")}>View evidence ↓</a> : <Link href={"/encounters/"+e.id}>View details →</Link>}
      {single && !["unknown","pending"].includes(single.species) &&
        <Link href={"/species/"+encodeURIComponent(single.species)}>Species profile</Link>}
    </div>
    <dialog onClose={()=>setEditing(false)} ref={dialog} aria-label="Review sighting" className="edit-visit">
      <div className="section-head"><h2>Review sighting</h2>
        <button className="secondary" onClick={()=>dialog.current?.close()}>Close</button></div>
      <p>{name} · {localTime(e.start_at)}</p>
      {editing && <CorrectionForm encounterId={e.id} suggestions={suggestions} initial={single}/>}
    </dialog>
  </article>;
}
