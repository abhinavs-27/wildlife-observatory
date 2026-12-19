"""Model wrappers. `SpeciesNetModels` loads MegaDetector + SpeciesNet once and keeps them resident."""

from __future__ import annotations

import logging
import time
from typing import Protocol

from PIL import Image

log = logging.getLogger("observatory.worker.models")

CATEGORY = {"1": "animal", "2": "person", "3": "vehicle"}
MIN_STORE_CONF = 0.1  # MegaDetector emits down to 0.01; keep the DB lean.


class Models(Protocol):
    detector_info: dict
    classifier_info: dict

    def detect(self, img: Image.Image) -> list[dict]: ...

    def classify(self, img: Image.Image, dets: list[dict], country: str | None,
                 admin1_region: str | None) -> list[dict]: ...


class SpeciesNetModels:
    """In-process SpeciesNet 5.x: SpeciesNetDetector, SpeciesNetClassifier, SpeciesNetEnsemble."""

    def __init__(self, model_name: str | None = None, load_detector: bool = True,
                 load_classifier: bool = True, device: str | None = None):
        import speciesnet
        from speciesnet.classifier import SpeciesNetClassifier
        from speciesnet.detector import SpeciesNetDetector
        from speciesnet.ensemble import SpeciesNetEnsemble

        self.model_name = model_name or speciesnet.DEFAULT_MODEL
        self.load_times: dict[str, float] = {}
        self.detector = self.classifier = self.ensemble = None
        version = self.model_name.rstrip("/").split("/")[-2] if "/" in self.model_name else self.model_name
        self.detector_info = {"name": "MegaDetector", "version": "v5a.0.1"}
        self.classifier_info = {"name": "SpeciesNet", "version": version}
        if load_detector:
            t = time.perf_counter()
            self.detector = SpeciesNetDetector(self.model_name)
            if device and device != self.detector.device:  # e.g. force CPU on a Mac
                self.detector.model = self.detector.model.to(device)
                self.detector.device = device
            self.load_times["detector"] = time.perf_counter() - t
            self.device = self.detector.device
        if load_classifier:
            t = time.perf_counter()
            self.classifier = SpeciesNetClassifier(self.model_name, device=device)
            self.load_times["classifier"] = time.perf_counter() - t
            t = time.perf_counter()
            self.ensemble = SpeciesNetEnsemble(self.model_name, geofence=True)
            self.load_times["ensemble"] = time.perf_counter() - t
            self.device = getattr(self.classifier, "device", "cpu")

    def detect(self, img: Image.Image) -> list[dict]:
        pre = self.detector.preprocess(img.convert("RGB"))
        res = self.detector.predict("frame", pre)
        if "failures" in res:
            raise RuntimeError(f"detector failure: {res['failures']}")
        out = []
        for d in res.get("detections", []):
            if d["conf"] < MIN_STORE_CONF:
                continue
            out.append({"category": CATEGORY.get(d["category"], "animal"),
                        "conf": round(float(d["conf"]), 4),
                        "bbox": [round(float(v), 5) for v in d["bbox"]]})
        return out

    def classify(self, img: Image.Image, dets: list[dict], country: str | None,
                 admin1_region: str | None) -> list[dict]:
        """Classify each detection crop, then run the ensemble (geofence + rollup).

        `dets` are [{detection_id, bbox, conf}] for one frame. Returns one entry per detection.
        """
        # The ensemble can fall back to one prediction for the entire frame.
        # Isolate crops so that fallback never labels a neighboring animal.
        if not dets:
            return []
        rgb = img.convert("RGB")
        return [self._classify_crop(rgb, det, country, admin1_region) for det in dets]

    def _classify_crop(self, img: Image.Image, det: dict, country: str | None,
                       admin1_region: str | None) -> dict:
        from speciesnet.geolocation import find_admin1_region
        from speciesnet.multiprocessing import build_classifier_result
        from speciesnet.utils import BBox

        fp = "frame"
        boxes = [{"category": "1", "label": "animal", "conf": float(det["conf"]),
                  "bbox": list(det["bbox"])}]
        crops = self.classifier.preprocess(img, bboxes=[BBox(*det["bbox"])])
        raw = self.classifier.predict(fp, crops, num_classes=5)
        cls_result = build_classifier_result(raw, boxes, [0], False)
        geo = {"country": country,
               "admin1_region": find_admin1_region(country, admin1_region, None, None),
               "latitude": None, "longitude": None}
        preds = self.ensemble.combine(
            filepaths=[fp], classifier_results={fp: cls_result},
            detector_results={fp: {"filepath": fp, "detections": boxes}},
            geolocation_results={fp: geo}, max_classifications_per_detection=5)
        pred = preds[0]
        if "failures" in pred and pred.get("failures"):
            log.warning("ensemble reported failures: %s", pred["failures"])
        out_dets = pred.get("detections", [])
        d = out_dets[0] if out_dets else {}
        processed = d.get("processed_classification") or pred.get("prediction_info") or {}
        raw_c = d.get("raw_classifications") or {}
        label = processed.get("class") or pred.get("prediction")
        score = processed.get("score", pred.get("prediction_score", 0.0))
        source = processed.get("source", pred.get("prediction_source"))
        topk = [{"label": c, "score": round(float(s), 4)} for c, s in
                zip(raw_c.get("classes", []), raw_c.get("scores", []))]
        return {"detection_id": det["detection_id"], "label": label,
                        "score": round(float(score or 0), 4), "source": source, "raw": topk}
