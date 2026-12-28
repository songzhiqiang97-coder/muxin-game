import type { WorldObstacle } from '../core/types';

export interface VisPoint {
  x: number;
  y: number;
}

interface Seg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Computes an exact 2D raycast visibility polygon from (originX, originY) blocked by solid walls (`kind === 'wall'`).
 * - Safe-house south doorway and house exterior/interior doorways have NO wall obstacle, so rays pass cleanly through them.
 * - Balcony railings use `kind === 'fence'`, so vision passes freely over balcony railings.
 * - Each ray hit extends a tiny 3px into the 10-16px wall thickness so visible wall faces stay lit without leaking past walls.
 */
export function computeVisibilityPolygon(
  originX: number,
  originY: number,
  obstacles: WorldObstacle[],
  viewLeft: number,
  viewTop: number,
  viewRight: number,
  viewBottom: number
): VisPoint[] {
  const pad = 40;
  const minX = viewLeft - pad;
  const minY = viewTop - pad;
  const maxX = viewRight + pad;
  const maxY = viewBottom + pad;

  const segs: Seg[] = [
    { x1: minX, y1: minY, x2: maxX, y2: minY },
    { x1: maxX, y1: minY, x2: maxX, y2: maxY },
    { x1: maxX, y1: maxY, x2: minX, y2: maxY },
    { x1: minX, y1: maxY, x2: minX, y2: minY },
  ];

  const angles: number[] = [];
  const addVertexAngle = (vx: number, vy: number) => {
    const a = Math.atan2(vy - originY, vx - originX);
    angles.push(a - 0.00025, a, a + 0.00025);
  };

  // Add viewport corners
  addVertexAngle(minX, minY);
  addVertexAngle(maxX, minY);
  addVertexAngle(maxX, maxY);
  addVertexAngle(minX, maxY);

  const hSegs: Array<{ y: number; x0: number; x1: number }> = [];
  const vSegs: Array<{ x: number; y0: number; y1: number }> = [];

  // Collect visible-range solid wall segments & their corner angles
  for (const o of obstacles) {
    if (o.kind !== 'wall') continue;
    if (o.x + o.w < minX || o.x > maxX || o.y + o.h < minY || o.y > maxY) continue;

    const x0 = o.x;
    const y0 = o.y;
    const x1 = o.x + o.w;
    const y1 = o.y + o.h;

    segs.push(
      { x1: x0, y1: y0, x2: x1, y2: y0 },
      { x1: x1, y1: y0, x2: x1, y2: y1 },
      { x1: x1, y1: y1, x2: x0, y2: y1 },
      { x1: x0, y1: y1, x2: x0, y2: y0 }
    );
    hSegs.push({ y: y0, x0, x1 }, { y: y1, x0, x1 });
    vSegs.push({ x: x0, y0, y1 }, { x: x1, y0, y1 });

    addVertexAngle(x0, y0);
    addVertexAngle(x1, y0);
    addVertexAngle(x1, y1);
    addVertexAngle(x0, y1);
  }

  // Include every horizontal-x-vertical wall intersection (inner 90-degree room corners!)
  for (let i = 0; i < hSegs.length; i++) {
    const h = hSegs[i];
    for (let j = 0; j < vSegs.length; j++) {
      const v = vSegs[j];
      if (v.x >= h.x0 - 0.5 && v.x <= h.x1 + 0.5 && h.y >= v.y0 - 0.5 && h.y <= v.y1 + 0.5) {
        addVertexAngle(v.x, h.y);
      }
    }
  }

  const hits: Array<{ angle: number; x: number; y: number }> = [];
  const WALL_PEEK = 3.2; // strictly smaller than WALL_THICK (10px) -> reveals front wall face without leaking behind!

  for (let i = 0; i < angles.length; i++) {
    const angle = angles[i];
    const rdx = Math.cos(angle);
    const rdy = Math.sin(angle);

    let closestT = Infinity;
    for (let j = 0; j < segs.length; j++) {
      const s = segs[j];
      const sdx = s.x2 - s.x1;
      const sdy = s.y2 - s.y1;
      const denom = rdx * sdy - rdy * sdx;
      if (Math.abs(denom) < 1e-9) continue;

      const qpx = s.x1 - originX;
      const qpy = s.y1 - originY;
      const t = (qpx * sdy - qpy * sdx) / denom;
      if (t < 0 || t >= closestT) continue;

      const u = (qpx * rdy - qpy * rdx) / denom;
      if (u >= -1e-6 && u <= 1 + 1e-6) {
        closestT = t;
      }
    }

    if (closestT < Infinity) {
      const dist = closestT + WALL_PEEK;
      hits.push({
        angle,
        x: originX + rdx * dist,
        y: originY + rdy * dist,
      });
    }
  }

  hits.sort((a, b) => a.angle - b.angle);
  return hits.map((h) => ({ x: h.x, y: h.y }));
}
