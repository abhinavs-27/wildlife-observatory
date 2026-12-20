"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import { followAt, moments } from "@/lib/follow";
import type { visitMedia } from "@/lib/review";
import { useNightLift } from "./useNightLift";

type Props = {
  video:RefObject<HTMLVideoElement|null>;
  clip:number;
  shots:ReturnType<typeof visitMedia>["shots"];
  selected:number;
  back:()=>void;
  next?:()=>void;
};

function clock(s:number) {
  return Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");
}

export default function AnimalPlayer({video,clip,shots,selected,back,next}:Props) {
  const path=useMemo(()=>moments(shots,clip),[shots,clip]);
  const best=shots.find(s=>s.media===clip && s.box);
  const chosen=shots[selected]?.media===clip ? shots[selected] : best;
  const dark=useNightLift(best ? "/frames/"+best.id+"/file" : null);
  const [light,brighten]=useState<boolean|null>(null);
  const [follow,enable]=useState(path.length>0);
  const [muted,mute]=useState(true);
  const [slow,slowDown]=useState(false);
  const [playing,setPlaying]=useState(false);
  const [duration,length]=useState(0);
  const [time,update]=useState(0);
  const [failed,fail]=useState(false);
  const [expanded,expand]=useState(false);
  const bright=light??dark;

  useEffect(()=>{
    const el=video.current;
    if(!el) return;
    let frame=0;
    function draw(){
      if(!el) return;
      const {scale,x,y}=followAt(path,el.currentTime);
      el.style.transform=follow ? `translate(${100*x}%,${100*y}%) scale(${scale})` : "none";
      if(!el.paused && follow) frame=requestAnimationFrame(draw);
    }
    function refresh(){ cancelAnimationFrame(frame); draw(); }
    refresh();
    el.addEventListener("play",refresh);
    el.addEventListener("seeked",refresh);
    return ()=>{
      cancelAnimationFrame(frame);
      el.removeEventListener("play",refresh);
      el.removeEventListener("seeked",refresh);
    };
  },[video,path,follow]);

  useEffect(()=>{
    if(!expanded) return;
    function escape(e:KeyboardEvent){if(e.key==="Escape") expand(false);}
    window.addEventListener("keydown",escape);
    return ()=>window.removeEventListener("keydown",escape);
  },[expanded]);

  function toggle(){
    const el=video.current;
    if(!el) return;
    if(el.paused) void el.play().catch(()=>setPlaying(false));
    else el.pause();
  }
  function seek(seconds:number) {
    if(!video.current || !duration) return;
    video.current.currentTime=Math.min(duration,Math.max(0,seconds));
    update(video.current.currentTime);
  }
  return <div className={expanded?"cinema expanded":"cinema"}>
    <div className="screen" onClick={toggle}>
      <video ref={video} muted={muted} autoPlay playsInline src={"/media/"+clip+"/original"}
        aria-label="Camera video" className={bright?"bright":""}
        onLoadedMetadata={e=>{
          const el=e.currentTarget;
          if(Number.isFinite(el.duration)){
            length(el.duration);
            if(chosen && chosen.seconds<el.duration) el.currentTime=Math.max(0,chosen.seconds-.5);
          }
        }}
        onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
        onTimeUpdate={e=>update(e.currentTarget.currentTime)} onError={()=>fail(true)}/>
      {failed && <div className="cannot">Can’t play this video here. Try the photos or download the original.</div>}
    </div>
    {!failed && <>
      <div className="transport">
        <button aria-label={playing?"Pause":"Play"} onClick={toggle}><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d={playing?"M5 4h5v16H5zM14 4h5v16h-5z":"M6 3v18l15-9Z"}/></svg></button>
        <input type="range" min={0} max={duration||1} step=".05" value={Math.min(time,duration)}
          aria-label="Video position" disabled={!duration} onChange={e=>seek(Number(e.target.value))}/>
        <span>{clock(time)} / {clock(duration)}</span>
        <button aria-label={muted?"Unmute":"Mute"} onClick={()=>mute(!muted)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 9h4l5-4v14l-5-4H3Z"/><path d={muted?"M16 9l6 6m0-6-6 6":"M16 8q4 4 0 8M19 5q7 7 0 14"}/>
          </svg>
        </button>
        <button aria-label={expanded?"Exit large view":"Large view"} onClick={()=>expand(!expanded)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d={expanded?"M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6":"M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6"}/>
          </svg>
        </button>
      </div>
      <div className="tools">
        {path.length>0 && <button aria-pressed={follow} onClick={()=>enable(!follow)}>{follow?"Full view":"Follow animal"}</button>}
        <button aria-pressed={bright} onClick={()=>brighten(!bright)}>Brighten</button>
        <button aria-pressed={slow} onClick={()=>{
          if(video.current) video.current.playbackRate=slow?1:.5;
          slowDown(!slow);
        }}>½ speed</button>
      </div>
      {best && <div className="moments">
        <button onClick={()=>{seek(best.seconds);enable(true)}}>Best view · {best.seconds.toFixed(1)}s</button>
        {path.filter(s=>s.seconds!==best.seconds).map(s=><button key={s.seconds} onClick={()=>{seek(s.seconds);enable(true)}}>{s.seconds.toFixed(1)}s</button>)}
      </div>}
    </>}
    <div className="clipbar">
      <button className="secondary" onClick={back}>← Photos</button>
      {next && <button onClick={next}>Next clip</button>}
      <a download href={"/media/"+clip+"/original"}>Download</a>
    </div>
  </div>;
}
