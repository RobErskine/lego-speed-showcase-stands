// Parametric display stand. Units are millimetres, Z is up.
//
// Looking at the stand from the front (the name wall, at y = 0):
//   x runs along the car's length, y runs toward the back, z is up.
// The platform is one tilted plane, lowest at the front corner of the low end.
// Everything is built with the low end on the left and mirrored at the end if
// the low end should be on the right; only the lettering is placed afterwards
// so it never comes out mirrored.

import { measureText, textContours } from './text.js';

export const PARAMS = {
  text:      { type: 'text', def: 'Bugatti Vision GT', max: 40 },
  font:      { type: 'text', def: 'russo-one', max: 40 },
  textStyle: { type: 'enum', def: 'raised', options: ['raised', 'engraved'] },
  textAuto:  { type: 'bool', def: true },
  textSize:  { type: 'number', def: 10, min: 3, max: 30, step: 0.5 },
  textDepth: { type: 'number', def: 0.8, min: 0.4, max: 1.6, step: 0.1 },
  textSlope: { type: 'bool', def: true },
  textPos:   { type: 'number', def: 100, min: 0, max: 100, step: 1 },
  carLength: { type: 'number', def: 140, min: 100, max: 220, step: 1 },
  carWidth:  { type: 'number', def: 80, min: 55, max: 100, step: 1 },
  pitch:     { type: 'number', def: 10, min: 0, max: 25, step: 0.5 },
  roll:      { type: 'number', def: 12, min: 0, max: 30, step: 0.5 },
  base:      { type: 'number', def: 4, min: 4, max: 20, step: 0.5 },
  lipHeight: { type: 'number', def: 4, min: 0, max: 10, step: 0.5 },
  lowEnd:    { type: 'enum', def: 'left', options: ['left', 'right'] },
  driver:    { type: 'bool', def: true },
  driverPos: { type: 'number', def: 0, min: 0, max: 100, step: 1 },
  studFit:   { type: 'number', def: 0, min: -0.2, max: 0.2, step: 0.05 },
  ghost:     { type: 'bool', def: true },
};

const LIP_THICKNESS = 3;    // rail along the two downhill edges
const CAR_SLACK = 4;        // spare platform beyond the car on the uphill sides
const TEXT_MARGIN = 2;      // clear space kept around the lettering
const MIN_EM = 1;           // below this the lettering is dropped
const SMALL_CAP = 4;        // cap height below which lettering prints poorly

// The driver's 1x2 plate, in standard brick dimensions.
const STUD_PITCH = 8;
const STUD_DIAMETER = 4.8;
const STUD_HEIGHT = 1.7;
const TAB_WIDTH = 2 * STUD_PITCH;
const TAB_DEPTH = STUD_PITCH;
const TAB_HEIGHT = 3.2;
const TAB_GAP = 2;          // space between the driver's back and the name wall

// Accepts raw values (for example strings from the URL) and returns a complete,
// in-range parameter set.
export function normalizeParams(raw = {}) {
  const out = {};
  for (const [key, spec] of Object.entries(PARAMS)) {
    const v = raw[key];
    let value = spec.def;
    if (v !== undefined && v !== null) {
      if (spec.type === 'number') {
        const n = typeof v === 'number' ? v : parseFloat(v);
        if (Number.isFinite(n)) value = Math.min(spec.max, Math.max(spec.min, n));
      } else if (spec.type === 'bool') {
        if (v === true || v === '1' || v === 'true') value = true;
        else if (v === false || v === '0' || v === 'false') value = false;
      } else if (spec.type === 'enum') {
        if (spec.options.includes(v)) value = v;
      } else {
        value = String(v).slice(0, spec.max);
      }
    }
    out[key] = value;
  }
  return out;
}

function layout(p) {
  const pitchRad = (p.pitch * Math.PI) / 180;
  const tp = Math.tan(pitchRad);
  const tr = Math.tan((p.roll * Math.PI) / 180);
  return {
    Lx: p.carLength + CAR_SLACK + LIP_THICKNESS,
    Ly: p.carWidth + CAR_SLACK + LIP_THICKNESS,
    pitchRad,
    tp,
    tr,
    wallLow: p.base + p.lipHeight, // height of the name wall at the low end
    zTop: (x, y) => p.base + x * tp + y * tr,
  };
}

// Finds where the lettering goes on the name wall. The wall is a trapezoid:
// flat bottom, top edge rising from wallLow at the low end. Works with the low
// end on the left; the caller mirrors the result if needed.
function fitText(g, m, p) {
  const s = Math.sin(g.pitchRad);
  const c = Math.cos(g.pitchRad);
  const M = TEXT_MARGIN;

  // For an em size, the range of start positions that keep the text box on
  // the wall, or null if it cannot fit anywhere.
  const range = (em) => {
    const W = m.width * em;
    const H = m.height * em;
    let lo;
    let hi;
    if (p.textSlope) {
      // Box hangs M below the top edge, parallel to it; position is measured
      // along the edge.
      lo = (M * (1 - s)) / c;
      if (s > 1e-6) lo = Math.max(lo, ((M + H) * c + M - g.wallLow) / s);
      else if (g.wallLow - 2 * M < H) return null;
      hi = (g.Lx - M - (M + H) * s) / c - W;
    } else {
      // Box sits level, M above the bottom; position is its left edge.
      lo = M;
      const rise = M / c + M + H - g.wallLow;
      if (g.tp > 1e-6) lo = Math.max(lo, rise / g.tp);
      else if (rise > 0) return null;
      hi = g.Lx - M - W;
    }
    return hi >= lo ? { lo, hi, W, H } : null;
  };

  let fits = 0;
  let over = 400;
  for (let i = 0; i < 40; i++) {
    const mid = (fits + over) / 2;
    if (range(mid)) fits = mid; else over = mid;
  }
  if (fits < MIN_EM) return null;

  let em = fits;
  let limited = false;
  if (!p.textAuto) {
    const wanted = p.textSize / m.cap;
    if (wanted <= fits) em = wanted; else limited = true;
  }
  const r = range(em);
  const start = r.lo + (p.textPos / 100) * (r.hi - r.lo);
  const flip = p.lowEnd === 'right';

  // Bottom-left corner of the text box on the wall (x along, z up) and the
  // angle of its baseline.
  let x;
  let z;
  let angle;
  if (p.textSlope) {
    const v = M + r.H;
    const u = flip ? start + r.W : start;
    const px = u * c + v * s;
    z = g.wallLow + u * s - v * c;
    x = flip ? g.Lx - px : px;
    angle = flip ? -p.pitch : p.pitch;
  } else {
    x = flip ? g.Lx - start - r.W : start;
    z = M;
    angle = 0;
  }
  return { em, x, z, angle, limited, capHeight: m.cap * em };
}

const normalize = (v) => {
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
};

// Builds the stand. `wasm` is the initialised manifold-3d module and `font` an
// opentype.js font (or null for no lettering). Returns the triangle mesh plus
// some facts about it for the page to show.
export function buildStand(wasm, params, font) {
  const { Manifold, CrossSection } = wasm;
  const p = normalizeParams(params);
  const g = layout(p);
  const flip = p.lowEnd === 'right';
  const mirrorX = (x) => (flip ? g.Lx - x : x);

  // Manifold objects live in WASM memory and must be freed by hand.
  const bin = [];
  const keep = (obj) => { bin.push(obj); return obj; };

  try {
    // Block under the platform, taken up to the top of the lips everywhere...
    const column = (x, y, zLow, zHigh) => [[x, y, zLow], [x, y, zHigh]];
    const blockPts = [];
    for (const [x, y] of [[0, 0], [g.Lx, 0], [g.Lx, g.Ly], [0, g.Ly]]) {
      blockPts.push(...column(x, y, 0, g.zTop(x, y) + p.lipHeight));
    }
    let solid = keep(Manifold.hull(blockPts));

    // ...then cut back down to the platform inside the two downhill lips.
    if (p.lipHeight > 0) {
      const over = 5;
      const cutPts = [];
      for (const [x, y] of [
        [LIP_THICKNESS, LIP_THICKNESS], [g.Lx + over, LIP_THICKNESS],
        [g.Lx + over, g.Ly + over], [LIP_THICKNESS, g.Ly + over],
      ]) {
        cutPts.push(...column(x, y, g.zTop(x, y), g.zTop(x, y) + p.lipHeight + over));
      }
      solid = keep(solid.subtract(keep(Manifold.hull(cutPts))));
    }

    // Driver's plate at the foot of the name wall.
    let driverSpot = null;
    if (p.driver) {
      const tx = (p.driverPos / 100) * (g.Lx - TAB_WIDTH);
      const depth = TAB_GAP + TAB_DEPTH;
      const overlap = 0.5;
      const parts = [solid];
      parts.push(keep(keep(Manifold.cube([TAB_WIDTH, depth + overlap, TAB_HEIGHT]))
        .translate([tx, -depth, 0])));
      const radius = (STUD_DIAMETER + p.studFit) / 2;
      const studY = -depth + TAB_DEPTH / 2;
      for (let i = 0; i < 2; i++) {
        parts.push(keep(keep(Manifold.cylinder(STUD_HEIGHT + overlap, radius, radius, 48))
          .translate([tx + STUD_PITCH * (i + 0.5), studY, TAB_HEIGHT - overlap])));
      }
      solid = keep(Manifold.union(parts));
      driverSpot = [mirrorX(tx + TAB_WIDTH / 2), studY, TAB_HEIGHT];
    }

    if (flip) solid = keep(keep(solid.mirror([1, 0, 0])).translate([g.Lx, 0, 0]));

    // Lettering on the name wall.
    const text = { shown: false, capHeight: 0, limited: false, small: false, noRoom: false };
    const metrics = font && p.text.trim() ? measureText(font, p.text) : null;
    if (metrics) {
      const fit = fitText(g, metrics, p);
      const contours = fit ? textContours(font, p.text, fit.em, metrics) : [];
      if (contours.length) {
        const outline = keep(keep(keep(CrossSection.nonZero(contours))
          .rotate(fit.angle)).translate([fit.x, fit.z]));
        const raised = p.textStyle === 'raised';
        const overlap = raised ? 0.3 : 1;
        // Extruded along +z, then stood up so it runs from the wall toward the viewer.
        const slab = keep(keep(keep(outline.extrude(p.textDepth + overlap))
          .rotate([90, 0, 0])).translate([0, raised ? overlap : p.textDepth, 0]));
        solid = keep(raised ? solid.add(slab) : solid.subtract(slab));
        text.shown = true;
        text.capHeight = fit.capHeight;
        text.limited = fit.limited;
        text.small = fit.capHeight < SMALL_CAP;
      } else {
        text.noRoom = true;
      }
    }

    const status = solid.status();
    if (status !== 'NoError') throw new Error(`Geometry error: ${status}`);
    const mesh = solid.getMesh();
    const stride = mesh.numProp;
    const positions = new Float32Array(mesh.numVert * 3);
    for (let i = 0; i < mesh.numVert; i++) {
      positions[i * 3] = mesh.vertProperties[i * stride];
      positions[i * 3 + 1] = mesh.vertProperties[i * stride + 1];
      positions[i * 3 + 2] = mesh.vertProperties[i * stride + 2];
    }
    const box = solid.boundingBox();

    // Where the car sits: origin at the low front corner of the platform, ex
    // up the slope along the car, ey across it, ez out of the platform.
    const carFrame = {
      origin: [mirrorX(LIP_THICKNESS), LIP_THICKNESS, g.zTop(LIP_THICKNESS, LIP_THICKNESS)],
      ex: normalize([flip ? -1 : 1, 0, g.tp]),
      ey: normalize([0, 1, g.tr]),
      ez: normalize([flip ? g.tp : -g.tp, -g.tr, 1]),
    };

    return {
      positions,
      triangles: Uint32Array.from(mesh.triVerts),
      info: {
        params: p,
        min: [...box.min],
        max: [...box.max],
        size: [box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]],
        footprint: [g.Lx, g.Ly],
        volume: solid.volume(),
        genus: solid.genus(),
        text,
        carFrame,
        driverSpot,
      },
    };
  } finally {
    for (const obj of bin) obj.delete();
  }
}
