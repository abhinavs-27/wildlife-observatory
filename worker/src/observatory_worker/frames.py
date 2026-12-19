"""Video frame sampling with OpenCV."""

from __future__ import annotations

import io
import logging
import math
from pathlib import Path

from PIL import Image


MAX_MISSING_TAIL = 2


def iter_video(path: Path, fps: float = 1.0, max_frames: int = 30):
    """Decode sequentially, spacing capped samples over the entire clip."""
    import cv2

    if fps <= 0 or max_frames < 1:
        raise ValueError("positive fps and frame limit required")
    cap = cv2.VideoCapture(str(path))
    try:
        if not cap.isOpened():
            raise ValueError(f"cannot open video {path}")
        rate = cap.get(cv2.CAP_PROP_FPS)
        if not 0 < rate <= 240:
            rate = 25.0
        reported = cap.get(cv2.CAP_PROP_FRAME_COUNT)
        total = int(reported) if math.isfinite(reported) else 0
        if total < 1:
            total = 0
            while cap.grab():
                total += 1
            cap.release()
            cap = cv2.VideoCapture(str(path))
        if total < 1:
            raise ValueError(f"no frames decoded from {path}")
        step = max(1, round(rate / fps))
        count = min(max_frames, math.ceil(total / step))
        if count == max_frames and total > count:
            targets = ([total // 2] if count == 1 else
                       [round(i * (total - 1) / (count - 1)) for i in range(count)])
        else:
            targets = range(0, total, step)
        cursor = 0
        for idx, target in enumerate(targets):
            while cursor <= target:
                if not cap.grab():
                    # Some MP4s advertise a final sample past the decodable tail.
                    if idx > 0 and total - cursor <= MAX_MISSING_TAIL and cursor >= .98 * total:
                        logging.getLogger(__name__).warning(
                            "Using %d samples, video ended at frame %d of %d", idx, cursor, total)
                        return
                    raise ValueError(f"short video at frame {cursor} of {total}")
                cursor += 1
            ok, frame = cap.retrieve()
            if not ok:
                raise ValueError(f"cannot decode frame {target}")
            yield idx, target / rate, Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
    finally:
        cap.release()


def sample_video(path: Path, fps: float = 1.0, max_frames: int = 30):
    """List interface retained for tools and benchmarks."""
    return list(iter_video(path, fps, max_frames))


def jpeg_bytes(img: Image.Image, quality: int = 88) -> bytes:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=quality)
    return buf.getvalue()
