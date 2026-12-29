import type { Game2State } from './types';

interface GridCache {
  seed: string;
  version: number;
  shIntact: boolean;
  w: number;
  h: number;
  blocked: Uint8Array;
}

let cachedGrid: GridCache | null = null;

function getWalkabilityGrid(state: Game2State): Uint8Array {
  const shIntact = state.safeHouse.durability > 0;
  const ver = (state as { obstacleVersion?: number }).obstacleVersion ?? 0;
  if (
    cachedGrid &&
    cachedGrid.seed === state.seed &&
    cachedGrid.version === ver &&
    cachedGrid.shIntact === shIntact &&
    cachedGrid.w === state.mapTilesW &&
    cachedGrid.h === state.mapTilesH
  ) {
    return cachedGrid.blocked;
  }

  const W = state.mapTilesW;
  const H = state.mapTilesH;
  const T = state.tileSize;
  const blocked = new Uint8Array(W * H);

  // Outer border tiles blocked
  for (let x = 0; x < W; x++) {
    blocked[x] = 1;
    blocked[(H - 1) * W + x] = 1;
  }
  for (let y = 0; y < H; y++) {
    blocked[y * W] = 1;
    blocked[y * W + (W - 1)] = 1;
  }

  const markRect = (rx: number, ry: number, rw: number, rh: number, pad = 2) => {
    const c0 = Math.max(0, Math.floor((rx - pad) / T));
    const c1 = Math.min(W - 1, Math.floor((rx + rw + pad) / T));
    const r0 = Math.max(0, Math.floor((ry - pad) / T));
    const r1 = Math.min(H - 1, Math.floor((ry + rh + pad) / T));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        // Only mark cell blocked if obstacle meaningfully overlaps the tile interior
        const tx0 = c * T + 6;
        const ty0 = r * T + 6;
        const tx1 = (c + 1) * T - 6;
        const ty1 = (r + 1) * T - 6;
        if (rx < tx1 && rx + rw > tx0 && ry < ty1 && ry + rh > ty0) {
          blocked[r * W + c] = 1;
        }
      }
    }
  };

  for (const o of state.obstacles) {
    if (o.kind === 'wall' || o.kind === 'fence') {
      // Thin edge walls sit on tile boundaries; handled via edge blocking below!
      if (o.w > 18 && o.h > 18) {
        markRect(o.x, o.y, o.w, o.h, 2);
      }
    } else {
      markRect(o.x, o.y, o.w, o.h, 2);
    }
  }

  if (shIntact) {
    const sh = state.safeHouse;
    markRect(sh.x - 4, sh.y - 4, sh.w + 8, sh.h + 18, 0);
  }

  cachedGrid = { seed: state.seed, version: ver, shIntact, w: W, h: H, blocked };
  return blocked;
}

/**
 * Checks whether moving directly between two adjacent tile centers crosses any thin wall/fence obstacle.
 */
function edgeBlockedByWall(state: Game2State, x1: number, y1: number, x2: number, y2: number): boolean {
  const minX = Math.min(x1, x2) - 4;
  const maxX = Math.max(x1, x2) + 4;
  const minY = Math.min(y1, y2) - 4;
  const maxY = Math.max(y1, y2) + 4;
  for (const o of state.obstacles) {
    if (o.kind !== 'wall' && o.kind !== 'fence') continue;
    if (o.x + o.w < minX || o.x > maxX || o.y + o.h < minY || o.y > maxY) continue;
    // Segment vs AABB slab check
    const dx = x2 - x1;
    const dy = y2 - y1;
    let tMin = 0;
    let tMax = 1;
    if (Math.abs(dx) < 1e-6) {
      if (x1 < o.x - 6 || x1 > o.x + o.w + 6) continue;
    } else {
      let tx1 = (o.x - 6 - x1) / dx;
      let tx2 = (o.x + o.w + 6 - x1) / dx;
      if (tx1 > tx2) {
        const tmp = tx1;
        tx1 = tx2;
        tx2 = tmp;
      }
      tMin = Math.max(tMin, tx1);
      tMax = Math.min(tMax, tx2);
      if (tMin > tMax) continue;
    }
    if (Math.abs(dy) < 1e-6) {
      if (y1 < o.y - 6 || y1 > o.y + o.h + 6) continue;
    } else {
      let ty1 = (o.y - 6 - y1) / dy;
      let ty2 = (o.y + o.h + 6 - y1) / dy;
      if (ty1 > ty2) {
        const tmp = ty1;
        ty1 = ty2;
        ty2 = tmp;
      }
      tMin = Math.max(tMin, ty1);
      tMax = Math.min(tMax, ty2);
      if (tMin > tMax) continue;
    }
    if (tMax >= tMin) return true;
  }
  return false;
}

/**
 * Fast bounded tile A* pathfinder for zombies.
 * Routes cleanly around rocks, trees, wrecked cars, AND around house walls through open doorways!
 */
export function findZombiePath(
  state: Game2State,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number
): Array<{ x: number; y: number }> {
  const W = state.mapTilesW;
  const H = state.mapTilesH;
  const T = state.tileSize;
  const blocked = getWalkabilityGrid(state);

  const sc = Math.max(1, Math.min(W - 2, Math.floor(startX / T)));
  const sr = Math.max(1, Math.min(H - 2, Math.floor(startY / T)));
  const gc = Math.max(1, Math.min(W - 2, Math.floor(goalX / T)));
  const gr = Math.max(1, Math.min(H - 2, Math.floor(goalY / T)));

  if (sc === gc && sr === gr) return [{ x: goalX, y: goalY }];

  const startKey = sr * W + sc;
  const goalKey = gr * W + gc;

  const gScore = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const closed = new Set<number>();
  const open: Array<{ key: number; f: number; c: number; r: number }> = [];

  const hFunc = (c: number, r: number) => Math.abs(c - gc) + Math.abs(r - gr);
  gScore.set(startKey, 0);
  open.push({ key: startKey, f: hFunc(sc, sr), c: sc, r: sr });

  const dirs: Array<[number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [1, -1, 1.414],
    [-1, 1, 1.414],
    [-1, -1, 1.414],
  ];

  let expansions = 0;
  const MAX_EXPANSIONS = 320;
  let bestKey = startKey;
  let bestH = hFunc(sc, sr);

  while (open.length > 0 && expansions < MAX_EXPANSIONS) {
    // Pop lowest f-score
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const cur = open[bestIdx];
    open[bestIdx] = open[open.length - 1];
    open.pop();

    if (closed.has(cur.key)) continue;
    closed.add(cur.key);
    expansions++;

    const curH = hFunc(cur.c, cur.r);
    if (curH < bestH) {
      bestH = curH;
      bestKey = cur.key;
    }
    if (cur.key === goalKey) {
      bestKey = goalKey;
      break;
    }

    const curG = gScore.get(cur.key) ?? 0;
    const curPx = cur.c * T + T / 2;
    const curPy = cur.r * T + T / 2;

    for (const [dc, dr, cost] of dirs) {
      const nc = cur.c + dc;
      const nr = cur.r + dr;
      if (nc <= 0 || nc >= W - 1 || nr <= 0 || nr >= H - 1) continue;
      if (Math.abs(nc - sc) > 22 || Math.abs(nr - sr) > 22) continue;

      const nKey = nr * W + nc;
      if (closed.has(nKey)) continue;
      if (nKey !== goalKey && blocked[nKey]) continue;

      // Prevent diagonal corner-cutting through solid cells
      if (dc !== 0 && dr !== 0) {
        if (blocked[cur.r * W + nc] || blocked[nr * W + cur.c]) continue;
      }

      const nPx = nc * T + T / 2;
      const nPy = nr * T + T / 2;
      if (edgeBlockedByWall(state, curPx, curPy, nPx, nPy)) continue;

      const tentG = curG + cost;
      const prevG = gScore.get(nKey);
      if (prevG === undefined || tentG < prevG) {
        gScore.set(nKey, tentG);
        cameFrom.set(nKey, cur.key);
        open.push({ key: nKey, f: tentG + hFunc(nc, nr), c: nc, r: nr });
      }
    }
  }

  if (bestKey === startKey) return [];

  const rev: Array<{ x: number; y: number }> = [];
  let trace: number | undefined = bestKey;
  while (trace !== undefined && trace !== startKey) {
    const tr = Math.floor(trace / W);
    const tc = trace % W;
    rev.push({ x: tc * T + T / 2, y: tr * T + T / 2 });
    trace = cameFrom.get(trace);
  }
  rev.reverse();
  if (bestKey === goalKey && rev.length > 0) {
    rev[rev.length - 1] = { x: goalX, y: goalY };
  }
  return rev;
}
