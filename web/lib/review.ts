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
