"use client";
import { useState } from "react";
import { focusStyle } from "@/lib/review";
import LitImage from "./LitImage";

type Target = { id:number; frame:number; box:[number,number,number,number]; time:string };

export default function CloseUp({ targets }: { targets:Target[] }) {
  const [index,setIndex] = useState(0);
  const [zoom,setZoom] = useState(true);
  const target = targets[index] ?? targets[0];
  if (!target) return null;
  return <figure className="closeup">
    <div className="lens">
      <div style={zoom ? focusStyle(target.box) : undefined}>
        <LitImage key={target.frame} src={`/frames/${target.frame}/file`} alt="Animal detection" loading="eager" />
      </div>
    </div>
    <figcaption>
      <button type="button" className="secondary" onClick={()=>setZoom(!zoom)}>{zoom ? "Full frame" : "Close-up"}</button>
      <a href={`#frame-${target.frame}`}>{target.time}</a>
      {targets.length>1 && <button type="button" onClick={()=>setIndex((index+1)%targets.length)}>Next · {index+1}/{targets.length}</button>}
    </figcaption>
  </figure>;
}
