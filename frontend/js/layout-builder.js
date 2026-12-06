(() => {
  "use strict";

  const cfg = window.PARKING_CFG;
  const colEdge = (c) => -cfg.slotW * cfg.colCount / 2 + (c - cfg.colMin) * cfg.slotW;
  const zTop = -(5 * cfg.laneW + 4 * cfg.blockH) / 2;
  const laneCenterZ = (k) => zTop + (cfg.laneW + cfg.blockH) * k + cfg.laneW / 2;
  const blockCenterZ = (k) => zTop + (cfg.laneW + cfg.blockH) * k + cfg.laneW + cfg.blockH / 2;

  function buildParkingLayout() {
    const slots = [];
    const pillars = [];
    const gaps = [];
    const slotLines = [];
    const lanes = [];

    cfg.blocks.forEach((letter, k) => {
      const cz = blockCenterZ(k);
      const L = cfg.layout[letter];
      const w = cfg.slotW;

      // All blocks share the same structural pillar grid. This removes the
      // stray A36/D39 end markers while keeping real columns 0..36.
      const edges = [];
      for (let e = cfg.pillarMin; e <= cfg.pillarMax; e += cfg.pillarEvery) {
        edges.push(e);
      }

      edges.forEach((e) => {
        pillars.push({ x: colEdge(e), z: cz });
      });

      [
        ["bottom", 1],
        ["top", -1],
      ].forEach(([row, dir]) => {
        const zFar = cz + dir * cfg.slotD;
        const zMid = cz + dir * (cfg.slotD / 2);

        L[row].forEach((c, i) => {
          const xl = colEdge(c);
          const x = xl + w / 2;
          const xa = xl + 0.1;
          const xb = xl + w - 0.1;

          slotLines.push(
            { x1: xa, z1: cz, x2: xa, z2: zFar },
            { x1: xb, z1: cz, x2: xb, z2: zFar },
            { x1: xa, z1: cz, x2: xb, z2: cz }
          );

          const num = (row === "bottom" ? 0 : L.bottom.length) + i + 1;
          slots.push({
            id: `${letter}${num}`,
            block: letter,
            status: "Available",
            x,
            z: zMid,
            w: cfg.slotW * 0.82,
            d: cfg.slotD * 0.86,
          });
        });

        L.gaps.forEach((c) => {
          gaps.push({
            x: colEdge(c) + w / 2,
            z: zMid,
            w: w * 0.92,
            d: cfg.slotD * 0.92,
          });
        });
      });
    });

    cfg.laneDir.forEach((ang, k) => {
      const lz = laneCenterZ(k);
      const arrows = [];
      for (let x = -24; x <= 24; x += 12) {
        arrows.push({ x, z: lz, angle: ang });
      }
      lanes.push({ z: lz, angle: ang, arrows });
    });

    return {
      slots,
      pillars,
      gaps,
      slotLines,
      lanes,
      ramps: [
        { x: -cfg.rampX, z: 0, w: cfg.rampW, h: cfg.floorD, dir: -1 },
        { x: cfg.rampX, z: 0, w: cfg.rampW, h: cfg.floorD, dir: 1 },
      ],
    };
  }

  window.buildParkingLayout = buildParkingLayout;
})();
