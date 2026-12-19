import io
import json

import httpx
import numpy as np
import pytest
from PIL import Image

from observatory_worker.client import EdgeClient
from observatory_worker.frames import sample_video
from observatory_worker.runner import Runner


def jpeg():
    buf = io.BytesIO()
    Image.new("RGB", (64, 48), (100, 120, 80)).save(buf, "JPEG")
    return buf.getvalue()


class FakeModels:
    detector_info = {"name": "FakeMD", "version": "0"}
    classifier_info = {"name": "FakeSN", "version": "0"}

    def __init__(self, dets=None, fail=False):
        self.dets = dets if dets is not None else [{"category": "animal", "conf": 0.9,
                                                    "bbox": [0.1, 0.1, 0.2, 0.2]}]
        self.fail = fail

    def detect(self, img):
        if self.fail:
            raise RuntimeError("model exploded")
        return self.dets

    def classify(self, img, dets, country, admin1):
        return [{"detection_id": d["detection_id"], "label": "x;;;;;;red fox", "score": 0.9,
                 "source": "classifier", "raw": []} for d in dets]


class FakeEdge:
    def __init__(self, job):
        self.job = job
        self.calls = []

    def handler(self, request: httpx.Request):
        path = request.url.path
        body = request.content
        self.calls.append((request.method, path, body))
        if path == "/jobs/claim":
            if self.job is None:
                return httpx.Response(204)
            j, self.job = self.job, None
            return httpx.Response(200, json=j)
        if path.startswith("/media/") or path.startswith("/frames/"):
            return httpx.Response(200, content=jpeg())
        if path.endswith("/frames"):
            return httpx.Response(200, json={"frames": [{"idx": 0, "frame_id": 77}]})
        return httpx.Response(200, json={"ok": True})


def make(job, models):
    edge = FakeEdge(job)
    client = EdgeClient("http://edge", "t", transport=httpx.MockTransport(edge.handler))
    return edge, Runner(client, models, ["detect", "classify"], "w")


DETECT_JOB = {"job_id": 1, "kind": "detect", "claim_token": "tok", "lease_s": 600,
              "media": {"id": 5, "kind": "image", "url": "/media/5/original"},
              "frames": [{"frame_id": 11, "idx": 0, "url": "/frames/11/file"}],
              "geofence": {"country": "USA", "admin1_region": "NJ"}}


def test_detect_posts_frames_with_detections():
    edge, runner = make(dict(DETECT_JOB), FakeModels())
    assert runner.run_once() is True
    method, path, body = edge.calls[-1]
    assert path == "/jobs/1/result"
    payload = json.loads(body)
    assert payload["claim_token"] == "tok"
    assert payload["model"]["name"] == "FakeMD"
    assert payload["frames"] == [{"frame_id": 11, "detections": FakeModels().dets}]


def test_empty_queue_returns_false():
    edge, runner = make(None, FakeModels())
    assert runner.run_once() is False


def test_model_failure_reports_non_retryable():
    edge, runner = make(dict(DETECT_JOB), FakeModels(fail=True))
    runner.run_once()
    method, path, body = edge.calls[-1]
    assert path == "/jobs/1/fail"
    p = json.loads(body)
    assert p["retryable"] is False and "model exploded" in p["error"]


def test_classify_returns_per_detection_labels():
    job = {"job_id": 2, "kind": "classify", "claim_token": "c", "lease_s": 600,
           "media": {"id": 5, "kind": "image", "url": "/media/5/original"}, "frames": [],
           "geofence": {"country": "USA", "admin1_region": "NJ"},
           "classify_inputs": [{"frame_id": 11, "url": "/frames/11/file",
                                "detections": [{"detection_id": 3, "conf": 0.9,
                                                "bbox": [0.1, 0.1, 0.2, 0.2]},
                                               {"detection_id": 4, "conf": 0.8,
                                                "bbox": [0.5, 0.1, 0.2, 0.2]}]}]}
    edge, runner = make(job, FakeModels())
    runner.run_once()
    payload = json.loads(edge.calls[-1][2])
    assert [c["detection_id"] for c in payload["classifications"]] == [3, 4]
    assert payload["geofence"]["admin1_region"] == "NJ"


def test_sample_video(tmp_path):
    cv2 = pytest.importorskip("cv2")
    p = tmp_path / "clip.mp4"
    w = cv2.VideoWriter(str(p), cv2.VideoWriter_fourcc(*"mp4v"), 10, (64, 48))
    for i in range(30):
        w.write(np.full((48, 64, 3), i * 8, dtype=np.uint8))
    w.release()
    frames = sample_video(p, fps=1.0, max_frames=10)
    assert len(frames) == 3
    assert [round(o, 1) for _, o, _ in frames] == [0.0, 1.0, 2.0]


def test_classifier_reconnects_after_edge_restart(monkeypatch):
    calls = []

    def handle(request):
        assert request.headers["authorization"] == "Bearer test"
        calls.append(request.url.path)
        if len(calls) == 1:
            return httpx.Response(503)
        if len(calls) == 2:
            assert json.loads(request.content)["kinds"] == ["classify"]
            return httpx.Response(204)
        raise StopIteration

    client = EdgeClient("http://edge", "test", transport=httpx.MockTransport(handle))
    monkeypatch.setattr("observatory_worker.runner.time.sleep", lambda seconds: None)
    with pytest.raises(StopIteration):
        Runner(client, FakeModels(), ["classify"], "mac").run_forever()
    assert calls == ["/jobs/claim", "/jobs/claim", "/workers/heartbeat"]


def test_video_late_group_and_empty_poster(tmp_path):
    cv2 = pytest.importorskip("cv2")
    path = tmp_path / "late.mp4"
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), 10, (64, 48))
    for i in range(400):
        writer.write(np.full((48, 64, 3), 240 if i >= 380 else 0, dtype=np.uint8))
    writer.release()
    offsets = [sec for _, sec, _ in sample_video(path, fps=1, max_frames=8)]
    assert len(offsets) == 8 and offsets[0] == 0 and offsets[-1] == 39.9

    class FixtureDetector(FakeModels):
        def detect(self, img):
            return [dict(self.dets[0], bbox=[x, .1, .2, .2]) for x in (.1, .4, .7)] \
                if img.getpixel((0, 0))[0] > 200 else []

    class LocalClient:
        def download_to(self, url, target):
            target.write(path.read_bytes())

        def upload_frames(self, job_id, token, frames):
            self.offsets = [off for _, off, _ in frames]
            return {i: 10 + i for i, _, _ in frames}

    job = dict(DETECT_JOB, media={"kind": "video", "url": "/clip"})
    client = LocalClient()
    runner = Runner(client, FixtureDetector(), ["detect"], "test", video_max_frames=8)
    result = runner.process_detect(job)
    assert client.offsets == [39.9]
    assert len(result["frames"][0]["detections"]) == 3
    runner.models = FakeModels(dets=[])
    assert runner.process_detect(job)["frames"][0]["detections"] == []
    assert 15 <= client.offsets[0] <= 25


def test_video_stream_download():
    data = b"x" * 700000
    client = EdgeClient("http://edge", "test", transport=httpx.MockTransport(
        lambda req: httpx.Response(200, content=data)))
    out = io.BytesIO()
    client.download_to("/video", out)
    assert out.getvalue() == data


def test_classify_isolates_frame_fallback(monkeypatch):
    from observatory_worker.models import SpeciesNetModels
    import sys
    from unittest.mock import Mock
    for module in ("geolocation", "multiprocessing", "utils"):
        monkeypatch.setitem(sys.modules, "speciesnet." + module, Mock())
    model = object.__new__(SpeciesNetModels)
    model.classifier = Mock()
    model.ensemble = Mock()
    model.ensemble.combine.side_effect = [
        [{"prediction": "a", "prediction_score": .7}],
        [{"prediction": "b", "prediction_score": .9}],
    ]
    dets = [dict(detection_id=i, bbox=[x, 0, .1, .1], conf=x) for i, x in [(9, .4), (2, .8)]]
    results = model.classify(Image.new("RGB", (64, 64)), dets, "USA", "NJ")
    assert [(r["detection_id"], r["label"], r["score"]) for r in results] == [
        (9, "a", .7), (2, "b", .9)]
    for call, det in zip(model.ensemble.combine.call_args_list, dets, strict=True):
        boxes = call.kwargs["detector_results"]["frame"]["detections"]
        assert [b["bbox"] for b in boxes] == [det["bbox"]]


@pytest.mark.parametrize("available", [120, 96, 0])
def test_short_camera_tail(monkeypatch, tmp_path, available):
    import cv2
    from unittest.mock import Mock
    capture = Mock()
    capture.get.side_effect = lambda k: 12 if k == cv2.CAP_PROP_FPS else 122
    capture.grab.side_effect = [True] * available + [False]
    capture.retrieve.return_value = (True, np.zeros((4, 4, 3), dtype=np.uint8))
    monkeypatch.setattr(cv2, "VideoCapture", lambda path: capture)
    if available == 120:
        assert len(sample_video(tmp_path / "clip.mp4")) == 10
    else:
        with pytest.raises(ValueError, match="short video"):
            sample_video(tmp_path / "clip.mp4")
    capture.release.assert_called_once()
