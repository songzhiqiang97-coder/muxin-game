import { getGame2Config } from '../core/config';
import { isNightTime } from '../core/engine';
import { getActiveMainHandItem, ITEM_META } from '../core/items';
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

  // Detailed Camp Bed inside Safe House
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
    } else {
      ctx.fillStyle = '#57534e';
      ctx.beginPath();
      ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#78716c';
      ctx.lineWidth = 1.5;
      ctx.stroke();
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

  // 5. Ground Loot Drops (using our crisp hand-crafted item textures!)
  for (const d of state.drops) {
    const meta = ITEM_META[d.item.itemId];
    const pulse = 0.8 + 0.2 * Math.sin(d.ageSec * 5);
    ctx.fillStyle = `rgba(250, 204, 21, ${0.24 * pulse})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, 17, 0, Math.PI * 2);
    ctx.fill();
    const img = getItemTextureImage(d.item.itemId);
    if (img) {
      ctx.drawImage(img, d.x - 14, d.y - 14, 28, 28);
    }
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'center';
    const durStr = d.item.durability !== undefined ? `(${d.item.durability})` : '';
    ctx.fillText(`${meta.name}${durStr}`, d.x, d.y + 21);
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
    const hasKnife = mainItem !== null && mainItem.itemId === 'white_knife' && (mainItem.durability ?? 0) > 0;
    const alpha = Math.min(1, p.slashAnimSec / 0.2);
    const rangePx = (hasKnife ? cfg.weapon.knifeRangeTiles : 1.15) * T;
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
