// Turns a string and an opentype.js font into flat 2D outlines, in millimetres.

import opentype from '../vendor/opentype/opentype.module.js';

export function parseFont(arrayBuffer) {
  return opentype.parse(arrayBuffer);
}

export async function fetchFont(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load font (${res.status})`);
  return parseFont(await res.arrayBuffer());
}

// Cap height as a fraction of the em size.
function capHeight(font) {
  const os2 = font.tables.os2;
  if (os2 && os2.sCapHeight > 0) return os2.sCapHeight / font.unitsPerEm;
  const bb = font.charToGlyph('H').getBoundingBox();
  if (bb.y2 > 0) return bb.y2 / font.unitsPerEm;
  return 0.7;
}

// Measures the text at an em size of 1. The box always spans at least
// baseline to cap height, so the lettering does not jump in size as you type;
// descenders and tall glyphs extend it. Returns null if nothing would be drawn.
export function measureText(font, text) {
  const path = font.getPath(text, 0, 0, 1);
  if (!path.commands.length) return null;
  const bb = path.getBoundingBox(); // y points down here
  const width = bb.x2 - bb.x1;
  if (!(width > 0)) return null;
  const cap = capHeight(font);
  const top = Math.max(-bb.y1, cap);
  const bottom = Math.min(-bb.y2, 0);
  return { left: bb.x1, bottom, width, height: top - bottom, cap };
}

const SEGMENT_MM = 0.35;
const MAX_SEGMENTS = 24;

function steps(length) {
  return Math.max(2, Math.min(MAX_SEGMENTS, Math.ceil(length / SEGMENT_MM)));
}

function flatten(commands) {
  const contours = [];
  let cur = null;
  let x = 0;
  let y = 0;
  const begin = () => { if (!cur) cur = [[x, y]]; };
  for (const c of commands) {
    switch (c.type) {
      case 'M':
        if (cur) contours.push(cur);
        cur = [[c.x, c.y]];
        x = c.x; y = c.y;
        break;
      case 'L':
        begin();
        cur.push([c.x, c.y]);
        x = c.x; y = c.y;
        break;
      case 'Q': {
        begin();
        const n = steps(Math.hypot(c.x1 - x, c.y1 - y) + Math.hypot(c.x - c.x1, c.y - c.y1));
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const m = 1 - t;
          cur.push([
            m * m * x + 2 * m * t * c.x1 + t * t * c.x,
            m * m * y + 2 * m * t * c.y1 + t * t * c.y,
          ]);
        }
        x = c.x; y = c.y;
        break;
      }
      case 'C': {
        begin();
        const n = steps(
          Math.hypot(c.x1 - x, c.y1 - y) +
          Math.hypot(c.x2 - c.x1, c.y2 - c.y1) +
          Math.hypot(c.x - c.x2, c.y - c.y2));
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const m = 1 - t;
          cur.push([
            m * m * m * x + 3 * m * m * t * c.x1 + 3 * m * t * t * c.x2 + t * t * t * c.x,
            m * m * m * y + 3 * m * m * t * c.y1 + 3 * m * t * t * c.y2 + t * t * t * c.y,
          ]);
        }
        x = c.x; y = c.y;
        break;
      }
      case 'Z':
        if (cur) contours.push(cur);
        cur = null;
        break;
    }
  }
  if (cur) contours.push(cur);
  return contours;
}

function area(points) {
  let a = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    a += points[j][0] * points[i][1] - points[i][0] * points[j][1];
  }
  return a / 2;
}

// Outlines for the text at the given em size (mm), y pointing up, shifted so
// the measured box has its bottom-left corner at the origin.
export function textContours(font, text, em, metrics) {
  const path = font.getPath(text, 0, 0, em);
  const dx = -metrics.left * em;
  const dy = -metrics.bottom * em;
  const out = [];
  for (const raw of flatten(path.commands)) {
    const pts = [];
    for (const [px, py] of raw) {
      const x = px + dx;
      const y = -py + dy;
      const last = pts[pts.length - 1];
      if (last && Math.abs(last[0] - x) < 1e-6 && Math.abs(last[1] - y) < 1e-6) continue;
      pts.push([x, y]);
    }
    if (pts.length > 1) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (Math.abs(first[0] - last[0]) < 1e-6 && Math.abs(first[1] - last[1]) < 1e-6) pts.pop();
    }
    if (pts.length >= 3 && Math.abs(area(pts)) > 1e-6) out.push(pts);
  }
  return out;
}
