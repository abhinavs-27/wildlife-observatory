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
