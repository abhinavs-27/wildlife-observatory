"use client";

import { coverBox } from "@/lib/follow";
import AnimalPlayer from "./AnimalPlayer";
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
  const [zoom,setZoom] = useState(true);
  const [strip,showStrip]=useState(false);
  const [clip,play] = useState<number|null>(null);
  const [editing,setEditing]=useState(false);

  const dialog=useRef<HTMLDialogElement>(null);
  const video=useRef<HTMLVideoElement>(null);
  const shot=shots[index] ?? shots[0];
  const crop=coverBox(shot);
  const name=displayName(e.species);
  const primary=clips.includes(shot?.media) ? shot.media : clips[0];
  const poster=shot && "/frames/"+shot.id+"/file";
  const single=e.species.length===1 ? e.species[0] : undefined;
  function openClip(id:number) {showStrip(false);play(id);}
  return <article className="visit">
    <div className="viewer-stage">
    {clip!=null ? <AnimalPlayer key={clip} video={video} shots={shots} selected={index} clip={clip}
      back={()=>play(null)} next={clips.length>1?()=>openClip(clips[(clips.indexOf(clip)+1)%clips.length]):undefined}/>
      : <div className="screen">
      {poster ? <>        <div className="still" style={zoom && crop ? focusStyle(crop) : undefined}>
          <LitImage key={poster} src={poster} alt={name} loading="eager"/>
        </div>
        {primary!=null && <button className="watch" aria-label="Play video" onClick={()=>openClip(primary)}>
          <svg width="25" height="25" viewBox="0 0 24 24" fill="currentColor"><path d="M6 3v18l15-9Z"/></svg> Play clip
        </button>}
        {crop && <button className="magnify" aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>
          <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M6 10h8"/>{!zoom && <path d="M10 6v8"/>}</svg>
          {zoom?"Full view":"Zoom in"}</button>}
      </> : primary!=null ? <button onClick={()=>openClip(primary)}>Play clip</button> : <span>No public photo available</span>}
    </div>}
    {clip==null && shots.length>1 && <button aria-expanded={strip} className="frame-count" onClick={()=>showStrip(!strip)}>
      <svg width="18" height="18" aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M6 3h15v14H6zM2 7v14h15"/></svg>
      {strip?"Hide frames":shots.length+" frames"}</button>}
    {clip==null && strip && shots.length>1 && <div className="film" role="group" aria-label="Choose a photo">
      {shots.map((s,i)=><button key={s.id} aria-pressed={index===i} aria-label={"Photo "+(i+1)+" at "+s.seconds.toFixed(1)+" seconds"} onClick={()=>{select(i);setZoom(true)}}>
        {/* Native lazy loading keeps long strips from downloading every full-size frame. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img loading="lazy" src={"/frames/"+s.id+"/file"} alt=""/>
      </button>)}
    </div>}
    </div>
    <div className="story">
      <div className="dateline">{localTime(e.start_at,{month:"long",day:"numeric",year:"numeric",hour:undefined,minute:undefined})}</div>
      {detail?<h1>{name}</h1>:<h2><Link href={"/encounters/"+e.id}>{name}</Link></h2>}
      <div className="byline">
        <time dateTime={e.start_at}>{localTime(e.start_at,{month:undefined,day:undefined})}</time>
        <VisitState encounter={e}/>
      </div>
      <div className="story-actions">
        {detail ? <a href="#evidence" onClick={()=>document.getElementById("evidence")?.setAttribute("open","")}>View evidence ↓</a> : <Link href={"/encounters/"+e.id}>View details →</Link>}
        <button className="review-button" onClick={()=>{video.current?.pause();setEditing(true);dialog.current?.showModal()}}>
          <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none"><path d="M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4"/></svg>
          {e.species.some(s=>s.uncertain)?"Review":"Edit"}
        </button>
      </div>
      {single && !["unknown","pending"].includes(single.species) &&
        <Link className="bio-link" href={"/species/"+encodeURIComponent(single.species)}>Species profile →</Link>}
    </div>
    <dialog onClose={()=>setEditing(false)} ref={dialog} aria-label="Review sighting" className="edit-visit">
      <div className="section-head"><h2>Review sighting</h2>
        <button className="secondary" onClick={()=>dialog.current?.close()}>Close</button></div>
      <p>{name} · {localTime(e.start_at)}</p>
      {editing && <CorrectionForm encounterId={e.id} suggestions={suggestions} initial={single}/>}
    </dialog>
  </article>;
}
