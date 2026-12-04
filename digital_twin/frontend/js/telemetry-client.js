(() => {
  "use strict";

  const WS_URL =
    window.PARKING_WS_URL ||
    `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.hostname || "localhost"}:8765/ws`;

  let reconnectTimer = null;

  function connect() {
    if (!window.ParkingDashboard) return;
    window.ParkingDashboard.setConnectionStatus(false);

    const ws = new WebSocket(WS_URL);

    ws.onopen = () => {
      window.ParkingDashboard.setConnectionStatus(true);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);

        if (msg.type === "snapshot" && msg.data) {
          window.ParkingDashboard.applyTelemetry(
            Object.assign({}, msg.data, { snapshot: true })
          );
        } else if (msg.type === "heartbeat") {
          window.ParkingDashboard.applyTelemetry({
            processedAt: msg.processedAt,
            capturedAt: msg.capturedAt,
            receivedAt: msg.receivedAt,
            timestampSource: msg.timestampSource,
          });
        } else if (msg.type === "telemetry") {
          window.ParkingDashboard.applyTelemetry({
            slots: msg.slots,
            processedAt:
              msg.processedAt ||
              (msg.snapshot && msg.snapshot.lastProcessedAt),
            capturedAt:
              msg.capturedAt ||
              (msg.snapshot && msg.snapshot.lastCapturedAt),
            receivedAt:
              msg.receivedAt ||
              (msg.snapshot && msg.snapshot.lastReceivedAt),
            timestampSource:
              msg.timestampSource ||
              (msg.snapshot && msg.snapshot.lastTimestampSource),
          });
        } else if (msg.slots || msg.id) {
          window.ParkingDashboard.applyTelemetry(msg);
        }
      } catch (err) {
        console.error("Gagal memproses pesan WebSocket:", err);
      }
    };

    ws.onclose = () => {
      window.ParkingDashboard.setConnectionStatus(false);
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 2000);
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  connect();
})();
