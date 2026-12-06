(() => {
  "use strict";

  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const std = { b: range(0, 35), t: range(0, 35).reverse() };

  const WORLD_SCALE = 18;

  // Geometry is copied from the legacy top-down prototype. Do not change it
  // without also updating backend ParkingService and Digital_Twin.html.
  window.PARKING_CFG = {
    worldScale: WORLD_SCALE,
    floorW: 64,
    floorD: 46,
    mainHalfX: 26.9,
    laneW: 5,
    blockH: 4.8,
    slotW: 1.2,
    slotD: 2.4,
    colMin: -3,
    colCount: 42,
    pillarEvery: 6,
    pillarMin: 0,
    pillarMax: 36,
    rampX: 29.3,
    rampW: 4.8,
    blocks: ["D", "C", "B", "A"],
    laneDir: [0, Math.PI, 0, Math.PI, 0],
    colors: {
      bg: "#0b1220",
      floor: "#16233a",
      yellow: "#e2bd3a",
      arrow: "#facc15",
      availFill: "rgba(34, 197, 94, 0.48)",
      availStroke: "#22c55e",
      occFill: "rgba(239, 68, 68, 0.62)",
      occStroke: "#ef4444",
      idleFill: "rgba(100, 116, 139, 0.38)",
      idleStroke: "#64748b",
      pillar: "#334155",
      pillarCap: "#0f172a",
      fence: "#94a3b8",
      gap: "rgba(71, 85, 105, 0.7)",
      label: "#e2e8f0",
    },
    layout: {
      A: { span: [-3, 36], bottom: range(-3, 35), top: range(-3, 35).reverse(), gaps: [] },
      B: { span: [0, 36], bottom: std.b, top: std.t, gaps: [] },
      C: { span: [0, 36], bottom: std.b, top: std.t, gaps: [] },
      D: {
        span: [0, 39],
        bottom: [...range(0, 31), ...range(36, 38)],
        top: [...range(36, 38).reverse(), ...range(0, 31).reverse()],
        gaps: range(32, 35),
      },
    },
  };
})();
