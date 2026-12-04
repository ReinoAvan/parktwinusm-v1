import os

os.environ["OPENCV_FFMPEG_CAPTURE_OPTIONS"] = "rtsp_transport;tcp"

import json
import time
import cv2
import numpy as np
from ultralytics import YOLO

RTSP_URL = "rtsp://arma:ha5ewh@10.71.10.101:554/user=arma_password=ha5ewh_channel=1_stream=0.sdp"
MODEL_PATH = "bestA.pt"
OUT_JSON = "slots_roi.json"
MAX_FRAME_MEAN = 235.0

# Definisi garis batas atas & bawah deretan slot secara geometris (1280x720)
# Format: (x_kiri, y_kiri, x_kanan, y_kanan)
TOP_EDGE = (30, 150, 1160, 150)     # garis atas area slot
BOTTOM_EDGE = (20, 710, 1175, 710)  # garis bawah area slot
SLOT_IDS = ["60", "59", "58", "57", "56"]
GAP_RATIO = 0.06  # jarak pemisah antar slot (6% dari lebar tiap slot)


def lerp(a, b, t):
    return a + (b - a) * t


def build_geometric_rois():
    n = len(SLOT_IDS)
    rois = {}
    tx1, ty1, tx2, ty2 = TOP_EDGE
    bx1, by1, bx2, by2 = BOTTOM_EDGE

    for i, sid in enumerate(SLOT_IDS):
        t0 = (i + GAP_RATIO / 2) / n
        t1 = (i + 1 - GAP_RATIO / 2) / n

        p_tl = [int(round(lerp(tx1, tx2, t0))), int(round(lerp(ty1, ty2, t0)))]
        p_tr = [int(round(lerp(tx1, tx2, t1))), int(round(lerp(ty1, ty2, t1)))]
        p_br = [int(round(lerp(bx1, bx2, t1))), int(round(lerp(by1, by2, t1)))]
        p_bl = [int(round(lerp(bx1, bx2, t0))), int(round(lerp(by1, by2, t0)))]

        rois[sid] = [p_tl, p_tr, p_br, p_bl]

    return rois


def is_bad_frame(frame):
    return frame is None or frame.size == 0 or float(frame.mean()) > MAX_FRAME_MEAN


def open_rtsp(url, retry_delay=2.0):
    while True:
        cap = cv2.VideoCapture(url, cv2.CAP_FFMPEG)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        if cap.isOpened():
            for _ in range(10):
                ret, frame = cap.read()
                if ret and not is_bad_frame(frame):
                    return cap, frame
        cap.release()
        time.sleep(retry_delay)


def main():
    rois = build_geometric_rois()
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(rois, f, indent=2)
    print(f"ROI geometris tersimpan ke {OUT_JSON}")

    model = YOLO(MODEL_PATH)
    cap, first_frame = open_rtsp(RTSP_URL)
    win_name = "Preview ROI Geometris (RTSP)"
    cv2.namedWindow(win_name, cv2.WINDOW_NORMAL)

    pending = first_frame
    try:
        while True:
            if pending is not None:
                frame, pending = pending, None
            else:
                ret, frame = cap.read()
                if not ret or is_bad_frame(frame):
                    if not ret:
                        cap.release()
                        cap, pending = open_rtsp(RTSP_URL)
                    continue

            vis = model.predict(source=frame, conf=0.25, verbose=False)[0].plot()
            for sid, pts in rois.items():
                arr = np.array(pts, dtype=np.int32)
                cv2.polylines(vis, [arr], True, (0, 255, 255), 2)
                cv2.putText(
                    vis, f"Slot {sid}", (pts[0][0] + 6, pts[0][1] + 22),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 255, 255), 2
                )

            cv2.imshow(win_name, vis)
            if (cv2.waitKey(1) & 0xFF) in (ord("q"), 27):
                break
    finally:
        cap.release()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()