import { getGame2Config } from '../core/config';
import { isNightTime } from '../core/engine';
import { getActiveMainHandItem } from '../core/items';
import type { Game2State } from '../core/types';
import { drawPlayerModel, drawZombieModel, getItemTextureImage } from './sprites';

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

  // 2. Safe House interior (no roof, wooden planks + detailed bed + front door)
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

  // Detailed Camp Bed inside Safe House (top-left)
  const bx = sh.bedX - sh.bedW / 2;
  const by = sh.bedY - sh.bedH / 2;
  ctx.fillStyle = '#5c2d16';
  ctx.beginPath();
  ctx.roundRect(bx - 3, by - 3, sh.bedW + 6, sh.bedH + 6, 6);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0'; // pillow
  ctx.beginPath();
  ctx.roundRect(bx + 3, by + 4, 20, sh.bedH - 8, 4);
  ctx.fill();
  ctx.fillStyle = '#9a3412'; // warm blanket
  ctx.beginPath();
  ctx.roundRect(bx + 26, by + 3, sh.bedW - 29, sh.bedH - 6, 4);
  ctx.fill();
  ctx.fillStyle = '#c2410c';
  ctx.fillRect(bx + 26, by + 3, 8, sh.bedH - 6);

  // Detailed Wooden Storage Chest inside Safe House (top-right, 10x5 = 50 slots)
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
  // Iron straps & lid seam
  ctx.fillStyle = '#475569';
  ctx.fillRect(chx + 6, chy + 1, 5, sh.chestH - 2);
  ctx.fillRect(chx + sh.chestW - 11, chy + 1, 5, sh.chestH - 2);
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(chx + 1, chy + sh.chestH * 0.48);
  ctx.lineTo(chx + sh.chestW - 1, chy + sh.chestH * 0.48);
  ctx.stroke();
  // Brass latch
  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 1.2;
  ctx.fillRect(sh.chestX - 4, chy + sh.chestH * 0.48 - 4, 8, 9);
  ctx.strokeRect(sh.chestX - 4, chy + sh.chestH * 0.48 - 4, 8, 9);

  // 2b. Multi-Room Enterable Ruined Village Houses (floors, room labels & open entrances)
  for (const hs of state.houses) {
    if (hs.x + hs.w < camX - 60 || hs.x > camX + width + 60 || hs.y + hs.h < camY - 60 || hs.y > camY + height + 60) {
      continue;
    }
    for (const room of hs.rooms) {
      const fill =
        room.kind === 'bedroom'
          ? '#46382d'
          : room.kind === 'kitchen'
          ? '#373f40'
          : room.kind === 'bathroom'
          ? '#2d3a40'
          : '#3d3731';
      ctx.fillStyle = fill;
      ctx.fillRect(room.x, room.y, room.w, room.h);

      // Subtle floor pattern per room type
      ctx.strokeStyle = 'rgba(255,255,255,0.045)';
      ctx.lineWidth = 1;
      if (room.kind === 'bedroom') {
        for (let py = room.y + 16; py < room.y + room.h; py += 16) {
          ctx.beginPath();
          ctx.moveTo(room.x, py);
          ctx.lineTo(room.x + room.w, py);
          ctx.stroke();
        }
      } else if (room.kind === 'kitchen' || room.kind === 'bathroom') {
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

      // Quiet room label
      ctx.fillStyle = 'rgba(226, 232, 240, 0.24)';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(room.label, room.x + room.w / 2, room.y + room.h / 2);
    }

    // Highlight the 2 open exterior entrances (no doors)
    for (const ent of hs.entrances) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
      ctx.fillRect(ent.x, ent.y, ent.w, ent.h);
    }
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Safe House Front Door threshold
  ctx.fillStyle = shIntact ? 'rgba(74, 222, 128, 0.22)' : 'rgba(239, 68, 68, 0.28)';
  ctx.fillRect(sh.doorX - sh.doorW / 2, sh.doorY - 2, sh.doorW, 20);
  ctx.strokeStyle = shIntact ? '#4ade80' : '#ef4444';
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 2;
  ctx.strokeRect(sh.doorX - sh.doorW / 2, sh.doorY, sh.doorW, 16);
  ctx.setLineDash([]);
  ctx.fillStyle = shIntact ? '#bbf7d0' : '#fecaca';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    shIntact ? `房门 ${sh.durability}/${sh.maxDurability}` : '房门已破损！',
    sh.doorX,
    sh.doorY + 30
  );
  ctx.textAlign = 'left';

  // 3. Obstacles (walls, village ruins, trees, boulders)
  for (const o of state.obstacles) {
    if (o.x + o.w < camX - 40 || o.x > camX + width + 40 || o.y + o.h < camY - 40 || o.y > camY + height + 40) {
      continue;
    }
    if (o.kind === 'wall') {
      ctx.fillStyle = '#6b6359';
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = '#3e3832';
      ctx.lineWidth = 2;
      ctx.strokeRect(o.x, o.y, o.w, o.h);
    } else if (o.kind === 'hut') {
      ctx.fillStyle = '#3f352f';
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = '#6b5a4e';
      ctx.lineWidth = 3;
      ctx.strokeRect(o.x + 2, o.y + 2, o.w - 4, o.h - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('废弃民房', o.x + o.w / 2, o.y + o.h / 2 + 4);
      ctx.textAlign = 'left';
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

  // 4. Subtle 5-tile vision radius ring
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.setLineDash([8, 8]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(p.x, p.y, cfg.zombie.viewRadiusTiles * T, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 5. Ground Loot Drops (enlarged to match the yellow halo circle, icon-only without text)
  for (const d of state.drops) {
    const pulse = 0.8 + 0.2 * Math.sin(d.ageSec * 5);
    const haloR = 17;
    const iconSize = 36; // matches the 34px yellow circle diameter cleanly accounting for SVG margin
    ctx.fillStyle = `rgba(250, 204, 21, ${0.24 * pulse})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, haloR, 0, Math.PI * 2);
    ctx.fill();
    const img = getItemTextureImage(d.item.itemId);
    if (img) {
      ctx.drawImage(img, d.x - iconSize / 2, d.y - iconSize / 2, iconSize, iconSize);
    }
  }

  // 6. Articulated Zombie Models
  for (const z of state.zombies) {
    if (z.x < camX - 48 || z.x > camX + width + 48 || z.y < camY - 48 || z.y > camY + height + 48) continue;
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

  // 8. Floating Combat/Loot Texts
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

  // 9. Night Lighting Vignette Overlay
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
