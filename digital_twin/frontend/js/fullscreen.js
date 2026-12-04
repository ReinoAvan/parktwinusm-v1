(() => {
  "use strict";

  const body = document.body;
  const app = document.querySelector(".app");
  const dashboardBtn = document.getElementById("fullscreenBtn");
  const mapBtn = document.getElementById("mapFullscreenBtn");
  const exitMapBtn = document.getElementById("exitMapFullscreenBtn");

  // Mode state machine:
  // "normal" -> standard dashboard
  // "dashboard" -> full dashboard fullscreen
  // "map" -> Digital Twin-only fullscreen
  let currentMode = "normal";
  let returnMode = "normal";

  function fullscreenElement() {
    return (
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.msFullscreenElement ||
      null
    );
  }

  function supportsNativeFullscreen(element) {
    return Boolean(
      element &&
        (element.requestFullscreen ||
          element.webkitRequestFullscreen ||
          element.msRequestFullscreen)
    );
  }

  function requestNativeFullscreen(element) {
    try {
      if (element.requestFullscreen) return element.requestFullscreen();
      if (element.webkitRequestFullscreen) return element.webkitRequestFullscreen();
      if (element.msRequestFullscreen) return element.msRequestFullscreen();
    } catch {
      return null;
    }
    return null;
  }

  function exitNativeFullscreen() {
    try {
      if (document.exitFullscreen) return document.exitFullscreen();
      if (document.webkitExitFullscreen) return document.webkitExitFullscreen();
      if (document.msExitFullscreen) return document.msExitFullscreen();
    } catch {
      return null;
    }
    return null;
  }

  function updateEscapeLock() {
    const kb = navigator.keyboard;
    if (!kb) return;
    try {
      if (
        currentMode === "map" &&
        returnMode === "dashboard" &&
        fullscreenElement() &&
        typeof kb.lock === "function"
      ) {
        const res = kb.lock(["Escape"]);
        if (res && typeof res.catch === "function") res.catch(() => {});
      } else if (typeof kb.unlock === "function") {
        kb.unlock();
      }
    } catch {
      // Keyboard Lock API is optional; exit controls still handle transitions.
    }
  }

  function applyMode(nextMode) {
    currentMode = nextMode;
    body.classList.toggle("dashboard-fullscreen", currentMode === "dashboard");
    body.classList.toggle("map-fullscreen", currentMode === "map");

    if (dashboardBtn) {
      const inDashFs = currentMode === "dashboard";
      dashboardBtn.classList.toggle("active", inDashFs);
      dashboardBtn.innerHTML = inDashFs
        ? '<span aria-hidden="true">✕</span> Keluar'
        : '<span aria-hidden="true">⛶</span> Fullscreen';
      dashboardBtn.title = inDashFs
        ? "Keluar fullscreen dashboard (Esc)"
        : "Fullscreen dashboard";
    }

    if (exitMapBtn) {
      const returnsToDash = currentMode === "map" && returnMode === "dashboard";
      exitMapBtn.innerHTML = returnsToDash
        ? '<span aria-hidden="true">←</span> Kembali'
        : '<span aria-hidden="true">✕</span> Keluar';
      exitMapBtn.title = returnsToDash
        ? "Kembali ke fullscreen dashboard (Esc)"
        : "Keluar fullscreen peta (Esc)";
    }

    updateEscapeLock();

    requestAnimationFrame(() => {
      if (window.ParkingDashboard && typeof window.ParkingDashboard.fitToScreen === "function") {
        window.ParkingDashboard.fitToScreen();
      }
    });
  }

  function enterDashboardFullscreen() {
    if (currentMode === "dashboard") {
      exitAllFullscreen();
      return;
    }
    returnMode = "normal";
    if (!fullscreenElement() && supportsNativeFullscreen(app)) {
      const req = requestNativeFullscreen(app);
      if (req && typeof req.catch === "function") {
        req.catch(() => {});
      }
    }
    applyMode("dashboard");
  }

  function enterMapFullscreen() {
    if (currentMode === "map") {
      exitMapFullscreen();
      return;
    }
    returnMode = currentMode === "dashboard" ? "dashboard" : "normal";
    if (!fullscreenElement() && supportsNativeFullscreen(app)) {
      const req = requestNativeFullscreen(app);
      if (req && typeof req.catch === "function") {
        req.catch(() => {});
      }
    }
    applyMode("map");
  }

  function exitMapFullscreen() {
    if (currentMode !== "map") return;
    if (returnMode === "dashboard") {
      returnMode = "normal";
      applyMode("dashboard");
      return;
    }
    exitAllFullscreen();
  }

  function exitAllFullscreen() {
    returnMode = "normal";
    applyMode("normal");
    if (fullscreenElement()) {
      const res = exitNativeFullscreen();
      if (res && typeof res.catch === "function") {
        res.catch(() => {});
      }
    }
  }

  function handleNativeFullscreenChange() {
    const activeEl = fullscreenElement();
    if (!activeEl) {
      // Browser exited native fullscreen (e.g. Esc or browser chrome).
      returnMode = "normal";
      applyMode("normal");
      return;
    }
    if (currentMode === "normal") {
      applyMode("dashboard");
    } else {
      updateEscapeLock();
    }
  }

  if (dashboardBtn) {
    dashboardBtn.addEventListener("click", enterDashboardFullscreen);
  }
  if (mapBtn) {
    mapBtn.addEventListener("click", enterMapFullscreen);
  }
  if (exitMapBtn) {
    exitMapBtn.addEventListener("click", exitMapFullscreen);
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (currentMode === "map") {
      e.preventDefault();
      exitMapFullscreen();
    } else if (currentMode === "dashboard") {
      e.preventDefault();
      exitAllFullscreen();
    }
  });

  document.addEventListener("fullscreenchange", handleNativeFullscreenChange);
  document.addEventListener("webkitfullscreenchange", handleNativeFullscreenChange);
  document.addEventListener("MSFullscreenChange", handleNativeFullscreenChange);

  applyMode("normal");
})();
