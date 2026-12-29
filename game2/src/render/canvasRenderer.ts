import { getGame2Config } from '../core/config';
import { hasWallLineOfSight, isNightTime } from '../core/engine';
import { getActiveMainHandItem } from '../core/items';
import type { Game2State, HouseRoom, SafeHouseState, VillageHouse } from '../core/types';
import {
  drawCompanionDog,
  drawPlayerModel,
  drawRemotePlayerModel,
  drawZombieModel,
  getItemTextureImage,
  getRealisticAsset,
} from './sprites';

let _groundPat: CanvasPattern | null = null;
let _brickPat: CanvasPattern | null = null;
let _floorPat: CanvasPattern | null = null;
function _getPat(ctx: CanvasRenderingContext2D, key: 'ground' | 'brickWall' | 'houseFloor'): CanvasPattern | null {
  const img = getRealisticAsset(key);
  if (!img) return null;
  if (key === 'ground') return _groundPat ?? (_groundPat = ctx.createPattern(img, 'repeat'));
  if (key === 'brickWall') return _brickPat ?? (_brickPat = ctx.createPattern(img, 'repeat'));
  return _floorPat ?? (_floorPat = ctx.createPattern(img, 'repeat'));
}
function _drawBrickWall(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const pat = _getPat(ctx, 'brickWall');
  ctx.fillStyle = 'rgba(0,0,0,0.44)';
  ctx.fillRect(x + 5, y + 6, w, h);
  ctx.fillStyle = '#4e463f';
  ctx.fillRect(x, y, w, h);
  if (pat) {
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = pat;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(18,16,14,0.68)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(x, y, w, h);
}
import { computeVisibilityPolygon } from './visibility';

export interface CameraProjection {
  camX: number;
  camY: number;
}

// Smooth per-room & safe-house roof fade state (0 = peeled away, 1 = roof closed)
const roofAlphaMap = new Map<string, number>();

function stepRoofAlpha(key: string, target: number): number {
  const prev = roofAlphaMap.get(key);
  if (prev === undefined) {
    roofAlphaMap.set(key, target);
    return target;
  }
  const next = prev + (target - prev) * 0.22;
  const clamped = Math.abs(next - target) < 0.015 ? target : next;
  roofAlphaMap.set(key, clamped);
  return clamped;
}

export function computeCamera(width: number, height: number, state: Game2State): CameraProjection {
  const worldW = state.mapTilesW * state.tileSize;
  const worldH = state.mapTilesH * state.tileSize;
  return {
    camX: Math.max(0, Math.min(worldW - width, state.player.x - width / 2)),
    camY: Math.max(0, Math.min(worldH - height, state.player.y - height / 2)),
  };
}

function pointInRoom(room: HouseRoom, x: number, y: number, pad = 0): boolean {
  return x >= room.x - pad && x <= room.x + room.w + pad && y >= room.y - pad && y <= room.y + room.h + pad;
}

function findPlayerHouse(state: Game2State): VillageHouse | null {
  const { x, y } = state.player;
  for (const hs of state.houses) {
    if (x < hs.x - 16 || x > hs.x + hs.w + 16 || y < hs.y - 16 || y > hs.y + hs.h + 16) continue;
    for (const room of hs.rooms) {
      if (room.kind === 'balcony') continue;
      if (pointInRoom(room, x, y, 2)) return hs;
    }
  }
  return null;
}

function pointInHouseSuite(hs: VillageHouse, x: number, y: number, pad = 2): boolean {
  if (x < hs.x - pad || x > hs.x + hs.w + pad || y < hs.y - pad || y > hs.y + hs.h + pad) return false;
  for (const room of hs.rooms) {
    if (pointInRoom(room, x, y, pad)) return true;
  }
  return false;
}

/**
 * Draws unmistakable top-down interior furniture for each room type (ZERO room text labels!).
 */
function drawRoomFurniture(ctx: CanvasRenderingContext2D, room: HouseRoom): void {
  const { x, y, w, h, kind } = room;

  if (kind === 'living') {
    const cx = x + w / 2;
    const cy = y + h / 2;

    // Woven living-room rug
    ctx.fillStyle = 'rgba(138, 102, 72, 0.36)';
    ctx.strokeStyle = 'rgba(180, 140, 102, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - 46, cy - 30, 92, 60, 6);
    ctx.fill();
    ctx.stroke();

    // 3-seat Sofa
    const sx = cx - 42;
    const sy = cy - 26;
    ctx.fillStyle = '#5b6770';
    ctx.strokeStyle = '#2c343a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(sx, sy, 22, 52, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#47525a';
    ctx.fillRect(sx + 1, sy + 2, 6, 48);
    ctx.fillStyle = '#6f7e8a';
    ctx.fillRect(sx + 8, sy + 4, 12, 14);
    ctx.fillRect(sx + 8, sy + 19, 12, 14);
    ctx.fillRect(sx + 8, sy + 34, 12, 14);

    // Coffee Table + teacup + magazine
    ctx.fillStyle = '#7c4d2b';
    ctx.strokeStyle = '#3f2310';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - 10, cy - 16, 28, 32, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(cx + 6, cy - 6, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(cx - 5, cy + 2, 9, 10);

    // Potted Green Plants
    const plants: Array<[number, number]> = [
      [x + 20, y + 20],
      [x + w - 20, y + h - 20],
    ];
    for (const [px, py] of plants) {
      ctx.fillStyle = '#9a4e2a';
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d6a36';
      for (let a = 0; a < 6; a++) {
        const ang = (a * Math.PI) / 3;
        ctx.beginPath();
        ctx.ellipse(px + Math.cos(ang) * 6, py + Math.sin(ang) * 6, 6, 3.2, ang, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (kind === 'master_bedroom' || kind === 'bedroom') {
    const isMaster = kind === 'master_bedroom';
    const bedW = isMaster ? 68 : 48;
    const bedH = isMaster ? 56 : 42;
    const bx = x + 16;
    const by = y + (isMaster ? 32 : 16);

    ctx.fillStyle = '#5c341d';
    ctx.strokeStyle = '#2d180c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bx, by, bedW, bedH, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isMaster ? '#7f3348' : '#3d5a73';
    ctx.beginPath();
    ctx.roundRect(bx + 18, by + 3, bedW - 21, bedH - 6, 4);
    ctx.fill();
    ctx.fillStyle = isMaster ? '#a14860' : '#527796';
    ctx.fillRect(bx + 18, by + 3, 9, bedH - 6);

    ctx.fillStyle = '#e5e7eb';
    if (isMaster) {
      ctx.beginPath();
      ctx.roundRect(bx + 4, by + 6, 12, 20, 3);
      ctx.roundRect(bx + 4, by + bedH - 26, 12, 20, 3);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.roundRect(bx + 4, by + 10, 12, bedH - 20, 3);
      ctx.fill();
    }

    // Nightstand + bedside lamp
    const nx = bx + 2;
    const ny = by + bedH + 6;
    if (ny + 18 < y + h - 8) {
      ctx.fillStyle = '#6b4226';
      ctx.strokeStyle = '#331d0e';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(nx, ny, 20, 18, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(nx + 10, ny + 9, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Double Wardrobe
    const ww = isMaster ? 54 : 42;
    const wh = 18;
    const wx = x + w - ww - 14;
    const wy = y + 12;
    ctx.fillStyle = '#4e3322';
    ctx.strokeStyle = '#26170e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(wx, wy, ww, wh, 3);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#26170e';
    ctx.beginPath();
    ctx.moveTo(wx + ww / 2, wy + 2);
    ctx.lineTo(wx + ww / 2, wy + wh - 2);
    ctx.stroke();
    ctx.fillStyle = '#d4af37';
    ctx.fillRect(wx + ww / 2 - 4, wy + wh - 5, 2, 3);
    ctx.fillRect(wx + ww / 2 + 2, wy + wh - 5, 2, 3);
    return;
  }

  if (kind === 'kitchen') {
    const cw = Math.min(w - 22, 86);
    const ch = 22;
    const kx = x + 11;
    const ky = y + 11;

    ctx.fillStyle = '#52595d';
    ctx.strokeStyle = '#262b2d';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(kx, ky, cw, ch, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1e2426';
    ctx.fillRect(kx + 6, ky + 3, 36, ch - 6);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(kx + 16, ky + ch / 2, 5.5, 0, Math.PI * 2);
    ctx.arc(kx + 32, ky + ch / 2, 5.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(kx + 16, ky + ch / 2, 4, 0, Math.PI * 2);
    ctx.fill();

    if (cw >= 68) {
      ctx.fillStyle = '#94a3b8';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(kx + cw - 28, ky + 4, 22, ch - 8, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(kx + cw - 17, ky + ch / 2, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (h >= 120) {
      ctx.fillStyle = '#6b4f3a';
      ctx.strokeStyle = '#36261a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(x + 14, y + h - 34, 34, 20, 3);
      ctx.fill();
      ctx.stroke();
    }
    return;
  }

  if (kind === 'public_bathroom' || kind === 'ensuite_bathroom') {
    const shSize = Math.min(34, Math.floor(Math.min(w, h) * 0.36));
    const sx = x + 10;
    const sy = y + 10;
    ctx.fillStyle = 'rgba(148, 210, 228, 0.22)';
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.65)';
    ctx.lineWidth = 1.8;
    ctx.fillRect(sx, sy, shSize, shSize);
    ctx.strokeRect(sx, sy, shSize, shSize);
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(sx + shSize / 2, sy + shSize / 2, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(sx + 7, sy + 7, 3.5, 0, Math.PI * 2);
    ctx.fill();

    const tx = x + w - 28;
    const ty = y + 12;
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(tx, ty, 16, 7, 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(tx + 8, ty + 14, 7, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.ellipse(tx + 8, ty + 14.5, 4, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    const vx = x + w - 34;
    const vy = y + h - 26;
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(vx, vy, 24, 15, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(vx + 12, vy + 8, 7.5, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.fillRect(vx + 10.5, vy + 1.5, 3, 4);
    return;
  }

  if (kind === 'study') {
    const bsw = Math.min(w - 28, 74);
    const bsx = x + (w - bsw) / 2;
    const bsy = y + h - 22;
    ctx.fillStyle = '#4e3322';
    ctx.strokeStyle = '#26170e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bsx, bsy, bsw, 14, 2);
    ctx.fill();
    ctx.stroke();
    const bookColors = ['#b91c1c', '#1d4ed8', '#15803d', '#b45309', '#6d28d9', '#0f766e'];
    for (let bx = bsx + 4, bi = 0; bx < bsx + bsw - 6; bx += 6, bi++) {
      ctx.fillStyle = bookColors[bi % bookColors.length];
      ctx.fillRect(bx, bsy + 2.5, 4.5, 9);
    }

    const dw = 46;
    const dh = 24;
    const dx = x + w - dw - 16;
    const dy = y + 18;
    ctx.fillStyle = '#7c4d2b';
    ctx.strokeStyle = '#382010';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(dx, dy, dw, dh, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(dx + 14, dy + 6, 16, 11);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(dx + 22, dy + 6);
    ctx.lineTo(dx + 22, dy + 17);
    ctx.stroke();

    ctx.fillStyle = '#9a6338';
    ctx.strokeStyle = '#3d2412';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(dx + dw / 2, dy + dh + 11, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    return;
  }

  if (kind === 'balcony') {
    const pots: Array<[number, number]> = [
      [x + 22, y + 16],
      [x + w - 22, y + 16],
    ];
    for (const [px, py] of pots) {
      ctx.fillStyle = '#9a4e2a';
      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Draws ONE seamless, unified weathered pitched roof across the entire multi-room compound silhouette
 * (zero internal room borders — dark eaves appear strictly around the outer perimeter!).
 */
function drawUnifiedHouseRoof(ctx: CanvasRenderingContext2D, hs: VillageHouse, alpha: number): void {
  if (alpha <= 0.01) return;
  const roofRooms = hs.rooms.filter((r) => r.kind !== 'balcony');
  if (roofRooms.length === 0) return;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of roofRooms) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  }

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1. Unified outer dark eaves silhouette (overlap erases all internal seams automatically!)
  ctx.fillStyle = '#241d18';
  for (const r of roofRooms) {
    ctx.fillRect(r.x - 9, r.y - 9, r.w + 18, r.h + 18);
  }

  // 2. Clip to the unified interior roof silhouette and paint ONE continuous pitched shingle roof!
  ctx.save();
  ctx.beginPath();
  for (const r of roofRooms) {
    ctx.rect(r.x - 5, r.y - 5, r.w + 10, r.h + 10);
  }
  ctx.clip();

  const rx = minX - 6;
  const ry = minY - 6;
  const rw = maxX - minX + 12;
  const rh = maxY - minY + 12;
  const ridgeY = ry + rh * 0.48;

  // Two-slope pitched gradient meeting seamlessly at the central ridge
  const grad = ctx.createLinearGradient(rx, ry, rx, ry + rh);
  grad.addColorStop(0, '#5a4a3f');
  grad.addColorStop(0.46, '#4d3f35');
  grad.addColorStop(0.5, '#645346');
  grad.addColorStop(0.54, '#44372f');
  grad.addColorStop(1, '#332923');
  ctx.fillStyle = grad;
  ctx.fillRect(rx, ry, rw, rh);

  // Continuous horizontal shingle courses across the entire compound
  ctx.strokeStyle = 'rgba(18, 12, 8, 0.34)';
  ctx.lineWidth = 1.2;
  for (let sy = ry + 13; sy < ry + rh; sy += 13) {
    ctx.beginPath();
    ctx.moveTo(rx, sy);
    ctx.lineTo(rx + rw, sy);
    ctx.stroke();
  }

  // Continuous staggered vertical shingle tiles
  ctx.strokeStyle = 'rgba(18, 12, 8, 0.22)';
  for (let row = 0, sy = ry; sy < ry + rh; row++, sy += 13) {
    const offset = (row % 2) * 11;
    for (let sx = rx + 11 + offset; sx < rx + rw; sx += 22) {
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, Math.min(ry + rh, sy + 13));
      ctx.stroke();
    }
  }

  // Single continuous main ridge cap beam spanning the house
  ctx.fillStyle = '#6c5a4c';
  ctx.fillRect(rx, ridgeY - 4, rw, 8);
  ctx.strokeStyle = 'rgba(28, 20, 14, 0.65)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(rx, ridgeY - 4);
  ctx.lineTo(rx + rw, ridgeY - 4);
  ctx.moveTo(rx, ridgeY + 4);
  ctx.lineTo(rx + rw, ridgeY + 4);
  ctx.stroke();

  ctx.restore();

  // 3. Clean warm entrance threshold markers at the 2 open exterior doorways
  for (const ent of hs.entrances) {
    ctx.fillStyle = 'rgba(250, 204, 21, 0.36)';
    ctx.fillRect(ent.x, ent.y, ent.w, ent.h);
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.7)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(ent.x, ent.y, ent.w, ent.h);
  }

  ctx.restore();
}

/**
 * Draws the Safe House's cozy green-trimmed shelter roof when the player is outside.
 */
function drawSafeHouseRoof(ctx: CanvasRenderingContext2D, sh: SafeHouseState, alpha: number): void {
  if (alpha <= 0.01) return;
  const rx = sh.x - 16;
  const ry = sh.y - 16;
  const rw = sh.w + 32;
  const rh = sh.h + 24;

  ctx.save();
  ctx.globalAlpha = alpha;

  const grad = ctx.createLinearGradient(rx, ry, rx, ry + rh);
  grad.addColorStop(0, '#5a4938');
  grad.addColorStop(0.48, '#4a3b2d');
  grad.addColorStop(1, '#382c21');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(rx, ry, rw, rh, 6);
  ctx.fill();

  // Wooden shingle courses
  ctx.strokeStyle = 'rgba(18, 12, 8, 0.35)';
  ctx.lineWidth = 1.2;
  for (let sy = ry + 14; sy < ry + rh; sy += 14) {
    ctx.beginPath();
    ctx.moveTo(rx + 2, sy);
    ctx.lineTo(rx + rw - 2, sy);
    ctx.stroke();
  }

  // Central pitched ridge beam
  ctx.fillStyle = '#6e5842';
  ctx.fillRect(rx + 4, ry + rh / 2 - 4, rw - 8, 8);
  ctx.strokeStyle = '#2d2219';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(rx + 4, ry + rh / 2 - 4, rw - 8, 8);

  // Subtle Safe House green trim & eaves border
  ctx.strokeStyle = sh.durability > 0 ? 'rgba(74, 222, 128, 0.72)' : 'rgba(248, 113, 113, 0.75)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(rx + 2, ry + 2, rw - 4, rh - 4, 5);
  ctx.stroke();

  // Warm lantern marker above the south doorway entrance
  ctx.fillStyle = 'rgba(250, 204, 21, 0.24)';
  ctx.beginPath();
  ctx.arc(sh.doorX, ry + rh - 2, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(sh.doorX, ry + rh - 2, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function renderGame2Canvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: Game2State
): CameraProjection {
  const cfg = getGame2Config();
  const T = state.tileSize;
  const p = state.player;
  const sh = state.safeHouse;
  const { camX, camY } = computeCamera(width, height, state);

  // Determine indoor context & smooth roof alphas
  const inSafeHouse = p.inSafeZone;
  const activeHouse = inSafeHouse ? null : findPlayerHouse(state);
  const isIndoors = inSafeHouse || activeHouse !== null;

  const safeRoofAlpha = stepRoofAlpha('safehouse', inSafeHouse ? 0 : 1);
  const houseRoofAlphas = new Map<string, number>();
  for (const hs of state.houses) {
    const insideThisHouse = activeHouse?.id === hs.id;
    houseRoofAlphas.set(hs.id, stepRoofAlpha(`house:${hs.id}`, insideThisHouse ? 0 : 1));
  }

  const isCoveredByRoof = (x: number, y: number): boolean => {
    if (safeRoofAlpha > 0.55 && x >= sh.x && x <= sh.x + sh.w && y >= sh.y && y <= sh.y + sh.h) {
      return true;
    }
    for (const hs of state.houses) {
      if ((houseRoofAlphas.get(hs.id) ?? 1) <= 0.55) continue;
      if (x < hs.x || x > hs.x + hs.w || y < hs.y || y > hs.y + hs.h) continue;
      for (const room of hs.rooms) {
        if (room.kind === 'balcony') continue;
        if (pointInRoom(room, x, y, 0)) return true;
      }
    }
    return false;
  };

  const isEntityVisible = (x: number, y: number): boolean => {
    // Once inside a house/suite, the ENTIRE suite's rooms, drops & zombies are visible!
    if (activeHouse && pointInHouseSuite(activeHouse, x, y, 4)) return true;
    if (inSafeHouse && x >= sh.x && x <= sh.x + sh.w && y >= sh.y && y <= sh.y + sh.h) return true;
    if (isCoveredByRoof(x, y)) return false;
    return hasWallLineOfSight(state, p.x, p.y, x, y);
  };

  ctx.save();
  ctx.fillStyle = '#1b221a';
  ctx.fillRect(0, 0, width, height);
  ctx.translate(-Math.round(camX), -Math.round(camY));

  // 1. Ground tiles (weathered village grass + dirt crossroads)
  const startCol = Math.max(0, Math.floor(camX / T));
  const endCol = Math.min(state.mapTilesW - 1, Math.ceil((camX + width) / T));
  const startRow = Math.max(0, Math.floor(camY / T));
  const endRow = Math.min(state.mapTilesH - 1, Math.ceil((camY + height) / T));
  const cx = Math.floor(state.mapTilesW / 2);
  const cy = Math.floor(state.mapTilesH / 2);

  const gPat = _getPat(ctx, 'ground');
  if (gPat) {
    ctx.fillStyle = gPat;
    ctx.fillRect(startCol * T, startRow * T, (endCol - startCol + 1) * T, (endRow - startRow + 1) * T);
    ctx.fillStyle = 'rgba(14, 18, 19, 0.24)';
    ctx.fillRect(startCol * T, startRow * T, (endCol - startCol + 1) * T, (endRow - startRow + 1) * T);
  }
  for (let r = startRow; r <= endRow; r++) {
    for (let c = startCol; c <= endCol; c++) {
      const isRoad = Math.abs(c - cx) <= 1 || Math.abs(r - cy) <= 1;
      if (!gPat) {
        const checker = (r + c) % 2 === 0;
        ctx.fillStyle = isRoad ? (checker ? '#32302d' : '#2d2b29') : checker ? '#1f2421' : '#1b201e';
        ctx.fillRect(c * T, r * T, T, T);
      } else if (isRoad) {
        ctx.fillStyle = 'rgba(32, 34, 36, 0.56)';
        ctx.fillRect(c * T, r * T, T, T);
      }
      if (isRoad && c === cx && r % 2 === 0) {
        ctx.fillStyle = 'rgba(205, 192, 148, 0.24)';
        ctx.fillRect(c * T + T * 0.46, r * T + 6, Math.max(3, T * 0.08), T - 14);
      }
      if (isRoad && r === cy && c % 2 === 0) {
        ctx.fillStyle = 'rgba(205, 192, 148, 0.24)';
        ctx.fillRect(c * T + 6, r * T + T * 0.46, T - 14, Math.max(3, T * 0.08));
      }
    }
  }

  // 1b. Soft natural 2.5D architectural drop shadows around buildings (replaces ugly infinite black wedges!)
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fillRect(sh.x - 6, sh.y - 4, sh.w + 26, sh.h + 24);
  for (const hs of state.houses) {
    if (hs.x + hs.w < camX - 60 || hs.x > camX + width + 60 || hs.y + hs.h < camY - 60 || hs.y > camY + height + 60) {
      continue;
    }
    for (const room of hs.rooms) {
      if (room.kind === 'balcony') continue;
      ctx.fillRect(room.x + 8, room.y + 10, room.w + 4, room.h + 4);
    }
  }

  // 2. Safe House interior (wooden planks + bed + 10x5 chest)
  const shIntact = sh.durability > 0;
  const shFloorPat = _getPat(ctx, 'houseFloor');
  ctx.fillStyle = shIntact ? '#493728' : '#382422';
  ctx.fillRect(sh.x, sh.y, sh.w, sh.h);
  if (shFloorPat) {
    ctx.save();
    ctx.globalAlpha = shIntact ? 0.88 : 0.62;
    ctx.fillStyle = shFloorPat;
    ctx.fillRect(sh.x, sh.y, sh.w, sh.h);
    ctx.restore();
  }
  const lanternT = typeof performance !== 'undefined' ? performance.now() * 0.004 : 0;
  const lp = 0.86 + Math.sin(lanternT) * 0.14;
  const lg = ctx.createRadialGradient(sh.x + sh.w * 0.5, sh.y + sh.h * 0.42, 8, sh.x + sh.w * 0.5, sh.y + sh.h * 0.42, Math.max(sh.w, sh.h) * 0.72 * lp);
  lg.addColorStop(0, 'rgba(255, 196, 108, 0.26)');
  lg.addColorStop(1, 'rgba(255, 165, 70, 0)');
  ctx.fillStyle = lg;
  ctx.fillRect(sh.x, sh.y, sh.w, sh.h);

  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 1;
  for (let y = sh.y + 16; y < sh.y + sh.h; y += 16) {
    ctx.beginPath();
    ctx.moveTo(sh.x, y);
    ctx.lineTo(sh.x + sh.w, y);
    ctx.stroke();
  }

  ctx.strokeStyle = shIntact ? 'rgba(74, 222, 128, 0.55)' : 'rgba(248, 113, 113, 0.65)';
  ctx.lineWidth = 3;
  ctx.strokeRect(sh.x + 3, sh.y + 3, sh.w - 6, sh.h - 6);

  // Camp Bed(s) (1 bed in solo, 3 beds in multiplayer!)
  const beds = sh.beds && sh.beds.length > 0
    ? sh.beds
    : [{ id: 'bed_0', x: sh.bedX, y: sh.bedY, w: sh.bedW, h: sh.bedH }];
  for (const bed of beds) {
    const bx = bed.x - bed.w / 2;
    const by = bed.y - bed.h / 2;
    ctx.fillStyle = '#5c2d16';
    ctx.beginPath();
    ctx.roundRect(bx - 3, by - 3, bed.w + 6, bed.h + 6, 6);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.roundRect(bx + 3, by + 4, 20, bed.h - 8, 4);
    ctx.fill();
    ctx.fillStyle = '#9a3412';
    ctx.beginPath();
    ctx.roundRect(bx + 26, by + 3, bed.w - 29, bed.h - 6, 4);
    ctx.fill();
    ctx.fillStyle = '#c2410c';
    ctx.fillRect(bx + 26, by + 3, 8, bed.h - 6);
  }

  // Storage Chest (top-right, 10x5 = 50 slots)
  const chx = sh.chestX - sh.chestW / 2;
  const chy = sh.chestY - sh.chestH / 2;
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath();
  ctx.roundRect(chx + 3, chy + 4, sh.chestW, sh.chestH, 5);
  ctx.fill();
  ctx.fillStyle = '#854d27';
  ctx.strokeStyle = '#3b1d0b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(chx, chy, sh.chestW, sh.chestH, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#475569';
  ctx.fillRect(chx + 6, chy + 1, 5, sh.chestH - 2);
  ctx.fillRect(chx + sh.chestW - 11, chy + 1, 5, sh.chestH - 2);
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(chx + 1, chy + sh.chestH * 0.48);
  ctx.lineTo(chx + sh.chestW - 1, chy + sh.chestH * 0.48);
  ctx.stroke();
  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.2;
  ctx.fillRect(sh.chestX - 4, chy + sh.chestH * 0.48 - 4, 8, 9);
  ctx.strokeRect(sh.chestX - 4, chy + sh.chestH * 0.48 - 4, 8, 9);

  // 2b. Multi-Room Enterable Ruined Houses (floors & recognizable furniture, NO text)
  for (const hs of state.houses) {
    if (hs.x + hs.w < camX - 60 || hs.x > camX + width + 60 || hs.y + hs.h < camY - 60 || hs.y > camY + height + 60) {
      continue;
    }
    for (const room of hs.rooms) {
      const fill =
        room.kind === 'master_bedroom'
          ? '#4b3b2d'
          : room.kind === 'bedroom'
          ? '#44362b'
          : room.kind === 'kitchen'
          ? '#394142'
          : room.kind === 'public_bathroom' || room.kind === 'ensuite_bathroom'
          ? '#2f3e46'
          : room.kind === 'study'
          ? '#42352c'
          : room.kind === 'balcony'
          ? '#525049'
          : '#3d3731';
      ctx.fillStyle = fill;
      ctx.fillRect(room.x, room.y, room.w, room.h);
      const rPat = _getPat(ctx, 'houseFloor');
      if (rPat && (room.kind === 'living' || room.kind === 'master_bedroom' || room.kind === 'bedroom' || room.kind === 'study')) {
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = rPat;
        ctx.fillRect(room.x, room.y, room.w, room.h);
        ctx.restore();
      }

      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      if (room.kind === 'master_bedroom' || room.kind === 'bedroom' || room.kind === 'study') {
        for (let py = room.y + 16; py < room.y + room.h; py += 16) {
          ctx.beginPath();
          ctx.moveTo(room.x, py);
          ctx.lineTo(room.x + room.w, py);
          ctx.stroke();
        }
      } else if (
        room.kind === 'kitchen' ||
        room.kind === 'public_bathroom' ||
        room.kind === 'ensuite_bathroom' ||
        room.kind === 'balcony'
      ) {
        for (let px = room.x + 24; px < room.x + room.w; px += 24) {
          ctx.beginPath();
          ctx.moveTo(px, room.y);
          ctx.lineTo(px, room.y + room.h);
          ctx.stroke();
        }
        for (let py = room.y + 24; py < room.y + room.h; py += 24) {
          ctx.beginPath();
          ctx.moveTo(room.x, py);
          ctx.lineTo(room.x + room.w, py);
          ctx.stroke();
        }
      }

      drawRoomFurniture(ctx, room);
    }

    // Subtle open-entrance doorway thresholds (visible even under roof eaves!)
    for (const ent of hs.entrances) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
      ctx.fillRect(ent.x, ent.y, ent.w, ent.h);
    }
  }

  // Safe House Front Door threshold (distinct steel-plated armor frame when reinforced!)
  if (sh.reinforced && shIntact) {
    const dx = sh.doorX - sh.doorW / 2;
    const dy = sh.doorY - 2;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.fillRect(dx - 2, dy - 2, sh.doorW + 4, 22);
    const steelGrad = ctx.createLinearGradient(dx, dy, dx, dy + 18);
    steelGrad.addColorStop(0, '#94a3b8');
    steelGrad.addColorStop(0.5, '#cbd5e1');
    steelGrad.addColorStop(1, '#475569');
    ctx.fillStyle = steelGrad;
    ctx.fillRect(dx, sh.doorY, sh.doorW, 16);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(dx, sh.doorY, sh.doorW, 16);
    // Steel crossbars & bolts
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(dx + 4, sh.doorY + 8);
    ctx.lineTo(dx + sh.doorW - 4, sh.doorY + 8);
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    for (let rx = dx + 10; rx <= dx + sh.doorW - 10; rx += 18) {
      ctx.beginPath();
      ctx.arc(rx, sh.doorY + 4, 1.8, 0, Math.PI * 2);
      ctx.arc(rx, sh.doorY + 12, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.fillStyle = shIntact ? 'rgba(74, 222, 128, 0.22)' : 'rgba(239, 68, 68, 0.28)';
    ctx.fillRect(sh.doorX - sh.doorW / 2, sh.doorY - 2, sh.doorW, 20);
    ctx.strokeStyle = shIntact ? '#4ade80' : '#ef4444';
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    ctx.strokeRect(sh.doorX - sh.doorW / 2, sh.doorY, sh.doorW, 16);
    ctx.setLineDash([]);
  }

  // 3. Obstacles (solid walls, balcony railings, trees, boulders, wrecked cars)
  for (const o of state.obstacles) {
    if (o.x + o.w < camX - 60 || o.x > camX + width + 60 || o.y + o.h < camY - 60 || o.y > camY + height + 60) {
      continue;
    }
    if (o.kind === 'wall') {
      _drawBrickWall(ctx, o.x, o.y, o.w, o.h);
    } else if (o.kind === 'fence') {
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(o.x, o.y, o.w, o.h);
    } else if (o.kind === 'car') {
      const cxC = o.x + o.w / 2;
      const wreckImg = getRealisticAsset('wreckCar');
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.roundRect(o.x + 4, o.y + 6, o.w, o.h, 8);
      ctx.fill();
      if (wreckImg) {
        ctx.drawImage(wreckImg, o.x - 4, o.y - 4, o.w + 8, o.h + 8);
      } else {
        ctx.fillStyle = '#6b4c3b';
        ctx.strokeStyle = '#292524';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(o.x, o.y, o.w, o.h, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#334155';
        ctx.fillRect(o.x + 14, o.y + 6, o.w - 30, o.h - 12);
        ctx.fillStyle = '#78716c';
        ctx.fillRect(o.x + 22, o.y + 9, o.w - 46, o.h - 18);
      }
      ctx.restore();
      if (o.hp !== undefined && o.maxHp && o.hp < o.maxHp) {
        ctx.fillStyle = 'rgba(0,0,0,0.8)';
        ctx.fillRect(cxC - 22, o.y + o.h + 5, 44, 5);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(cxC - 21, o.y + o.h + 6, 42 * Math.max(0, o.hp / o.maxHp), 3);
      }
    } else if (o.kind === 'tree') {
      const cxT = o.x + o.w / 2;
      const cyT = o.y + o.h / 2;
      const deadTree = getRealisticAsset('deadTree');
      if (deadTree) {
        const nowT = typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
        const nearP = Math.hypot(p.x - cxT, p.y - cyT) < 58;
        const sz = Math.max(o.w, o.h) * 2.25;
        ctx.save();
        ctx.translate(cxT, cyT);
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.beginPath();
        ctx.ellipse(6, 8, sz * 0.34, sz * 0.24, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.rotate(((cxT * 0.017 + cyT * 0.029) % (Math.PI * 2)) + Math.sin(nowT * 0.9 + cxT * 0.03) * 0.02);
        if (nearP) ctx.globalAlpha = 0.28;
        ctx.drawImage(deadTree, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.34)';
        ctx.beginPath();
        ctx.arc(cxT + 4, cyT + 5, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#332c24';
        ctx.beginPath();
        ctx.arc(cxT, cyT, 15, 0, Math.PI * 2);
        ctx.fill();
      }
      if (o.hp !== undefined && o.maxHp && o.hp < o.maxHp) {
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(cxT - 15, o.y + o.h + 4, 30, 4);
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(cxT - 14, o.y + o.h + 5, 28 * Math.max(0, o.hp / o.maxHp), 2);
      }
    } else {
      ctx.fillStyle = '#57534e';
      ctx.beginPath();
      ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#78716c';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (o.hp !== undefined && o.maxHp && o.hp < o.maxHp) {
        const cxR = o.x + o.w / 2;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(cxR - 15, o.y + o.h + 4, 30, 4);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(cxR - 14, o.y + o.h + 5, 28 * Math.max(0, o.hp / o.maxHp), 2);
      }
    }
  }

  // 4. Subtle 5-tile reference ring
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.setLineDash([8, 8]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(p.x, p.y, cfg.zombie.viewRadiusTiles * T, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 4b. Placed Workbenches (Wood I / Stone II / Iron III)
  for (const wb of state.workbenches) {
    if (wb.x < camX - 48 || wb.x > camX + width + 48 || wb.y < camY - 48 || wb.y > camY + height + 48) continue;
    if (!isEntityVisible(wb.x, wb.y)) continue;
    const sz = 36;
    const wx = wb.x - sz / 2;
    const wy = wb.y - sz / 2;
    const bodyFill = wb.tier === 1 ? '#92400e' : wb.tier === 2 ? '#64748b' : '#475569';
    const topFill = wb.tier === 1 ? '#b45309' : wb.tier === 2 ? '#94a3b8' : '#cbd5e1';
    const borderCol = wb.tier === 1 ? '#fde68a' : wb.tier === 2 ? '#e2e8f0' : '#38bdf8';
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.roundRect(wx + 3, wy + 4, sz, sz, 6);
    ctx.fill();
    ctx.fillStyle = bodyFill;
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(wx, wy, sz, sz, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = topFill;
    ctx.fillRect(wx + 4, wy + 4, sz - 8, sz - 8);
    // Crafting grid lines on table top
    const step = wb.tier === 3 ? (sz - 8) / 5 : (sz - 8) / 3;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = 1;
    const cells = wb.tier === 3 ? 5 : 3;
    for (let i = 1; i < cells; i++) {
      ctx.beginPath();
      ctx.moveTo(wx + 4 + i * step, wy + 4);
      ctx.lineTo(wx + 4 + i * step, wy + sz - 4);
      ctx.moveTo(wx + 4, wy + 4 + i * step);
      ctx.lineTo(wx + sz - 4, wy + 4 + i * step);
      ctx.stroke();
    }
    // Tier Roman numeral badge
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    ctx.arc(wx + sz - 6, wy + 6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = borderCol;
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(wb.tier === 1 ? 'I' : wb.tier === 2 ? 'II' : 'III', wx + sz - 6, wy + 6.5);
    ctx.restore();
  }

  // 4c. Placed Campfires (unpotted stone ring+logs OR potted with stone pot & live flickering flame!)
  const cfTime = typeof performance !== 'undefined' ? performance.now() * 0.008 : 0;
  for (const cf of state.campfires ?? []) {
    if (cf.x < camX - 52 || cf.x > camX + width + 52 || cf.y < camY - 52 || cf.y > camY + height + 52) continue;
    if (!isEntityVisible(cf.x, cf.y)) continue;
    const burning = cf.hasPot && cf.burnRemainingSec > 0.05;

    ctx.save();
    ctx.translate(cf.x, cf.y);

    // Warm radial firelight glow when burning
    if (burning) {
      const flick = 0.9 + Math.sin(cfTime * 2.1 + cf.x) * 0.1;
      const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 56 * flick);
      g.addColorStop(0, 'rgba(251, 146, 60, 0.44)');
      g.addColorStop(0.55, 'rgba(234, 88, 12, 0.16)');
      g.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 56 * flick, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shadow & stone ring
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.arc(2, 3, 18, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      ctx.fillStyle = i % 2 === 0 ? '#78716c' : '#57534e';
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(Math.cos(ang) * 14, Math.sin(ang) * 14, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Crossed wooden logs
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-11, -7);
    ctx.lineTo(11, 7);
    ctx.moveTo(-11, 7);
    ctx.lineTo(11, -7);
    ctx.stroke();

    // Embers / live flames
    if (burning) {
      const sway = Math.sin(cfTime * 2.5 + cf.y) * 2.2;
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(sway * 0.4, 0, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(-sway * 0.3, -1, 5.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#292524';
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Mounted Stone Pot on top of campfire
    if (cf.hasPot) {
      ctx.fillStyle = '#57534e';
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, -1, 10.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = burning ? '#38bdf8' : '#334155';
      ctx.beginPath();
      ctx.arc(0, -1, 7.2, 0, Math.PI * 2);
      ctx.fill();
      if (burning) {
        const b1 = ((cfTime * 1.4) % 1) * 5;
        ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
        ctx.beginPath();
        ctx.arc(-2.5, -1 - b1 * 0.3, 1.8, 0, Math.PI * 2);
        ctx.arc(3, 1 - b1 * 0.2, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  // 5. Ground Loot Drops (entire active suite visible when inside; hidden behind roofs/walls otherwise!)
  for (const d of state.drops) {
    if (d.x < camX - 40 || d.x > camX + width + 40 || d.y < camY - 40 || d.y > camY + height + 40) continue;
    if (!isEntityVisible(d.x, d.y)) continue;
    const pulse = 0.8 + 0.2 * Math.sin(d.ageSec * 5);
    const haloR = 17;
    const iconSize = 36;
    ctx.fillStyle = `rgba(250, 204, 21, ${0.24 * pulse})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, haloR, 0, Math.PI * 2);
    ctx.fill();
    const img = getItemTextureImage(d.item.itemId);
    if (img) {
      ctx.drawImage(img, d.x - iconSize / 2, d.y - iconSize / 2, iconSize, iconSize);
    }
  }

  // 6. Articulated Zombie Models (entire active suite visible when inside; hidden behind roofs/walls otherwise!)
  for (const z of state.zombies) {
    if (z.x < camX - 48 || z.x > camX + width + 48 || z.y < camY - 48 || z.y > camY + height + 48) continue;
    if (!isEntityVisible(z.x, z.y)) continue;
    drawZombieModel(ctx, z);
  }

  // 6b. Remote Co-op Teammates
  for (const rp of state.remotePlayers) {
    if (rp.x < camX - 48 || rp.x > camX + width + 48 || rp.y < camY - 48 || rp.y > camY + height + 48) continue;
    if (!isEntityVisible(rp.x, rp.y)) continue;
    drawRemotePlayerModel(ctx, rp);
  }

  // 7. Articulated Player Survivor Model + Melee Slash Arc VFX
  drawCompanionDog(ctx, p);
  drawPlayerModel(ctx, p);

  if (p.slashAnimSec > 0) {
    const mainItem = getActiveMainHandItem(p);
    const hasWeapon = mainItem !== null && mainItem.category === 'weapon' && (mainItem.durability ?? 0) > 0;
    const alpha = Math.min(1, p.slashAnimSec / 0.2);
    const rangePx = (hasWeapon ? cfg.weapon.knifeRangeTiles : 1.15) * T;
    ctx.save();
    // Skystrider-style double-layered teal-cyan + gold core crescent slash
    ctx.fillStyle = `rgba(92, 225, 230, ${alpha * 0.16})`;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.arc(p.x, p.y, rangePx, p.slashAngle - 1.05, p.slashAngle + 1.05);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(127, 243, 255, ${alpha * 0.92})`;
    ctx.lineWidth = 8 * alpha + 1.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rangePx * 0.94, p.slashAngle - 1.05, p.slashAngle + 1.05);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 234, 150, ${alpha * 0.95})`;
    ctx.lineWidth = 3.2 * alpha + 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rangePx * 0.86, p.slashAngle - 0.9, p.slashAngle + 0.9);
    ctx.stroke();
    ctx.restore();
  }

  // 8. UNIFIED EXTERIOR ROOFS — Drawn BEFORE the indoor fog shroud so when you are inside ANY room or Safe House,
  //    other outside houses AND their roofs are completely hidden behind your walls!
  drawSafeHouseRoof(ctx, sh, safeRoofAlpha);

  for (const hs of state.houses) {
    if (hs.x + hs.w < camX - 60 || hs.x > camX + width + 60 || hs.y + hs.h < camY - 60 || hs.y > camY + height + 60) {
      continue;
    }
    const houseAlpha = houseRoofAlphas.get(hs.id) ?? 1;
    if (houseAlpha > 0.01) {
      drawUnifiedHouseRoof(ctx, hs, houseAlpha);
    }
  }

  // 9. SOFT INDOOR-TO-OUTDOOR FOG SHROUD (ONLY active when inside Safe House or inside a Ruined House!)
  //    Entire current suite (all rooms of activeHouse, or Safe House interior) is 100% clear with ZERO shadows;
  //    everything OUTSIDE behind solid walls (including other houses' roofs) stays shrouded with soft doorway sight cones!
  if (isIndoors) {
    const visPoly = computeVisibilityPolygon(
      p.x,
      p.y,
      state.obstacles,
      camX,
      camY,
      camX + width,
      camY + height
    );

    if (visPoly.length >= 3) {
      // 9a. Dusk fog clipped strictly OUTSIDE the non-overlapping rooms of the active suite / Safe House
      //     (exact room rects have ZERO overlap so evenodd never inverts along interior partition walls!)
      ctx.save();
      ctx.beginPath();
      ctx.rect(camX - 20, camY - 20, width + 40, height + 40);
      if (inSafeHouse) {
        ctx.rect(sh.x, sh.y, sh.w, sh.h);
      } else if (activeHouse) {
        for (const room of activeHouse.rooms) {
          ctx.rect(room.x, room.y, room.w, room.h);
        }
      }
      ctx.clip('evenodd');

      ctx.fillStyle = 'rgba(11, 16, 14, 0.96)';
      ctx.beginPath();
      ctx.rect(camX - 20, camY - 20, width + 40, height + 40);
      ctx.moveTo(visPoly[0].x, visPoly[0].y);
      for (let i = 1; i < visPoly.length; i++) {
        ctx.lineTo(visPoly[i].x, visPoly[i].y);
      }
      ctx.closePath();
      ctx.fill('evenodd');

      // 9b. Gentle radial feathering over the outdoor doorway sight cone so it melts softly into fog
      const softGrad = ctx.createRadialGradient(p.x, p.y, T * 3.0, p.x, p.y, T * 7.2);
      softGrad.addColorStop(0, 'rgba(11, 16, 14, 0)');
      softGrad.addColorStop(0.6, 'rgba(11, 16, 14, 0.5)');
      softGrad.addColorStop(1, 'rgba(11, 16, 14, 0.96)');
      ctx.fillStyle = softGrad;
      ctx.fillRect(camX - 20, camY - 20, width + 40, height + 40);
      ctx.restore();

      // 9c. Redraw the active building's own interior & exterior walls crisply on top so ZERO walls look darkened!
      const wallPrefix = inSafeHouse ? 'sh_' : activeHouse ? `${activeHouse.id}_` : '';
      if (wallPrefix) {
        for (const o of state.obstacles) {
          if (!o.id.startsWith(wallPrefix)) continue;
          if (o.kind === 'wall') {
            _drawBrickWall(ctx, o.x, o.y, o.w, o.h);
          } else if (o.kind === 'fence') {
            ctx.fillStyle = '#94a3b8';
            ctx.fillRect(o.x, o.y, o.w, o.h);
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = 1.4;
            ctx.strokeRect(o.x, o.y, o.w, o.h);
          }
        }
      }
    }
  }

  // Safe House Door durability status label (only shown when visible)
  if (!isIndoors || inSafeHouse || hasWallLineOfSight(state, p.x, p.y, sh.doorX, sh.doorY + 4)) {
    ctx.fillStyle = !shIntact ? '#fecaca' : sh.reinforced ? '#7dd3fc' : '#bbf7d0';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      !shIntact
        ? '房门已破损！'
        : sh.reinforced
        ? `🛡️ 已加固 ${sh.durability}/${sh.maxDurability}`
        : `房门 ${sh.durability}/${sh.maxDurability}`,
      sh.doorX,
      sh.doorY + 30
    );
    ctx.textAlign = 'left';
  }

  // 10. Floating Combat/Loot Texts
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const f of state.floats) {
    const alpha = Math.max(0, 1 - f.ageSec / f.maxAgeSec);
    ctx.globalAlpha = alpha;
    ctx.font = 'bold 13px sans-serif';
    ctx.fillStyle = '#000';
    ctx.fillText(f.text, f.x + 1, f.y + 1);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // 10b. Drifting overcast post-apocalyptic mist wisps
  const mistTime = typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
  for (let i = 0; i < 3; i++) {
    const mx = ((mistTime * (14 + i * 5) + i * 420) % (width + 520)) - 260;
    const my = height * (0.22 + i * 0.28) + Math.sin(mistTime * 0.3 + i) * 24;
    const mg = ctx.createRadialGradient(mx, my, 18, mx, my, 260);
    mg.addColorStop(0, isNightTime(state) ? 'rgba(195, 92, 88, 0.055)' : 'rgba(155, 178, 184, 0.055)');
    mg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.ellipse(mx, my, 280, 100, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = isNightTime(state) ? 'rgba(34, 12, 16, 0.14)' : 'rgba(16, 24, 26, 0.10)';
  ctx.fillRect(0, 0, width, height);

  // 11. Night Lighting Vignette Overlay
  if (isNightTime(state)) {
    const pxScreen = p.x - camX;
    const pyScreen = p.y - camY;
    const grad = ctx.createRadialGradient(
      pxScreen,
      pyScreen,
      T * 1.4,
      pxScreen,
      pyScreen,
      cfg.zombie.viewRadiusTiles * T * 1.25
    );
    grad.addColorStop(0, 'rgba(10, 16, 32, 0.12)');
    grad.addColorStop(0.65, 'rgba(8, 12, 26, 0.56)');
    grad.addColorStop(1, 'rgba(4, 7, 16, 0.84)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // 12. Top-Right Circular Minimap Radar (shows roads, Safe House, houses, cars, teammates, visible zombies)
  drawCircularMinimap(ctx, width, state, isEntityVisible);

  return { camX, camY };
}

function drawCircularMinimap(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  state: Game2State,
  isEntityVisible: (x: number, y: number) => boolean
): void {
  const radius = 64;
  const mx = viewW - radius - 18;
  const my = 122;
  const T = state.tileSize;
  const p = state.player;
  const sh = state.safeHouse;
  const radarTiles = 38; // shows 38 tiles in every direction around player
  const scale = radius / (radarTiles * T);

  const toMapX = (wx: number) => mx + (wx - p.x) * scale;
  const toMapY = (wy: number) => my + (wy - p.y) * scale;

  ctx.save();
  // Outer shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.beginPath();
  ctx.arc(mx, my + 2, radius + 5, 0, Math.PI * 2);
  ctx.fill();

  // Clip circle interior
  ctx.beginPath();
  ctx.arc(mx, my, radius, 0, Math.PI * 2);
  ctx.clip();

  // Terrain base
  ctx.fillStyle = '#151c17';
  ctx.fillRect(mx - radius, my - radius, radius * 2, radius * 2);

  // Subtle radar rings
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.13)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(mx, my, radius * 0.45, 0, Math.PI * 2);
  ctx.arc(mx, my, radius * 0.8, 0, Math.PI * 2);
  ctx.stroke();

  // World border frame
  const worldW = state.mapTilesW * T;
  const worldH = state.mapTilesH * T;
  ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(toMapX(0), toMapY(0), worldW * scale, worldH * scale);

  // Dirt crossroads
  const roadCx = Math.floor(state.mapTilesW / 2) * T;
  const roadCy = Math.floor(state.mapTilesH / 2) * T;
  const roadW = 3 * T * scale;
  ctx.fillStyle = 'rgba(92, 84, 72, 0.55)';
  ctx.fillRect(toMapX(roadCx - T), toMapY(0), roadW, worldH * scale);
  ctx.fillRect(toMapX(0), toMapY(roadCy - T), worldW * scale, roadW);

  // Randomized Village Houses
  ctx.fillStyle = '#8b6a4b';
  for (const hs of state.houses) {
    const hx = toMapX(hs.x);
    const hy = toMapY(hs.y);
    const hw = Math.max(3, hs.w * scale);
    const hh = Math.max(3, hs.h * scale);
    if (hx + hw < mx - radius || hx > mx + radius || hy + hh < my - radius || hy > my + radius) continue;
    ctx.fillRect(hx, hy, hw, hh);
  }

  // Wrecked Cars (subtle steel-blue dots)
  ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';
  for (const o of state.obstacles) {
    if (o.kind !== 'car') continue;
    const cxO = toMapX(o.x + o.w / 2);
    const cyO = toMapY(o.y + o.h / 2);
    if (Math.hypot(cxO - mx, cyO - my) > radius) continue;
    ctx.fillRect(cxO - 1.5, cyO - 1.5, 3, 3);
  }

  // Placed Workbenches (gold squares) & Campfires (orange dots)
  ctx.fillStyle = '#facc15';
  for (const wb of state.workbenches) {
    const bx = toMapX(wb.x);
    const by = toMapY(wb.y);
    if (Math.hypot(bx - mx, by - my) > radius) continue;
    ctx.fillRect(bx - 2, by - 2, 4, 4);
  }
  ctx.fillStyle = '#fb923c';
  for (const cf of state.campfires ?? []) {
    const fx = toMapX(cf.x);
    const fy = toMapY(cf.y);
    if (Math.hypot(fx - mx, fy - my) > radius) continue;
    ctx.beginPath();
    ctx.arc(fx, fy, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Safe House (bright green square, or blue-cyan border when reinforced)
  const shx = toMapX(sh.x);
  const shy = toMapY(sh.y);
  ctx.fillStyle = sh.reinforced ? '#38bdf8' : '#4ade80';
  ctx.fillRect(shx, shy, Math.max(5, sh.w * scale), Math.max(5, sh.h * scale));

  // Visible Zombies (red dots)
  ctx.fillStyle = '#ef4444';
  for (const z of state.zombies) {
    if (!isEntityVisible(z.x, z.y)) continue;
    const zx = toMapX(z.x);
    const zy = toMapY(z.y);
    if (Math.hypot(zx - mx, zy - my) > radius - 2) continue;
    ctx.beginPath();
    ctx.arc(zx, zy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Co-op Remote Teammates (emerald-cyan dots)
  for (const rp of state.remotePlayers) {
    if (!rp.alive) continue;
    const rx = toMapX(rp.x);
    const ry = toMapY(rp.y);
    const dist = Math.hypot(rx - mx, ry - my);
    const clampedX = dist > radius - 5 ? mx + ((rx - mx) / dist) * (radius - 5) : rx;
    const clampedY = dist > radius - 5 ? my + ((ry - my) / dist) * (radius - 5) : ry;
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(clampedX, clampedY, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Safe House edge beacon if Safe House is outside radar circle (so player never gets lost on 144x144 map!)
  const shCx = toMapX(sh.x + sh.w / 2);
  const shCy = toMapY(sh.y + sh.h / 2);
  const shDist = Math.hypot(shCx - mx, shCy - my);
  if (shDist > radius - 6) {
    const ang = Math.atan2(shCy - my, shCx - mx);
    const bx = mx + Math.cos(ang) * (radius - 7);
    const by = my + Math.sin(ang) * (radius - 7);
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(ang);
    ctx.fillStyle = sh.reinforced ? '#38bdf8' : '#4ade80';
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.lineTo(-4, -4);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Player directional arrow at center
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(p.facingAngle);
  ctx.fillStyle = '#fef08a';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(6.5, 0);
  ctx.lineTo(-4.5, -4);
  ctx.lineTo(-2.2, 0);
  ctx.lineTo(-4.5, 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();

  // Metallic radar bezel + North indicator
  ctx.save();
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(mx, my, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(mx, my, radius + 2, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.beginPath();
  ctx.arc(mx, my - radius, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.font = 'bold 9.5px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', mx, my - radius + 0.5);
  ctx.restore();
}
