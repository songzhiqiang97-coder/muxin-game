import type { ItemId, PlayerEntity, RemotePlayerState, ZombieEntity } from '../core/types';
import { getActiveMainHandItem } from '../core/items';

/**
 * Hand-crafted local vector textures for every material, food, water, medicine, weapon & armor.
 * Zero external network URLs -> 100% offline .exe compatible!
 */
export const ITEM_SVG: Record<ItemId, string> = {
  rice: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <path d="M12 11 Q20 7 28 11 L31 31 Q20 36 9 31 Z" fill="#c7a97b" stroke="#6b5234" stroke-width="2"/>
    <path d="M13 12 Q20 15 27 12" fill="none" stroke="#8c6d46" stroke-width="2"/>
    <ellipse cx="20" cy="11" rx="7" ry="3.2" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.2"/>
    <circle cx="17" cy="10.5" r="1.2" fill="#e2e8f0"/><circle cx="21" cy="11.5" r="1.3" fill="#fff"/>
    <circle cx="23.5" cy="10.2" r="1.1" fill="#e2e8f0"/>
    <rect x="13" y="19" width="14" height="7" rx="2" fill="#efe2c6" opacity="0.85"/>
    <text x="20" y="25" text-anchor="middle" font-size="6.5" font-weight="900" fill="#6b5234">米</text>
  </svg>`,

  flour: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <path d="M11 12 L15 7 L25 7 L29 12 L31 32 Q20 36 9 32 Z" fill="#e7dcc8" stroke="#8a795d" stroke-width="2"/>
    <path d="M12 13 H28" stroke="#b45309" stroke-width="2.2"/>
    <path d="M20 17 V29 M17 20 L20 18 L23 20 M17 24 L20 22 L23 24" stroke="#ca8a04" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  </svg>`,

  water_bottle: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <rect x="16" y="4" width="8" height="4.5" rx="1.5" fill="#1d4ed8" stroke="#1e3a8a" stroke-width="1.3"/>
    <path d="M15 9 H25 L27 14 V33 Q27 36 24 36 H16 Q13 36 13 33 V14 Z" fill="#38bdf8" fill-opacity="0.88" stroke="#0284c7" stroke-width="2"/>
    <path d="M15 18 H25 V27 H15 Z" fill="#e0f2fe" fill-opacity="0.8"/>
    <path d="M17 12 V32" stroke="#ffffff" stroke-opacity="0.65" stroke-width="2" stroke-linecap="round"/>
    <path d="M20 20 Q23 23.5 20 25.5 Q17 23.5 20 20 Z" fill="#0284c7"/>
  </svg>`,

  wood: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-18 20 20)">
      <rect x="5" y="10" width="28" height="9" rx="3" fill="#854d27" stroke="#451a03" stroke-width="1.8"/>
      <ellipse cx="32" cy="14.5" rx="3" ry="4.5" fill="#d6a77a" stroke="#451a03" stroke-width="1.5"/>
      <circle cx="32" cy="14.5" r="1.4" fill="#854d27"/>
      <rect x="7" y="20" width="28" height="9" rx="3" fill="#713f12" stroke="#451a03" stroke-width="1.8"/>
      <ellipse cx="34" cy="24.5" rx="3" ry="4.5" fill="#e6be94" stroke="#451a03" stroke-width="1.5"/>
      <path d="M11 14 H25 M13 24 H27" stroke="#5c2d16" stroke-width="1.2"/>
    </g>
    <rect x="17" y="10" width="4" height="20" rx="1" fill="#d97706" stroke="#78350f" stroke-width="1"/>
  </svg>`,

  stone: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <polygon points="9,28 7,18 15,10 27,11 34,20 31,30 19,33" fill="#78716c" stroke="#292524" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="15,10 27,11 24,20 13,18" fill="#a8a29e"/>
    <polygon points="24,20 34,20 31,30 19,33" fill="#57534e"/>
    <path d="M13 18 L19 33 M24 20 L27 11" stroke="#44403c" stroke-width="1.3"/>
  </svg>`,

  iron: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <polygon points="6,24 14,13 33,13 35,23 26,31 8,31" fill="#94a3b8" stroke="#1e293b" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="14,13 33,13 26,21 9,21" fill="#e2e8f0"/>
    <polygon points="26,21 33,13 35,23 26,31" fill="#64748b"/>
    <path d="M14 17 H25" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`,

  bandage: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <rect x="7" y="12" width="26" height="16" rx="5" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/>
    <rect x="13" y="12" width="14" height="16" fill="#e2e8f0"/>
    <path d="M20 15 V25 M15 20 H25" stroke="#ef4444" stroke-width="3" stroke-linecap="round"/>
  </svg>`,

  antidote: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <rect x="16" y="5" width="8" height="4" rx="1" fill="#92400e"/>
    <path d="M17 9 V15 L10 30 Q9 34 13 35 H27 Q31 34 30 30 L23 15 V9 Z" fill="#1e293b" stroke="#94a3b8" stroke-width="2"/>
    <path d="M13 24 L11 31 Q11 33 14 33 H26 Q29 33 29 31 L27 24 Z" fill="#4ade80"/>
    <circle cx="18" cy="29" r="1.5" fill="#dcfce7"/><circle cx="23" cy="27" r="1.1" fill="#dcfce7"/>
  </svg>`,

  white_armor: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <path d="M11 8 L16 6 L20 10 L24 6 L29 8 L35 15 L30 20 L28 18 V33 H12 V18 L10 20 L5 15 Z" fill="#e2e8f0" stroke="#475569" stroke-width="2" stroke-linejoin="round"/>
    <path d="M15 12 H25 V23 L20 27 L15 23 Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.4"/>
    <path d="M12 28 H28" stroke="#64748b" stroke-width="2.2"/>
    <rect x="18" y="26.5" width="4" height="3.2" rx="0.8" fill="#cbd5e1" stroke="#475569" stroke-width="1"/>
  </svg>`,

  white_knife: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-42 20 20)">
      <path d="M20 4 L24.5 11 V23 H15.5 V11 Z" fill="#e2e8f0" stroke="#475569" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M20 5 V22" stroke="#ffffff" stroke-width="1.5"/>
      <rect x="13" y="23" width="14" height="3" rx="1" fill="#64748b" stroke="#1e293b" stroke-width="1.2"/>
      <rect x="17" y="26" width="6" height="10" rx="1.5" fill="#78350f" stroke="#292524" stroke-width="1.5"/>
      <path d="M17 29 H23 M17 32 H23" stroke="#b45309" stroke-width="1.2"/>
    </g>
  </svg>`,

  wood_axe: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-38 20 20)">
      <rect x="17.5" y="7" width="5" height="29" rx="2" fill="#92400e" stroke="#451a03" stroke-width="1.6"/>
      <path d="M17 9 H29 Q33 14 29 21 H20 L17 17 Z" fill="#d6a77a" stroke="#5c2d16" stroke-width="1.8" stroke-linejoin="round"/>
      <rect x="16.5" y="10" width="6.5" height="7" rx="1.2" fill="#78350f" stroke="#451a03" stroke-width="1.2"/>
    </g>
  </svg>`,

  wood_pickaxe: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-38 20 20)">
      <rect x="17.8" y="9" width="4.4" height="27" rx="2" fill="#92400e" stroke="#451a03" stroke-width="1.6"/>
      <path d="M6 15 Q13 7 20 8 Q27 7 34 15 L31 18 Q25 12.5 20 13 Q15 12.5 9 18 Z" fill="#d6a77a" stroke="#5c2d16" stroke-width="1.8" stroke-linejoin="round"/>
      <rect x="16.8" y="8" width="6.4" height="5.5" rx="1.2" fill="#713f12" stroke="#451a03" stroke-width="1.2"/>
    </g>
  </svg>`,

  wood_hammer: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-38 20 20)">
      <rect x="17.5" y="11" width="5" height="25" rx="2" fill="#854d27" stroke="#451a03" stroke-width="1.6"/>
      <rect x="10" y="6" width="20" height="9" rx="2.2" fill="#b47b4e" stroke="#5c2d16" stroke-width="1.8"/>
      <rect x="11" y="7" width="18" height="3" rx="1" fill="#e6be94" opacity="0.65"/>
    </g>
  </svg>`,

  stone_axe: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-38 20 20)">
      <rect x="17.5" y="7" width="5" height="29" rx="2" fill="#78350f" stroke="#292524" stroke-width="1.6"/>
      <path d="M17 8 H30 Q34 14 30 22 H20 L17 17 Z" fill="#a8a29e" stroke="#292524" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M28 10 Q31 14.5 28 20" fill="none" stroke="#e7e5e4" stroke-width="1.4"/>
      <rect x="16.5" y="10" width="6.5" height="7" rx="1.2" fill="#57534e" stroke="#292524" stroke-width="1.2"/>
    </g>
  </svg>`,

  stone_pickaxe: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-38 20 20)">
      <rect x="17.8" y="9" width="4.4" height="27" rx="2" fill="#78350f" stroke="#292524" stroke-width="1.6"/>
      <path d="M5.5 15.5 Q13 7 20 8 Q27 7 34.5 15.5 L31 18.5 Q25 12.5 20 13 Q15 12.5 9 18.5 Z" fill="#a8a29e" stroke="#292524" stroke-width="1.8" stroke-linejoin="round"/>
      <rect x="16.8" y="8" width="6.4" height="5.5" rx="1.2" fill="#57534e" stroke="#292524" stroke-width="1.2"/>
    </g>
  </svg>`,

  stone_hammer: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-38 20 20)">
      <rect x="17.5" y="11" width="5" height="25" rx="2" fill="#78350f" stroke="#292524" stroke-width="1.6"/>
      <rect x="9.5" y="5.5" width="21" height="10" rx="2.2" fill="#a8a29e" stroke="#292524" stroke-width="1.8"/>
      <rect x="11" y="6.5" width="18" height="3" rx="1" fill="#e7e5e4" opacity="0.65"/>
    </g>
  </svg>`,

  iron_axe: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-38 20 20)">
      <rect x="17.5" y="6" width="5" height="30" rx="2" fill="#475569" stroke="#0f172a" stroke-width="1.6"/>
      <path d="M16 8 H31 Q35 14 31 23 H19 L16 17 Z" fill="#cbd5e1" stroke="#1e293b" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M29 9.5 Q32.5 14.5 29 21.5" fill="none" stroke="#ffffff" stroke-width="1.8"/>
      <rect x="16.2" y="10" width="7" height="7" rx="1.2" fill="#38bdf8" stroke="#0f172a" stroke-width="1.2"/>
    </g>
  </svg>`,

  iron_pickaxe: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-38 20 20)">
      <rect x="17.8" y="8" width="4.4" height="28" rx="2" fill="#475569" stroke="#0f172a" stroke-width="1.6"/>
      <path d="M5 16 Q13 6 20 7.5 Q27 6 35 16 L31.5 19 Q25 12 20 12.8 Q15 12 8.5 19 Z" fill="#e2e8f0" stroke="#1e293b" stroke-width="1.8" stroke-linejoin="round"/>
      <rect x="16.5" y="7.5" width="7" height="5.5" rx="1.2" fill="#38bdf8" stroke="#0f172a" stroke-width="1.2"/>
    </g>
  </svg>`,

  iron_hammer: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g transform="rotate(-38 20 20)">
      <rect x="17.5" y="11" width="5" height="25" rx="2" fill="#475569" stroke="#0f172a" stroke-width="1.6"/>
      <rect x="8.5" y="5" width="23" height="10.5" rx="2.2" fill="#cbd5e1" stroke="#1e293b" stroke-width="1.8"/>
      <rect x="10" y="6.2" width="20" height="3.2" rx="1" fill="#ffffff" opacity="0.8"/>
      <rect x="16.5" y="14.5" width="7" height="3" fill="#38bdf8"/>
    </g>
  </svg>`,

  wood_bench: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <rect x="5" y="7" width="30" height="26" rx="3" fill="#854d27" stroke="#3b1d0b" stroke-width="2"/>
    <path d="M15 7 V33 M25 7 V33 M5 16 H35 M5 24 H35" stroke="#5c2d16" stroke-width="1.4"/>
    <rect x="9" y="10" width="22" height="5" rx="1" fill="#b47b4e" opacity="0.65"/>
  </svg>`,

  stone_bench: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <rect x="5" y="7" width="30" height="26" rx="3" fill="#78716c" stroke="#292524" stroke-width="2"/>
    <path d="M15 7 V33 M25 7 V33 M5 16 H35 M5 24 H35" stroke="#44403c" stroke-width="1.4"/>
    <rect x="9" y="10" width="22" height="5" rx="1" fill="#a8a29e" opacity="0.7"/>
  </svg>`,

  iron_bench: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <rect x="5" y="7" width="30" height="26" rx="3" fill="#64748b" stroke="#0f172a" stroke-width="2"/>
    <path d="M11 7 V33 M17 7 V33 M23 7 V33 M29 7 V33 M5 13 H35 M5 19 H35 M5 25 H35" stroke="#334155" stroke-width="1"/>
    <rect x="8" y="9" width="24" height="4" rx="1" fill="#38bdf8" opacity="0.65"/>
  </svg>`,

  cooked_rice: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <path d="M7 21 H33 C33 29 28 34 20 34 C12 34 7 29 7 21 Z" fill="#b45309" stroke="#451a03" stroke-width="1.8"/>
    <path d="M9 21 C10 13 15 11 20 11 C25 11 30 13 31 21 Z" fill="#fefce8" stroke="#ca8a04" stroke-width="1.4"/>
    <path d="M14 9 Q15 6 14 4 M20 8 Q21 5 20 3 M26 9 Q27 6 26 4" stroke="#e2e8f0" stroke-width="1.5" stroke-linecap="round" fill="none" opacity="0.8"/>
  </svg>`,

  steamed_bun: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <ellipse cx="20" cy="25" rx="14" ry="9" fill="#fef3c7" stroke="#b45309" stroke-width="1.8"/>
    <path d="M8 24 C8 14 14 11 20 11 C26 11 32 14 32 24" fill="#fffbeb" stroke="#d97706" stroke-width="1.6"/>
    <path d="M15 9 Q16 6 15 4 M22 8 Q23 5 22 3" stroke="#e2e8f0" stroke-width="1.5" stroke-linecap="round" fill="none" opacity="0.8"/>
  </svg>`,

  boiled_water: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <rect x="11" y="13" width="18" height="21" rx="4" fill="#38bdf8" stroke="#0369a1" stroke-width="2"/>
    <rect x="15" y="8" width="10" height="5" rx="1.5" fill="#bae6fd" stroke="#0369a1" stroke-width="1.5"/>
    <path d="M14 23 Q20 20 26 23" stroke="#e0f2fe" stroke-width="2" fill="none"/>
    <circle cx="17" cy="28" r="1.8" fill="#f0f9ff"/>
    <circle cx="23" cy="26" r="1.4" fill="#f0f9ff"/>
    <path d="M16 6 Q17 3 16 1 M24 6 Q25 3 24 1" stroke="#e0f2fe" stroke-width="1.5" stroke-linecap="round" fill="none"/>
  </svg>`,

  campfire: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <circle cx="11" cy="29" r="3.5" fill="#78716c" stroke="#292524" stroke-width="1.2"/>
    <circle cx="29" cy="29" r="3.5" fill="#78716c" stroke="#292524" stroke-width="1.2"/>
    <circle cx="20" cy="33" r="3.5" fill="#78716c" stroke="#292524" stroke-width="1.2"/>
    <path d="M9 30 L31 23 M9 23 L31 30" stroke="#7c2d12" stroke-width="4" stroke-linecap="round"/>
    <path d="M20 7 C25 14 28 19 25 25 C23 28 17 28 15 25 C12 19 15 14 20 7 Z" fill="#f97316"/>
    <path d="M20 13 C23 17 24 21 22 24 C21 26 19 26 18 24 C16 21 17 17 20 13 Z" fill="#fde047"/>
  </svg>`,

  stone_pot: `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <path d="M8 14 H32 L30 28 C29 33 25 35 20 35 C15 35 11 33 10 28 Z" fill="#78716c" stroke="#292524" stroke-width="2"/>
    <ellipse cx="20" cy="14" rx="12" ry="4" fill="#a8a29e" stroke="#292524" stroke-width="1.8"/>
    <ellipse cx="20" cy="14" rx="9" ry="2.4" fill="#44403c"/>
    <path d="M6 16 H9 M31 16 H34" stroke="#44403c" stroke-width="3" stroke-linecap="round"/>
  </svg>`,
};

// Cached Image objects so Canvas can draw the crisp SVG textures at 60fps
const imageCache: Partial<Record<ItemId, HTMLImageElement>> = {};

export function getItemTextureImage(itemId: ItemId): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  const cached = imageCache[itemId];
  if (cached) return cached.complete ? cached : null;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ITEM_SVG[itemId])}`;
  imageCache[itemId] = img;
  return null;
}

/**
 * Draws an articulated top-down Survivor model (boots, backpack, white chest armor, arms, knife & head).
 */

// ---------- Realistic Post-Apocalyptic Sprite & Texture Cache (from 黑潮求生：红月魔剑) ----------
export type RealisticAssetKey =
  | 'player'
  | 'playerWalk'
  | 'dog'
  | 'dogWalk'
  | 'zombie'
  | 'ground'
  | 'houseFloor'
  | 'brickWall'
  | 'deadTree'
  | 'wreckCar';

const REALISTIC_ASSET_PATHS: Record<RealisticAssetKey, string> = {
  player: './assets/player.png',
  playerWalk: './assets/playerWalk.png',
  dog: './assets/dog.png',
  dogWalk: './assets/dogWalk.png',
  zombie: './assets/zombie.png',
  ground: './assets/ground.jpg',
  houseFloor: './assets/houseFloor.jpg',
  brickWall: './assets/brickWall.jpg',
  deadTree: './assets/deadTree.png',
  wreckCar: './assets/wreckCar.png',
};

const realisticCache: Partial<Record<RealisticAssetKey, HTMLImageElement>> = {};

export function getRealisticAsset(key: RealisticAssetKey): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  let img = realisticCache[key];
  if (!img) {
    img = new Image();
    img.src = REALISTIC_ASSET_PATHS[key];
    realisticCache[key] = img;
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

// Companion hound visual tracking state (purely cosmetic, zero gameplay mutation)
const dogVisual = { x: 0, y: 0, angle: 0, walkPhase: 0, init: false };

export function drawCompanionDog(ctx: CanvasRenderingContext2D, p: PlayerEntity): void {
  const imgIdle = getRealisticAsset('dog');
  const imgWalk = getRealisticAsset('dogWalk');
  if (!imgIdle) return;

  if (!dogVisual.init) {
    dogVisual.x = p.x - Math.cos(p.facingAngle) * 34;
    dogVisual.y = p.y - Math.sin(p.facingAngle) * 34 + 14;
    dogVisual.angle = p.facingAngle;
    dogVisual.init = true;
  }
  const targetX = p.x - Math.cos(p.facingAngle) * 32 - Math.sin(p.facingAngle) * 18;
  const targetY = p.y - Math.sin(p.facingAngle) * 32 + Math.cos(p.facingAngle) * 18;
  const dx = targetX - dogVisual.x;
  const dy = targetY - dogVisual.y;
  const d = Math.hypot(dx, dy);
  const moving = d > 6;
  if (d > 220) {
    dogVisual.x = targetX;
    dogVisual.y = targetY;
  } else if (moving) {
    const step = Math.min(d, 3.8);
    dogVisual.x += (dx / d) * step;
    dogVisual.y += (dy / d) * step;
    dogVisual.angle = Math.atan2(dy, dx);
    dogVisual.walkPhase += 0.24;
  }

  const useTrot = moving && imgWalk && Math.sin(dogVisual.walkPhase) > 0;
  const img = useTrot && imgWalk ? imgWalk : imgIdle;
  const bob = moving ? Math.abs(Math.sin(dogVisual.walkPhase * 1.4)) * 3.8 : Math.sin(performance.now() * 0.004) * 0.9;
  const facingRight = Math.cos(dogVisual.angle) > 0;
  const lean = moving ? Math.cos(dogVisual.walkPhase) * 0.07 : 0;

  ctx.save();
  ctx.translate(dogVisual.x, dogVisual.y);
  ctx.fillStyle = 'rgba(0,0,0,0.46)';
  ctx.beginPath();
  ctx.ellipse(0, 8, 15, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.scale(facingRight ? -1 : 1, 1);
  ctx.rotate(lean);
  const h = 42;
  const w = h * (img.naturalWidth / img.naturalHeight);
  ctx.drawImage(img, -w / 2, -h + 12 - bob, w, h);
  ctx.restore();
}

export function drawPlayerModel(ctx: CanvasRenderingContext2D, p: PlayerEntity): void {
  const realPlayer = getRealisticAsset('player');
  if (realPlayer) {
    const realWalk = getRealisticAsset('playerWalk');
    const hasArmor = p.equipment.chestArmor !== null && (p.equipment.chestArmor.durability ?? 0) > 0;
    const bodyAngle = p.isMoving ? p.walkAngle : p.facingAngle;
    const useWalk = p.isMoving && realWalk && Math.sin(p.walkPhase) > 0;
    const img = useWalk && realWalk ? realWalk : realPlayer;
    const now = typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
    const bob = p.isMoving ? Math.abs(Math.sin(p.walkPhase * 2)) * 4.2 : Math.sin(now * 2.5) * 1.1;
    const lean = p.slashAnimSec > 0 ? 0.16 : p.isMoving ? Math.sin(p.walkPhase) * 0.07 : 0;
    const ringCol = p.poison ? '#58e372' : hasArmor ? '#7ff3ff' : '#ef5044';

    ctx.save();
    ctx.translate(p.x, p.y);
    // Ground shadow
    const shScale = p.isMoving ? 1 - Math.abs(Math.sin(p.walkPhase)) * 0.12 : 1;
    ctx.fillStyle = 'rgba(0,0,0,0.54)';
    ctx.beginPath();
    ctx.ellipse(0, 11, 18 * shScale, 7.5 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();
    // Subtle status ring
    ctx.strokeStyle = ringCol;
    ctx.globalAlpha = p.poison ? 0.85 : 0.56;
    ctx.lineWidth = p.poison ? 2.6 : 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 11, 20, 8.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // The realistic character artwork faces down by default. Rotate it to
    // the full movement/aim angle so all eight walking directions are visible.
    ctx.rotate(bodyAngle - Math.PI / 2);
    ctx.rotate(lean);
    const h = p.isSleeping ? 52 : 68;
    const w = h * (img.naturalWidth / img.naturalHeight);
    try {
      if (p.hitFlashSec > 0 && 'filter' in ctx) ctx.filter = 'brightness(1.9) saturate(0.5)';
      else if (p.poison && 'filter' in ctx) ctx.filter = 'hue-rotate(65deg) saturate(1.35)';
    } catch {
      // Safari-safe fallback
    }
    ctx.drawImage(img, -w / 2, -h + 15 - bob, w, h);
    try {
      if ('filter' in ctx) ctx.filter = 'none';
    } catch {
      // ignore
    }
    ctx.restore();
    return;
  }
  const hasArmor = p.equipment.chestArmor !== null && (p.equipment.chestArmor.durability ?? 0) > 0;
  const mainItem = getActiveMainHandItem(p);
  const heldTool =
    mainItem && mainItem.category === 'weapon' && (mainItem.durability ?? 0) > 0 ? mainItem.itemId : null;

  ctx.save();
  ctx.translate(p.x, p.y);

  // Poison toxic ring
  if (p.poison) {
    ctx.strokeStyle = 'rgba(163, 230, 53, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Sleeping pose on bed
  if (p.isSleeping) {
    ctx.fillStyle = hasArmor ? '#e2e8f0' : '#4b5563';
    ctx.beginPath();
    ctx.roundRect(-14, -9, 26, 18, 6);
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Head resting on pillow (left side)
    ctx.fillStyle = '#f2c9a0';
    ctx.beginPath();
    ctx.arc(-18, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#27201c';
    ctx.beginPath();
    ctx.arc(-20, 0, 7.5, Math.PI * 0.45, Math.PI * 1.55);
    ctx.fill();
    ctx.font = 'bold 13px sans-serif';
    ctx.fillStyle = '#93c5fd';
    ctx.textAlign = 'center';
    ctx.fillText('💤 休息中', 0, -24);
    ctx.restore();
    return;
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath();
  ctx.ellipse(0, 5, 16, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.rotate(p.isMoving ? p.walkAngle : p.facingAngle);

  const stride = p.isMoving ? Math.sin(p.walkPhase) * 5.5 : 0;

  // 1. Animated boots/feet
  ctx.fillStyle = '#292524';
  ctx.beginPath();
  ctx.roundRect(-3 + stride, -9, 8, 5, 2);
  ctx.roundRect(-3 - stride, 4, 8, 5, 2);
  ctx.fill();

  // 2. Survival Backpack slung on back (negative X is behind player)
  ctx.fillStyle = '#785a3c';
  ctx.strokeStyle = '#3b2919';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-15, -9, 8, 18, 3);
  ctx.fill();
  ctx.stroke();
  // Rolled sleeping mat strap on backpack
  ctx.fillStyle = '#4d7c0f';
  ctx.fillRect(-16.5, -7, 3, 14);

  // 3. Shoulders & Torso (White Tactical Chest Armor vs rugged dark brown survival coat)
  ctx.fillStyle = p.hitFlashSec > 0 ? '#fca5a5' : hasArmor ? '#e5e7eb' : '#5c4033';
  ctx.strokeStyle = hasArmor ? '#475569' : '#291c15';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(-8, -13, 14, 26, 6);
  ctx.fill();
  ctx.stroke();

  if (hasArmor) {
    // Chest armor plate detail & tactical shoulder pads
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-5, -10, 8, 20);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6, -9);
    ctx.lineTo(4, -9);
    ctx.moveTo(-6, 9);
    ctx.lineTo(4, 9);
    ctx.stroke();
  }

  // 4. Left Arm (off-hand side = negative Y)
  ctx.fillStyle = hasArmor ? '#cbd5e1' : '#6b4c3b';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.roundRect(-1, -15, 11, 5, 2.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f2c9a0'; // left hand
  ctx.beginPath();
  ctx.arc(10, -12.5, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // 5. Right Arm + Knife (animated swing on attack!)
  const swingProgress = p.slashAnimSec > 0 ? 1 - p.slashAnimSec / 0.2 : 0;
  const armSwingAngle = p.slashAnimSec > 0 ? -0.9 + swingProgress * 1.9 : 0;
  ctx.save();
  ctx.translate(1, 11);
  ctx.rotate(armSwingAngle);
  ctx.fillStyle = hasArmor ? '#cbd5e1' : '#6b4c3b';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.roundRect(-2, -2.5, 12, 5.2, 2.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f2c9a0'; // right hand
  ctx.beginPath();
  ctx.arc(10.5, 0, 2.9, 0, Math.PI * 2);
  ctx.fill();

  if (heldTool === 'white_knife') {
    // Detailed survival knife held forward!
    ctx.fillStyle = '#78350f';
    ctx.fillRect(9, -1.6, 5, 3.2);
    ctx.fillStyle = '#475569';
    ctx.fillRect(13.5, -3.2, 2, 6.4);
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(15.5, -2.1);
    ctx.lineTo(27, 0);
    ctx.lineTo(15.5, 2.1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  } else if (heldTool === 'wood_axe' || heldTool === 'stone_axe' || heldTool === 'iron_axe') {
    const headCol = heldTool === 'iron_axe' ? '#e2e8f0' : heldTool === 'stone_axe' ? '#a8a29e' : '#d6a77a';
    ctx.fillStyle = '#92400e';
    ctx.fillRect(8, -1.6, 17, 3.2);
    ctx.fillStyle = headCol;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(18, -1.6);
    ctx.lineTo(25, -7.5);
    ctx.quadraticCurveTo(28, -2, 24.5, 2.2);
    ctx.lineTo(18, 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (heldTool === 'wood_pickaxe' || heldTool === 'stone_pickaxe' || heldTool === 'iron_pickaxe') {
    const headCol = heldTool === 'iron_pickaxe' ? '#e2e8f0' : heldTool === 'stone_pickaxe' ? '#a8a29e' : '#d6a77a';
    ctx.fillStyle = '#92400e';
    ctx.fillRect(8, -1.5, 16, 3);
    ctx.fillStyle = headCol;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(21, -8.5);
    ctx.quadraticCurveTo(26, 0, 21, 8.5);
    ctx.lineTo(18.5, 7);
    ctx.quadraticCurveTo(22.5, 0, 18.5, -7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (heldTool === 'wood_hammer' || heldTool === 'stone_hammer' || heldTool === 'iron_hammer') {
    const headCol = heldTool === 'iron_hammer' ? '#e2e8f0' : heldTool === 'stone_hammer' ? '#a8a29e' : '#b47b4e';
    ctx.fillStyle = '#854d27';
    ctx.fillRect(8, -1.6, 15, 3.2);
    ctx.fillStyle = headCol;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(19, -5.8, 6.2, 11.6, 1.5);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // 6. Head + Hair + Eyes facing forward (+X)
  ctx.fillStyle = '#f2c9a0';
  ctx.strokeStyle = '#3f2e21';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(1, 0, 8.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Survivor hair cap on back/top of head
  ctx.fillStyle = '#271e1a';
  ctx.beginPath();
  ctx.arc(-0.8, 0, 8.1, Math.PI * 0.48, Math.PI * 1.52);
  ctx.closePath();
  ctx.fill();

  // Tactical headband
  ctx.strokeStyle = p.inSafeZone ? '#4ade80' : '#38bdf8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(1, 0, 7.6, -0.7, 0.7);
  ctx.stroke();

  // Eyes
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.arc(5.6, -2.6, 1.2, 0, Math.PI * 2);
  ctx.arc(5.6, 2.6, 1.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Draws an articulated top-down shambling Zombie model (hunched body, torn clothes, outstretched clawed arms, glowing red eyes).
 */
export function drawZombieModel(ctx: CanvasRenderingContext2D, z: ZombieEntity): void {
  const realZombie = getRealisticAsset('zombie');
  if (realZombie) {
    const facingLeft = Math.cos(z.facingAngle) < 0;
    const step = Math.sin(z.walkPhase * 1.25);
    const bob = Math.abs(step) * 3.8 + (z.lungeAnimSec > 0 ? 5 : 0);
    const lurch = step * 0.09;
    const sx = 1 + Math.abs(step) * 0.04;
    const sy = 1 - Math.abs(step) * 0.04;

    ctx.save();
    ctx.translate(z.x, z.y);
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.beginPath();
    ctx.ellipse(0, 11, 16 * sx, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.scale((facingLeft ? -1 : 1) * sx, sy);
    ctx.rotate(lurch);
    const h = 64;
    const w = h * (realZombie.naturalWidth / realZombie.naturalHeight);
    try {
      if (z.hitFlashSec > 0 && 'filter' in ctx) ctx.filter = 'brightness(2.2) saturate(0.35)';
    } catch {
      // Safari-safe
    }
    ctx.drawImage(realZombie, -w / 2, -h + 14 - bob, w, h);
    try {
      if ('filter' in ctx) ctx.filter = 'none';
    } catch {
      // ignore
    }
    ctx.restore();

    if (z.hp < z.maxHp) {
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      ctx.fillRect(-17, -56, 34, 4.5);
      ctx.fillStyle = '#ef5044';
      ctx.fillRect(-17, -56, 34 * Math.max(0, z.hp / z.maxHp), 4.5);
    }
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.translate(z.x, z.y);

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.36)';
  ctx.beginPath();
  ctx.ellipse(0, 6, 15, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.rotate(z.facingAngle);

  const shamble = Math.sin(z.walkPhase) * 3.8;
  const lunge = z.lungeAnimSec > 0 ? 6 : 0;

  // 1. Shambling feet
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.roundRect(-4 + shamble, -8, 7, 4.5, 2);
  ctx.roundRect(-4 - shamble, 3.5, 7, 4.5, 2);
  ctx.fill();

  // 2. Outstretched undead arms reaching forward!
  ctx.fillStyle = z.hitFlashSec > 0 ? '#ffffff' : '#658354';
  ctx.strokeStyle = '#24331d';
  ctx.lineWidth = 1.3;
  // Left reaching arm
  ctx.beginPath();
  ctx.roundRect(1, -13.5, 14 + lunge, 4.6, 2.2);
  ctx.fill();
  ctx.stroke();
  // Right reaching arm (slightly offset for eerie asymmetry)
  ctx.beginPath();
  ctx.roundRect(0, 8.8, 13 + lunge, 4.6, 2.2);
  ctx.fill();
  ctx.stroke();

  // Claws / bloodied fingertips
  ctx.fillStyle = '#7f1d1d';
  ctx.beginPath();
  ctx.arc(15.5 + lunge, -11.2, 2.2, 0, Math.PI * 2);
  ctx.arc(13.5 + lunge, 11.1, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // 3. Hunched torso in torn dark apocalyptic rags
  ctx.fillStyle = z.hitFlashSec > 0 ? '#ffffff' : '#3d453b';
  ctx.strokeStyle = z.aggroed ? '#991b1b' : '#1f2922';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.roundRect(-8, -12, 14, 24, 5);
  ctx.fill();
  ctx.stroke();

  // Blood stain & torn shirt patch
  ctx.fillStyle = 'rgba(153, 27, 27, 0.72)';
  ctx.beginPath();
  ctx.arc(-1, 3, 3.8, 0, Math.PI * 2);
  ctx.fill();

  // 4. Decaying undead head
  ctx.fillStyle = z.hitFlashSec > 0 ? '#ffffff' : '#7ea36b';
  ctx.strokeStyle = '#26381f';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(2, shamble * 0.18, 7.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Patchy decaying hair
  ctx.fillStyle = '#262924';
  ctx.beginPath();
  ctx.arc(0, shamble * 0.18, 7.2, Math.PI * 0.65, Math.PI * 1.45);
  ctx.fill();

  // Glowing crimson eyes when aggroed (pale sickly yellow when wandering)
  ctx.fillStyle = z.aggroed ? '#ff2a2a' : '#d9f99d';
  ctx.beginPath();
  ctx.arc(6.2, -2.5 + shamble * 0.18, 1.9, 0, Math.PI * 2);
  ctx.arc(6.2, 2.5 + shamble * 0.18, 1.9, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Overhead HP bar (unrotated)
  const hpPct = Math.max(0, z.hp / z.maxHp);
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(-16, -25, 32, 5);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(-15, -24, 30 * hpPct, 3);

  ctx.restore();
}

/** Draws a remote multiplayer teammate using the realistic survivor sprite + nickname & HP bar! */
export function drawRemotePlayerModel(ctx: CanvasRenderingContext2D, rp: RemotePlayerState): void {
  if (!rp.alive) return;
  const realPlayer = getRealisticAsset('player');
  const realWalk = getRealisticAsset('playerWalk');

  ctx.save();
  ctx.translate(rp.x, rp.y);

  // Subtle green teammate ring
  ctx.strokeStyle = '#4ade80';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 10, 17, 7, 0, 0, Math.PI * 2);
  ctx.stroke();

  if (realPlayer) {
    const facingLeft = Math.cos(rp.facingAngle) < 0;
    const useWalk = rp.isMoving && realWalk && Math.sin(rp.walkPhase) > 0;
    const img = useWalk && realWalk ? realWalk : realPlayer;
    const bob = rp.isMoving ? Math.abs(Math.sin(rp.walkPhase * 2)) * 3.8 : 0;
    ctx.save();
    ctx.scale(facingLeft ? -1 : 1, 1);
    const h = 60;
    const w = h * (img.naturalWidth / img.naturalHeight);
    ctx.drawImage(img, -w / 2, -h + 14 - bob, w, h);
    ctx.restore();
  } else {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nickname & HP bar above teammate
  const hpPct = Math.max(0, Math.min(1, rp.hp / Math.max(1, rp.maxHp)));
  ctx.fillStyle = 'rgba(0,0,0,0.78)';
  ctx.fillRect(-18, -56, 36, 4.5);
  ctx.fillStyle = '#4ade80';
  ctx.fillRect(-18, -56, 36 * hpPct, 4.5);
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000';
  ctx.fillText(rp.name, 1, -61);
  ctx.fillStyle = '#bbf7d0';
  ctx.fillText(rp.name, 0, -62);
  ctx.textAlign = 'left';

  ctx.restore();
}

/** Front-facing character preview SVG shown inside the MC-style E backpack modal! */
export function renderSurvivorPaperDollSvg(hasArmor: boolean, hasKnife: boolean): string {
  return `<svg viewBox="0 0 90 120" xmlns="http://www.w3.org/2000/svg" class="mc-doll-svg">
    <ellipse cx="45" cy="110" rx="22" ry="6" fill="rgba(0,0,0,0.45)"/>
    <!-- Legs -->
    <rect x="32" y="76" width="11" height="30" rx="4" fill="#334155" stroke="#0f172a" stroke-width="2"/>
    <rect x="47" y="76" width="11" height="30" rx="4" fill="#334155" stroke="#0f172a" stroke-width="2"/>
    <rect x="30" y="99" width="14" height="8" rx="3" fill="#292524"/>
    <rect x="46" y="99" width="14" height="8" rx="3" fill="#292524"/>
    <!-- Left Arm -->
    <rect x="15" y="42" width="11" height="34" rx="5" fill="${hasArmor ? '#cbd5e1' : '#6b4c3b'}" stroke="#1e293b" stroke-width="2"/>
    <circle cx="20.5" cy="76" r="4.5" fill="#f2c9a0"/>
    <!-- Right Arm + Knife -->
    <rect x="64" y="42" width="11" height="34" rx="5" fill="${hasArmor ? '#cbd5e1' : '#6b4c3b'}" stroke="#1e293b" stroke-width="2"/>
    <circle cx="69.5" cy="76" r="4.5" fill="#f2c9a0"/>
    ${
      hasKnife
        ? `<g transform="translate(72,72) rotate(25)">
            <rect x="-2" y="-3" width="4" height="9" rx="1" fill="#78350f"/>
            <polygon points="-2.5,6 2.5,6 0,22" fill="#f8fafc" stroke="#475569" stroke-width="1"/>
          </g>`
        : ''
    }
    <!-- Torso / White Chest Armor -->
    <rect x="27" y="40" width="36" height="40" rx="7" fill="${hasArmor ? '#e2e8f0' : '#5c4033'}" stroke="${hasArmor ? '#475569' : '#291c15'}" stroke-width="2.2"/>
    ${
      hasArmor
        ? `<path d="M33 45 H57 V64 L45 71 L33 64 Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>
           <rect x="27" y="68" width="36" height="5" fill="#64748b"/>
           <rect x="41" y="67" width="8" height="7" rx="1.5" fill="#cbd5e1" stroke="#334155" stroke-width="1.2"/>`
        : `<path d="M45 41 V78" stroke="#3f2a1d" stroke-width="2"/>`
    }
    <!-- Head -->
    <circle cx="45" cy="24" r="15" fill="#f2c9a0" stroke="#3f2e21" stroke-width="2"/>
    <path d="M30 22 Q32 7 45 8 Q59 7 60 22 Q53 15 45 16 Q37 15 30 22 Z" fill="#271e1a"/>
    <circle cx="39.5" cy="25" r="2" fill="#111827"/>
    <circle cx="50.5" cy="25" r="2" fill="#111827"/>
    <path d="M41 32 Q45 34.5 49 32" stroke="#7c2d12" stroke-width="1.6" fill="none" stroke-linecap="round"/>
  </svg>`;
}
