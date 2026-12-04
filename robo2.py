from ultralytics import YOLO
import cv2
import os
import json
import time
import asyncio
import threading
import numpy as np
import websockets

MODEL_PATH = "bestA.pt"

# Pilih salah satu stream RTSP yang sudah teruji:
# - Main stream (1280x720): "rtsp://arma:ha5ewh@10.71.10.101:554/user=arma_password=ha5ewh_channel=1_stream=0.sdp"
# - Sub stream  (640x360) : "rtsp://arma:ha5ewh@10.71.10.101:554/user=arma_password=ha5ewh_channel=1_stream=1.sdp"
RTSP_URL = "rtsp://arma:ha5ewh@10.71.10.101:554/user=arma_password=ha5ewh_channel=1_stream=0.sdp"

ROI_PATH = "slots_roi.json"
OUTPUT_PATH = "hasil/hasil_deteksi_rtsp.mp4"
SAVE_VIDEO = False      # Ubah ke True jika ingin menyimpan video hasil deteksi
DEBOUNCE_FRAMES = 3     # Jumlah frame konsisten sebelum status slot resmi berubah
RECONNECT_DELAY = 2.0   # Jeda detik sebelum mencoba sambung ulang RTSP

WS_HOST = "localhost"
WS_PORT = 8765

connected_clients = set()
ws_loop = None


async def ws_handler(websocket):
    connected_clients.add(websocket)
    try:
        await websocket.wait_closed()
    finally:
        connected_clients.discard(websocket)


def start_ws_server():
    global ws_loop
    ws_loop = asyncio.new_event_loop()
    asyncio.set_event_loop(ws_loop)

    async def runner():
        async with websockets.serve(ws_handler, WS_HOST, WS_PORT):
            await asyncio.Future()

    ws_loop.run_until_complete(runner())


async def broadcast_slots(payload: dict):
    if not connected_clients:
        return
    message = json.dumps(payload)
    await asyncio.gather(
        *(client.send(message) for client in list(connected_clients)),
        return_exceptions=True
    )


def send_telemetry_from_cv(payload: dict):
    if ws_loop and connected_clients:
        asyncio.run_coroutine_threadsafe(broadcast_slots(payload), ws_loop)


def load_rois(path: str) -> dict[str, np.ndarray]:
    if not os.path.exists(path):
        print(f"PERINGATAN: {path} belum ditemukan. Deteksi tetap jalan tanpa mapping slot.")
        return {}
    with open(path, "r", encoding="utf-8") as f:
        raw = json.load(f)
    return {slot_id: np.array(pts, dtype=np.int32) for slot_id, pts in raw.items()}


def open_rtsp_stream(url: str, retry_delay: float = 2.0):
    while True:
        cap = cv2.VideoCapture(url)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        if cap.isOpened():
            ret, first_frame = cap.read()
            if ret and first_frame is not None:
                return cap, first_frame
        cap.release()
        print(f"RTSP belum terhubung / terputus. Mencoba ulang dalam {retry_delay} detik...")
        time.sleep(retry_delay)


def main():
    # 1. Jalankan server WebSocket di latar belakang
    threading.Thread(target=start_ws_server, daemon=True).start()

    # 2. Muat model YOLO dan polygon ROI slot
    model = YOLO(MODEL_PATH)
    rois = load_rois(ROI_PATH)

    # 3. Sambungkan ke stream RTSP
    print("Menghubungkan ke stream RTSP...")
    cap, first_frame = open_rtsp_stream(RTSP_URL, RECONNECT_DELAY)

    fps = cap.get(cv2.CAP_PROP_FPS)
    if fps <= 0:
        fps = 12.0

    height, width = first_frame.shape[:2]

    out = None
    if SAVE_VIDEO:
        os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        out = cv2.VideoWriter(OUTPUT_PATH, fourcc, fps, (width, height))
        if not out.isOpened():
            raise SystemExit("ERROR: Gagal membuat video hasil!")

    print(f"RTSP tersambung | Resolusi: {width}x{height} | FPS: {fps:.2f}")
    print(f"WebSocket aktif di ws://{WS_HOST}:{WS_PORT}")

    confirmed_status = {slot_id: "Available" for slot_id in rois}
    candidate_status = {slot_id: None for slot_id in rois}
    candidate_count = {slot_id: 0 for slot_id in rois}

    pending_frame = first_frame
    frame_count = 0

    # 4. Loop pemrosesan frame RTSP
    while True:
        if pending_frame is not None:
            frame = pending_frame
            pending_frame = None
        else:
            ret, frame = cap.read()
            if not ret or frame is None:
                print("Stream RTSP terputus saat membaca frame. Melakukan reconnect...")
                cap.release()
                cap, pending_frame = open_rtsp_stream(RTSP_URL, RECONNECT_DELAY)
                continue

        results = model.predict(source=frame, conf=0.25, verbose=False)
        annotated_frame = results[0].plot()

        occupied_now = set()
        boxes = results[0].boxes
        if boxes is not None and len(boxes) > 0:
            for xyxy in boxes.xyxy.cpu().numpy():
                x1, y1, x2, y2 = xyxy
                px = float((x1 + x2) / 2.0)
                py = float(y2)
                for slot_id, poly in rois.items():
                    if cv2.pointPolygonTest(poly, (px, py), False) >= 0:
                        occupied_now.add(slot_id)
                        break

        # Debounce status slot agar stabil saat stream RTSP tidak stabil
        changed_slots = []
        for slot_id in rois:
            observed = "Occupied" if slot_id in occupied_now else "Available"
            if observed == confirmed_status[slot_id]:
                candidate_status[slot_id] = None
                candidate_count[slot_id] = 0
            else:
                if candidate_status[slot_id] == observed:
                    candidate_count[slot_id] += 1
                else:
                    candidate_status[slot_id] = observed
                    candidate_count[slot_id] = 1

                if candidate_count[slot_id] >= DEBOUNCE_FRAMES:
                    confirmed_status[slot_id] = observed
                    candidate_status[slot_id] = None
                    candidate_count[slot_id] = 0
                    changed_slots.append({"id": slot_id, "status": observed})

        if changed_slots:
            send_telemetry_from_cv({"slots": changed_slots})

        for slot_id, poly in rois.items():
            is_occ = confirmed_status[slot_id] == "Occupied"
            color = (0, 0, 255) if is_occ else (0, 200, 0)
            cv2.polylines(annotated_frame, [poly], isClosed=True, color=color, thickness=2)
            cv2.putText(
                annotated_frame,
                slot_id,
                (int(poly[0][0]), int(poly[0][1]) - 4),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.45,
                color,
                1,
            )

        if out is not None:
            out.write(annotated_frame)

        frame_count += 1
        if frame_count % 100 == 0:
            print(f"Frame RTSP diproses: {frame_count}")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nDihentikan oleh pengguna.")