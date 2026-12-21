type Box = [number,number,number,number];
type Moment = {seconds:number;box:Box};
type Shot = {media:number;seconds:number;box?:Box;boxes?:Box[]};

export function groupBox(boxes:Box[]):Box|undefined {
  const valid=boxes.filter(([x,y,w,h])=>[x,y,w,h].every(Number.isFinite) &&
    w>0 && h>0 && x>=0 && y>=0 && x<1 && y<1);
  if(!valid.length) return;
  const x=Math.min(...valid.map(b=>b[0])), y=Math.min(...valid.map(b=>b[1]));
  return [x,y,Math.min(1,Math.max(...valid.map(b=>b[0]+b[2])))-x,
    Math.min(1,Math.max(...valid.map(b=>b[1]+b[3])))-y];
}

export function moments(shots:Shot[],clip:number):Moment[] {
  return shots.flatMap(s=>{
    if(s.media!==clip || !Number.isFinite(s.seconds) || s.seconds<0) return [];
    const box=groupBox(s.boxes ?? (s.box?[s.box]:[]));
    return box ? [{seconds:s.seconds,box}] : [];
  }).sort((a,b)=>a.seconds-b.seconds);
}

const full={scale:1,x:0,y:0};
function crop([x,y,w,h]:Box) {
  const scale=Math.min(5,Math.max(1,.64/Math.max(w,h)));
  const offset=(center:number)=>Math.min(0,Math.max(1-scale,.5-center*scale));
  return {scale,x:offset(x+w/2),y:offset(y+h/2)};
}
function blend(a:typeof full,b:typeof full,t:number) {
  const k=t*t*(3-2*t);
  return {scale:a.scale+(b.scale-a.scale)*k,x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k};
}

// Ease between nearby samples only. Never pan across an unsampled gap.
export function followAt(path:Moment[],time:number) {
  const i=path.findIndex(s=>s.seconds>=time);
  const before=path[i<0 ? path.length-1 : i-1], after=path[i];
  if(before && after && after.seconds-before.seconds<=2.5) {
    return blend(crop(before.box),crop(after.box),(time-before.seconds)/(after.seconds-before.seconds));
  }
  const nearest=before && (!after || time-before.seconds<after.seconds-time) ? before : after;
  if(!nearest) return full;
  const distance=Math.abs(time-nearest.seconds);
  return blend(crop(nearest.box),full,Math.min(1,Math.max(0,(distance-.55)/.7)));
}

// Context for the cover comes only from supported detections.
export function coverBox(shot?: Pick<Shot,"boxes"|"box">) {
  return groupBox(shot?.boxes ?? []);
}
