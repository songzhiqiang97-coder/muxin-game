import type { SoundEvent } from '../audio/soundEngine';
import { getGame2Config } from './config';
import { buildVillageHouse, refreshDailyHouseLoot } from './houses';
import {
  addItemToInventory,
  BACKPACK_SIZE,
  CHEST_SIZE,
  consumeItemFromInventory,
  countItemInInventory,
  CRAFT_GRID_SIZE,
  createItemStack,
  evaluateCraftGrid,
  getActiveMainHandItem,
  getMaxStackForItem,
  getWeaponAtkBonus,
  HOTBAR_SIZE,
  ITEM_META,
} from './items';
import type {
  Game2LiveCheat,
  Game2State,
  HouseLayoutType,
  ItemStack,
  SafeHouseState,
  VillageHouse,
  WorldObstacle,
  ZombieEntity,
} from './types';

export const GAME2_STATE_VERSION = 5;
export const TILE_SIZE = 48;

export function emitSound(state: Game2State, ev: SoundEvent): void {
  if (!Array.isArray(state.pendingSounds)) state.pendingSounds = [];
  if (state.pendingSounds.length < 24) state.pendingSounds.push(ev);
}

export function drainPendingSounds(state: Game2State): SoundEvent[] {
  if (!Array.isArray(state.pendingSounds) || state.pendingSounds.length === 0) return [];
  const out = state.pendingSounds.slice();
  state.pendingSounds.length = 0;
  return out;
}
export const MAP_TILES_W = 72;
export const MAP_TILES_H = 72;
const PLAYER_RADIUS = 14;
const ZOMBIE_RADIUS = 14;

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export type SlotAddress =
  | { loc: 'hotbar'; index: number }
  | { loc: 'backpack'; index: number }
  | { loc: 'craft'; index: number }
  | { loc: 'chest'; index: number }
  | { loc: 'offHand' }
  | { loc: 'chestArmor' };

function seededRandom(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isNightTime(state: Game2State): boolean {
  const cfg = getGame2Config();
  return state.timeInCycleSec >= cfg.zombie.dayDurationSec;
}

export function formatCycleClock(state: Game2State): {
  phase: '白天' | '夜晚';
  remainingText: string;
  progress01: number;
} {
  const cfg = getGame2Config();
  const dayLen = Math.max(10, cfg.zombie.dayDurationSec);
  const nightLen = Math.max(10, cfg.zombie.nightDurationSec);
  const night = state.timeInCycleSec >= dayLen;
  const rem = night
    ? Math.max(0, dayLen + nightLen - state.timeInCycleSec)
    : Math.max(0, dayLen - state.timeInCycleSec);
  const m = Math.floor(rem / 60);
  const s = Math.floor(rem % 60);
  return {
    phase: night ? '夜晚' : '白天',
    remainingText: `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`,
    progress01: night ? (state.timeInCycleSec - dayLen) / nightLen : state.timeInCycleSec / dayLen,
  };
}

export function addSurvivalLog(
  state: Game2State,
  text: string,
  tone: 'info' | 'combat' | 'loot' | 'warn' | 'system' = 'info'
): void {
  const clk = formatCycleClock(state);
  state.logs.unshift({
    id: state.nextId++,
    day: state.day,
    timeText: `D${state.day} ${clk.phase}`,
    text,
    tone,
  });
  if (state.logs.length > 40) state.logs.length = 40;
}

export function addWorldFloat(
  state: Game2State,
  x: number,
  y: number,
  text: string,
  color: string
): void {
  state.floats.push({
    id: state.nextId++,
    x,
    y,
    text,
    color,
    ageSec: 0,
    maxAgeSec: 1.05,
  });
}

export function getPlayerEffectiveAtk(state: Game2State): number {
  const mainItem = getActiveMainHandItem(state.player);
  return state.player.baseAtk + getWeaponAtkBonus(mainItem);
}

export function getPlayerEffectiveDef(state: Game2State): number {
  const cfg = getGame2Config();
  const armor = state.player.equipment.chestArmor;
  const bonus =
    armor && armor.itemId === 'white_armor' && (armor.durability ?? 0) > 0 ? cfg.armor.whiteDef : 0;
  return state.player.baseDef + bonus;
}

export function isPlayerNearBed(state: Game2State): boolean {
  const sh = state.safeHouse;
  const p = state.player;
  if (!p.inSafeZone) return false;
  return Math.hypot(p.x - sh.bedX, p.y - sh.bedY) <= 92;
}

export function isPlayerNearChest(state: Game2State): boolean {
  const sh = state.safeHouse;
  const p = state.player;
  if (!p.inSafeZone) return false;
  return Math.hypot(p.x - sh.chestX, p.y - sh.chestY) <= 84;
}

export function isPlayerNearDoor(state: Game2State): boolean {
  const sh = state.safeHouse;
  const p = state.player;
  return Math.hypot(p.x - sh.doorX, p.y - sh.doorY) <= 105;
}

function pointInSafeHouse(sh: SafeHouseState, x: number, y: number, pad = 0): boolean {
  return x >= sh.x + pad && x <= sh.x + sh.w - pad && y >= sh.y + pad && y <= sh.y + sh.h - pad;
}

function buildVillageWorld(seed: string): {
  safeHouse: SafeHouseState;
  houses: VillageHouse[];
  obstacles: WorldObstacle[];
} {
  const rng = seededRandom(seed);
  const T = TILE_SIZE;
  const cx = Math.floor(MAP_TILES_W / 2);
  const cy = Math.floor(MAP_TILES_H / 2);

  const shX = (cx - 3) * T;
  const shY = (cy - 3) * T;
  const shW = 7 * T;
  const shH = 6 * T;
  const wallT = 16;
  const doorW = 2 * T;
  const doorX = shX + shW / 2;
  const doorY = shY + shH;
  const bedW = 86;
  const bedH = 44;
  const bedX = shX + 24 + bedW / 2;
  const bedY = shY + 22 + bedH / 2;
  const chestW = 48;
  const chestH = 34;
  const chestX = shX + shW - 24 - chestW / 2;
  const chestY = shY + 24 + chestH / 2;

  const cfg = getGame2Config();
  const safeHouse: SafeHouseState = {
    x: shX,
    y: shY,
    w: shW,
    h: shH,
    bedX,
    bedY,
    bedW,
    bedH,
    chestX,
    chestY,
    chestW,
    chestH,
    chest: Array.from({ length: CHEST_SIZE }, () => null),
    doorX,
    doorY,
    doorW,
    durability: cfg.player.safeHouseMaxDurability,
    maxDurability: cfg.player.safeHouseMaxDurability,
    drainAccumSec: 0,
  };

  const obstacles: WorldObstacle[] = [
    { id: 'sh_n', kind: 'wall', x: shX - wallT, y: shY - wallT, w: shW + wallT * 2, h: wallT },
    { id: 'sh_w', kind: 'wall', x: shX - wallT, y: shY, w: wallT, h: shH + wallT },
    { id: 'sh_e', kind: 'wall', x: shX + shW, y: shY, w: wallT, h: shH + wallT },
    { id: 'sh_sl', kind: 'wall', x: shX, y: shY + shH, w: (shW - doorW) / 2, h: wallT },
    { id: 'sh_sr', kind: 'wall', x: shX + (shW + doorW) / 2, y: shY + shH, w: (shW - doorW) / 2, h: wallT },
  ];

  // 6 multi-room enterable ruined houses (2 of each architectural floorplan, all with 2 open living-room entrances!)
  const houseSpecs: Array<{ layout: HouseLayoutType; tx: number; ty: number }> = [
    { layout: '2b1l1k1b', tx: cx - 16, ty: cy - 12 }, // NW inner
    { layout: '3b1l1k2b', tx: cx + 7, ty: cy - 14 },  // NE inner
    { layout: '4b2l1k2b', tx: cx - 17, ty: cy + 5 },  // SW inner
    { layout: '2b1l1k1b', tx: cx + 7, ty: cy + 6 },   // SE inner
    { layout: '4b2l1k2b', tx: cx - 17, ty: cy - 27 }, // Far NW
    { layout: '3b1l1k2b', tx: cx + 7, ty: cy + 17 },  // Far SE
  ];

  const houses: VillageHouse[] = [];
  houseSpecs.forEach((spec, idx) => {
    const built = buildVillageHouse(`house_${idx}`, spec.layout, spec.tx, spec.ty, T, rng);
    houses.push(built.house);
    obstacles.push(...built.wallObstacles);
  });

  const treeHits = Math.max(1, Math.round(cfg.material.treeChopHits ?? 3));
  const rockHits = Math.max(1, Math.round(cfg.material.rockMineHits ?? 5));

  let obsIdx = 0;
  for (let i = 0; i < 140; i++) {
    const tx = 2 + Math.floor(rng() * (MAP_TILES_W - 4));
    const ty = 2 + Math.floor(rng() * (MAP_TILES_H - 4));
    if (Math.abs(tx - cx) <= 5 && Math.abs(ty - cy) <= 6) continue;
    if (Math.abs(tx - cx) <= 1 || Math.abs(ty - cy) <= 1) continue;

    const px = tx * T + 6;
    const py = ty * T + 6;
    const isTree = rng() < 0.62;
    const w = isTree ? 34 : 30;
    const h = isTree ? 34 : 26;

    // Never place trees or rocks inside or immediately blocking any ruined house entrance
    const inHouse = houses.some(
      (hs) => px < hs.x + hs.w + 36 && px + w + 36 > hs.x && py < hs.y + hs.h + 36 && py + h + 36 > hs.y
    );
    if (inHouse) continue;

    const overlaps = obstacles.some(
      (o) => px < o.x + o.w + 18 && px + w + 18 > o.x && py < o.y + o.h + 18 && py + h + 18 > o.y
    );
    if (overlaps) continue;
    obstacles.push({
      id: `env_${obsIdx++}`,
      kind: isTree ? 'tree' : 'rock',
      x: px,
      y: py,
      w,
      h,
      hp: isTree ? treeHits : rockHits,
      maxHp: isTree ? treeHits : rockHits,
    });
  }

  return { safeHouse, houses, obstacles };
}

export function createNewGame2State(customSeed?: string): Game2State {
  const cfg = getGame2Config();
  const seed = (customSeed ?? '').trim() || `VLG-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const { safeHouse, houses, obstacles } = buildVillageWorld(seed);

  const starterArmor = createItemStack('starter_armor', 'white_armor', 1);
  const starterKnife = createItemStack('starter_knife', 'white_knife', 1);

  const hotbar: Array<ItemStack | null> = Array.from({ length: HOTBAR_SIZE }, () => null);
  hotbar[0] = starterKnife;

  const backpack: Array<ItemStack | null> = Array.from({ length: BACKPACK_SIZE }, () => null);
  const craftGrid: Array<ItemStack | null> = Array.from({ length: CRAFT_GRID_SIZE }, () => null);

  const state: Game2State = {
    version: GAME2_STATE_VERSION,
    mode: 'solo',
    seed,
    tileSize: TILE_SIZE,
    mapTilesW: MAP_TILES_W,
    mapTilesH: MAP_TILES_H,
    day: 1,
    timeInCycleSec: 0,
    totalElapsedSec: 0,
    status: 'playing',
    deathReason: '',
    kills: 0,
    player: {
      x: safeHouse.x + safeHouse.w / 2,
      y: safeHouse.y + safeHouse.h / 2,
      facingAngle: Math.PI / 2,
      walkPhase: 0,
      isMoving: false,
      hp: cfg.player.maxHp,
      maxHp: cfg.player.maxHp,
      sanity: cfg.player.maxSanity,
      maxSanity: cfg.player.maxSanity,
      food: cfg.player.maxFood,
      maxFood: cfg.player.maxFood,
      water: cfg.player.maxWater,
      maxWater: cfg.player.maxWater,
      baseAtk: cfg.player.baseAtk,
      baseDef: cfg.player.baseDef,
      agility: cfg.player.agility,
      attackCooldownSec: 0,
      slashAnimSec: 0,
      slashAngle: 0,
      hitFlashSec: 0,
      poison: null,
      isSleeping: false,
      skipNightConfirmed: false,
      inSafeZone: true,
      lastStepCycle: 0,
      equipment: {
        offHand: null,
        chestArmor: starterArmor,
      },
      hotbar,
      selectedHotbarIndex: 0,
      backpack,
      craftGrid,
    },
    safeHouse,
    houses,
    lastHouseLootDay: 1,
    obstacles,
    zombies: [],
    drops: [],
    floats: [],
    logs: [],
    nextId: 100,
    spawnAccumSec: 0,
    growlCooldownSec: 3.5,
    coopSleepingCount: 0,
    coopSkipReadyCount: 0,
    coopPartySize: 1,
    pendingSounds: [],
  };

  for (let i = 0; i < 6; i++) {
    spawnOneZombieOutsideView(state);
  }

  // Initial Day 1 daily loot refresh across all multi-room ruined houses
  refreshDailyHouseLoot(state);

  addSurvivalLog(state, `苏醒在末日新手村安全屋：WASD 移动 · 左键攻击/采集 · 1~9 切栏 · R 切副手 · F 互动 · E 开背包`, 'system');
  return state;
}

function circleRectCollides(cx: number, cy: number, r: number, rx: number, ry: number, rw: number, rh: number): boolean {
  const nearestX = Math.max(rx, Math.min(cx, rx + rw));
  const nearestY = Math.max(ry, Math.min(cy, ry + rh));
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy < r * r;
}

function isBlockedForEntity(state: Game2State, x: number, y: number, radius: number, isZombie: boolean): boolean {
  const worldW = state.mapTilesW * state.tileSize;
  const worldH = state.mapTilesH * state.tileSize;
  if (x < radius + 16 || x > worldW - radius - 16 || y < radius + 16 || y > worldH - radius - 16) return true;
  if (isZombie && state.safeHouse.durability > 0) {
    const sh = state.safeHouse;
    if (circleRectCollides(x, y, radius + 6, sh.x - 10, sh.y - 10, sh.w + 20, sh.h + 26)) return true;
  }
  for (const o of state.obstacles) {
    if (circleRectCollides(x, y, radius, o.x, o.y, o.w, o.h)) return true;
  }
  return false;
}

function moveWithSlide(
  state: Game2State,
  x: number,
  y: number,
  dx: number,
  dy: number,
  radius: number,
  isZombie: boolean
): { x: number; y: number } {
  let nx = x + dx;
  let ny = y;
  if (isBlockedForEntity(state, nx, ny, radius, isZombie)) nx = x;
  ny = y + dy;
  if (isBlockedForEntity(state, nx, ny, radius, isZombie)) ny = y;
  return { x: nx, y: ny };
}

export function spawnOneZombieOutsideView(state: Game2State): boolean {
  const cfg = getGame2Config();
  if (state.zombies.length >= cfg.zombie.maxAlive) return false;

  const T = state.tileSize;
  const minTiles = Math.max(10, cfg.zombie.spawnMinDistTiles ?? 10);
  const minDistPx = (minTiles + 0.35) * T;
  const maxDistPx = (minTiles + 11) * T;
  const worldW = state.mapTilesW * T;
  const worldH = state.mapTilesH * T;

  for (let attempt = 0; attempt < 30; attempt++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = minDistPx + Math.random() * (maxDistPx - minDistPx);
    const zx = Math.max(T * 2, Math.min(worldW - T * 2, state.player.x + Math.cos(angle) * dist));
    const zy = Math.max(T * 2, Math.min(worldH - T * 2, state.player.y + Math.sin(angle) * dist));

    if (Math.hypot(zx - state.player.x, zy - state.player.y) <= minTiles * T) continue;
    if (pointInSafeHouse(state.safeHouse, zx, zy, -40)) continue;
    if (isBlockedForEntity(state, zx, zy, ZOMBIE_RADIUS, true)) continue;

    const z: ZombieEntity = {
      id: `z_${state.nextId++}`,
      x: zx,
      y: zy,
      facingAngle: Math.random() * Math.PI * 2,
      walkPhase: Math.random() * Math.PI * 2,
      hp: cfg.zombie.hp,
      maxHp: cfg.zombie.hp,
      atk: cfg.zombie.atk,
      def: cfg.zombie.def,
      agility: cfg.zombie.agility,
      attackCooldownSec: 0,
      hitFlashSec: 0,
      lungeAnimSec: 0,
      aggroed: false,
      wanderAngle: Math.random() * Math.PI * 2,
      wanderTimerSec: 1.5 + Math.random() * 2.5,
      knockVx: 0,
      knockVy: 0,
    };
    state.zombies.push(z);
    return true;
  }
  return false;
}

function rollZombieLootDrop(state: Game2State): ItemStack | null {
  const cfg = getGame2Config();
  const r = Math.random() * 100;
  let acc = 0;
  const pickDur = (maxDur: number, minPct: number, maxPct: number) => {
    const lo = Math.max(1, Math.round((maxDur * minPct) / 100));
    const hi = Math.max(lo, Math.round((maxDur * maxPct) / 100));
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  };

  acc += cfg.food.riceDropPct;
  if (r < acc) return createItemStack(`drop_${state.nextId++}`, 'rice', 1);
  acc += cfg.food.flourDropPct;
  if (r < acc) return createItemStack(`drop_${state.nextId++}`, 'flour', 1);
  acc += cfg.material.woodDropPct;
  if (r < acc) return createItemStack(`drop_${state.nextId++}`, 'wood', 1);
  acc += cfg.material.stoneDropPct;
  if (r < acc) return createItemStack(`drop_${state.nextId++}`, 'stone', 1);
  acc += cfg.water.waterDropPct;
  if (r < acc) return createItemStack(`drop_${state.nextId++}`, 'water_bottle', 1);
  acc += cfg.armor.dropChancePct;
  if (r < acc) {
    const dur = pickDur(cfg.armor.whiteMaxDurability, cfg.armor.dropMinDurPct, cfg.armor.dropMaxDurPct);
    return createItemStack(`drop_${state.nextId++}`, 'white_armor', 1, dur);
  }
  acc += cfg.weapon.dropChancePct;
  if (r < acc) {
    const dur = pickDur(cfg.weapon.knifeMaxDurability, cfg.weapon.dropMinDurPct, cfg.weapon.dropMaxDurPct);
    return createItemStack(`drop_${state.nextId++}`, 'white_knife', 1, dur);
  }
  acc += cfg.medicine.bandageDropPct;
  if (r < acc) return createItemStack(`drop_${state.nextId++}`, 'bandage', 1);
  acc += cfg.medicine.antidoteDropPct;
  if (r < acc) return createItemStack(`drop_${state.nextId++}`, 'antidote', 1);
  return null;
}

function killPlayer(state: Game2State, reason: string): void {
  if (state.status === 'dead') return;
  state.status = 'dead';
  state.deathReason = reason;
  state.player.isSleeping = false;
  addSurvivalLog(state, `💀 生存终止：${reason}`, 'warn');
}

function handleZombieBitePlayer(state: Game2State, zombie: ZombieEntity): void {
  const cfg = getGame2Config();
  const p = state.player;
  p.isSleeping = false;
  p.hitFlashSec = 0.25;
  zombie.lungeAnimSec = 0.22;

  const armor = p.equipment.chestArmor;
  const hasIntactArmor = armor !== null && (armor.durability ?? 0) > 0;
  const effectiveDef = getPlayerEffectiveDef(state);
  emitSound(state, 'hit_impact');

  if (hasIntactArmor && armor) {
    armor.durability = Math.max(0, (armor.durability ?? 1) - 1);
    if (effectiveDef < zombie.atk) {
      const dmg = zombie.atk - effectiveDef;
      p.hp = Math.max(0, p.hp - dmg);
      addWorldFloat(state, p.x, p.y - 24, `-${dmg} HP`, '#ff6b6b');
    } else {
      addWorldFloat(state, p.x, p.y - 24, `格挡(耐久-1)`, '#93c5fd');
    }
    if (armor.durability <= 0) {
      p.equipment.chestArmor = null;
      emitSound(state, 'armor_break');
      addWorldFloat(state, p.x, p.y - 40, `胸甲损坏!`, '#facc15');
    }
  } else {
    const dmg = effectiveDef < zombie.atk ? zombie.atk - effectiveDef : 0;
    if (dmg > 0) p.hp = Math.max(0, p.hp - dmg);
    addWorldFloat(state, p.x, p.y - 24, dmg > 0 ? `-${dmg} 中毒!` : `中毒!`, '#a3e635');
    p.poison = {
      remainingSec: cfg.player.unarmoredPoisonSec,
      tickAccumSec: 0,
      dps: cfg.player.unarmoredPoisonDps,
    };
  }

  if (p.hp <= 0) killPlayer(state, '生命值归零（被丧尸击杀）');
}

function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < rx || x1 > rx + rw) return false;
  } else {
    let tx1 = (rx - x1) / dx;
    let tx2 = (rx + rw - x1) / dx;
    if (tx1 > tx2) {
      const tmp = tx1;
      tx1 = tx2;
      tx2 = tmp;
    }
    tMin = Math.max(tMin, tx1);
    tMax = Math.min(tMax, tx2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < ry || y1 > ry + rh) return false;
  } else {
    let ty1 = (ry - y1) / dy;
    let ty2 = (ry + rh - y1) / dy;
    if (ty1 > ty2) {
      const tmp = ty1;
      ty1 = ty2;
      ty2 = tmp;
    }
    tMin = Math.max(tMin, ty1);
    tMax = Math.min(tMax, ty2);
    if (tMin > tMax) return false;
  }

  return tMax >= tMin;
}

/**
 * Returns true if NO solid wall (`kind === 'wall'`) blocks the line of sight between (x1, y1) and (x2, y2).
 * Safe-house front doorway and balcony railings (`fence`) allow vision through them, while solid walls block vision.
 */
export function hasWallLineOfSight(
  state: Game2State,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): boolean {
  for (const o of state.obstacles) {
    if (o.kind !== 'wall') continue;
    if (segmentIntersectsRect(x1, y1, x2, y2, o.x, o.y, o.w, o.h)) {
      return false;
    }
  }
  return true;
}

/**
 * Returns true only if there is an unobstructed line of sight between (x1, y1) and (x2, y2).
 * Blocks melee hits through walls, abandoned huts, trees, rocks, and the closed safe-house door.
 */
export function hasClearLineOfSight(
  state: Game2State,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ignoreObstacleId?: string
): boolean {
  for (const o of state.obstacles) {
    if (ignoreObstacleId && o.id === ignoreObstacleId) continue;
    if (segmentIntersectsRect(x1, y1, x2, y2, o.x, o.y, o.w, o.h)) {
      return false;
    }
  }
  const sh = state.safeHouse;
  if (sh.durability > 0) {
    if (segmentIntersectsRect(x1, y1, x2, y2, sh.doorX - sh.doorW / 2, sh.doorY, sh.doorW, 16)) {
      return false;
    }
  }
  return true;
}

export function triggerPlayerAttack(state: Game2State, targetWorldX: number, targetWorldY: number): boolean {
  if (state.status !== 'playing') return false;
  const p = state.player;
  if (p.attackCooldownSec > 0) return false;
  p.isSleeping = false;

  const cfg = getGame2Config();
  const angle = Math.atan2(targetWorldY - p.y, targetWorldX - p.x);
  p.facingAngle = angle;
  p.slashAngle = angle;
  p.slashAnimSec = 0.2;
  p.attackCooldownSec = cfg.weapon.knifeCooldownSec;

  const mainItem = getActiveMainHandItem(p);
  const hasWeapon = mainItem !== null && mainItem.category === 'weapon' && (mainItem.durability ?? 0) > 0;
  const rangePx = (hasWeapon ? cfg.weapon.knifeRangeTiles : 1.15) * state.tileSize;
  const atk = getPlayerEffectiveAtk(state);
  emitSound(state, hasWeapon ? 'knife_swing' : 'punch_swing');

  let hitAny = false;
  const deadIds = new Set<string>();

  for (const z of state.zombies) {
    const dx = z.x - p.x;
    const dy = z.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist > rangePx + ZOMBIE_RADIUS) continue;

    const angToZ = Math.atan2(dy, dx);
    let diff = angToZ - angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (dist > 26 && Math.abs(diff) > (65 * Math.PI) / 180) continue;

    // Cannot hit enemies through walls, trees, rocks, huts, or the closed safe-house door
    if (!hasClearLineOfSight(state, p.x, p.y, z.x, z.y)) continue;

    hitAny = true;
    const dmg = Math.max(1, atk - z.def);
    z.hp = Math.max(0, z.hp - dmg);
    z.hitFlashSec = 0.16;
    z.aggroed = true;
    const nx = dist > 0.1 ? dx / dist : Math.cos(angle);
    const ny = dist > 0.1 ? dy / dist : Math.sin(angle);
    z.knockVx = nx * 210;
    z.knockVy = ny * 210;
    addWorldFloat(state, z.x, z.y - 22, `-${dmg}`, '#fde047');

    if (z.hp <= 0) {
      deadIds.add(z.id);
      state.kills++;
      const drop = rollZombieLootDrop(state);
      if (drop) {
        state.drops.push({
          id: `gdrop_${state.nextId++}`,
          x: z.x,
          y: z.y,
          item: drop,
          ageSec: 0,
          source: 'zombie',
        });
        addWorldFloat(state, z.x, z.y - 36, `+${ITEM_META[drop.itemId].name}`, '#4ade80');
      }
    }
  }

  if (deadIds.size > 0) state.zombies = state.zombies.filter((z) => !deadIds.has(z.id));

  if (hitAny) {
    emitSound(state, 'hit_impact');
    if (hasWeapon && mainItem) {
      mainItem.durability = Math.max(0, (mainItem.durability ?? 1) - 1);
      if (mainItem.durability <= 0) {
        p.hotbar[p.selectedHotbarIndex] = null;
        emitSound(state, 'weapon_break');
        addWorldFloat(state, p.x, p.y - 38, `${ITEM_META[mainItem.itemId].name}损坏!`, '#facc15');
      }
    }
    return true;
  }

  // If no zombie was hit, check destructible Trees (wood_axe) and Rocks (wood_pickaxe)!
  let bestTarget: WorldObstacle | null = null;
  let bestDist = Infinity;
  for (const o of state.obstacles) {
    if (o.kind !== 'tree' && o.kind !== 'rock') continue;
    const ocx = o.x + o.w / 2;
    const ocy = o.y + o.h / 2;
    const dx = ocx - p.x;
    const dy = ocy - p.y;
    const dist = Math.hypot(dx, dy);
    const hitRadius = Math.max(o.w, o.h) * 0.55;
    if (dist > rangePx + hitRadius) continue;

    const angToO = Math.atan2(dy, dx);
    let diff = angToO - angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (dist > 34 && Math.abs(diff) > (60 * Math.PI) / 180) continue;

    if (!hasClearLineOfSight(state, p.x, p.y, ocx, ocy, o.id)) continue;
    if (dist < bestDist) {
      bestDist = dist;
      bestTarget = o;
    }
  }

  if (bestTarget) {
    const ocx = bestTarget.x + bestTarget.w / 2;
    const ocy = bestTarget.y + bestTarget.h / 2;
    if (bestTarget.kind === 'tree') {
      if (mainItem && mainItem.itemId === 'wood_axe' && (mainItem.durability ?? 0) > 0) {
        const maxHp = bestTarget.maxHp ?? Math.max(1, Math.round(cfg.material.treeChopHits ?? 3));
        bestTarget.maxHp = maxHp;
        bestTarget.hp = Math.max(0, (bestTarget.hp ?? maxHp) - 1);
        emitSound(state, 'chop_wood');

        mainItem.durability = Math.max(0, (mainItem.durability ?? 1) - 1);
        if (mainItem.durability <= 0) {
          p.hotbar[p.selectedHotbarIndex] = null;
          emitSound(state, 'weapon_break');
          addWorldFloat(state, p.x, p.y - 38, `木斧损坏!`, '#facc15');
        }

        if (bestTarget.hp <= 0) {
          const yieldAmt = Math.max(1, Math.round(cfg.material.treeWoodYield ?? 10));
          state.obstacles = state.obstacles.filter((o) => o.id !== bestTarget!.id);
          state.drops.push({
            id: `hdrop_${state.nextId++}`,
            x: ocx,
            y: ocy,
            item: createItemStack(`wood_${state.nextId++}`, 'wood', yieldAmt),
            ageSec: 0,
            source: 'harvest',
          });
          addWorldFloat(state, ocx, ocy - 20, `+${yieldAmt} 木材`, '#4ade80');
        } else {
          addWorldFloat(state, ocx, ocy - 20, `砍伐 (${bestTarget.hp}/${maxHp})`, '#fef08a');
        }
      } else {
        addWorldFloat(state, ocx, ocy - 20, `需木斧砍伐`, '#fca5a5');
      }
    } else if (bestTarget.kind === 'rock') {
      if (mainItem && mainItem.itemId === 'wood_pickaxe' && (mainItem.durability ?? 0) > 0) {
        const maxHp = bestTarget.maxHp ?? Math.max(1, Math.round(cfg.material.rockMineHits ?? 5));
        bestTarget.maxHp = maxHp;
        bestTarget.hp = Math.max(0, (bestTarget.hp ?? maxHp) - 1);
        emitSound(state, 'mine_stone');

        mainItem.durability = Math.max(0, (mainItem.durability ?? 1) - 1);
        if (mainItem.durability <= 0) {
          p.hotbar[p.selectedHotbarIndex] = null;
          emitSound(state, 'weapon_break');
          addWorldFloat(state, p.x, p.y - 38, `木镐损坏!`, '#facc15');
        }

        if (bestTarget.hp <= 0) {
          const yieldAmt = Math.max(1, Math.round(cfg.material.rockStoneYield ?? 10));
          state.obstacles = state.obstacles.filter((o) => o.id !== bestTarget!.id);
          state.drops.push({
            id: `hdrop_${state.nextId++}`,
            x: ocx,
            y: ocy,
            item: createItemStack(`stone_${state.nextId++}`, 'stone', yieldAmt),
            ageSec: 0,
            source: 'harvest',
          });
          addWorldFloat(state, ocx, ocy - 20, `+${yieldAmt} 石头`, '#4ade80');
        } else {
          addWorldFloat(state, ocx, ocy - 20, `开采 (${bestTarget.hp}/${maxHp})`, '#fef08a');
        }
      } else {
        addWorldFloat(state, ocx, ocy - 20, `需木镐开采`, '#fca5a5');
      }
    }
  }

  return true;
}

// =========================================================================
// Inventory, Hotbar (1-9/0), Off-Hand (F), Drag-Drop & 2x2 Crafting
// =========================================================================

export function getSlotStack(state: Game2State, addr: SlotAddress): ItemStack | null {
  const p = state.player;
  if (addr.loc === 'hotbar') return p.hotbar[addr.index] ?? null;
  if (addr.loc === 'backpack') return p.backpack[addr.index] ?? null;
  if (addr.loc === 'craft') return p.craftGrid[addr.index] ?? null;
  if (addr.loc === 'chest') return state.safeHouse.chest[addr.index] ?? null;
  if (addr.loc === 'offHand') return p.equipment.offHand;
  return p.equipment.chestArmor;
}

export function setSlotStack(state: Game2State, addr: SlotAddress, val: ItemStack | null): void {
  const p = state.player;
  if (addr.loc === 'hotbar') p.hotbar[addr.index] = val;
  else if (addr.loc === 'backpack') p.backpack[addr.index] = val;
  else if (addr.loc === 'craft') p.craftGrid[addr.index] = val;
  else if (addr.loc === 'chest') state.safeHouse.chest[addr.index] = val;
  else if (addr.loc === 'offHand') p.equipment.offHand = val;
  else p.equipment.chestArmor = val;
}

export function selectHotbarSlot(state: Game2State, index: number): void {
  if (index >= 0 && index < HOTBAR_SIZE) {
    state.player.selectedHotbarIndex = index;
  }
}

export function swapMainAndOffHand(state: Game2State): void {
  if (state.status !== 'playing') return;
  const p = state.player;
  const idx = p.selectedHotbarIndex;
  const tmp = p.hotbar[idx];
  p.hotbar[idx] = p.equipment.offHand;
  p.equipment.offHand = tmp;
}

export function moveOrSwapSlots(
  state: Game2State,
  from: SlotAddress,
  to: SlotAddress
): { ok: boolean; message?: string } {
  if (from.loc === to.loc && ('index' in from ? from.index : -1) === ('index' in to ? to.index : -1)) {
    return { ok: false };
  }
  const src = getSlotStack(state, from);
  const dst = getSlotStack(state, to);
  if (!src) return { ok: false };

  // Validate chestArmor slot restriction
  if (to.loc === 'chestArmor' && src.category !== 'armor') {
    return { ok: false, message: '胸甲栏只能穿戴护甲装备！' };
  }
  if (from.loc === 'chestArmor' && dst && dst.category !== 'armor') {
    return { ok: false, message: '胸甲栏只能穿戴护甲装备！' };
  }

  // Merge stackable identical items if dragging onto same item!
  if (dst && src.itemId === dst.itemId && ITEM_META[src.itemId].stackable) {
    const maxS = getMaxStackForItem(src.itemId);
    const space = maxS - dst.count;
    if (space > 0) {
      const moveAmt = Math.min(space, src.count);
      dst.count += moveAmt;
      src.count -= moveAmt;
      if (src.count <= 0) setSlotStack(state, from, null);
      return { ok: true };
    }
  }

  // Standard swap
  setSlotStack(state, to, src);
  setSlotStack(state, from, dst);
  return { ok: true };
}

/** Shift+Click or Double-Click quick transfer (MC style, supports 10x5 chest!) */
export function quickTransferSlot(
  state: Game2State,
  addr: SlotAddress,
  preferChest = false
): { ok: boolean; message?: string } {
  const item = getSlotStack(state, addr);
  if (!item) return { ok: false };
  const p = state.player;

  // Armor quick equip when NOT transferring into chest
  if (!preferChest && item.category === 'armor' && addr.loc !== 'chestArmor' && addr.loc !== 'chest' && !p.equipment.chestArmor) {
    p.equipment.chestArmor = item;
    setSlotStack(state, addr, null);
    return { ok: true };
  }

  let targetContainers: Array<Array<ItemStack | null>>;
  if (addr.loc === 'chest') {
    targetContainers = [p.backpack, p.hotbar];
  } else if (preferChest) {
    targetContainers = [state.safeHouse.chest];
  } else if (addr.loc === 'hotbar') {
    targetContainers = [p.backpack];
  } else if (addr.loc === 'backpack') {
    targetContainers = [p.hotbar];
  } else {
    targetContainers = [p.hotbar, p.backpack];
  }

  if (ITEM_META[item.itemId].stackable) {
    const maxS = getMaxStackForItem(item.itemId);
    for (const arr of targetContainers) {
      for (let i = 0; i < arr.length && item.count > 0; i++) {
        const slot = arr[i];
        if (slot && slot.itemId === item.itemId && slot.count < maxS) {
          const take = Math.min(item.count, maxS - slot.count);
          slot.count += take;
          item.count -= take;
        }
      }
    }
    if (item.count <= 0) {
      setSlotStack(state, addr, null);
      return { ok: true };
    }
  }

  for (const arr of targetContainers) {
    const emptyIdx = arr.findIndex((x) => x === null);
    if (emptyIdx >= 0) {
      arr[emptyIdx] = item;
      setSlotStack(state, addr, null);
      return { ok: true };
    }
  }
  return { ok: false, message: '目标栏位已满' };
}

export function useConsumableAtSlot(state: Game2State, addr: SlotAddress): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const stack = getSlotStack(state, addr);
  if (!stack) return { ok: false };
  const p = state.player;
  const cfg = getGame2Config();

  if (stack.itemId === 'rice' || stack.itemId === 'flour') {
    const val = stack.itemId === 'rice' ? cfg.food.riceRestore : cfg.food.flourRestore;
    p.food = Math.min(p.maxFood, p.food + val);
    stack.count--;
    if (stack.count <= 0) setSlotStack(state, addr, null);
    addWorldFloat(state, p.x, p.y - 26, `+${val} 食物`, '#fbbf24');
    return { ok: true };
  }
  if (stack.itemId === 'water_bottle') {
    const val = cfg.water.waterRestore;
    p.water = Math.min(p.maxWater, p.water + val);
    stack.count--;
    if (stack.count <= 0) setSlotStack(state, addr, null);
    addWorldFloat(state, p.x, p.y - 26, `+${val} 水分`, '#38bdf8');
    return { ok: true };
  }
  if (stack.itemId === 'bandage') {
    const val = cfg.medicine.bandageHealHp;
    p.hp = Math.min(p.maxHp, p.hp + val);
    stack.count--;
    if (stack.count <= 0) setSlotStack(state, addr, null);
    addWorldFloat(state, p.x, p.y - 26, `+${val} 生命`, '#4ade80');
    return { ok: true };
  }
  if (stack.itemId === 'antidote') {
    p.poison = null;
    p.hp = Math.min(p.maxHp, p.hp + cfg.medicine.antidoteHealHp);
    p.sanity = Math.min(p.maxSanity, p.sanity + cfg.medicine.antidoteRestoreSanity);
    stack.count--;
    if (stack.count <= 0) setSlotStack(state, addr, null);
    addWorldFloat(state, p.x, p.y - 26, `解毒成功!`, '#4ade80');
    return { ok: true };
  }
  if (stack.category === 'armor' && addr.loc !== 'chestArmor') {
    const prev = p.equipment.chestArmor;
    p.equipment.chestArmor = stack;
    setSlotStack(state, addr, prev);
    return { ok: true };
  }
  return { ok: false };
}

export function claimCraftOutput(state: Game2State): { ok: boolean; message?: string } {
  const result = evaluateCraftGrid(state.player.craftGrid, `craft_${state.nextId++}`);
  if (!result) return { ok: false, message: '请放入 2~4 件同款武器或胸甲进行合成' };
  const added = addItemToInventory(state.player, result);
  if (!added) return { ok: false, message: '背包与快捷栏已满，请先腾出 1 个空格！' };
  for (let i = 0; i < state.player.craftGrid.length; i++) {
    state.player.craftGrid[i] = null;
  }
  addWorldFloat(
    state,
    state.player.x,
    state.player.y - 30,
    `合成 ${ITEM_META[result.itemId].name}(${result.durability}/${result.maxDurability})`,
    '#facc15'
  );
  return { ok: true };
}

export function returnCraftGridToInventory(state: Game2State): void {
  for (let i = 0; i < state.player.craftGrid.length; i++) {
    const item = state.player.craftGrid[i];
    if (!item) continue;
    if (addItemToInventory(state.player, item)) {
      state.player.craftGrid[i] = null;
    }
  }
}

// =========================================================================
// World Interactions: Bed Sleep / Wake / Skip Night & Door Repair
// =========================================================================

export function startSleepingOnBed(state: Game2State): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const p = state.player;
  if (!p.inSafeZone || !isPlayerNearBed(state)) return { ok: false, message: '请靠近安全屋床铺后再睡觉！' };
  if (state.safeHouse.durability <= 0) return { ok: false, message: '房门已破损，请先修复房门！' };
  p.isSleeping = true;
  p.skipNightConfirmed = false;
  p.x = state.safeHouse.bedX;
  p.y = state.safeHouse.bedY;
  state.coopSleepingCount = Math.max(1, state.coopSleepingCount);
  emitSound(state, 'sleep_blanket');
  return { ok: true };
}

export function wakeUpFromBed(state: Game2State): void {
  if (!state.player.isSleeping) return;
  state.player.isSleeping = false;
  if (state.player.skipNightConfirmed) {
    state.player.skipNightConfirmed = false;
    state.coopSkipReadyCount = Math.max(0, state.coopSkipReadyCount - 1);
  }
  state.player.y = state.safeHouse.bedY + 42;
  state.coopSleepingCount = Math.max(0, state.coopSleepingCount - 1);
}

/**
 * Triggered when the player finishes holding Interact (F) for 2 seconds while sleeping.
 * - Solo (coopPartySize === 1): skips night immediately.
 * - Co-op (coopPartySize > 1): enters waiting confirmation until all players have held F 2s;
 *   player may short-press F at any time to wake up and cancel their confirmation.
 */
export function confirmSkipNightHold(state: Game2State): {
  skipped: boolean;
  waiting: boolean;
  message?: string;
} {
  if (state.status !== 'playing') return { skipped: false, waiting: false };
  const p = state.player;
  if (!p.inSafeZone || !p.isSleeping) return { skipped: false, waiting: false };
  if (state.safeHouse.durability <= 0) {
    return { skipped: false, waiting: false, message: '房门已破损，无法跳过夜晚！' };
  }
  if (!isNightTime(state)) {
    return { skipped: false, waiting: false, message: '现在是白天，夜晚睡觉时才能长按跳过黑夜' };
  }

  if (!p.skipNightConfirmed) {
    p.skipNightConfirmed = true;
    state.coopSkipReadyCount = Math.min(state.coopPartySize, state.coopSkipReadyCount + 1);
  }

  if (state.coopSkipReadyCount >= state.coopPartySize) {
    const res = skipNightBySleeping(state);
    if (res.ok) return { skipped: true, waiting: false };
    p.skipNightConfirmed = false;
    state.coopSkipReadyCount = Math.max(0, state.coopSkipReadyCount - 1);
    return { skipped: false, waiting: false, message: res.message };
  }

  return {
    skipped: false,
    waiting: true,
    message: `已确认跳过黑夜，等待其他玩家长按确认 (${state.coopSkipReadyCount}/${state.coopPartySize})`,
  };
}

export function skipNightBySleeping(state: Game2State): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const cfg = getGame2Config();
  const p = state.player;
  if (!p.inSafeZone || !p.isSleeping) return { ok: false, message: '请先躺在安全屋床上睡觉！' };
  if (state.safeHouse.durability <= 0) return { ok: false, message: '房门已破损，无法跳过夜晚！' };
  if (!isNightTime(state)) return { ok: false, message: '现在是白天，只有夜晚才能跳过黑夜' };
  if (state.coopPartySize > 1 && state.coopSkipReadyCount < state.coopPartySize) {
    return { ok: false, message: `多人联机需全员长按跳过夜晚 (${state.coopSkipReadyCount}/${state.coopPartySize})` };
  }

  const cycleTotal = cfg.zombie.dayDurationSec + cfg.zombie.nightDurationSec;
  const remainingNightSec = Math.max(1, cycleTotal - state.timeInCycleSec);
  const mins = remainingNightSec / 60;
  const foodCost = mins * cfg.player.foodDrainPerMin;
  const waterCost = mins * cfg.player.waterDrainPerMin;
  if (p.food - foodCost <= 0 || p.water - waterCost <= 0) {
    return {
      ok: false,
      message: `剩余夜晚需消耗约 ${Math.ceil(foodCost)} 食物与 ${Math.ceil(waterCost)} 水分，当前补给不足！`,
    };
  }

  p.food = Math.max(1, p.food - foodCost);
  p.water = Math.max(1, p.water - waterCost);
  p.sanity = Math.min(p.maxSanity, p.sanity + mins * cfg.player.sleepSanityRegenPerMin);
  p.hp = Math.min(p.maxHp, p.hp + mins * cfg.player.safeHpRegenPerMin * cfg.player.sleepHpRegenMult);
  state.safeHouse.durability = Math.max(
    0,
    state.safeHouse.durability - Math.floor(mins * cfg.player.safeHouseDrainPerMin)
  );
  p.poison = null;
  wakeUpFromBed(state);
  state.day += 1;
  state.timeInCycleSec = 0;
  state.totalElapsedSec += remainingNightSec;
  refreshDailyHouseLoot(state);
  addWorldFloat(state, p.x, p.y - 30, `🌅 第 ${state.day} 天破晓!`, '#fef08a');
  return { ok: true };
}

export function hasActiveHammer(state: Game2State): boolean {
  const main = getActiveMainHandItem(state.player);
  return main !== null && main.itemId === 'hammer' && (main.durability ?? 0) > 0;
}

export function canRepairDoorMaterials(state: Game2State): boolean {
  const cfg = getGame2Config();
  return (
    countItemInInventory(state.player, 'wood') >= cfg.material.repairDoorWoodCost &&
    countItemInInventory(state.player, 'stone') >= cfg.material.repairDoorStoneCost
  );
}

export function canRepairDoor(state: Game2State): {
  ok: boolean;
  hasHammer: boolean;
  hasMaterials: boolean;
} {
  const hasHammer = hasActiveHammer(state);
  const hasMaterials = canRepairDoorMaterials(state);
  return { ok: hasHammer && hasMaterials, hasHammer, hasMaterials };
}

export function repairSafeHouseDoor(state: Game2State): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const cfg = getGame2Config();
  const sh = state.safeHouse;
  if (sh.durability >= sh.maxDurability) return { ok: false };
  const main = getActiveMainHandItem(state.player);
  if (!main || main.itemId !== 'hammer' || (main.durability ?? 0) <= 0) {
    return { ok: false, message: '修理房门必须手持锤子！' };
  }
  if (!canRepairDoorMaterials(state)) {
    return {
      ok: false,
      message: `材料不足，需要 ${cfg.material.repairDoorWoodCost} 木材 + ${cfg.material.repairDoorStoneCost} 石头`,
    };
  }

  consumeItemFromInventory(state.player, 'wood', cfg.material.repairDoorWoodCost);
  consumeItemFromInventory(state.player, 'stone', cfg.material.repairDoorStoneCost);
  const durCost = Math.max(1, Math.round(cfg.weapon.hammerRepairDurCost ?? 2));
  main.durability = Math.max(0, (main.durability ?? durCost) - durCost);
  sh.durability = Math.min(sh.maxDurability, sh.durability + cfg.player.repairDoorDurability);
  emitSound(state, 'door_repair');
  addWorldFloat(state, sh.doorX, sh.doorY - 14, `房门 +${cfg.player.repairDoorDurability} 耐久`, '#4ade80');

  if (main.durability <= 0) {
    state.player.hotbar[state.player.selectedHotbarIndex] = null;
    emitSound(state, 'weapon_break');
    addWorldFloat(state, state.player.x, state.player.y - 38, `锤子损坏!`, '#facc15');
  }
  return { ok: true };
}

export function applyGame2LiveCheat(state: Game2State, cmd: Game2LiveCheat): void {
  const cfg = getGame2Config();
  const p = state.player;
  switch (cmd.action) {
    case 'full_restore':
      state.status = 'playing';
      state.deathReason = '';
      p.hp = p.maxHp;
      p.sanity = p.maxSanity;
      p.food = p.maxFood;
      p.water = p.maxWater;
      p.poison = null;
      break;
    case 'give_materials':
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'wood', 10));
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'stone', 10));
      break;
    case 'give_food_water':
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'rice', 10));
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'flour', 10));
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'water_bottle', 10));
      break;
    case 'give_knife_pair':
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'white_knife', 1, 4));
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'white_knife', 1, 4));
      break;
    case 'give_armor_pair':
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'white_armor', 1, 4));
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'white_armor', 1, 4));
      break;
    case 'give_medicine':
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'bandage', 5));
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'antidote', 5));
      break;
    case 'give_tools':
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'wood_axe', 1));
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'wood_pickaxe', 1));
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'hammer', 1));
      break;
    case 'toggle_day_night':
      if (isNightTime(state)) {
        state.timeInCycleSec = 0;
        state.day += 1;
        refreshDailyHouseLoot(state);
      } else {
        state.timeInCycleSec = cfg.zombie.dayDurationSec + 1;
      }
      break;
    case 'spawn_zombies':
      for (let i = 0; i < (cmd.value ?? 4); i++) spawnOneZombieOutsideView(state);
      break;
    case 'clear_zombies':
      state.zombies = [];
      break;
    case 'repair_house_full':
      state.safeHouse.durability = state.safeHouse.maxDurability;
      break;
  }
}

export function stepGame2(state: Game2State, rawDtSec: number, input: InputState): void {
  if (state.status !== 'playing') return;
  const cfg = getGame2Config();
  const dt = Math.min(0.1, Math.max(0, rawDtSec));
  const gameDt = dt * Math.max(0.1, cfg.zombie.timeScale);
  const p = state.player;

  const cycleLen = Math.max(20, cfg.zombie.dayDurationSec + cfg.zombie.nightDurationSec);
  state.timeInCycleSec += gameDt;
  state.totalElapsedSec += gameDt;
  if (state.timeInCycleSec >= cycleLen) {
    state.timeInCycleSec -= cycleLen;
    state.day += 1;
    refreshDailyHouseLoot(state);
  }

  let mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let my = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (mx !== 0 || my !== 0) {
    if (p.isSleeping) wakeUpFromBed(state);
    const len = Math.hypot(mx, my);
    mx /= len;
    my /= len;
    const speedPx = p.agility * state.tileSize * 0.36;
    const moved = moveWithSlide(state, p.x, p.y, mx * speedPx * dt, my * speedPx * dt, PLAYER_RADIUS, false);
    p.x = moved.x;
    p.y = moved.y;
    p.isMoving = true;
    p.walkPhase += dt * (p.agility * 1.15);
    const stepCycle = Math.floor(p.walkPhase / Math.PI);
    if (stepCycle !== p.lastStepCycle) {
      p.lastStepCycle = stepCycle;
      emitSound(state, p.inSafeZone ? 'footstep_wood' : 'footstep_grass');
    }
  } else {
    p.isMoving = false;
  }

  p.inSafeZone = pointInSafeHouse(state.safeHouse, p.x, p.y, 4);
  if (!p.inSafeZone && p.isSleeping) wakeUpFromBed(state);

  if (p.attackCooldownSec > 0) p.attackCooldownSec = Math.max(0, p.attackCooldownSec - dt);
  if (p.slashAnimSec > 0) p.slashAnimSec = Math.max(0, p.slashAnimSec - dt);
  if (p.hitFlashSec > 0) p.hitFlashSec = Math.max(0, p.hitFlashSec - dt);

  p.food = Math.max(0, p.food - (cfg.player.foodDrainPerMin / 60) * gameDt);
  p.water = Math.max(0, p.water - (cfg.player.waterDrainPerMin / 60) * gameDt);

  if (p.isSleeping && p.inSafeZone && state.safeHouse.durability > 0) {
    p.sanity = Math.min(p.maxSanity, p.sanity + (cfg.player.sleepSanityRegenPerMin / 60) * gameDt);
  } else {
    p.sanity = Math.max(0, p.sanity - (cfg.player.sanityDrainPerMin / 60) * gameDt);
  }

  if (p.inSafeZone && state.safeHouse.durability > 0) {
    const hpRate = cfg.player.safeHpRegenPerMin * (p.isSleeping ? cfg.player.sleepHpRegenMult : 1);
    p.hp = Math.min(p.maxHp, p.hp + (hpRate / 60) * gameDt);

    state.safeHouse.drainAccumSec += gameDt;
    const secPerDur = 60 / Math.max(0.01, cfg.player.safeHouseDrainPerMin);
    while (state.safeHouse.drainAccumSec >= secPerDur && state.safeHouse.durability > 0) {
      state.safeHouse.drainAccumSec -= secPerDur;
      state.safeHouse.durability = Math.max(0, state.safeHouse.durability - 1);
      emitSound(state, 'door_damage');
      addWorldFloat(state, state.safeHouse.doorX, state.safeHouse.doorY - 8, `房门耐久 -1`, '#fb923c');
    }
  }

  if (p.poison) {
    p.poison.remainingSec -= dt;
    p.poison.tickAccumSec += dt;
    while (p.poison.tickAccumSec >= 1.0) {
      p.poison.tickAccumSec -= 1.0;
      p.hp = Math.max(0, p.hp - p.poison.dps);
      addWorldFloat(state, p.x, p.y - 26, `☠️-${p.poison.dps}`, '#a3e635');
    }
    if (p.poison.remainingSec <= 0) p.poison = null;
  }

  if (p.hp <= 0) return killPlayer(state, '生命值归零');
  if (p.sanity <= 0) return killPlayer(state, '精神值归零（理智崩溃）');
  if (p.food <= 0) return killPlayer(state, '食物值归零（饥饿致死）');
  if (p.water <= 0) return killPlayer(state, '水分值归零（脱水致死）');

  const remainingDrops = [];
  for (const d of state.drops) {
    d.ageSec += dt;
    if (Math.hypot(d.x - p.x, d.y - p.y) <= 32) {
      if (addItemToInventory(p, d.item)) {
        const meta = ITEM_META[d.item.itemId];
        const durTxt = d.item.durability !== undefined ? `(${d.item.durability})` : '';
        addWorldFloat(state, p.x, p.y - 30, `+${meta.name}${durTxt}`, '#4ade80');
        continue;
      }
    }
    remainingDrops.push(d);
  }
  state.drops = remainingDrops;

  const night = isNightTime(state);
  const spawnInterval = cfg.zombie.daySpawnIntervalSec / (night ? Math.max(1, cfg.zombie.nightSpawnRateMult) : 1);
  state.spawnAccumSec += gameDt;
  if (state.spawnAccumSec >= spawnInterval) {
    state.spawnAccumSec = 0;
    spawnOneZombieOutsideView(state);
  }

  const aggroPx = cfg.zombie.dayAggroTiles * (night ? cfg.zombie.nightAggroMult : 1) * state.tileSize;
  const playerProtectedInSafeHouse = p.inSafeZone && state.safeHouse.durability > 0;
  let nearestZombieDistPx = Infinity;

  for (const z of state.zombies) {
    if (z.hitFlashSec > 0) z.hitFlashSec = Math.max(0, z.hitFlashSec - dt);
    if (z.attackCooldownSec > 0) z.attackCooldownSec = Math.max(0, z.attackCooldownSec - dt);
    if (z.lungeAnimSec > 0) z.lungeAnimSec = Math.max(0, z.lungeAnimSec - dt);

    if (Math.abs(z.knockVx) > 2 || Math.abs(z.knockVy) > 2) {
      const km = moveWithSlide(state, z.x, z.y, z.knockVx * dt, z.knockVy * dt, ZOMBIE_RADIUS, true);
      z.x = km.x;
      z.y = km.y;
      z.knockVx *= Math.pow(0.05, dt);
      z.knockVy *= Math.pow(0.05, dt);
    }

    const dx = p.x - z.x;
    const dy = p.y - z.y;
    const dist = Math.hypot(dx, dy);
    if (dist < nearestZombieDistPx) nearestZombieDistPx = dist;
    const speedPx = z.agility * state.tileSize * 0.36;

    // Zombie locks onto player ONLY when inside aggro range AND unobstructed by walls (and player not protected in Safe House)!
    const wasAggro = z.aggroed;
    z.aggroed = !playerProtectedInSafeHouse && dist <= aggroPx && hasWallLineOfSight(state, z.x, z.y, p.x, p.y);
    if (!wasAggro && z.aggroed && state.growlCooldownSec <= 1.5) {
      state.growlCooldownSec = 4.5 + Math.random() * 3.5;
      emitSound(state, 'zombie_growl');
    }

    if (z.aggroed) {
      z.facingAngle = Math.atan2(dy, dx);
      if (dist > 24) {
        const m = moveWithSlide(state, z.x, z.y, (dx / dist) * speedPx * dt, (dy / dist) * speedPx * dt, ZOMBIE_RADIUS, true);
        z.x = m.x;
        z.y = m.y;
        z.walkPhase += dt * (z.agility * 1.25);
      }
      if (
        dist <= PLAYER_RADIUS + ZOMBIE_RADIUS + 8 &&
        z.attackCooldownSec <= 0 &&
        hasClearLineOfSight(state, z.x, z.y, p.x, p.y)
      ) {
        z.attackCooldownSec = cfg.zombie.attackIntervalSec;
        handleZombieBitePlayer(state, z);
        if (state.status !== 'playing') return;
      }
    } else {
      z.wanderTimerSec -= dt;
      if (z.wanderTimerSec <= 0) {
        z.wanderTimerSec = 1.6 + Math.random() * 2.4;
        z.wanderAngle = Math.random() * Math.PI * 2;
      }
      z.facingAngle = z.wanderAngle;
      const m = moveWithSlide(
        state,
        z.x,
        z.y,
        Math.cos(z.wanderAngle) * speedPx * 0.42 * dt,
        Math.sin(z.wanderAngle) * speedPx * 0.42 * dt,
        ZOMBIE_RADIUS,
        true
      );
      z.x = m.x;
      z.y = m.y;
      z.walkPhase += dt * 2.8;
    }
  }

  // Periodic ambient zombie growl when zombies lurk within 11 tiles
  state.growlCooldownSec = Math.max(0, state.growlCooldownSec - dt);
  if (state.growlCooldownSec <= 0 && nearestZombieDistPx <= 11 * state.tileSize) {
    state.growlCooldownSec = 5.5 + Math.random() * 4.5;
    emitSound(state, 'zombie_growl');
  }

  for (const f of state.floats) {
    f.ageSec += dt;
    f.y -= 26 * dt;
  }
  state.floats = state.floats.filter((f) => f.ageSec < f.maxAgeSec);
}
