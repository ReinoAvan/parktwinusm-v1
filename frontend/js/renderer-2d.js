(() => {
  "use strict";

  const cfg = window.PARKING_CFG;
  const canvas = document.getElementById("parkingCanvas");
  const ctx = canvas.getContext("2d");
  const stage = document.getElementById("stage");
  const fullscreenHud = document.getElementById("mapFullscreenHud");
  const $ = (id) => document.getElementById(id);

  const layout = window.buildParkingLayout();
  const slotById = Object.fromEntries(layout.slots.map((s) => [s.id, s]));
  const BLOCK_ORDER = ["A", "B", "C", "D"];

  const MAP_W = cfg.floorW * cfg.worldScale;
  const MAP_H = cfg.floorD * cfg.worldScale;
  const ZOOM_EPS = 1.002;
  const MAX_ZOOM_MULT = 4.5;

  const view = {
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    fitScale: 1,
    minScale: 1,
    maxScale: 4,
    dragging: false,
    lastX: 0,
    lastY: 0,
  };

  let hasSnapshot = false;
  let isConnected = false;
  let lastProcessedAt = null;
  let lastTimestampSource = null;
  let lastReceiptAt = 0;
  let lastLiveKey = "";

  // A CCTV heartbeat arrives about once per second. If none arrive for this
  // long the occupancy we keep on screen is stale, never "live".
  const STALE_AFTER_MS = 15000;

  function getViewportBounds() {
    const rect = stage.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const pad = 12;

    let rightReserve = 0;
    if (document.body.classList.contains("map-fullscreen") && fullscreenHud && w >= 860) {
      const hudWidth = fullscreenHud.getBoundingClientRect().width;
      if (hudWidth > 0) {
        rightReserve = Math.min(w * 0.42, hudWidth + 28);
      }
    }

    const areaLeft = pad;
    const areaTop = pad;
    const areaRight = Math.max(areaLeft + 100, w - rightReserve - pad);
    const areaBottom = Math.max(areaTop + 100, h - pad);
    const areaW = areaRight - areaLeft;
    const areaH = areaBottom - areaTop;

    return {
      w,
      h,
      areaLeft,
      areaTop,
      areaRight,
      areaBottom,
      areaW,
      areaH,
      areaCenterX: areaLeft + areaW / 2,
      areaCenterY: areaTop + areaH / 2,
    };
  }

  function updateCanvasResolution(bounds) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(bounds.w * dpr);
    canvas.height = Math.floor(bounds.h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function updateScaleLimits(bounds) {
    const fitScale = Math.max(0.2, Math.min(bounds.areaW / MAP_W, bounds.areaH / MAP_H));
    view.fitScale = fitScale;
    view.minScale = fitScale;
    view.maxScale = Math.max(fitScale * MAX_ZOOM_MULT, 3.5);
  }

  function clampAxis(offset, halfSize, areaStart, areaEnd, areaCenter) {
    const areaSpan = areaEnd - areaStart;
    if (halfSize * 2 <= areaSpan) {
      // Map fits inside this axis of the viewing area: keep fully contained.
      const minOffset = areaStart + halfSize;
      const maxOffset = areaEnd - halfSize;
      return minOffset <= maxOffset
        ? Math.max(minOffset, Math.min(maxOffset, offset))
        : areaCenter;
    }
    // Map exceeds viewing area: prevent dragging edges past viewport boundaries.
    const minOffset = areaEnd - halfSize;
    const maxOffset = areaStart + halfSize;
    return Math.max(minOffset, Math.min(maxOffset, offset));
  }

  function clampView(bounds = getViewportBounds()) {
    updateScaleLimits(bounds);
    view.scale = Math.max(view.minScale, Math.min(view.maxScale, view.scale));

    if (view.scale <= view.fitScale * ZOOM_EPS) {
      view.scale = view.fitScale;
      view.offsetX = bounds.areaCenterX;
      view.offsetY = bounds.areaCenterY;
      return;
    }

    const halfW = (MAP_W * view.scale) / 2;
    const halfH = (MAP_H * view.scale) / 2;
    view.offsetX = clampAxis(
      view.offsetX,
      halfW,
      bounds.areaLeft,
      bounds.areaRight,
      bounds.areaCenterX
    );
    view.offsetY = clampAxis(
      view.offsetY,
      halfH,
      bounds.areaTop,
      bounds.areaBottom,
      bounds.areaCenterY
    );
  }

  function syncZoomUI() {
    const isZoomed = view.scale > view.fitScale * ZOOM_EPS;
    const atMax = view.scale >= view.maxScale * 0.995;
    canvas.classList.toggle("can-pan", isZoomed);

    for (const id of ["zoomOutBtn", "zoomResetBtn", "fsZoomOutBtn", "fsZoomResetBtn"]) {
      const btn = $(id);
      if (btn) btn.disabled = !isZoomed;
    }
    for (const id of ["zoomInBtn", "fsZoomInBtn"]) {
      const btn = $(id);
      if (btn) btn.disabled = atMax;
    }
  }

  function fitToScreen() {
    const bounds = getViewportBounds();
    updateCanvasResolution(bounds);
    updateScaleLimits(bounds);
    view.scale = view.fitScale;
    view.offsetX = bounds.areaCenterX;
    view.offsetY = bounds.areaCenterY;
    view.dragging = false;
    syncZoomUI();
  }

  function handleResize() {
    const wasDefault = view.scale <= view.fitScale * ZOOM_EPS;
    const bounds = getViewportBounds();
    updateCanvasResolution(bounds);
    if (wasDefault) {
      updateScaleLimits(bounds);
      view.scale = view.fitScale;
      view.offsetX = bounds.areaCenterX;
      view.offsetY = bounds.areaCenterY;
    } else {
      clampView(bounds);
    }
    syncZoomUI();
  }

  function zoomBy(factor, anchorX, anchorY) {
    const bounds = getViewportBounds();
    updateScaleLimits(bounds);
    const ax = anchorX ?? bounds.areaCenterX;
    const ay = anchorY ?? bounds.areaCenterY;
    const prevScale = view.scale;
    const nextScale = Math.max(view.minScale, Math.min(view.maxScale, prevScale * factor));
    const ratio = nextScale / prevScale;

    view.offsetX = ax - (ax - view.offsetX) * ratio;
    view.offsetY = ay - (ay - view.offsetY) * ratio;
    view.scale = nextScale;
    clampView(bounds);
    syncZoomUI();
  }

  if (window.ResizeObserver) {
    new ResizeObserver(handleResize).observe(stage);
  } else {
    window.addEventListener("resize", handleResize);
  }
  fitToScreen();

  function localPoint(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (view.scale <= view.fitScale * ZOOM_EPS) return;
    view.dragging = true;
    view.lastX = e.clientX;
    view.lastY = e.clientY;
  });

  window.addEventListener("pointerup", () => {
    view.dragging = false;
  });

  window.addEventListener("pointercancel", () => {
    view.dragging = false;
  });

  window.addEventListener("pointermove", (e) => {
    if (!view.dragging) return;
    view.offsetX += e.clientX - view.lastX;
    view.offsetY += e.clientY - view.lastY;
    view.lastX = e.clientX;
    view.lastY = e.clientY;
    clampView();
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const p = localPoint(e);
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      zoomBy(factor, p.x, p.y);
    },
    { passive: false }
  );

  canvas.addEventListener("dblclick", () => {
    fitToScreen();
  });

  for (const id of ["zoomInBtn", "fsZoomInBtn"]) {
    const btn = $(id);
    if (btn) btn.addEventListener("click", () => zoomBy(1.25));
  }
  for (const id of ["zoomOutBtn", "fsZoomOutBtn"]) {
    const btn = $(id);
    if (btn) btn.addEventListener("click", () => zoomBy(0.8));
  }
  for (const id of ["zoomResetBtn", "fsZoomResetBtn"]) {
    const btn = $(id);
    if (btn) btn.addEventListener("click", fitToScreen);
  }

  function fmtWib(iso) {
    if (!iso) return "--:--:--";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "--:--:--";
    return date.toLocaleTimeString("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  }

  function displayedStatus(slot) {
    if (!hasSnapshot) return "Unknown";
    return slot.status || "Unknown";
  }

  function recommendation() {
    if (!hasSnapshot) return null;
    let best = null;
    for (const block of BLOCK_ORDER) {
      const slots = layout.slots.filter((s) => s.block === block);
      const available = slots.filter((s) => s.status === "Available").length;
      if (available > 0 && (!best || available > best.available)) {
        best = { block, available };
      }
    }
    return best;
  }

  function isLive() {
    return (
      isConnected &&
      Boolean(lastProcessedAt) &&
      Date.now() - lastReceiptAt < STALE_AFTER_MS
    );
  }

  function isCameraTimestamp() {
    return (
      lastTimestampSource === "camera_osd" ||
      lastTimestampSource === "camera_stream" ||
      lastTimestampSource === "camera_pts"
    );
  }

  function syncSourceText() {
    if (!lastProcessedAt) return "Last update · WIB";
    return isCameraTimestamp()
      ? "Waktu Kamera CCTV · WIB"
      : "Waktu Terima Backend · WIB";
  }

  function syncStateText() {
    if (!isConnected) {
      return hasSnapshot ? "Data tidak diperbarui" : "Belum terhubung";
    }
    if (!lastProcessedAt) return "Menunggu frame CCTV";
    if (!isLive()) {
      return isCameraTimestamp()
        ? "Stale · Waktu Kamera"
        : "Stale · Waktu Backend";
    }
    return isCameraTimestamp()
      ? "Live Kamera CCTV"
      : "Live Backend (Non-Kamera)";
  }

  function updateHUD() {
    const total = layout.slots.length;
    const occupied = layout.slots.filter((s) => s.status === "Occupied").length;
    const available = total - occupied;
    const ready = hasSnapshot;
    const rec = recommendation();
    const live = isLive();
    const camTime = isCameraTimestamp();

    $("hAvail").textContent = ready ? String(available) : "—";
    $("hTotal").textContent = String(total);
    $("hOcc").textContent = ready ? String(occupied) : "—";

    $("floatAvail").textContent = ready ? String(available) : "—";
    $("floatTotal").textContent = String(total);
    $("floatOcc").textContent = ready ? String(occupied) : "—";

    $("lastSync").textContent = fmtWib(lastProcessedAt);
    $("syncSourceLabel").textContent = syncSourceText();

    const syncState = $("syncState");
    syncState.textContent = syncStateText();
    syncState.classList.toggle("stale", !live);
    syncState.classList.toggle("backend-source", live && !camTime);

    const floatState = $("floatState");
    floatState.textContent = !live ? "STALE" : camTime ? "LIVE" : "LIVE·BE";
    floatState.title = !live
      ? "Tidak ada frame CCTV baru yang diproses"
      : camTime
        ? "Sumber waktu langsung dari kamera CCTV"
        : "Sumber waktu backend saat telemetry diterima (waktu kamera tidak terbaca)";
    floatState.classList.toggle("stale", !live);

    const recommendationText = $("blockRecommendation");
    if (!ready) {
      recommendationText.textContent = "Rekomendasi: —";
      recommendationText.classList.remove("is-full");
    } else if (rec) {
      recommendationText.textContent =
        `Rekomendasi: Blok ${rec.block} · ${rec.available} slot tersedia`;
      recommendationText.classList.remove("is-full");
    } else {
      recommendationText.textContent = "Parkir penuh · tidak ada slot tersedia";
      recommendationText.classList.add("is-full");
    }

    $("hBlocks").innerHTML = BLOCK_ORDER.map((block) => {
      const slots = layout.slots.filter((s) => s.block === block);
      const blockOccupied = slots.filter((s) => s.status === "Occupied").length;
      const blockAvailable = slots.length - blockOccupied;
      const pct = slots.length ? (blockAvailable / slots.length) * 100 : 0;
      const isRec = rec && rec.block === block;
      return (
        `<div class="block-card${isRec ? " recommended" : ""}">` +
        `<div class="block-top"><span class="block-name">Blok ${block}</span>` +
        `<span class="block-tag">${isRec ? "REKOMENDASI" : ""}</span></div>` +
        `<div class="block-count"><strong>${ready ? blockAvailable : "—"}</strong>` +
        `<span>/ ${slots.length} tersedia</span></div>` +
        `<div class="block-bar"><i style="width:${pct}%"></i></div>` +
        `</div>`
      );
    }).join("");

    lastLiveKey = `${live}:${lastTimestampSource || ""}`;
  }

  function applyTelemetry(payload) {
    if (!payload) return;

    const list = Array.isArray(payload.slots)
      ? payload.slots
      : payload.id
        ? [payload]
        : [];

    // Any slot payload carries authoritative data, even if a caller forgets
    // the snapshot flag; a timestamp-only heartbeat must not clear the state.
    if (payload.snapshot === true || list.length > 0) {
      hasSnapshot = true;
    }

    for (const item of list) {
      const slot = slotById[item.id];
      if (
        slot &&
        (item.status === "Occupied" ||
          item.status === "Available" ||
          item.status === "Maintenance" ||
          item.status === "Inactive")
      ) {
        slot.status = item.status;
      }
    }

    const incomingSource = payload.timestampSource || payload.lastTimestampSource;
    if (incomingSource) {
      lastTimestampSource = incomingSource;
    }

    if (payload.capturedAt) {
      lastProcessedAt = payload.capturedAt;
      lastReceiptAt = Date.now();
    } else if (payload.processedAt) {
      lastProcessedAt = payload.processedAt;
      lastReceiptAt = Date.now();
    } else if (payload.lastProcessedAt) {
      lastProcessedAt = payload.lastProcessedAt;
      lastReceiptAt = Date.now();
    }

    updateHUD();
  }

  function setConnectionStatus(connected) {
    isConnected = Boolean(connected);
    $("connectionPill").classList.toggle("online", isConnected);
    $("wsDot").classList.toggle("live", isConnected);
    $("wsLabel").textContent = isConnected ? "Online" : "Offline";
    updateHUD();
  }

  function drawArrow(x, z, angle) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(angle);
    ctx.fillStyle = cfg.colors.arrow;
    ctx.beginPath();
    ctx.moveTo(-1.5, -0.25);
    ctx.lineTo(0.6, -0.25);
    ctx.lineTo(0.6, -0.75);
    ctx.lineTo(1.9, 0);
    ctx.lineTo(0.6, 0.75);
    ctx.lineTo(0.6, 0.25);
    ctx.lineTo(-1.5, 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function render() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = cfg.colors.bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(view.offsetX, view.offsetY);
    ctx.scale(view.scale * cfg.worldScale, view.scale * cfg.worldScale);

    const hx = cfg.mainHalfX;
    const hz = cfg.floorD / 2;
    ctx.fillStyle = cfg.colors.floor;
    ctx.fillRect(-hx, -hz, hx * 2, cfg.floorD);

    ctx.strokeStyle = cfg.colors.fence;
    ctx.lineWidth = 0.12;
    ctx.strokeRect(-hx + 0.2, -hz + 0.2, hx * 2 - 0.4, cfg.floorD - 0.4);

    for (const r of layout.ramps) {
      ctx.fillStyle = "#1e2f4a";
      ctx.fillRect(r.x - r.w / 2, -r.h / 2, r.w, r.h);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 0.12;
      ctx.strokeRect(r.x - r.w / 2, -r.h / 2, r.w, r.h);
    }

    for (const lane of layout.lanes) {
      for (const ar of lane.arrows) {
        drawArrow(ar.x, ar.z, ar.angle);
      }
    }

    ctx.fillStyle = cfg.colors.gap;
    for (const g of layout.gaps) {
      ctx.fillRect(g.x - g.w / 2, g.z - g.d / 2, g.w, g.d);
    }

    for (const s of layout.slots) {
      const status = displayedStatus(s);
      let fill = cfg.colors.idleFill;
      let stroke = cfg.colors.idleStroke;
      if (status === "Available") {
        fill = cfg.colors.availFill;
        stroke = cfg.colors.availStroke;
      } else if (status === "Occupied") {
        fill = cfg.colors.occFill;
        stroke = cfg.colors.occStroke;
      }
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 0.06;
      ctx.fillRect(s.x - s.w / 2, s.z - s.d / 2, s.w, s.d);
      ctx.strokeRect(s.x - s.w / 2, s.z - s.d / 2, s.w, s.d);
    }

    ctx.strokeStyle = cfg.colors.yellow;
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    for (const ln of layout.slotLines) {
      ctx.moveTo(ln.x1, ln.z1);
      ctx.lineTo(ln.x2, ln.z2);
    }
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "700 0.56px system-ui, sans-serif";
    for (const s of layout.slots) {
      const maxW = s.w * 0.86;
      ctx.strokeStyle = "rgba(2, 6, 23, 0.75)";
      ctx.lineWidth = 0.09;
      ctx.strokeText(s.id, s.x, s.z, maxW);
      ctx.fillStyle = cfg.colors.label;
      ctx.fillText(s.id, s.x, s.z, maxW);
    }

    for (const p of layout.pillars) {
      ctx.fillStyle = cfg.colors.pillar;
      ctx.fillRect(p.x - 0.38, p.z - 0.38, 0.76, 0.76);
      ctx.strokeStyle = cfg.colors.pillarCap;
      ctx.lineWidth = 0.12;
      ctx.strokeRect(p.x - 0.38, p.z - 0.38, 0.76, 0.76);
    }

    ctx.restore();
    requestAnimationFrame(render);
  }

  updateHUD();
  requestAnimationFrame(render);

  // Refresh live/stale labels without ticking a clock. The displayed time
  // itself only ever comes from the CCTV frame or backend receipt timestamp.
  setInterval(() => {
    const key = `${isLive()}:${lastTimestampSource || ""}`;
    if (lastLiveKey !== key) updateHUD();
  }, 1000);

  window.ParkingDashboard = {
    applyTelemetry,
    setConnectionStatus,
    fitToScreen,
  };
})();
