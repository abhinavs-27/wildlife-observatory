"""Exercise the scratch edge pipeline with fixtures, never live inference."""
import importlib.util
from pathlib import Path
import sys
import pytest

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "edge/src"))
spec = importlib.util.spec_from_file_location("replay",root/"scripts/pi-replay.py")
replay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(replay)

def test_blind_run(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR",str(tmp_path))
    case = dict(at="2026-01-01T01:00:00.000000Z", times={"1":1.1,"2":2.2},
                detection=dict(frames=[dict(frame_id=i,detections=[
                    dict(category="animal",conf=.95,bbox=[.1,.1,.15,.1])]) for i in [1,2]]))
    job = replay.score(case)
    assert len(job["classify_inputs"])==2
    case["classification"]=dict(classifications=[dict(detection_id=i,
        label="id;mammalia;order;family;genus;species;fixture",score=.8) for i in [1,2]])
    result = replay.score(case)
    assert result["summary"][0][0]["species"]=="fixture"
    assert result["summary"][0][0]["count"]==1
    assert not list(tmp_path.iterdir())

def test_no_animals():
    assert replay.score(dict(at="2026-01-01T01:00:00.000000Z",times={"1":0},
        detection=dict(frames=[dict(frame_id=1,detections=[])])))["summary"]==[]
