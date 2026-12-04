import base64
import zlib
from datetime import datetime, timedelta, timezone
import cv2
import numpy as np

WIB = timezone(timedelta(hours=7))

# Pre-extracted tri-state (26x20) glyph templates from the CCTV camera's
# top-right OSD font (0=ignore background, 1=dark outline, 2=white glyph).
_ENCODED_GLYPHS: dict[str, str] = {
    "0": "eNqN0VESgCAIBNBd7n/oXAFjQsf8UHxSigIg7G0kJGHei4bMicLMZGQp8vSMtMQyS0O3yXfL3zfb5Q38mu3M/tlmX2Tx5czodaAZvB1NPUx3t67cfHDDMtRnC8kazhabsX4teQDGOAKx",
    "1": "eNpjYGBgZGCCAAZkgE2MgZERJMbIiCwC0Y4shk3dqBgtxBhIE2NAA0jxCwBKXwE1",
    "2": "eNqdkEkOwCAMA8f8/9FNlbUUqVLNgTDKZgCxXCwstLed9ZARyChiK4wsGfPYLiqfopMxmYLxh5Ha87Sxmyr3L7vpERVrk8rOw3eN06h0R2TPktw7zWruaKVY1XdsN/67rb17Zn1LerNT9QU5/wJO",
    "3": "eNqdkVESADEEQ8P9D70dFYvs1+pP+2RUgMFnwM6BsBOWcbMgupdg+WCCqgZ9M98kNPhUWa+fnUFZNTxZg8Ob6LqPMlJMZiCN/mT2+uEfnCDHTAiTFcXeFG2WLoQ9zkMB2Q==",
    "4": "eNqt0UESwCAIA8CE/z+6VJSgMj01J2cLyFQgYjMoWUYm0fDW9JYwWt2tWkzajLeNLhw2Zs8JqvJzY6ymOcviK6h67aaNsg6N+bXqsJ/Dkthg/enO9E7Y5MPOTHoABZICCA==",
    "5": "eNqNkFEOwDAIQsH7H3qzTmsqW8ZX86oikjBYF2/ZIWIxAEz5ezU2xmL+Xcq6yfiTQbK2ysO23hhGNsUi3p5fE9ONai+XYBSVH8xvHd4RoPtWFc9scfOZQ98Fo/MC/TsCAA==",
    "6": "eNp1kdEWgCAIQ7f9/0cXDEVOyYPpdeAIwEFAUnw6+CJfdUjJhuyrwkdF6sYYcVYbTMuZpO2Q9lEspEwUFbFeonfNYu8OIiGr+LRYtZH5m3TfpR1O64XR0Z3hJ3cy1kqumaRG50y6dw8I+8/Yt2/zxOk+/NsTDxboAZfUAdY=",
    "7": "eNqFkEESwCAIxDb+/9HFVsYKOOzNzGpAGCECpMhkYcVOxmaLX5zt8L4dmDKbgpOxpspMveFj6nqZVOxuPQXXFl2vnGTEHfxH2k2VDMVNZ7v2AJ2kAWQ=",
    "8": "eNplkUkCwCAIAxP//+gCYbNy0Q4pSwQA8gBHQSiMdRTzu2Uk9UtCE6c6YJxR4/pD+mY8o6O6XAzTWXqLqM01S+rgKdYUnQuEtQfvvYq+rOdTW5ZyMaiT57CiGDfrqnjc/bPxZzZKl4OB5cxUkEDW1+Ps6vdmeKB/fzFlAjI=",
    "9": "eNqFkVEOwCAIQ1vvf+ihghYkGT+SZ1eKA8AhRaxKDA6tAznP2TkSZl/TtPfWfVzHxJSYw5mFoMI6XcPIPLdhO17Jtx2uY7DYhJ4/JnHWYqep79cyVUssEnWnnQxDQbj+EPpOj6x6pf+ED/7aAcA=",
}

_GLYPH_H = 26
_GLYPH_W = 20
_REF_W = 1280
_REF_H = 720
_DIGIT_INDICES = (0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18)


def _load_templates() -> tuple[dict[str, np.ndarray], dict[str, np.ndarray]]:
    templates: dict[str, np.ndarray] = {}
    masks: dict[str, np.ndarray] = {}
    for digit, b64 in _ENCODED_GLYPHS.items():
        raw = zlib.decompress(base64.b64decode(b64))
        tristate = np.frombuffer(raw, dtype=np.uint8).reshape((_GLYPH_H, _GLYPH_W))
        templates[digit] = np.where(tristate == 2, 255.0, 0.0).astype(np.float32)
        masks[digit] = (tristate > 0).astype(np.float32)
    return templates, masks


_TEMPLATES, _MASKS = _load_templates()


def decode_osd_timestamp(
    frame: np.ndarray, min_score: float = 0.65
) -> tuple[datetime | None, float]:
    """Decode YYYY-MM-DD HH:MM:SS from the camera's top-right OSD overlay."""
    if frame is None or frame.size == 0:
        return None, 0.0

    h, w = frame.shape[:2]
    if w <= 0 or h <= 0:
        return None, 0.0

    # Normalize the top-right OSD band to 1280x720 coordinates when needed.
    if w != _REF_W or h != _REF_H:
        sx = w / _REF_W
        sy = h / _REF_H
        y0, y1 = int(round(30 * sy)), int(round(68 * sy))
        x0, x1 = int(round(810 * sx)), int(round(1274 * sx))
        crop = frame[max(0, y0) : min(h, y1), max(0, x0) : min(w, x1)]
        if crop.size == 0:
            return None, 0.0
        crop = cv2.resize(crop, (464, 38), interpolation=cv2.INTER_LINEAR)
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY) if crop.ndim == 3 else crop
        base_x, base_y = 810, 30
    else:
        gray = cv2.cvtColor(frame[30:68, 810:1274], cv2.COLOR_BGR2GRAY) if frame.ndim == 3 else frame[30:68, 810:1274]
        base_x, base_y = 810, 30

    chars: list[str] = []
    lowest_score = 1.0

    for idx in _DIGIT_INDICES:
        cx = 816 + idx * 24 - base_x
        px0 = max(0, cx - 3)
        px1 = min(gray.shape[1], cx + 23)
        py0 = max(0, 33 - base_y)
        py1 = min(gray.shape[0], 65 - base_y)
        patch = gray[py0:py1, px0:px1].astype(np.float32)
        if patch.shape[0] < _GLYPH_H or patch.shape[1] < _GLYPH_W:
            return None, 0.0

        best_digit = ""
        best_score = -1.0
        for digit, tmpl in _TEMPLATES.items():
            res = cv2.matchTemplate(
                patch, tmpl, cv2.TM_CCOEFF_NORMED, mask=_MASKS[digit]
            )
            _, mx, _, _ = cv2.minMaxLoc(res)
            if mx > best_score:
                best_score = mx
                best_digit = digit

        lowest_score = min(lowest_score, float(best_score))
        if lowest_score < min_score:
            return None, lowest_score
        chars.append(best_digit)

    raw = "".join(chars)
    text = f"{raw[0:4]}-{raw[4:6]}-{raw[6:8]} {raw[8:10]}:{raw[10:12]}:{raw[12:14]}"
    try:
        dt = datetime.strptime(text, "%Y-%m-%d %H:%M:%S").replace(tzinfo=WIB)
    except ValueError:
        return None, lowest_score

    if not (2020 <= dt.year <= 2099):
        return None, lowest_score

    return dt, lowest_score


class CameraTimestampExtractor:
    """Resolve the most reliable camera capture timestamp for each video frame."""

    def __init__(self, max_pts_hold_ms: float = 10000.0):
        self.max_pts_hold_ms = max_pts_hold_ms
        self._last_osd_dt: datetime | None = None
        self._last_osd_pts_ms: float | None = None

    def reset(self) -> None:
        self._last_osd_dt = None
        self._last_osd_pts_ms = None

    def extract(
        self, cap: cv2.VideoCapture | None, frame: np.ndarray
    ) -> tuple[str | None, str | None]:
        pos_msec = None
        if cap is not None:
            open_usec = cap.get(cv2.CAP_PROP_STREAM_OPEN_TIME_USEC)
            raw_pos = cap.get(cv2.CAP_PROP_POS_MSEC)
            if raw_pos >= 0 and np.isfinite(raw_pos):
                pos_msec = float(raw_pos)

            # 1. Native RTSP/container wall-clock open time + frame PTS when provided.
            if open_usec > 1_000_000_000_000_000 and np.isfinite(open_usec):
                epoch_sec = (open_usec + (pos_msec or 0.0) * 1000.0) / 1_000_000.0
                dt = datetime.fromtimestamp(epoch_sec, tz=WIB)
                return dt.isoformat(timespec="seconds"), "camera_stream"

        # 2. Embedded camera OSD date/time rendered onto the video frame.
        osd_dt, _ = decode_osd_timestamp(frame)
        if osd_dt is not None:
            self._last_osd_dt = osd_dt
            self._last_osd_pts_ms = pos_msec
            return osd_dt.isoformat(timespec="seconds"), "camera_osd"

        # 3. Short-term PTS interpolation if OSD is momentarily occluded.
        if (
            self._last_osd_dt is not None
            and self._last_osd_pts_ms is not None
            and pos_msec is not None
        ):
            delta_ms = pos_msec - self._last_osd_pts_ms
            if 0.0 <= delta_ms <= self.max_pts_hold_ms:
                dt = self._last_osd_dt + timedelta(milliseconds=delta_ms)
                return dt.isoformat(timespec="seconds"), "camera_pts"

        return None, None
