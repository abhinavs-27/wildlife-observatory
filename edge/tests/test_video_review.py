from datetime import datetime, timedelta
import pytest
from observatory_edge.tracking import (Det, Track, link_tracks, vote_species, _species_counts,
                                      _apply_encounter_corrections)
from observatory_edge.db import connect, init_db
from observatory_edge.corrections import add_correction, CorrectionError

def d(i,x,label="coyote",score=.92):
    return Det(i,i,1,datetime(2026,1,1)+timedelta(seconds=i),
               (x,.2,.1,.1),.8,False,True,label,score,video=True)

def test_vote():
    t=Track([d(1,.2),d(2,.25,"red fox",.9)])
    vote_species(t)
    assert t.uncertain and t.confidence < .6
    t=Track([d(1,.2)])
    vote_species(t)
    assert t.uncertain
    t.dets.append(d(2,.25))
    vote_species(t)
    assert not t.uncertain

def test_direction_and_uncertainty():
    tracks=link_tracks([d(1,.1),d(2,.2),d(3,.38),d(12,.4)],30)
    assert [len(t.dets) for t in tracks]==[3,1]
    for t in tracks: vote_species(t)
    tracks.reverse()
    s=_species_counts(tracks)[0]
    assert s['uncertain'] and s['count']==1

def test_estimate_and_legacy():
    c=connect(':memory:')
    init_db(c)
    init_db(c)
    c.execute("INSERT INTO correction(target_type,target_id,action,label,created_at,animal_count,estimated) VALUES ('encounter',1,'relabel','fox','now',3,1)")
    s=_apply_encounter_corrections(c,1,[])[0][0]
    assert s['count']==3 and s['uncertain'] and s['corrected']
    for invalid in [0,-1,True,1.5,1000]:
        with pytest.raises(CorrectionError, match="count"):
            add_correction(c,None,"encounter",1,"relabel","fox",animal_count=invalid)

def test_real_schema_review_survives_regroup_and_preserves_prediction():
    import json
    from observatory_edge.config import Settings
    from observatory_edge.results import apply_classify_result, apply_detect_result
    from observatory_edge.tracking import rebuild_window
    c=connect(':memory:')
    init_db(c)
    settings=Settings()
    ts='2026-12-17T00:41:22.000000Z'
    c.execute("INSERT INTO device(name,created_at) VALUES ('camera',?)",(ts,))
    c.execute("INSERT INTO event(device_id,kind,occurred_at,occurred_at_source,created_at) VALUES (1,'capture',?,'container',?)",(ts,ts))
    c.execute("INSERT INTO media(event_id,device_id,sha256,kind,source_adapter,original_path,original_name,captured_at,captured_at_source,suppress_alerts,created_at) VALUES(1,1,'test','video','folder','test','test',?,'container',1,?)",(ts,ts))
    c.execute("INSERT INTO frame(media_id,idx,path) VALUES(1,0,'test')")
    c.execute("INSERT INTO job(kind,media_id,status,claim_token,created_at,updated_at) VALUES('detect',1,'running','a',?,?)",(ts,ts))
    apply_detect_result(c,settings,dict(id=1,media_id=1),dict(claim_token='a',frames=[
        dict(frame_id=1,detections=[dict(category=k,conf=.85,bbox=[.2,.2,.3,.3])
                                    for k in ('animal','person')])]))
    c.execute("UPDATE job SET status='running',claim_token='b' WHERE id=2")
    apply_classify_result(c,settings,dict(id=2,media_id=1),dict(claim_token='b',classifications=[
        dict(detection_id=1,label='u;mammalia;carnivora;canidae;canis;latrans;coyote',score=.92)]))
    add_correction(c,settings,'encounter',1,'relabel','Fox',animal_count=3,estimated=True)
    rebuild_window(c,settings,1,ts)
    enc=c.execute('SELECT * FROM encounter').fetchone()
    s=json.loads(enc['species_json'])[0]
    assert (s['species'],s['count'],s['uncertain'])==('fox',3,True)
    assert enc['best_frame_id'] is None
    assert c.execute('SELECT common_name FROM classification').fetchone()[0]=='coyote'
    assert not c.execute('SELECT * FROM alert').fetchall()

def test_rival_raw_label_needs_review():
    from observatory_edge.tracking import close_alternative
    assert close_alternative('[{"label":"a","score":0.47},{"label":"b","score":0.45}]')
    assert not close_alternative('[{"label":"a","score":0.92},{"label":"b","score":0.02}]')
    assert not close_alternative('[]')


def test_confident_neighbor_cannot_steal_exact_match():
    a, b = d(1, .1), d(1, .22)
    b.id = 3
    moving, still = d(2, .15), d(2, .1)
    moving.conf, still.conf, still.id = .99, .6, 4
    tracks = link_tracks([a, b, moving, still], 3)
    assert [t.dets for t in tracks] == [[a, still], [b, moving]]


def test_generic_predictions_are_not_species():
    tracks = [Track([d(i, .2)], name, .9, True)
              for i, name in enumerate(["blank", "animal", "white-tailed deer"])]
    assert [s["species"] for s in _species_counts(tracks)] == ["white-tailed deer"]
    assert _species_counts(tracks[:2]) == [
        dict(species="unknown", count=1, uncertain=True, confidence=0.0)]
    tracks[1].dets[0].frame_id = tracks[2].dets[0].frame_id
    assert {s["species"] for s in _species_counts(tracks)} == {"white-tailed deer", "unknown"}
    assert tracks[0].species == "blank"
