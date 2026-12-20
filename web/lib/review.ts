// Use only classified animal boxes from non-private media. A track can fragment.
export function reviewSummary(
  boxes: { frame_id: number; id: number }[],
  tracks: { is_uncertain: number }[],
) {
  const counts = new Map<number, Set<number>>();
  let peak = 0;
  let frame: number | null = null;
  for (const box of boxes) {
    const seen = counts.get(box.frame_id) ?? new Set<number>();
    seen.add(box.id);
    counts.set(box.frame_id, seen);
    if (seen.size > peak) {
      peak = seen.size;
      frame = box.frame_id;
    }
  }
  return { peak, frame, needsReview: tracks.some(t => Boolean(t.is_uncertain)) };
}

export function visitCount(n: number) {
  return n === 1 ? "1 visit" : `${n} visits`;
}

export function animalCount(n: number, estimated: boolean) {
  return `${n} animal${n === 1 ? "" : "s"}${estimated ? " (estimate)" : ""}`;
}

type Label = { species: string; count: number; uncertain: boolean; corrected?: boolean };
export function visitName(labels: Label[]) {
  return labels.map(s => {
    const name = s.species === "pending" ? "Identifying…" :
      s.species === "unknown" ? "Unidentified animal" :
      s.uncertain && !s.corrected ? "Possible " + s.species :
      s.species.charAt(0).toUpperCase() + s.species.slice(1);
    return (s.count > 1 ? s.count + " × " : "") + name +
      (s.uncertain && s.corrected ? " (estimate)" : "");
  }).join(" · ") || "Animal";
}

// Transform the original image around the detection, clamping to the sensor edges.
export function focusStyle([x,y,w,h]: [number,number,number,number]) {
  const zoom = Math.max(1, Math.min(5, .6 / Math.max(w,h,.01)));
  const anchor = (c: number) => zoom === 1 ? 50 :
    Math.round(100 * Math.max(0, Math.min(1, (zoom*c-.5)/(zoom-1))));
  return { transform: "scale(" + zoom + ")", transformOrigin: anchor(x+w/2)+"% "+anchor(y+h/2)+"%" };
}

export function displayName(labels: Label[]) {
  return labels.map(({species, count}) => {
    if (species === "pending") return "Identifying…";
    const name = species === "unknown" ? "unidentified animal" : species;
    if (count === 1) return name.charAt(0).toUpperCase()+name.slice(1);
    if (/fox$/i.test(name)) return count+" "+name+"es";
    if (/deer$|moose$/i.test(name)) return count+" "+name;
    if (name === "unidentified animal") return count+" unidentified animals";
    return count+" × "+name;
  }).join(" · ") || "Animal";
}

type Source = Pick<import("./api").MediaDetail, "kind"|"has_person"|"id"|"detections"> &
  {frames:{id:number;time_offset_s:number}[]};
export function visitMedia(media: Source[], best: number|null) {
  const visible = media.filter(m => !m.has_person);
  const clips = visible.filter(m=>m.kind==="video").sort((a,b)=>
    Number(b.frames.some(f=>f.id===best))-Number(a.frames.some(f=>f.id===best))).map(m=>m.id);
  const shots = visible.flatMap(m=>m.frames.map(f=>{
    const animals=m.detections.filter(d=>d.category==="animal" && d.frame_id===f.id && d.correction?.action!=="reject")
      .sort((a,b)=>b.confidence-a.confidence);
    const box=animals[0]?.bbox;
    const boxes=animals.filter(d=>d.classification || d.confidence>=.5).map(d=>d.bbox);
    return {id:f.id,media:m.id,seconds:f.time_offset_s,box,boxes:boxes.length ? boxes : undefined};
  })).sort((a,b)=>Number(b.id===best)-Number(a.id===best));
  return {shots,clips};
}
