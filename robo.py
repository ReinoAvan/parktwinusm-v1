import os

# Paksa RTSP lewat TCP + atur timeout baca/socket agar lebih tahan terhadap jitter
os.environ["OPENCV_FFMPEG_CAPTURE_OPTIONS"] = (
    "rtsp_transport;tcp|stimeout;5000000|rw_timeout;5000000"
)

import asyncio
import json
from pathlib import Path
import queue
import threading
import time
import cv2
import numpy as np
import websockets
from ultralytics import YOLO
from osd_timestamp import CameraTimestampExtractor

# ================= KONFIGURASI =================
BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = str(BASE_DIR / "dataset" / "bestB.pt")
ROI_JSON_PATH = str(BASE_DIR / "slots_roi.json")
RTSP_URL = "rtsp://arma:ha5ewh@10.71.10.101:554/user=arma_password=ha5ewh_channel=1_stream=0.sdp"

# Jika resolusi frame saat runtime berbeda dari saat menggambar ROI, isi ROI_REF_SIZE (misal (1280, 720))
# atau biarkan None untuk memakai koordinat mentah di slots_roi.json
ROI_REF_SIZE = (1280, 720)

# Mapping ID di slots_roi.json -> ID slot di Backend/Frontend Digital Twin
SLOT_ID_MAP = {
    "60": "A60",
    "59": "A59",
    "58": "A58",
    "57": "A57",
    "56": "A56",
}

# Tujuan WebSocket Gateway di NestJS
NESTJS_WS_URL = "ws://localhost:8765/ws"

CONF_THRESH = 0.25
MAX_FRAME_MEAN = 235.0
MAX_BAD_FRAMES = 60
MAX_READ_FAILURES = 10  # toleransi gagal baca beruntun sebelum reconnect
DEBOUNCE_FRAMES = 3  # butuh N frame konsisten sebelum status berubah
SHOW_WINDOW = True
SLOT_MATCH_IOU = 0.4
SLOT_EMPTY = "Slot Kosong"
SLOT_OCCUPIED = "Slot Terisi"
# ===============================================

TELEMETRY_QUEUE: "queue.Queue[str]" = queue.Queue(maxsize=32)


async def ws_client_loop(url: str, stop_event: threading.Event):
    """Menghubungkan Python ComVis sebagai client ke NestJS WebSocket Gateway."""
    while not stop_event.is_set():
        try:
            async with websockets.connect(url, ping_interval=20, ping_timeout=20) as ws:
                print(f"[WS] Terhubung ke NestJS Gateway: {url}")
                while not stop_event.is_set():
                    payload = None
                    while not TELEMETRY_QUEUE.empty():
                        try:
                            payload = TELEMETRY_QUEUE.get_nowait()
                        except queue.Empty:
                            break

                    if payload is not None:
                        await ws.send(payload)

                    await asyncio.sleep(0.03)
        except Exception as e:
            if not stop_event.is_set():
                print(f"[WS] Gagal/terputus dari {url} ({e}), mencoba ulang 2 detik...")
                await asyncio.sleep(2.0)


def start_ws_client_thread(url: str, stop_event: threading.Event):
    def runner():
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        loop.run_until_complete(ws_client_loop(url, stop_event))

    t = threading.Thread(target=runner, daemon=True)
    t.start()


def enqueue_telemetry(
    slot_statuses: dict[str, str],
    captured_at: str | None = None,
    timestamp_source: str | None = None,
):
    message: dict[str, object] = {
        "slots": [
            {"id": twin_id, "status": status}
            for twin_id, status in slot_statuses.items()
        ]
    }
    if captured_at:
        message["capturedAt"] = captured_at
    if timestamp_source:
        message["timestampSource"] = timestamp_source
    raw = json.dumps(message)
    if TELEMETRY_QUEUE.full():
        try:
            TELEMETRY_QUEUE.get_nowait()
        except queue.Empty:
            pass
    TELEMETRY_QUEUE.put_nowait(raw)


def load_rois(path: str, frame_w: int, frame_h: int) -> dict[str, np.ndarray]:
    if not os.path.exists(path):
        raise FileNotFoundError(f"File ROI tidak ditemukan: {path}")

    with open(path, "r", encoding="utf-8") as f:
        raw_rois = json.load(f)

    sx = 1.0
    sy = 1.0
    if ROI_REF_SIZE and ROI_REF_SIZE[0] > 0 and ROI_REF_SIZE[1] > 0:
        sx = frame_w / ROI_REF_SIZE[0]
        sy = frame_h / ROI_REF_SIZE[1]

    polygons: dict[str, np.ndarray] = {}
    for roi_id, pts in raw_rois.items():
        if len(pts) >= 3:
            scaled = [[int(round(p[0] * sx)), int(round(p[1] * sy))] for p in pts]
            polygons[str(roi_id)] = np.array(scaled, dtype=np.int32)

    return polygons


def is_white_or_corrupt(frame) -> bool:
    return frame is None or frame.size == 0 or float(frame.mean()) > MAX_FRAME_MEAN


def open_stream(url: str, retry_delay: float = 2.0):
    while True:
        cap = cv2.VideoCapture(url, cv2.CAP_FFMPEG)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 2)
        if cap.isOpened():
            for _ in range(15):
                ret, frame = cap.read()
                if ret and not is_white_or_corrupt(frame):
                    return cap, frame
                time.sleep(0.05)
        cap.release()
        print(f"Menunggu stream RTSP valid... coba ulang {retry_delay} detik")
        time.sleep(retry_delay)


def box_iou(a, b) -> float:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    return inter / union if union > 0 else 0.0


def main():
    stop_event = threading.Event()
    start_ws_client_thread(NESTJS_WS_URL, stop_event)
    time.sleep(0.3)

    print(f"Memuat model YOLO dari: {MODEL_PATH}")
    model = YOLO(MODEL_PATH)

    print("Menghubungkan ke stream RTSP...")
    cap, first_frame = open_stream(RTSP_URL)
    height, width = first_frame.shape[:2]
    polygons = load_rois(ROI_JSON_PATH, width, height)
    roi_bounds = {
        roi_id: (
            float(poly[:, 0].min()),
            float(poly[:, 1].min()),
            float(poly[:, 0].max()),
            float(poly[:, 1].max()),
        )
        for roi_id, poly in polygons.items()
    }

    print(f"Stream aktif: {width}x{height} | ROI termuat: {list(polygons.keys())}")
    print(f"Mapping ke Digital Twin: {{k: SLOT_ID_MAP.get(k, k) for k in polygons}}")

    current_status: dict[str, str] = {}
    candidate_status: dict[str, str] = {}
    candidate_count: dict[str, int] = {}

    for roi_id in polygons:
        twin_id = SLOT_ID_MAP.get(roi_id, roi_id)
        current_status[twin_id] = "Available"
        candidate_status[twin_id] = "Available"
        candidate_count[twin_id] = 0

    ts_extractor = CameraTimestampExtractor()

    win_name = "ComVis Parking -> NestJS Digital Twin"
    if SHOW_WINDOW:
        cv2.namedWindow(win_name, cv2.WINDOW_NORMAL)

    pending_frame = first_frame
    bad_frame_streak = 0
    read_fail_streak = 0
    frame_count = 0
    last_sent_status: dict[str, str] = {}
    last_sent_at = 0.0

    try:
        while True:
            if pending_frame is not None:
                frame = pending_frame
                pending_frame = None
            else:
                ret, frame = cap.read()
                if not ret or frame is None:
                    read_fail_streak += 1
                    if read_fail_streak >= MAX_READ_FAILURES:
                        print("Stream terputus, reconnect...")
                        cap.release()
                        ts_extractor.reset()
                        cap, pending_frame = open_stream(RTSP_URL)
                        bad_frame_streak = 0
                        read_fail_streak = 0
                    else:
                        time.sleep(0.05)
                    continue

            read_fail_streak = 0

            if is_white_or_corrupt(frame):
                bad_frame_streak += 1
                if bad_frame_streak >= MAX_BAD_FRAMES:
                    print("Terlalu banyak frame putih/rusak, reconnect...")
                    cap.release()
                    ts_extractor.reset()
                    cap, pending_frame = open_stream(RTSP_URL)
                    bad_frame_streak = 0
                continue

            bad_frame_streak = 0

            captured_at, timestamp_source = ts_extractor.extract(cap, frame)
            results = model.predict(source=frame, conf=CONF_THRESH, verbose=False)
            r = results[0]

            matched = {}
            if r.boxes is not None and len(r.boxes) > 0:
                xyxy = r.boxes.xyxy.cpu().numpy()
                cls = r.boxes.cls.cpu().numpy().astype(int)
                conf = r.boxes.conf.cpu().numpy()
                for (x1, y1, x2, y2), c, cf in zip(xyxy, cls, conf):
                    name = model.names.get(int(c), str(c))
                    if name not in (SLOT_EMPTY, SLOT_OCCUPIED):
                        continue
                    box = (float(x1), float(y1), float(x2), float(y2))
                    best_roi = None
                    best_iou = 0.0
                    for roi_id, bounds in roi_bounds.items():
                        score = box_iou(box, bounds)
                        if score > best_iou:
                            best_iou = score
                            best_roi = roi_id
                    if best_roi is None or best_iou < SLOT_MATCH_IOU:
                        continue
                    prev = matched.get(best_roi)
                    if prev is None or (best_iou, float(cf)) > (prev[2], prev[3]):
                        matched[best_roi] = (box, name, best_iou, float(cf))

            for roi_id in polygons:
                twin_id = SLOT_ID_MAP.get(roi_id, roi_id)
                hit = matched.get(roi_id)
                if hit is None:
                    desired = current_status[twin_id]
                else:
                    desired = "Occupied" if hit[1] == SLOT_OCCUPIED else "Available"

                if desired == current_status[twin_id]:
                    candidate_status[twin_id] = desired
                    candidate_count[twin_id] = 0
                else:
                    if candidate_status[twin_id] == desired:
                        candidate_count[twin_id] += 1
                    else:
                        candidate_status[twin_id] = desired
                        candidate_count[twin_id] = 1

                    if candidate_count[twin_id] >= DEBOUNCE_FRAMES:
                        current_status[twin_id] = desired
                        candidate_count[twin_id] = 0

            # Kirim segera saat ada perubahan; minimal 1x/detik sebagai
            # heartbeat agar "Last Update" mencerminkan frame CCTV terbaru.
            sent_at = time.monotonic()
            status_changed = any(
                current_status[key] != last_sent_status.get(key)
                for key in current_status
            )
            if status_changed or sent_at - last_sent_at >= 1.0:
                enqueue_telemetry(current_status, captured_at, timestamp_source)
                last_sent_status = dict(current_status)
                last_sent_at = sent_at

            if SHOW_WINDOW:
                vis = frame.copy()
                for roi_id, poly in polygons.items():
                    twin_id = SLOT_ID_MAP.get(roi_id, roi_id)
                    is_occ = current_status[twin_id] == "Occupied"
                    color = (0, 0, 255) if is_occ else (0, 255, 0)
                    # Render only the slot polygon + label; keep matched YOLO slot boxes internal.
                    cv2.polylines(vis, [poly], True, color, 2)
                    x0, y0 = int(poly[0][0]), max(20, int(poly[0][1]) - 8)
                    label = f"{twin_id}: {SLOT_OCCUPIED if is_occ else SLOT_EMPTY}"
                    cv2.putText(vis, label, (x0, y0), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 4, cv2.LINE_AA)
                    cv2.putText(vis, label, (x0, y0), cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2, cv2.LINE_AA)

                cv2.imshow(win_name, vis)
                key = cv2.waitKey(1) & 0xFF
                if key == ord("q") or key == 27:
                    break

            frame_count += 1
    finally:
        stop_event.set()
        cap.release()
        if SHOW_WINDOW:
            cv2.destroyAllWindows()
        print(f"Selesai. Total frame diproses: {frame_count}")


if __name__ == "__main__":
    main()