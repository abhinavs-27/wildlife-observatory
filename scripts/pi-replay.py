"""Blind video replay. Run on the Pi with python3 pi-replay.py MEDIA_ID."""
import hashlib
import inspect
import json
import os
from pathlib import Path
import shutil
import subprocess as sp
import sys
import tempfile
import time

EDGE = "wildlife-observatory-edge-1"
WORKER = "wildlife-observatory-worker-1"


def export(mid):
    import sqlite3
    from observatory_edge.config import get_settings
    s = get_settings()
    c = sqlite3.connect(s.db_path.resolve().as_uri()+"?mode=ro", uri=True)
    row = c.execute("SELECT original_path,sha256,captured_at FROM media "
                    "WHERE id=? AND kind='video' AND has_person=0", (mid,)).fetchone()
    if not row:
        sys.exit("No eligible video.")
    path = (s.data_dir/row[0]).resolve()
    if not path.is_relative_to(s.originals_dir.resolve()) or path.stat().st_size > 128*1024**2:
        sys.exit("Unexpected path or size.")
    print(json.dumps(dict(at=row[2], digest=row[1])), flush=True)
    with path.open('rb') as f:
        shutil.copyfileobj(f, sys.stdout.buffer)


def score(case):
    """Run only the production reducer functions on a new, empty scratch DB."""
    from observatory_edge.config import get_settings
    from observatory_edge.db import connect, init_db
    from observatory_edge.jobs import claim_job, enqueue
    from observatory_edge.results import apply_detect_result, apply_classify_result, classify_inputs
    c = connect(":memory:")
    init_db(c)
    s = get_settings()
    at = case["at"]
    c.execute("INSERT INTO device(name,created_at) VALUES ('replay',?)", (at,))
    c.execute("INSERT INTO event(device_id,kind,occurred_at,occurred_at_source,created_at) "
              "VALUES(1,'capture',?,'container',?)", (at,at))
    c.execute("INSERT INTO media(event_id,device_id,sha256,kind,source_adapter,original_path,"
              "original_name,captured_at,captured_at_source,suppress_alerts,created_at) "
              "VALUES(1,1,'scratch','video','folder','clip.mp4','clip.mp4',?,'container',1,?)",(at,at))
    for fid, offset in case["times"].items():
        c.execute("INSERT INTO frame(id,media_id,idx,path,time_offset_s) VALUES(?,1,?,'scratch',?)",
                  (int(fid),int(fid)-1,offset))
    enqueue(c,"detect",1)
    job = claim_job(c,["detect"],"replay",600)
    result = apply_detect_result(c,s,job,dict(case["detection"],claim_token=job["claim_token"]))
    if not result["animals"]:
        return {"summary": [], "tracks": []}
    if "classification" not in case:
        return {"geofence":{"country":s.country,"admin1_region":s.admin1_region},
                "classify_inputs":classify_inputs(c,s,1)}
    job = claim_job(c,["classify"],"replay",600)
    apply_classify_result(c,s,job,dict(case["classification"],claim_token=job["claim_token"]))
    summary = [json.loads(row[0]) for row in c.execute("SELECT species_json FROM encounter")]
    tracks = [dict(r) for r in c.execute("""
        SELECT t.id, t.species, t.is_uncertain, count(*) samples,
               round(min(f.time_offset_s),2) first_s, round(max(f.time_offset_s),2) last_s,
               round(t.confidence,3) score
        FROM track t JOIN track_detection td ON td.track_id=t.id
        JOIN detection d ON d.id=td.detection_id JOIN frame f ON f.id=d.frame_id
        GROUP BY t.id ORDER BY first_s""")]
    return dict(summary=summary,tracks=tracks)


def infer(kind):
    import torch
    from observatory_worker.models import SpeciesNetModels
    from observatory_worker.runner import Runner
    from observatory_worker.motion import regions  # require upgraded worker
    torch.set_num_threads(2 if kind=="detect" else 1)
    torch.set_num_interop_threads(1)
    model = SpeciesNetModels(os.getenv("SPECIESNET_MODEL"),load_detector=kind=="detect",
                             load_classifier=kind=="classify",device="cpu")
    run_local(model,kind,Path("/scratch"))


def run_local(model,kind,root):
    from observatory_worker.runner import Runner
    times = {}

    class Local:
        def download_to(self,url,target):
            with (root/"clip.mp4").open("rb") as f:
                shutil.copyfileobj(f,target)

        def upload_frames(self,job_id,token,frames):
            for idx,off,jpeg in frames:
                times[str(idx+1)] = off
                (root/f"{idx+1}.jpg").write_bytes(jpeg)
            return {i:i+1 for i,_,_ in frames}

        def download(self,url):
            return (root/f"{int(url.split('/')[2])}.jpg").read_bytes()

    runner = Runner(Local(),model,[kind],"replay",float(os.getenv("VIDEO_FPS","1")),
                    int(os.getenv("VIDEO_MAX_FRAMES","30")))
    if kind=="detect":
        res = runner.process_detect(dict(job_id=1,claim_token="offline",
                                   media=dict(kind="video",url="local",original_name="clip.mp4")))
        out = dict(times=times,detection=res)
    else:
        out = dict(classification=runner.process_classify(json.loads((root/"inputs.json").read_text())))
    print(kind, out.get("detection",out.get("classification"))["timings"],flush=True)
    (root/f"{kind}.json").write_text(json.dumps(out))


def edge_code(func):
    return "import json,sys,shutil\nfrom pathlib import Path\n"+inspect.getsource(func)


def reduce_scratch(case):
    code = edge_code(score)+"\nprint(json.dumps(score(json.load(sys.stdin))))"
    return json.loads(sp.check_output(["docker","exec","-i",EDGE,"python","-c",code],
                                      input=json.dumps(case).encode()))


def replay(mid,root):
    code = edge_code(export)+"\nexport(int(sys.argv[1]))"
    with sp.Popen(["docker","exec",EDGE,"python","-c",code,str(mid)],stdout=sp.PIPE) as p:
        header=p.stdout.readline()
        if not header:
            sys.exit("Video unavailable. Replay stopped.")
        case=json.loads(header)
        with (root/"clip.mp4").open("wb") as f:
            shutil.copyfileobj(p.stdout,f)
        if p.wait():
            sys.exit("Export failed")
    with (root/"clip.mp4").open("rb") as f:
        digest=hashlib.sha256()
        for chunk in iter(lambda:f.read(1024*1024),b""):
            digest.update(chunk)
        if digest.hexdigest()!=case.pop("digest"):
            sys.exit("Clip checksum mismatch")
    print("Verified media",mid,case["at"],flush=True)
    image=sp.check_output(["docker","inspect","-f","{{.Image}}",WORKER],text=True).strip()
    mounts=json.loads(sp.check_output(["docker","inspect","-f","{{json .Mounts}}",WORKER]))
    bind=[]
    for m in mounts:
        dest=m["Destination"]
        if dest=="/models" or (dest.endswith(".py") and "/observatory_worker/" in dest):
            source=m["Name"] if m["Type"]=="volume" else m["Source"]
            bind.extend(["-v",f"{source}:{dest}:ro"])
    if not any("motion.py:ro" in v for v in bind) or not any(":/models:ro" in v for v in bind):
        sys.exit("Motion update or model cache missing. Replay cancelled.")
    opts=sp.check_output(["docker","exec",WORKER,"python","-c",
         "import os,json;print(json.dumps({k:os.environ[k] for k in "
         "['VIDEO_FPS','VIDEO_MAX_FRAMES','SPECIESNET_MODEL'] if k in os.environ}))"])
    env=[arg for k,v in json.loads(opts).items() for arg in ("-e",f"{k}={v}")]
    shutil.copyfile(__file__,root/"replay.py")
    for kind in ("detect","classify"):
        print("Running",kind,flush=True)
        name="wildwood-blind-"+root.name
        args=["docker","run","--rm","--network","none","--name",name,
              *bind,"-v",str(root)+":/scratch",
              "--user",f"{os.getuid()}:{os.getgid()}","--memory=1550m","--memory-swap=1550m",
              "--cpus=2","--cpu-shares=128","--cap-drop=ALL","--security-opt=no-new-privileges",
              "-e","HF_HUB_OFFLINE=1",*env,image,"python","-u","/scratch/replay.py",kind]
        p=sp.Popen(args)
        start=time.monotonic()
        try:
            while p.poll() is None:
                ram=int(Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0])//1024
                temp=int(Path("/sys/class/thermal/thermal_zone0/temp").read_text())/1000
                elapsed=int(time.monotonic()-start)
                if ram<420 or temp>=78 or elapsed>5400:
                    sys.exit(f"Replay stopped for safety: {ram} MiB free, {temp} C, {elapsed}s")
                if elapsed%60<5:
                    print(kind,elapsed,"s,",ram,"MiB available,",temp,"C",flush=True)
                time.sleep(5)
        finally:
            if p.poll() is None:
                sp.run(["docker","rm","-f",name],check=False)
        if p.returncode:
            sys.exit(f"Replay {kind} exited {p.returncode}")
        case.update(json.loads((root/f"{kind}.json").read_text()))
        result=reduce_scratch(case)
        if "summary" in result:
            print("BLIND RESULT",json.dumps(result,indent=2))
            return
        (root/"inputs.json").write_text(json.dumps(result))


if __name__=="__main__":
    if sys.argv[1] in ("detect","classify"):
        infer(sys.argv[1])
    else:
        import fcntl
        with (Path.home()/".wildwood-check.lock").open("a") as lock:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            with tempfile.TemporaryDirectory(prefix="replay-",dir=Path.home()) as tmp:
                replay(int(sys.argv[1]),Path(tmp))
