"""Budgeted second looks for a fixed camera. Only model detections are returned."""
from __future__ import annotations

import math

def regions(frames, limit=8):
    """Return at most one normalized xywh crop per sampled frame."""
    if len(frames) < 4:
        return {}
    import cv2 as cv
    import numpy as np

    h, w = frames[0].shape
    bg = np.median(frames[::max(1, math.ceil(len(frames)/15))], axis=0).astype(np.int16)
    # Ignore pixels that fluctuate throughout the clip (foliage, timestamps).
    hits = np.zeros((h,w), np.uint16)
    for frame in frames:
        delta = frame.astype(np.int16) - bg
        hits += np.abs(delta - int(np.median(delta[::4, ::4]))) >= 10
    noisy = cv.dilate((hits > max(3,len(frames)*.23)).astype(np.uint8), np.ones((5,5),np.uint8))
    points = []
    for i, frame in enumerate(frames):
        delta = frame.astype(np.int16) - bg
        diff = np.abs(delta - int(np.median(delta[::4, ::4]))).astype(np.uint8)
        # Reject fixed branches and infrared glare even when exposure drifts.
        for j in (i-1,i+1):
            if 0 <= j < len(frames):
                adjacent = frame.astype(np.int16) - frames[j]
                residual = np.abs(adjacent - int(np.median(adjacent[::4, ::4])))
                diff = np.minimum(diff, residual)
        diff[noisy>0]=0
        heat = cv.blur(diff.astype(np.float32), (3,3))
        mask = (heat >= 7).astype(np.uint8)
        mask[:h//10] = mask[-h//10:] = 0
        if mask.mean() > .07:  # whole-scene exposure change or camera movement
            continue
        blobs = cv.dilate(mask, np.ones((5,5),np.uint8))
        for x,y,bw,bh,area in cv.connectedComponentsWithStats(blobs)[2][1:]:
            if area < 32 or bw > w*.28 or bh > h*.32:
                continue
            strength = float(heat[y:y+bh,x:x+bw].max())
            points.append((i,(x+bw/2)/w,(y+bh/2)/h,strength * math.sqrt(area)))
    # Require displacement in an adjacent sample. Spread the budget across paths.
    by_time = {}
    for p in points:
        by_time.setdefault(p[0],[]).append(p)
    selected = {}
    for i,x,y,_ in sorted(points,key=lambda p:-p[3]):
        if i in selected or not any(.013 < math.hypot(x-u,y-v) < .20
                                    for j in (i-1,i+1) for _,u,v,_ in by_time.get(j,())):
            continue
        if any(abs(i-j)<4 and math.hypot(x-left-.18,y-top-.20)<.20
               for j,(left,top,_,_) in selected.items()):
            continue
        selected[i]=(min(.64,max(0.,x-.18)),min(.60,max(0.,y-.20)),.36,.40)
        if len(selected)>=limit:
            break
    return selected


def plan(path, fps, maximum):
    from .frames import iter_video
    thumbs=[]
    for _,_,image in iter_video(path, fps, maximum):
        if image.width < 384 or image.height < 192:
            return {}
        import numpy as np
        if len(thumbs)>=120:
            return {}
        thumbs.append(np.asarray(image.resize((448,256)).convert("L")))
    return regions(thumbs)


def inspect_crop(image, box, detections, detect):
    x,y,w,h=box
    W,H=image.size
    l,t,r,b=round(x*W),round(y*H),round((x+w)*W),round((y+h)*H)
    for d in detect(image.crop((l,t,r,b))):
        a,c,width,height=d['bbox']
        mapped=[(l+a*(r-l))/W,(t+c*(b-t))/H,width*(r-l)/W,height*(b-t)/H]
        if d['category']=='animal' and (min(a,c)<.01 or max(a+width,c+height)>.99):
            continue  # clipped subjects can duplicate a full-frame animal
        for old in detections:
            if old['category']!=d['category']:
                continue
            ox,oy,ow,oh=old['bbox']
            nx,ny,nw,nh=mapped
            overlap=max(0,min(nx+nw,ox+ow)-max(nx,ox))*max(0,min(ny+nh,oy+oh)-max(ny,oy))
            if overlap >= .5*min(nw*nh,ow*oh):
                if d['conf']>old['conf']:
                    old.update(d,bbox=mapped)
                break
        else:
            detections.append(dict(d,bbox=mapped))
