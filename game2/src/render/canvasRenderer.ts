import { getGame2Config } from '../core/config';
import { isNightTime } from '../core/engine';
import { ITEM_META } from '../core/items';
import type { Game2State } from '../core/types';

export function renderGame2Canvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: Game2State
): void {
  const cfg = getGame2Config();
  const T = state.tileSize;
  const p = state.player;
  const worldW = state.mapTilesW * T;
  const worldH = state.mapTilesH * T;

  // Camera centered smoothly on player, clamped to village bounds
  const camX = Math.max(0, Math.min(worldW - width, p.x - width / 2));
  const camY = Math.max(0, Math.min(worldH - height, p.y - height / 2));

  ctx.save();
  ctx.fillStyle = '#1b221a';
  ctx.fillRect(0, 0, width, height);
  ctx.translate(-Math.round(camX), -Math.round(camY));

  // 1. Ground tiles (weathered village grass + crossroads)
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
      if (isRoad) {
        ctx.fillStyle = checker ? '#3a332a' : '#352e26';
      } else {
        ctx.fillStyle = checker ? '#232e21' : '#1f291d';
      }
      ctx.fillRect(c * T, r * T, T, T);
      ctx.strokeStyle = 'rgba(255,255,255,0.03)';
      ctx.strokeRect(c * T, r * T, T, T);
    }
  }

  // 2. Safe House interior (no roof, warm wooden planks + bed + safe glow!)
  const sh = state.safeHouse;
  const shIntact = sh.durability > 0;
  ctx.fillStyle = shIntact ? '#493728' : '#382422';
  ctx.fillRect(sh.x, sh.y, sh.w, sh.h);

  // Wooden plank lines
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 1;
  for (let y = sh.y + 16; y < sh.y + sh.h; y += 16) {
    ctx.beginPath();
    ctx.moveTo(sh.x, y);
    ctx.lineTo(sh.x + sh.w, y);
    ctx.stroke();
  }

  // Safe zone inner border glow
  ctx.strokeStyle = shIntact ? 'rgba(74, 222, 128, 0.55)' : 'rgba(248, 113, 113, 0.65)';
  ctx.lineWidth = 3;
  ctx.strokeRect(sh.x + 3, sh.y + 3, sh.w - 6, sh.h - 6);

  // Camp bed inside top-left corner of Safe House
  ctx.fillStyle = '#7c2d12';
  ctx.fillRect(sh.x + 18, sh.y + 18, 66, 36);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(sh.x + 22, sh.y + 22, 16, 28);
  ctx.fillStyle = '#9a3412';
  ctx.fillRect(sh.x + 42, sh.y + 22, 38, 28);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('🛏️ 休息区', sh.x + 20, sh.y + 68);

  // Safe House Front Door threshold (south wall gap)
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
    shIntact ? `安全屋房门 ${sh.durability}/${sh.maxDurability}` : '⚠️ 房门已破损！',
    sh.doorX,
    sh.doorY + 30
  );
  ctx.textAlign = 'left';

  // 3. Obstacles (walls, village huts, trees, rocks)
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

  // 4. Subtle 5-tile vision radius ring (shows spawn-exclusion boundary!)
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.setLineDash([8, 8]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(p.x, p.y, cfg.zombie.viewRadiusTiles * T, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 5. Ground Loot Drops
  for (const d of state.drops) {
    const meta = ITEM_META[d.item.itemId];
    const pulse = 0.8 + 0.2 * Math.sin(d.ageSec * 5);
    ctx.fillStyle = `rgba(250, 204, 21, ${0.22 * pulse})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meta.icon, d.x, d.y);
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = '#fef08a';
    const durStr = d.item.durability !== undefined ? `(${d.item.durability})` : '';
    ctx.fillText(`${meta.name}${durStr}`, d.x, d.y + 18);
  }

  // 6. Zombies
  for (const z of state.zombies) {
    if (z.x < camX - 40 || z.x > camX + width + 40 || z.y < camY - 40 || z.y > camY + height + 40) continue;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(z.x, z.y + 11, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Zombie body
    ctx.fillStyle = z.hitFlashSec > 0 ? '#ffffff' : z.aggroed ? '#5f8a52' : '#4a6646';
    ctx.beginPath();
    ctx.arc(z.x, z.y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = z.aggroed ? '#ef4444' : '#263824';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Eyes facing player
    const ang = Math.atan2(p.y - z.y, p.x - z.x);
    const ex = z.x + Math.cos(ang) * 6;
    const ey = z.y + Math.sin(ang) * 6;
    ctx.fillStyle = z.aggroed ? '#ff2a2a' : '#d9f99d';
    ctx.beginPath();
    ctx.arc(ex - Math.sin(ang) * 3.5, ey + Math.cos(ang) * 3.5, 2.2, 0, Math.PI * 2);
    ctx.arc(ex + Math.sin(ang) * 3.5, ey - Math.cos(ang) * 3.5, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // HP bar
    const hpPct = Math.max(0, z.hp / z.maxHp);
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(z.x - 16, z.y - 23, 32, 5);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(z.x - 15, z.y - 22, 30 * hpPct, 3);
  }

  // 7. Player Survivor Sprite
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 12, 14, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Poison aura
  if (p.poison) {
    ctx.strokeStyle = 'rgba(163, 230, 53, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Player body (white vest if wearing white armor!)
  const hasArmor = p.equipment.bodyArmor !== null && (p.equipment.bodyArmor.durability ?? 0) > 0;
  ctx.fillStyle = p.hitFlashSec > 0 ? '#fca5a5' : hasArmor ? '#e2e8f0' : '#c08457';
  ctx.beginPath();
  ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = p.inSafeZone ? '#4ade80' : '#38bdf8';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Direction indicator / knife blade
  const hasKnife = p.equipment.mainHand !== null && (p.equipment.mainHand.durability ?? 0) > 0;
  const kx = p.x + Math.cos(p.facingAngle) * 18;
  const ky = p.y + Math.sin(p.facingAngle) * 18;
  ctx.strokeStyle = hasKnife ? '#f8fafc' : '#fde68a';
  ctx.lineWidth = hasKnife ? 3.5 : 2.5;
  ctx.beginPath();
  ctx.moveTo(p.x + Math.cos(p.facingAngle) * 10, p.y + Math.sin(p.facingAngle) * 10);
  ctx.lineTo(kx + Math.cos(p.facingAngle) * (hasKnife ? 8 : 3), ky + Math.sin(p.facingAngle) * (hasKnife ? 8 : 3));
  ctx.stroke();

  // Melee Slash Arc VFX
  if (p.slashAnimSec > 0) {
    const alpha = Math.min(1, p.slashAnimSec / 0.18);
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

  // Sleeping Zzz icon
  if (p.isSleeping) {
    ctx.font = 'bold 14px sans-serif';
    ctx.fillStyle = '#93c5fd';
    ctx.textAlign = 'center';
    ctx.fillText('💤 休息中...', p.x, p.y - 24);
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

  // 9. Day / Night Atmospheric Lighting Overlay (screen-space)
  const night = isNightTime(state);
  if (night) {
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
    grad.addColorStop(0, 'rgba(10, 16, 32, 0.14)');
    grad.addColorStop(0.65, 'rgba(8, 12, 26, 0.58)');
    grad.addColorStop(1, 'rgba(4, 7, 16, 0.84)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }
}
