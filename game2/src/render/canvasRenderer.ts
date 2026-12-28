import { getGame2Config } from '../core/config';
import { hasWallLineOfSight, isNightTime } from '../core/engine';
import { getActiveMainHandItem } from '../core/items';
import type { Game2State, HouseRoom } from '../core/types';
import { drawPlayerModel, drawZombieModel, getItemTextureImage } from './sprites';
import { computeVisibilityPolygon } from './visibility';

export interface CameraProjection {
  camX: number;
  camY: number;
}

export function computeCamera(width: number, height: number, state: Game2State): CameraProjection {
  const worldW = state.mapTilesW * state.tileSize;
  const worldH = state.mapTilesH * state.tileSize;
  return {
    camX: Math.max(0, Math.min(worldW - width, state.player.x - width / 2)),
    camY: Math.max(0, Math.min(worldH - height, state.player.y - height / 2)),
  };
}

/**
 * Draws unmistakable top-down interior furniture for each room type (ZERO room text labels!).
 * All furniture is neatly tucked away from doorway centers so movement stays effortless.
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

    // 3-seat Sofa (left-center facing coffee table)
    const sx = cx - 42;
    const sy = cy - 26;
    ctx.fillStyle = '#5b6770';
    ctx.strokeStyle = '#2c343a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(sx, sy, 22, 52, 5);
    ctx.fill();
    ctx.stroke();
    // Sofa backrest & cushions
    ctx.fillStyle = '#47525a';
    ctx.fillRect(sx + 1, sy + 2, 6, 48);
    ctx.fillStyle = '#6f7e8a';
    ctx.fillRect(sx + 8, sy + 4, 12, 14);
    ctx.fillRect(sx + 8, sy + 19, 12, 14);
    ctx.fillRect(sx + 8, sy + 34, 12, 14);

    // Wooden Coffee Table (center)
    ctx.fillStyle = '#7c4d2b';
    ctx.strokeStyle = '#3f2310';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - 10, cy - 16, 28, 32, 4);
    ctx.fill();
    ctx.stroke();
    // Small teacup & magazine on coffee table
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(cx + 6, cy - 6, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(cx - 5, cy + 2, 9, 10);

    // Potted Green Plants in corners
    const plants: Array<[number, number]> = [
      [x + 20, y + 20],
      [x + w - 20, y + h - 20],
    ];
    for (const [px, py] of plants) {
      ctx.fillStyle = '#9a4e2a'; // terracotta pot
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d6a36'; // lush leaves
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

    // Bed (large double bed for Master Bedroom; neat single bed for Secondary Bedroom)
    const bedW = isMaster ? 68 : 48;
    const bedH = isMaster ? 56 : 42;
    const bx = x + 16;
    const by = y + (isMaster ? 32 : 16);

    ctx.fillStyle = '#5c341d'; // wood bedframe
    ctx.strokeStyle = '#2d180c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bx, by, bedW, bedH, 5);
    ctx.fill();
    ctx.stroke();

    // Duvet / quilt
    ctx.fillStyle = isMaster ? '#7f3348' : '#3d5a73';
    ctx.beginPath();
    ctx.roundRect(bx + 18, by + 3, bedW - 21, bedH - 6, 4);
    ctx.fill();
    ctx.fillStyle = isMaster ? '#a14860' : '#527796';
    ctx.fillRect(bx + 18, by + 3, 9, bedH - 6);

    // Pillows (2 for Master, 1 for Secondary)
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

    // Nightstand beside the bed (with warm lamp dot)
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

    // Wardrobe along top-right / far wall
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
    // Double wardrobe door seam & brass handles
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
    // Long Kitchen Countertop along top/left wall with Gas Stove + Frying Pan + Stainless Sink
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

    // Gas Stove plate + 2 dark burners
    ctx.fillStyle = '#1e2426';
    ctx.fillRect(kx + 6, ky + 3, 36, ch - 6);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(kx + 16, ky + ch / 2, 5.5, 0, Math.PI * 2);
    ctx.arc(kx + 32, ky + ch / 2, 5.5, 0, Math.PI * 2);
    ctx.stroke();
    // Frying pan on left burner
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(kx + 16, ky + ch / 2, 4, 0, Math.PI * 2);
    ctx.fill();

    // Stainless kitchen sink basin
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

    // Small dining/prep counter if room is tall enough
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
    // 1. Glass Corner Shower Enclosure (top-left)
    const shSize = Math.min(34, Math.floor(Math.min(w, h) * 0.36));
    const sx = x + 10;
    const sy = y + 10;
    ctx.fillStyle = 'rgba(148, 210, 228, 0.22)';
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.65)';
    ctx.lineWidth = 1.8;
    ctx.fillRect(sx, sy, shSize, shSize);
    ctx.strokeRect(sx, sy, shSize, shSize);
    // Shower drain & metallic showerhead
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(sx + shSize / 2, sy + shSize / 2, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(sx + 7, sy + 7, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // 2. Ceramic Toilet (top-right)
    const tx = x + w - 28;
    const ty = y + 12;
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(tx, ty, 16, 7, 2); // tank
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(tx + 8, ty + 14, 7, 8.5, 0, 0, Math.PI * 2); // bowl
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.ellipse(tx + 8, ty + 14.5, 4, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3. Vanity Sink (bottom-right)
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
    ctx.fillRect(vx + 10.5, vy + 1.5, 3, 4); // faucet
    return;
  }

  if (kind === 'study') {
    // 1. Bookshelf along bottom wall (with colorful vertical book spines!)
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

    // 2. Study Desk (center-right) + open book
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
    // Open notebook on desk
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(dx + 14, dy + 6, 16, 11);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(dx + 22, dy + 6);
    ctx.lineTo(dx + 22, dy + 17);
    ctx.stroke();

    // 3. Round Stool / Chair tucked below the desk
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
    // Sunny balcony planter pots along the railing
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

export function renderGame2Canvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: Game2State
): CameraProjection {
  const cfg = getGame2Config();
  const T = state.tileSize;
  const p = state.player;
  const { camX, camY } = computeCamera(width, height, state);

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

  for (let r = startRow; r <= endRow; r++) {
    for (let c = startCol; c <= endCol; c++) {
      const isRoad = Math.abs(c - cx) <= 1 || Math.abs(r - cy) <= 1;
      const checker = (r + c) % 2 === 0;
      ctx.fillStyle = isRoad ? (checker ? '#3a332a' : '#352e26') : checker ? '#232e21' : '#1f291d';
      ctx.fillRect(c * T, r * T, T, T);
      ctx.strokeStyle = 'rgba(255,255,255,0.03)';
      ctx.strokeRect(c * T, r * T, T, T);
    }
  }

  // 2. Safe House interior (wooden planks + bed + 10x5 chest + south doorway)
  const sh = state.safeHouse;
  const shIntact = sh.durability > 0;
  ctx.fillStyle = shIntact ? '#493728' : '#382422';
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

  // Camp Bed (top-left)
  const bx = sh.bedX - sh.bedW / 2;
  const by = sh.bedY - sh.bedH / 2;
  ctx.fillStyle = '#5c2d16';
  ctx.beginPath();
  ctx.roundRect(bx - 3, by - 3, sh.bedW + 6, sh.bedH + 6, 6);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(bx + 3, by + 4, 20, sh.bedH - 8, 4);
  ctx.fill();
  ctx.fillStyle = '#9a3412';
  ctx.beginPath();
  ctx.roundRect(bx + 26, by + 3, sh.bedW - 29, sh.bedH - 6, 4);
  ctx.fill();
  ctx.fillStyle = '#c2410c';
  ctx.fillRect(bx + 26, by + 3, 8, sh.bedH - 6);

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

  // 2b. Multi-Room Enterable Ruined Houses (distinct floors + unmistakable furniture, NO text!)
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

      // Floor tiling / wood grain pattern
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

    // Subtle warm threshold highlight at the 2 open living-room entrances
    for (const ent of hs.entrances) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
      ctx.fillRect(ent.x, ent.y, ent.w, ent.h);
    }
  }

  // Safe House Front Door threshold
  ctx.fillStyle = shIntact ? 'rgba(74, 222, 128, 0.22)' : 'rgba(239, 68, 68, 0.28)';
  ctx.fillRect(sh.doorX - sh.doorW / 2, sh.doorY - 2, sh.doorW, 20);
  ctx.strokeStyle = shIntact ? '#4ade80' : '#ef4444';
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 2;
  ctx.strokeRect(sh.doorX - sh.doorW / 2, sh.doorY, sh.doorW, 16);
  ctx.setLineDash([]);

  // 3. Obstacles (solid walls, balcony railings/fences, trees, boulders)
  for (const o of state.obstacles) {
    if (o.x + o.w < camX - 40 || o.x > camX + width + 40 || o.y + o.h < camY - 40 || o.y > camY + height + 40) {
      continue;
    }
    if (o.kind === 'wall') {
      ctx.fillStyle = '#6b6359';
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = '#3b352f';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(o.x, o.y, o.w, o.h);
    } else if (o.kind === 'fence') {
      // Balcony outer railing (open sightline over railing!)
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(o.x, o.y, o.w, o.h);
    } else if (o.kind === 'tree') {
      const cxT = o.x + o.w / 2;
      const cyT = o.y + o.h / 2;
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.arc(cxT + 4, cyT + 5, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d4a2b';
      ctx.beginPath();
      ctx.arc(cxT, cyT, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3d6338';
      ctx.beginPath();
      ctx.arc(cxT - 3, cyT - 3, 11, 0, Math.PI * 2);
      ctx.fill();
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

  // 5. Ground Loot Drops (ONLY drawn when unobstructed by solid walls!)
  for (const d of state.drops) {
    if (d.x < camX - 40 || d.x > camX + width + 40 || d.y < camY - 40 || d.y > camY + height + 40) continue;
    if (!hasWallLineOfSight(state, p.x, p.y, d.x, d.y)) continue;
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

  // 6. Articulated Zombie Models (ONLY drawn when unobstructed by solid walls!)
  for (const z of state.zombies) {
    if (z.x < camX - 48 || z.x > camX + width + 48 || z.y < camY - 48 || z.y > camY + height + 48) continue;
    if (!hasWallLineOfSight(state, p.x, p.y, z.x, z.y)) continue;
    drawZombieModel(ctx, z);
  }

  // 7. Articulated Player Survivor Model + Melee Slash Arc VFX
  drawPlayerModel(ctx, p);

  if (p.slashAnimSec > 0) {
    const mainItem = getActiveMainHandItem(p);
    const hasWeapon = mainItem !== null && mainItem.category === 'weapon' && (mainItem.durability ?? 0) > 0;
    const alpha = Math.min(1, p.slashAnimSec / 0.2);
    const rangePx = (hasWeapon ? cfg.weapon.knifeRangeTiles : 1.15) * T;
    ctx.save();
    ctx.strokeStyle = `rgba(254, 240, 138, ${alpha * 0.9})`;
    ctx.fillStyle = `rgba(254, 240, 138, ${alpha * 0.22})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.arc(p.x, p.y, rangePx, p.slashAngle - 0.95, p.slashAngle + 0.95);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 8. TRUE 2D WALL-OCCLUDED VISIBILITY SHADOW MASK!
  // Blocks seeing inside rooms through walls AND seeing outside through walls (Safe House included — only doorway sees out!)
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
    ctx.save();
    ctx.fillStyle = 'rgba(7, 10, 9, 0.96)';
    ctx.beginPath();
    // Outer viewport rect (clockwise)
    ctx.rect(camX - 20, camY - 20, width + 40, height + 40);
    // Cut out the exact visible polygon using evenodd fill rule
    ctx.moveTo(visPoly[0].x, visPoly[0].y);
    for (let i = 1; i < visPoly.length; i++) {
      ctx.lineTo(visPoly[i].x, visPoly[i].y);
    }
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.restore();
  }

  // Safe House Door durability status label (kept readable above shadow edge when near/inside)
  if (hasWallLineOfSight(state, p.x, p.y, sh.doorX, sh.doorY + 4)) {
    ctx.fillStyle = shIntact ? '#bbf7d0' : '#fecaca';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      shIntact ? `房门 ${sh.durability}/${sh.maxDurability}` : '房门已破损！',
      sh.doorX,
      sh.doorY + 30
    );
    ctx.textAlign = 'left';
  }

  // 9. Floating Combat/Loot Texts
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

  // 10. Night Lighting Vignette Overlay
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

  return { camX, camY };
}
