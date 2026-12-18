import numpy as np
from PIL import Image
from observatory_worker.motion import regions, inspect_crop

def test_static_brightness_and_persistent_motion():
    frames = [np.full((200,400), 40+i*3, np.uint8) for i in range(12)]
    assert not regions(frames)
    frames[1][130:140,150:164] += 60
    assert not regions(frames)
    for i in range(4,10):
        frames[i][110:120,20*i:20*i+18] += 70
    assert 1 <= len(regions(frames)) <= 6

def test_crop_remap_no_duplicates_or_motion_only_sighting():
    im = Image.new('RGB',(400,200))
    dets = []
    box = (.25,.25,.5,.5)
    inspect_crop(im,box,dets,lambda _: [])
    assert not dets
    predict = lambda _: [dict(category=k,conf=.91,bbox=[.25,.25,.5,.5]) for k in ['person','animal']]
    for _ in range(2):
        inspect_crop(im,box,dets,predict)
    assert len(dets)==2 and dets[0]['bbox']==[.375,.375,.25,.25]
