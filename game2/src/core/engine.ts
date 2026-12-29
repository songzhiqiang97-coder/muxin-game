import type { SoundEvent } from '../audio/soundEngine';
import { getGame2Config } from './config';
import { evaluateCraftingGrid } from './crafting';
import { buildVillageHouse, refreshDailyHouseLoot } from './houses';
import {
  addItemToInventory,
  BACKPACK_SIZE,
  CHEST_SIZE,
  consumeItemFromInventory,
  countItemInInventory,
  CRAFT_GRID_SIZE,
  createItemStack,
  getActiveMainHandItem,
  getCookedItemForInput,
  getMaxStackForItem,
  getToolEfficiency,
  getToolKind,
  getWeaponAtkBonus,
  getWorkbenchTierForItem,
  HOTBAR_SIZE,
  ITEM_META,
} from './items';
import { findZombiePath } from './pathfinding';
import {
  createInitialBoilWaterQuest,
  createInitialMainQuest,
  evaluateMainQuestProgress,
} from './quests';
import type {
  Game2LiveCheat,
  Game2State,
  HouseLayoutType,
  ItemStack,
  PlacedCampfire,
  PlacedWorkbench,
  SafeHouseBed,
  SafeHouseState,
  VillageHouse,
  WorkbenchTier,
  WorldObstacle,
  ZombieEntity,
} from './types';

export const GAME2_STATE_VERSION = 6;
export const TILE_SIZE = 48;
export const MAP_TILES_W = 144; // 2x width x 2x height = 4x total map area!
export const MAP_TILES_H = 144;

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
const PLAYER_RADIUS = 14;
const ZOMBIE_RADIUS = 14;

function bumpObstacleVersion(state: Game2State): void {
  const s = state as Game2State & { obstacleVersion?: number };
  s.obstacleVersion = (s.obstacleVersion ?? 0) + 1;
}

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

export function findNearbyBed(state: Game2State): SafeHouseBed | null {
  const sh = state.safeHouse;
  const p = state.player;
  if (!p.inSafeZone) return null;
  const beds = sh.beds && sh.beds.length > 0 ? sh.beds : [{ id: 'bed_0', x: sh.bedX, y: sh.bedY, w: sh.bedW, h: sh.bedH }];
  let best: SafeHouseBed | null = null;
  let bestD = 92;
  for (const b of beds) {
    const d = Math.hypot(p.x - b.x, p.y - b.y);
    if (d <= bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

export function isPlayerNearBed(state: Game2State): boolean {
  return findNearbyBed(state) !== null;
}

export function isPlayerNearChest(state: Game2State): boolean {
  const sh = state.safeHouse;
  const p = state.player;
  if (!p.inSafeZone) return false;
  return Math.hypot(p.x - sh.chestX, p.y - sh.chestY) <= 84;
}

export function findNearbyWorkbench(state: Game2State): PlacedWorkbench | null {
  const p = state.player;
  let best: PlacedWorkbench | null = null;
  let bestD = 78;
  for (const wb of state.workbenches) {
    const d = Math.hypot(p.x - wb.x, p.y - wb.y);
    if (d <= bestD) {
      bestD = d;
      best = wb;
    }
  }
  return best;
}

export function findNearbyCampfire(state: Game2State): PlacedCampfire | null {
  const p = state.player;
  let best: PlacedCampfire | null = null;
  let bestD = 78;
  for (const cf of state.campfires) {
    const d = Math.hypot(p.x - cf.x, p.y - cf.y);
    if (d <= bestD) {
      bestD = d;
      best = cf;
    }
  }
  return best;
}

export function isPlayerNearDoor(state: Game2State): boolean {
  const sh = state.safeHouse;
  const p = state.player;
  return Math.hypot(p.x - sh.doorX, p.y - sh.doorY) <= 105;
}

function pointInSafeHouse(sh: SafeHouseState, x: number, y: number, pad = 0): boolean {
  return x >= sh.x + pad && x <= sh.x + sh.w - pad && y >= sh.y + pad && y <= sh.y + sh.h - pad;
}

function buildVillageWorld(
  seed: string,
  mode: 'solo' | 'coop'
): {
  safeHouse: SafeHouseState;
  houses: VillageHouse[];
  obstacles: WorldObstacle[];
} {
  const rng = seededRandom(seed);
  const T = TILE_SIZE;
  const cx = Math.floor(MAP_TILES_W / 2);
  const cy = Math.floor(MAP_TILES_H / 2);

  // Safe House (slightly wider in co-op or roomy 9x6 in co-op so 3 beds + chest fit cleanly!)
  const shTilesW = mode === 'coop' ? 9 : 7;
  const shTilesH = 6;
  const shX = (cx - Math.floor(shTilesW / 2)) * T;
  const shY = (cy - 3) * T;
  const shW = shTilesW * T;
  const shH = shTilesH * T;
  const wallT = 16;
  const doorW = 2 * T;
  const doorX = shX + shW / 2;
  const doorY = shY + shH;
  const bedW = 80;
  const bedH = 42;
  const bedX = shX + 20 + bedW / 2;
  const bedY = shY + 22 + bedH / 2;

  const beds: SafeHouseBed[] =
    mode === 'coop'
      ? [
          { id: 'bed_0', x: shX + 20 + bedW / 2, y: shY + 22 + bedH / 2, w: bedW, h: bedH },
          { id: 'bed_1', x: shX + 20 + bedW / 2 + 96, y: shY + 22 + bedH / 2, w: bedW, h: bedH },
          { id: 'bed_2', x: shX + 20 + bedW / 2 + 192, y: shY + 22 + bedH / 2, w: bedW, h: bedH },
        ]
      : [{ id: 'bed_0', x: bedX, y: bedY, w: bedW, h: bedH }];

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
    bedX: beds[0].x,
    bedY: beds[0].y,
    bedW,
    bedH,
    beds,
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
    reinforced: false,
  };

  const obstacles: WorldObstacle[] = [
    { id: 'sh_n', kind: 'wall', x: shX - wallT, y: shY - wallT, w: shW + wallT * 2, h: wallT },
    { id: 'sh_w', kind: 'wall', x: shX - wallT, y: shY, w: wallT, h: shH + wallT },
    { id: 'sh_e', kind: 'wall', x: shX + shW, y: shY, w: wallT, h: shH + wallT },
    { id: 'sh_sl', kind: 'wall', x: shX, y: shY + shH, w: (shW - doorW) / 2, h: wallT },
    { id: 'sh_sr', kind: 'wall', x: shX + (shW + doorW) / 2, y: shY + shH, w: (shW - doorW) / 2, h: wallT },
  ];

  // Randomly place 18 multi-room ruined houses across the 4x (144x144) village map!
  const layoutPool: HouseLayoutType[] = [
    '2b1l1k1b', '3b1l1k2b', '4b2l1k2b',
    '2b1l1k1b', '3b1l1k2b', '4b2l1k2b',
    '2b1l1k1b', '3b1l1k2b', '4b2l1k2b',
    '2b1l1k1b', '3b1l1k2b', '4b2l1k2b',
    '2b1l1k1b', '3b1l1k2b', '4b2l1k2b',
    '2b1l1k1b', '3b1l1k2b', '4b2l1k2b',
  ];
  const houses: VillageHouse[] = [];
  const houseMarginPx = 4 * T;

  for (let i = 0; i < layoutPool.length; i++) {
    const layout = layoutPool[i];
    const maxW = 13;
    const maxH = 11;
    // Place first 4 houses relatively near the central village so player finds houses quickly; rest spread across 144x144!
    const nearCenter = i < 4;
    for (let attempt = 0; attempt < 90; attempt++) {
      let tx: number;
      let ty: number;
      if (nearCenter) {
        const range = 24;
        tx = Math.max(4, Math.min(MAP_TILES_W - maxW - 4, cx - range + Math.floor(rng() * (range * 2 - maxW))));
        ty = Math.max(4, Math.min(MAP_TILES_H - maxH - 4, cy - range + Math.floor(rng() * (range * 2 - maxH))));
      } else {
        tx = 4 + Math.floor(rng() * (MAP_TILES_W - maxW - 8));
        ty = 4 + Math.floor(rng() * (MAP_TILES_H - maxH - 8));
      }
      const rx = tx * T;
      const ry = ty * T;
      const rw = maxW * T;
      const rh = maxH * T;

      // Avoid central dirt crossroads (cx-2..cx+2, cy-2..cy+2)
      const hitsRoadX = tx <= cx + 2 && tx + maxW >= cx - 2;
      const hitsRoadY = ty <= cy + 2 && ty + maxH >= cy - 2;
      if (hitsRoadX || hitsRoadY) continue;

      // Avoid Safe House with generous yard clearance
      if (rx < shX + shW + houseMarginPx && rx + rw + houseMarginPx > shX && ry < shY + shH + houseMarginPx && ry + rh + houseMarginPx > shY) {
        continue;
      }

      // Avoid overlapping other houses
      const overlapsHouse = houses.some(
        (hs) =>
          rx < hs.x + hs.w + houseMarginPx &&
          rx + rw + houseMarginPx > hs.x &&
          ry < hs.y + hs.h + houseMarginPx &&
          ry + rh + houseMarginPx > hs.y
      );
      if (overlapsHouse) continue;

      const built = buildVillageHouse(`house_${houses.length}`, layout, tx, ty, T, rng);
      houses.push(built.house);
      obstacles.push(...built.wallObstacles);
      break;
    }
  }

  const treeHits = Math.max(1, Math.round(cfg.material.treeChopHits ?? 3));
  const rockHits = Math.max(1, Math.round(cfg.material.rockMineHits ?? 5));
  const carHits = Math.max(1, Math.round(cfg.material.carBreakHits ?? 8));

  let obsIdx = 0;

  // Spawn 42 Abandoned Wrecked Cars (along roadsides & scattered in village — 8 hammer hits -> 3 iron!)
  for (let i = 0; i < 42; i++) {
    for (let attempt = 0; attempt < 30; attempt++) {
      let tx: number;
      let ty: number;
      if (i < 18) {
        // Along main dirt crossroads shoulders
        if (rng() < 0.5) {
          tx = cx + (rng() < 0.5 ? -3 : 2);
          ty = 5 + Math.floor(rng() * (MAP_TILES_H - 10));
        } else {
          tx = 5 + Math.floor(rng() * (MAP_TILES_W - 10));
          ty = cy + (rng() < 0.5 ? -3 : 2);
        }
      } else {
        tx = 4 + Math.floor(rng() * (MAP_TILES_W - 8));
        ty = 4 + Math.floor(rng() * (MAP_TILES_H - 8));
      }
      if (Math.abs(tx - cx) <= 6 && Math.abs(ty - cy) <= 6) continue;
      const px = tx * T + 4;
      const py = ty * T + 4;
      const w = 74;
      const h = 40;
      const inHouse = houses.some(
        (hs) => px < hs.x + hs.w + 48 && px + w + 48 > hs.x && py < hs.y + hs.h + 48 && py + h + 48 > hs.y
      );
      if (inHouse) continue;
      const overlaps = obstacles.some(
        (o) => px < o.x + o.w + 36 && px + w + 36 > o.x && py < o.y + o.h + 36 && py + h + 36 > o.y
      );
      if (overlaps) continue;
      obstacles.push({
        id: `car_${obsIdx++}`,
        kind: 'car',
        x: px,
        y: py,
        w,
        h,
        hp: carHits,
        maxHp: carHits,
      });
      break;
    }
  }

  // Spawn Trees & Boulders across the 4x village with generous spacing so entities don't jam
  for (let i = 0; i < 420; i++) {
    const tx = 2 + Math.floor(rng() * (MAP_TILES_W - 4));
    const ty = 2 + Math.floor(rng() * (MAP_TILES_H - 4));
    if (Math.abs(tx - cx) <= 6 && Math.abs(ty - cy) <= 6) continue;
    if (Math.abs(tx - cx) <= 2 || Math.abs(ty - cy) <= 2) continue;

    const px = tx * T + 6;
    const py = ty * T + 6;
    const isTree = rng() < 0.62;
    const w = isTree ? 34 : 30;
    const h = isTree ? 34 : 26;

    const inHouse = houses.some(
      (hs) => px < hs.x + hs.w + 44 && px + w + 44 > hs.x && py < hs.y + hs.h + 44 && py + h + 44 > hs.y
    );
    if (inHouse) continue;

    const overlaps = obstacles.some(
      (o) => px < o.x + o.w + 32 && px + w + 32 > o.x && py < o.y + o.h + 32 && py + h + 32 > o.y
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

/**
 * Periodically replenishes trees, rocks, and wrecked cars far from the player so resources never permanently run out!
 */
export function replenishVillageResources(state: Game2State): void {
  const cfg = getGame2Config();
  const T = state.tileSize;
  const cx = Math.floor(state.mapTilesW / 2);
  const cy = Math.floor(state.mapTilesH / 2);
  const carCount = state.obstacles.filter((o) => o.kind === 'car').length;
  const treeCount = state.obstacles.filter((o) => o.kind === 'tree').length;
  const rockCount = state.obstacles.filter((o) => o.kind === 'rock').length;

  const tryAdd = (kind: 'tree' | 'rock' | 'car', count: number) => {
    const w = kind === 'car' ? 74 : kind === 'tree' ? 34 : 30;
    const h = kind === 'car' ? 40 : kind === 'tree' ? 34 : 26;
    const hp =
      kind === 'car'
        ? Math.max(1, Math.round(cfg.material.carBreakHits ?? 8))
        : kind === 'tree'
        ? Math.max(1, Math.round(cfg.material.treeChopHits ?? 3))
        : Math.max(1, Math.round(cfg.material.rockMineHits ?? 5));
    let added = 0;
    for (let attempt = 0; attempt < count * 12 && added < count; attempt++) {
      const tx = 4 + Math.floor(Math.random() * (state.mapTilesW - 8));
      const ty = 4 + Math.floor(Math.random() * (state.mapTilesH - 8));
      if (Math.abs(tx - cx) <= 6 && Math.abs(ty - cy) <= 6) continue;
      if (Math.abs(tx - cx) <= 2 || Math.abs(ty - cy) <= 2) continue;
      const px = tx * T + 6;
      const py = ty * T + 6;
      if (Math.hypot(px - state.player.x, py - state.player.y) < 14 * T) continue;
      const inHouse = state.houses.some(
        (hs) => px < hs.x + hs.w + 48 && px + w + 48 > hs.x && py < hs.y + hs.h + 48 && py + h + 48 > hs.y
      );
      if (inHouse) continue;
      const overlaps = state.obstacles.some(
        (o) => px < o.x + o.w + 34 && px + w + 34 > o.x && py < o.y + o.h + 34 && py + h + 34 > o.y
      );
      if (overlaps) continue;
      state.obstacles.push({ id: `rep_${kind}_${state.nextId++}`, kind, x: px, y: py, w, h, hp, maxHp: hp });
      added++;
    }
    if (added > 0) bumpObstacleVersion(state);
  };

  if (carCount < 32) tryAdd('car', Math.min(6, 36 - carCount));
  if (treeCount < 160) tryAdd('tree', 12);
  if (rockCount < 100) tryAdd('rock', 8);
}

export function createNewGame2State(customSeed?: string, mode: 'solo' | 'coop' = 'solo'): Game2State {
  const cfg = getGame2Config();
  const seed = (customSeed ?? '').trim() || `VLG-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const { safeHouse, houses, obstacles } = buildVillageWorld(seed, mode);

  const starterArmor = createItemStack('starter_armor', 'white_armor', 1);
  const starterKnife = createItemStack('starter_knife', 'white_knife', 1);

  const hotbar: Array<ItemStack | null> = Array.from({ length: HOTBAR_SIZE }, () => null);
  hotbar[0] = starterKnife;

  const backpack: Array<ItemStack | null> = Array.from({ length: BACKPACK_SIZE }, () => null);
  const craftGrid: Array<ItemStack | null> = Array.from({ length: CRAFT_GRID_SIZE }, () => null);

  const state: Game2State = {
    version: GAME2_STATE_VERSION,
    mode,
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
      y: safeHouse.y + safeHouse.h / 2 + 24,
      facingAngle: Math.PI / 2,
      walkAngle: Math.PI / 2,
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
    workbenches: [],
    campfires: [],
    remotePlayers: [],
    mainQuest: createInitialMainQuest(),
    boilWaterQuest: createInitialBoilWaterQuest(),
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

  const initialZombies = mode === 'coop' ? 12 : 6;
  for (let i = 0; i < initialZombies; i++) {
    spawnOneZombieOutsideView(state);
  }

  refreshDailyHouseLoot(state);
  bumpObstacleVersion(state);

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
  // Multiplayer always has 2x total zombie cap regardless of current player count (spawn interval unchanged!)
  const maxAlive = state.mode === 'coop' ? cfg.zombie.maxAlive * 2 : cfg.zombie.maxAlive;
  if (state.zombies.length >= maxAlive) return false;

  const T = state.tileSize;
  const minTiles = Math.max(10, cfg.zombie.spawnMinDistTiles ?? 10);
  const minDistPx = (minTiles + 0.35) * T;
  const maxDistPx = (minTiles + 11) * T;
  const worldW = state.mapTilesW * T;
  const worldH = state.mapTilesH * T;

  // Build alive anchor players (Solo: local player; Co-op: local + all alive remote teammates!)
  const anchors: Array<{ x: number; y: number }> = [];
  if (state.status === 'playing') anchors.push({ x: state.player.x, y: state.player.y });
  for (const rp of state.remotePlayers) {
    if (rp.alive) anchors.push({ x: rp.x, y: rp.y });
  }
  if (anchors.length === 0) anchors.push({ x: state.player.x, y: state.player.y });

  for (let attempt = 0; attempt < 30; attempt++) {
    const anchor = anchors[Math.floor(Math.random() * anchors.length)];
    const angle = Math.random() * Math.PI * 2;
    const dist = minDistPx + Math.random() * (maxDistPx - minDistPx);
    const zx = Math.max(T * 2, Math.min(worldW - T * 2, anchor.x + Math.cos(angle) * dist));
    const zy = Math.max(T * 2, Math.min(worldH - T * 2, anchor.y + Math.sin(angle) * dist));

    // Must stay outside minTiles (10 tiles) of EVERY alive player!
    if (anchors.some((a) => Math.hypot(zx - a.x, zy - a.y) <= minTiles * T)) continue;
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
  acc += cfg.material.ironDropPct ?? 0.5;
  if (r < acc) return createItemStack(`drop_${state.nextId++}`, 'iron', 1);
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

/**
 * Death no longer ends the game:
 * - Died inside Safe House -> ALL carried items drop onto the ground in Safe House!
 * - Died outside Safe House -> ALL carried items are completely cleared!
 */
function killPlayer(state: Game2State, reason: string): void {
  if (state.status === 'dead') return;
  const p = state.player;
  const diedInSafe = p.inSafeZone || pointInSafeHouse(state.safeHouse, p.x, p.y, 0);

  const carried: ItemStack[] = [];
  for (let i = 0; i < p.hotbar.length; i++) {
    if (p.hotbar[i]) {
      carried.push(p.hotbar[i]!);
      p.hotbar[i] = null;
    }
  }
  for (let i = 0; i < p.backpack.length; i++) {
    if (p.backpack[i]) {
      carried.push(p.backpack[i]!);
      p.backpack[i] = null;
    }
  }
  for (let i = 0; i < p.craftGrid.length; i++) {
    if (p.craftGrid[i]) {
      carried.push(p.craftGrid[i]!);
      p.craftGrid[i] = null;
    }
  }
  if (p.equipment.offHand) {
    carried.push(p.equipment.offHand);
    p.equipment.offHand = null;
  }
  if (p.equipment.chestArmor) {
    carried.push(p.equipment.chestArmor);
    p.equipment.chestArmor = null;
  }

  if (diedInSafe) {
    carried.forEach((item, idx) => {
      const ang = (idx / Math.max(1, carried.length)) * Math.PI * 2;
      const rad = carried.length <= 1 ? 0 : 18 + (idx % 3) * 12;
      const sh = state.safeHouse;
      const dx = Math.max(sh.x + 22, Math.min(sh.x + sh.w - 22, p.x + Math.cos(ang) * rad));
      const dy = Math.max(sh.y + 22, Math.min(sh.y + sh.h - 22, p.y + Math.sin(ang) * rad));
      state.drops.push({
        id: `deathdrop_${state.nextId++}`,
        x: dx,
        y: dy,
        item,
        ageSec: 0,
        source: 'harvest',
      });
    });
  }

  state.status = 'dead';
  state.deathReason = `${reason}${diedInSafe ? '（安全区内死亡：随身物品已掉落在地上）' : '（安全区外死亡：随身物品已全部清空）'}`;
  p.isSleeping = false;
  if (p.skipNightConfirmed) {
    p.skipNightConfirmed = false;
    state.coopSkipReadyCount = Math.max(0, state.coopSkipReadyCount - 1);
  }
  addSurvivalLog(state, `💀 角色倒下：${state.deathReason}`, 'warn');
}

/**
 * Revives the player bare-handed inside the Safe House with full vitals without ending the world!
 */
export function respawnPlayerInSafeHouse(state: Game2State): void {
  const p = state.player;
  const sh = state.safeHouse;
  state.status = 'playing';
  state.deathReason = '';
  p.x = sh.x + sh.w / 2;
  p.y = sh.y + sh.h / 2 + 24;
  p.hp = p.maxHp;
  p.sanity = p.maxSanity;
  p.food = p.maxFood;
  p.water = p.maxWater;
  p.poison = null;
  p.isSleeping = false;
  p.skipNightConfirmed = false;
  p.inSafeZone = true;
  p.hitFlashSec = 0;
  p.attackCooldownSec = 0;
  addWorldFloat(state, p.x, p.y - 28, '✨ 已在安全区重生', '#4ade80');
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

export function triggerPlayerAttack(
  state: Game2State,
  targetWorldX: number,
  targetWorldY: number,
  attackerId = 'local'
): boolean {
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

    if (!hasClearLineOfSight(state, p.x, p.y, z.x, z.y)) continue;

    hitAny = true;
    const dmg = Math.max(1, atk - z.def);
    z.hp = Math.max(0, z.hp - dmg);
    z.hitFlashSec = 0.16;
    z.aggroed = true;
    // Threat override: zombie immediately prioritizes whoever wounded it!
    z.threatTargetId = attackerId;
    z.threatTimerSec = 9.0;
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

  // If no zombie was hit, check destructible Trees (axe), Rocks (pickaxe), and Wrecked Cars (hammer)!
  let bestTarget: WorldObstacle | null = null;
  let bestDist = Infinity;
  for (const o of state.obstacles) {
    if (o.kind !== 'tree' && o.kind !== 'rock' && o.kind !== 'car') continue;
    const ocx = o.x + o.w / 2;
    const ocy = o.y + o.h / 2;
    const dx = ocx - p.x;
    const dy = ocy - p.y;
    const dist = Math.hypot(dx, dy);
    const hitRadius = Math.max(o.w, o.h) * 0.58;
    if (dist > rangePx + hitRadius) continue;

    const angToO = Math.atan2(dy, dx);
    let diff = angToO - angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (dist > 42 && Math.abs(diff) > (62 * Math.PI) / 180) continue;

    if (!hasClearLineOfSight(state, p.x, p.y, ocx, ocy, o.id)) continue;
    if (dist < bestDist) {
      bestDist = dist;
      bestTarget = o;
    }
  }

  if (bestTarget) {
    const ocx = bestTarget.x + bestTarget.w / 2;
    const ocy = bestTarget.y + bestTarget.h / 2;
    const toolKind = mainItem ? getToolKind(mainItem.itemId) : null;
    const eff = getToolEfficiency(mainItem);

    const applyToolHarvest = (
      reqKind: 'axe' | 'pickaxe' | 'hammer',
      missMsg: string,
      defaultMaxHp: number,
      sfx: 'chop_wood' | 'mine_stone',
      actionVerb: string,
      dropItemId: 'wood' | 'stone' | 'iron',
      dropAmt: number
    ) => {
      if (mainItem && toolKind === reqKind && eff > 0) {
        const maxHp = bestTarget!.maxHp ?? defaultMaxHp;
        bestTarget!.maxHp = maxHp;
        bestTarget!.hp = Math.max(0, (bestTarget!.hp ?? maxHp) - eff);
        emitSound(state, sfx);

        mainItem.durability = Math.max(0, (mainItem.durability ?? 1) - 1);
        if (mainItem.durability <= 0) {
          p.hotbar[p.selectedHotbarIndex] = null;
          emitSound(state, 'weapon_break');
          addWorldFloat(state, p.x, p.y - 38, `${ITEM_META[mainItem.itemId].name}损坏!`, '#facc15');
        }

        if (bestTarget!.hp <= 0) {
          state.obstacles = state.obstacles.filter((o) => o.id !== bestTarget!.id);
          bumpObstacleVersion(state);
          state.drops.push({
            id: `hdrop_${state.nextId++}`,
            x: ocx,
            y: ocy,
            item: createItemStack(`${dropItemId}_${state.nextId++}`, dropItemId, dropAmt),
            ageSec: 0,
            source: 'harvest',
          });
          addWorldFloat(state, ocx, ocy - 20, `+${dropAmt} ${ITEM_META[dropItemId].name}`, '#4ade80');
        } else {
          addWorldFloat(state, ocx, ocy - 20, `${actionVerb} (${bestTarget!.hp}/${maxHp})`, '#fef08a');
        }
      } else {
        addWorldFloat(state, ocx, ocy - 20, missMsg, '#fca5a5');
      }
    };

    if (bestTarget.kind === 'tree') {
      applyToolHarvest(
        'axe',
        '需斧头砍伐',
        Math.max(1, Math.round(cfg.material.treeChopHits ?? 3)),
        'chop_wood',
        '砍伐',
        'wood',
        Math.max(1, Math.round(cfg.material.treeWoodYield ?? 10))
      );
    } else if (bestTarget.kind === 'rock') {
      applyToolHarvest(
        'pickaxe',
        '需镐子开采',
        Math.max(1, Math.round(cfg.material.rockMineHits ?? 5)),
        'mine_stone',
        '开采',
        'stone',
        Math.max(1, Math.round(cfg.material.rockStoneYield ?? 10))
      );
    } else if (bestTarget.kind === 'car') {
      applyToolHarvest(
        'hammer',
        '需锤子拆解',
        Math.max(1, Math.round(cfg.material.carBreakHits ?? 8)),
        'mine_stone',
        '拆解',
        'iron',
        Math.max(1, Math.round(cfg.material.carIronYield ?? 3))
      );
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
  if (stack.itemId === 'cooked_rice' || stack.itemId === 'steamed_bun') {
    const val = (stack.itemId === 'cooked_rice' ? cfg.food.riceRestore : cfg.food.flourRestore) * 2;
    p.food = Math.min(p.maxFood, p.food + val);
    stack.count--;
    if (stack.count <= 0) setSlotStack(state, addr, null);
    addWorldFloat(state, p.x, p.y - 26, `+${val} 食物`, '#facc15');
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
  if (stack.itemId === 'boiled_water') {
    const val = cfg.water.waterRestore * 2;
    p.water = Math.min(p.maxWater, p.water + val);
    stack.count--;
    if (stack.count <= 0) setSlotStack(state, addr, null);
    addWorldFloat(state, p.x, p.y - 26, `+${val} 水分`, '#7dd3fc');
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

/**
 * Splits a stackable slot (count >= 2) in half into the nearest empty slot (MC right-click convenience!).
 */
export function splitSlotStack(state: Game2State, addr: SlotAddress): { ok: boolean } {
  const stack = getSlotStack(state, addr);
  if (!stack || !ITEM_META[stack.itemId].stackable || stack.count < 2) return { ok: false };
  const half = Math.floor(stack.count / 2);
  const p = state.player;
  const targets: Array<Array<ItemStack | null>> =
    addr.loc === 'chest' ? [state.safeHouse.chest] : [p.backpack, p.hotbar];
  for (const arr of targets) {
    const emptyIdx = arr.findIndex((x) => x === null);
    if (emptyIdx >= 0) {
      stack.count -= half;
      arr[emptyIdx] = createItemStack(`split_${state.nextId++}`, stack.itemId, half);
      return { ok: true };
    }
  }
  return { ok: false };
}

/**
 * Claims output from ANY crafting grid (2x2 backpack, 3x3 wood/stone workbench, 5x5 iron workbench).
 */
export function claimCraftingGridOutput(
  state: Game2State,
  grid: Array<ItemStack | null>,
  gridDim: 2 | 3 | 5,
  benchTier: 0 | WorkbenchTier
): { ok: boolean; message?: string } {
  const evalRes = evaluateCraftingGrid(grid, gridDim, benchTier, `craft_${state.nextId++}`);
  if (!evalRes) return { ok: false, message: '当前摆放无法合成或修复物品' };
  const added = addItemToInventory(state.player, evalRes.output);
  if (!added) return { ok: false, message: '背包与快捷栏已满，请先腾出 1 个空格！' };

  evalRes.consumePerCell.forEach((consumeCount, cellIdx) => {
    const cur = grid[cellIdx];
    if (!cur) return;
    cur.count -= consumeCount;
    if (cur.count <= 0) grid[cellIdx] = null;
  });

  emitSound(state, 'door_repair');
  const out = evalRes.output;
  const suffix = out.durability !== undefined ? `(${out.durability}/${out.maxDurability})` : '';
  addWorldFloat(
    state,
    state.player.x,
    state.player.y - 30,
    `${evalRes.kind === 'repair' ? '修复' : '合成'} ${ITEM_META[out.itemId].name}${suffix}`,
    '#facc15'
  );
  syncMainQuestState(state);
  return { ok: true };
}

export function claimCraftOutput(state: Game2State): { ok: boolean; message?: string } {
  return claimCraftingGridOutput(state, state.player.craftGrid, 2, 0);
}

/**
 * Places the workbench held in the active main-hand slot onto open floor in front of the player (triggered via F!).
 * Automatically avoids doorways, walls, beds, chest, and other workbenches so it never blocks doors!
 */
export function placeActiveWorkbench(state: Game2State): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const p = state.player;
  const main = getActiveMainHandItem(p);
  if (!main) return { ok: false };
  const tier = getWorkbenchTierForItem(main.itemId);
  if (!tier) return { ok: false };

  const sh = state.safeHouse;
  const candidates: Array<[number, number]> = [
    [p.x + Math.cos(p.facingAngle) * 44, p.y + Math.sin(p.facingAngle) * 44],
    [p.x + 44, p.y],
    [p.x - 44, p.y],
    [p.x, p.y + 44],
    [p.x, p.y - 44],
    [p.x, p.y],
  ];

  for (const [wx, wy] of candidates) {
    if (isBlockedForEntity(state, wx, wy, 20, false)) continue;
    // Never allow blocking Safe House front doorway!
    if (Math.hypot(wx - sh.doorX, wy - sh.doorY) < 62) continue;
    // Avoid overlapping beds, chest, or existing workbenches
    const nearBed = sh.beds.some((b) => Math.hypot(wx - b.x, wy - b.y) < 52);
    if (nearBed) continue;
    if (Math.hypot(wx - sh.chestX, wy - sh.chestY) < 48) continue;
    if (state.workbenches.some((wb) => Math.hypot(wx - wb.x, wy - wb.y) < 44)) continue;

    state.workbenches.push({
      id: `wb_${state.nextId++}`,
      tier,
      itemId: main.itemId as 'wood_bench' | 'stone_bench' | 'iron_bench',
      x: wx,
      y: wy,
    });
    p.hotbar[p.selectedHotbarIndex] = null;
    emitSound(state, 'door_repair');
    addWorldFloat(state, wx, wy - 20, `放置 ${ITEM_META[main.itemId].name}`, '#4ade80');
    syncMainQuestState(state);
    return { ok: true };
  }

  return { ok: false, message: '附近空间不足或距离门口过近，无法放置工作台' };
}

/**
 * Picks up a placed workbench (triggered by holding F!):
 * Priority: 1. Hotbar -> 2. Backpack -> 3. Drop onto ground!
 */
export function pickupWorkbench(state: Game2State, benchId: string): { ok: boolean; message?: string } {
  const idx = state.workbenches.findIndex((w) => w.id === benchId);
  if (idx < 0) return { ok: false };
  const wb = state.workbenches[idx];
  state.workbenches.splice(idx, 1);

  const stack = createItemStack(`wbitem_${state.nextId++}`, wb.itemId, 1);
  const p = state.player;
  const emptyHotbar = p.hotbar.findIndex((s) => s === null);
  if (emptyHotbar >= 0) {
    p.hotbar[emptyHotbar] = stack;
    addWorldFloat(state, p.x, p.y - 26, `已收回 ${ITEM_META[wb.itemId].name}`, '#4ade80');
    return { ok: true };
  }
  const emptyBag = p.backpack.findIndex((s) => s === null);
  if (emptyBag >= 0) {
    p.backpack[emptyBag] = stack;
    addWorldFloat(state, p.x, p.y - 26, `已收入背包：${ITEM_META[wb.itemId].name}`, '#4ade80');
    return { ok: true };
  }
  state.drops.push({
    id: `wbdrop_${state.nextId++}`,
    x: wb.x,
    y: wb.y,
    item: stack,
    ageSec: 0,
    source: 'harvest',
  });
  addWorldFloat(state, wb.x, wb.y - 22, `背包已满，已掉落地面`, '#facc15');
  return { ok: true };
}

// =========================================================================
// Campfire Placement (Permanent), Stone Pot Mounting & Auto Cooking Loop
// =========================================================================

export const CAMPFIRE_WOOD_BURN_SEC = 60; // 1 wood burns 1 minute
export const CAMPFIRE_COOK_ITEM_SEC = 20; // 3 items per minute per input slot!

/**
 * Places the Campfire held in active main hand onto open floor.
 * Permanent once placed (cannot be picked up!), so automatically avoids doorways, beds, chest & benches.
 */
export function placeActiveCampfire(state: Game2State): { ok: boolean; campfire?: PlacedCampfire; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const p = state.player;
  const main = getActiveMainHandItem(p);
  if (!main || main.itemId !== 'campfire') return { ok: false };

  const sh = state.safeHouse;
  const candidates: Array<[number, number]> = [
    [p.x + Math.cos(p.facingAngle) * 44, p.y + Math.sin(p.facingAngle) * 44],
    [p.x + 44, p.y],
    [p.x - 44, p.y],
    [p.x, p.y + 44],
    [p.x, p.y - 44],
    [p.x, p.y],
  ];

  for (const [cx, cy] of candidates) {
    if (isBlockedForEntity(state, cx, cy, 20, false)) continue;
    if (Math.hypot(cx - sh.doorX, cy - sh.doorY) < 64) continue;
    if (sh.beds.some((b) => Math.hypot(cx - b.x, cy - b.y) < 54)) continue;
    if (Math.hypot(cx - sh.chestX, cy - sh.chestY) < 50) continue;
    if (state.workbenches.some((wb) => Math.hypot(cx - wb.x, cy - wb.y) < 46)) continue;
    if (state.campfires.some((cf) => Math.hypot(cx - cf.x, cy - cf.y) < 48)) continue;
    const nearHouseDoor = state.houses.some((hs) =>
      hs.entrances.some((e) => Math.hypot(cx - (e.x + e.w / 2), cy - (e.y + e.h / 2)) < 56)
    );
    if (nearHouseDoor) continue;

    const cf: PlacedCampfire = {
      id: `cf_${state.nextId++}`,
      x: cx,
      y: cy,
      hasPot: false,
      inputs: [null, null, null],
      fuel: null,
      outputs: [null, null, null, null],
      burnRemainingSec: 0,
      cookProgressSec: [0, 0, 0],
    };
    state.campfires.push(cf);
    p.hotbar[p.selectedHotbarIndex] = null;
    emitSound(state, 'door_repair');
    addWorldFloat(state, cx, cy - 22, '🔥 放置篝火', '#fb923c');
    syncMainQuestState(state);
    return { ok: true, campfire: cf };
  }

  return { ok: false, message: '附近空间不足或距离门口过近，无法放置篝火' };
}

/**
 * Mounts the Stone Pot held in active main hand onto a nearby unpotted Campfire.
 */
export function mountStonePotOnCampfire(
  state: Game2State,
  campfireId: string
): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const p = state.player;
  const main = getActiveMainHandItem(p);
  if (!main || main.itemId !== 'stone_pot') return { ok: false };
  const cf = state.campfires.find((c) => c.id === campfireId);
  if (!cf || cf.hasPot) return { ok: false };

  cf.hasPot = true;
  p.hotbar[p.selectedHotbarIndex] = null;
  emitSound(state, 'door_repair');
  addWorldFloat(state, cf.x, cf.y - 24, '🍲 已架上石锅！', '#fde047');
  syncMainQuestState(state);
  return { ok: true };
}

function canFitCookedOutput(
  outputs: [ItemStack | null, ItemStack | null, ItemStack | null, ItemStack | null],
  cookedId: 'cooked_rice' | 'steamed_bun' | 'boiled_water'
): boolean {
  const maxS = getMaxStackForItem(cookedId);
  for (const slot of outputs) {
    if (!slot) return true;
    if (slot.itemId === cookedId && slot.count < maxS) return true;
  }
  return false;
}

function insertCookedOutput(
  state: Game2State,
  outputs: [ItemStack | null, ItemStack | null, ItemStack | null, ItemStack | null],
  cookedId: 'cooked_rice' | 'steamed_bun' | 'boiled_water'
): boolean {
  const maxS = getMaxStackForItem(cookedId);
  for (const slot of outputs) {
    if (slot && slot.itemId === cookedId && slot.count < maxS) {
      slot.count += 1;
      return true;
    }
  }
  for (let i = 0; i < outputs.length; i++) {
    if (!outputs[i]) {
      outputs[i] = createItemStack(`cook_${state.nextId++}`, cookedId, 1);
      return true;
    }
  }
  return false;
}

/**
 * Advances all potted campfires in real time (and during skip-night!).
 * - Pauses fuel burn automatically if no input slot can cook OR all 4 outputs are full (zero waste!).
 * - 1 wood = 60s burn; every 20s each occupied cookable top slot finishes 1 item (= 3 items/min per slot).
 */
export function stepCampfires(state: Game2State, totalElapsedSec: number): void {
  if (!state.campfires || state.campfires.length === 0 || totalElapsedSec <= 0) return;

  let remaining = totalElapsedSec;
  while (remaining > 0.0001) {
    const subDt = Math.min(5, remaining);
    remaining -= subDt;

    for (const cf of state.campfires) {
      if (!cf.hasPot) continue;

      const activeIndices: number[] = [];
      for (let i = 0; i < 3; i++) {
        const inp = cf.inputs[i];
        const cooked = inp ? getCookedItemForInput(inp.itemId) : null;
        if (inp && inp.count > 0 && cooked && canFitCookedOutput(cf.outputs, cooked)) {
          activeIndices.push(i);
        } else if (!inp || !cooked) {
          cf.cookProgressSec[i] = 0;
        }
      }

      // Pause cleanly if nothing can cook right now (no empty fuel burn, no lost items!)
      if (activeIndices.length === 0) continue;

      let stepLeft = subDt;
      while (stepLeft > 0.0001) {
        if (cf.burnRemainingSec <= 0.0001) {
          if (cf.fuel && cf.fuel.itemId === 'wood' && cf.fuel.count > 0) {
            cf.fuel.count -= 1;
            if (cf.fuel.count <= 0) cf.fuel = null;
            cf.burnRemainingSec = CAMPFIRE_WOOD_BURN_SEC;
          } else {
            cf.burnRemainingSec = 0;
            break;
          }
        }

        const dtBurn = Math.min(stepLeft, cf.burnRemainingSec);
        cf.burnRemainingSec = Math.max(0, cf.burnRemainingSec - dtBurn);
        stepLeft -= dtBurn;

        let anyStillCookable = false;
        for (let i = 0; i < 3; i++) {
          const inp = cf.inputs[i];
          const cooked = inp ? getCookedItemForInput(inp.itemId) : null;
          if (!inp || inp.count <= 0 || !cooked || !canFitCookedOutput(cf.outputs, cooked)) continue;

          cf.cookProgressSec[i] += dtBurn;
          while (cf.cookProgressSec[i] >= CAMPFIRE_COOK_ITEM_SEC) {
            if (!cf.inputs[i] || cf.inputs[i]!.count <= 0) {
              cf.cookProgressSec[i] = 0;
              break;
            }
            if (!canFitCookedOutput(cf.outputs, cooked)) {
              cf.cookProgressSec[i] = CAMPFIRE_COOK_ITEM_SEC;
              break;
            }
            cf.cookProgressSec[i] -= CAMPFIRE_COOK_ITEM_SEC;
            insertCookedOutput(state, cf.outputs, cooked);
            cf.inputs[i]!.count -= 1;
            if (cf.inputs[i]!.count <= 0) {
              cf.inputs[i] = null;
              cf.cookProgressSec[i] = 0;
              break;
            }
          }

          const remInp = cf.inputs[i];
          if (remInp && remInp.count > 0 && canFitCookedOutput(cf.outputs, cooked)) {
            anyStillCookable = true;
          }
        }
        if (!anyStillCookable) break;
      }
    }
  }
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
  const bed = findNearbyBed(state);
  if (!p.inSafeZone || !bed) return { ok: false, message: '请靠近安全屋床铺后再睡觉！' };
  if (state.safeHouse.durability <= 0) return { ok: false, message: '房门已破损，请先修复房门！' };
  p.isSleeping = true;
  p.skipNightConfirmed = false;
  p.x = bed.x;
  p.y = bed.y;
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
  state.player.y = state.player.y + 42;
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
  // Sleeping halves food & water drain!
  const foodCost = mins * cfg.player.foodDrainPerMin * 0.5;
  const waterCost = mins * cfg.player.waterDrainPerMin * 0.5;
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
  if (!state.safeHouse.reinforced) {
    state.safeHouse.durability = Math.max(
      0,
      state.safeHouse.durability - Math.floor(mins * cfg.player.safeHouseDrainPerMin)
    );
  }
  stepCampfires(state, remainingNightSec);
  p.poison = null;
  wakeUpFromBed(state);
  state.day += 1;
  state.timeInCycleSec = 0;
  state.totalElapsedSec += remainingNightSec;
  refreshDailyHouseLoot(state);
  if (state.day % 2 === 1) replenishVillageResources(state);
  addWorldFloat(state, p.x, p.y - 30, `🌅 第 ${state.day} 天破晓!`, '#fef08a');
  return { ok: true };
}

export function hasActiveHammer(state: Game2State): boolean {
  const main = getActiveMainHandItem(state.player);
  return main !== null && getToolKind(main.itemId) === 'hammer' && (main.durability ?? 0) > 0;
}

export function canRepairDoorMaterials(state: Game2State): boolean {
  const cfg = getGame2Config();
  const baseOk =
    countItemInInventory(state.player, 'wood') >= cfg.material.repairDoorWoodCost &&
    countItemInInventory(state.player, 'stone') >= cfg.material.repairDoorStoneCost;
  if (!baseOk) return false;
  if (state.safeHouse.reinforced) {
    const extraIron = Math.max(0, Math.round(cfg.material.reinforcedRepairExtraIronCost ?? 5));
    return countItemInInventory(state.player, 'iron') >= extraIron;
  }
  return true;
}

export function canRepairDoor(state: Game2State): {
  ok: boolean;
  hasHammer: boolean;
  hasMaterials: boolean;
  extraIronCost: number;
} {
  const cfg = getGame2Config();
  const hasHammer = hasActiveHammer(state);
  const hasMaterials = canRepairDoorMaterials(state);
  const extraIronCost = state.safeHouse.reinforced
    ? Math.max(0, Math.round(cfg.material.reinforcedRepairExtraIronCost ?? 5))
    : 0;
  return { ok: hasHammer && hasMaterials, hasHammer, hasMaterials, extraIronCost };
}

export function canReinforceDoor(state: Game2State): {
  ok: boolean;
  alreadyReinforced: boolean;
  hasIronHammer: boolean;
  hasHammerDurability: boolean;
  hasIron: boolean;
  ironCost: number;
  durCost: number;
} {
  const cfg = getGame2Config();
  const sh = state.safeHouse;
  const ironCost = Math.max(1, Math.round(cfg.material.reinforceDoorIronCost ?? 20));
  const durCost = Math.max(1, Math.round(cfg.weapon.ironHammerReinforceDurCost ?? 5));
  const main = getActiveMainHandItem(state.player);
  const hasIronHammer = main !== null && main.itemId === 'iron_hammer' && (main.durability ?? 0) > 0;
  const hasHammerDurability = hasIronHammer && (main!.durability ?? 0) >= durCost;
  const hasIron = countItemInInventory(state.player, 'iron') >= ironCost;
  const ok = !sh.reinforced && sh.durability > 0 && hasIronHammer && hasHammerDurability && hasIron;
  return {
    ok,
    alreadyReinforced: sh.reinforced,
    hasIronHammer,
    hasHammerDurability,
    hasIron,
    ironCost,
    durCost,
  };
}

/**
 * Reinforces the Safe House gate with 20 Iron + Iron Hammer (-5 durability).
 * Once reinforced:
 * - Immune to ambient time-based durability drain (both awake and sleeping).
 * - Still vulnerable to future breaching zombies / bosses / zombie hordes via `damageSafeHouseGate`.
 * - Repairing a reinforced gate costs an extra +5 Iron on top of 10 Wood + 10 Stone.
 */
export function reinforceSafeHouseDoor(state: Game2State): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const sh = state.safeHouse;
  if (sh.reinforced) return { ok: false, message: '安全区大门已完成钢铁加固！' };
  if (sh.durability <= 0) return { ok: false, message: '大门已破损，无法加固！' };

  const check = canReinforceDoor(state);
  if (!check.hasIronHammer) {
    return { ok: false, message: '加固安全区大门必须手持「铁锤」！' };
  }
  if (!check.hasHammerDurability) {
    return { ok: false, message: `铁锤耐久不足（加固需消耗 ${check.durCost} 点耐久）！` };
  }
  if (!check.hasIron) {
    return { ok: false, message: `铁材不足（加固安全区大门需要 ${check.ironCost} 份铁）！` };
  }

  const main = getActiveMainHandItem(state.player)!;
  consumeItemFromInventory(state.player, 'iron', check.ironCost);
  main.durability = Math.max(0, (main.durability ?? check.durCost) - check.durCost);
  sh.reinforced = true;
  sh.drainAccumSec = 0;

  emitSound(state, 'door_repair');
  addWorldFloat(state, sh.doorX, sh.doorY - 18, '🛡️ 大门已钢铁加固！(免疫自然损耗)', '#38bdf8');
  addSurvivalLog(state, '🛡️ 你用铁锤和 20 份铁加固了安全区大门，房门不再随时间损失耐久！', 'system');
  syncMainQuestState(state);

  if (main.durability <= 0) {
    state.player.hotbar[state.player.selectedHotbarIndex] = null;
    emitSound(state, 'weapon_break');
    addWorldFloat(state, state.player.x, state.player.y - 38, `${ITEM_META[main.itemId].name}损坏!`, '#facc15');
  }
  return { ok: true, message: '🛡️ 安全区大门已加固！不再随时间降低耐久' };
}

/**
 * Direct external gate damage channel (reserved for future breaching zombies, bosses, and hordes).
 * Bypasses `reinforced` immunity and triggers Game Over if durability drops to 0.
 */
export function damageSafeHouseGate(
  state: Game2State,
  amount: number,
  sourceLabel = '外敌冲击'
): void {
  if (state.status === 'gameover' || amount <= 0) return;
  const sh = state.safeHouse;
  sh.durability = Math.max(0, sh.durability - Math.round(amount));
  emitSound(state, 'door_damage');
  addWorldFloat(state, sh.doorX, sh.doorY - 10, `${sourceLabel} 房门 -${Math.round(amount)}`, '#f87171');
  if (sh.durability <= 0) {
    state.status = 'gameover';
    state.deathReason = '安全区大门已被破坏，丧尸涌入安全区，游戏结束！';
    state.player.isSleeping = false;
    addSurvivalLog(state, `💀 ${state.deathReason}`, 'warn');
  }
}

export function repairSafeHouseDoor(state: Game2State): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const cfg = getGame2Config();
  const sh = state.safeHouse;
  if (sh.durability >= sh.maxDurability) return { ok: false };
  const main = getActiveMainHandItem(state.player);
  if (!main || getToolKind(main.itemId) !== 'hammer' || (main.durability ?? 0) <= 0) {
    return { ok: false, message: '修理房门必须手持锤子（木锤/石锤/铁锤）！' };
  }
  const extraIron = sh.reinforced ? Math.max(0, Math.round(cfg.material.reinforcedRepairExtraIronCost ?? 5)) : 0;
  if (!canRepairDoorMaterials(state)) {
    return {
      ok: false,
      message:
        extraIron > 0
          ? `材料不足，修复加固大门需要 ${cfg.material.repairDoorWoodCost} 木材 + ${cfg.material.repairDoorStoneCost} 石头 + ${extraIron} 铁`
          : `材料不足，需要 ${cfg.material.repairDoorWoodCost} 木材 + ${cfg.material.repairDoorStoneCost} 石头`,
    };
  }

  consumeItemFromInventory(state.player, 'wood', cfg.material.repairDoorWoodCost);
  consumeItemFromInventory(state.player, 'stone', cfg.material.repairDoorStoneCost);
  if (extraIron > 0) {
    consumeItemFromInventory(state.player, 'iron', extraIron);
  }
  const durCost = Math.max(1, Math.round(cfg.weapon.hammerRepairDurCost ?? 2));
  main.durability = Math.max(0, (main.durability ?? durCost) - durCost);
  sh.durability = Math.min(sh.maxDurability, sh.durability + cfg.player.repairDoorDurability);
  emitSound(state, 'door_repair');
  addWorldFloat(state, sh.doorX, sh.doorY - 14, `房门 +${cfg.player.repairDoorDurability} 耐久`, '#4ade80');

  if (main.durability <= 0) {
    state.player.hotbar[state.player.selectedHotbarIndex] = null;
    emitSound(state, 'weapon_break');
    addWorldFloat(state, state.player.x, state.player.y - 38, `${ITEM_META[main.itemId].name}损坏!`, '#facc15');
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
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'wood_hammer', 1));
      addItemToInventory(p, createItemStack(`ch_${state.nextId++}`, 'iron', 20));
      break;
    case 'toggle_day_night':
      if (isNightTime(state)) {
        state.timeInCycleSec = 0;
        state.day += 1;
        refreshDailyHouseLoot(state);
        if (state.day % 2 === 1) replenishVillageResources(state);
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

export function syncMainQuestState(state: Game2State): boolean {
  const res = evaluateMainQuestProgress(state);
  if (!res.advanced) return false;
  if (res.questJustCompleted && res.completedQuestNames.length > 0) {
    const names = res.completedQuestNames.join(' / ');
    addWorldFloat(state, state.player.x, state.player.y - 48, `🎉 任务完成：${names}！`, '#4ade80');
    addSurvivalLog(state, `🎉 任务完成：${names}！`, 'system');
  } else {
    const lastTitle = res.completedStageTitles[res.completedStageTitles.length - 1];
    addWorldFloat(state, state.player.x, state.player.y - 48, `📜 完成：${lastTitle}`, '#fde047');
    addSurvivalLog(state, `📜 任务推进：${res.completedStageTitles.join(' → ')}`, 'system');
  }
  return true;
}

export interface StepGame2Options {
  localPlayerId?: string;
  isCoopGuest?: boolean;
  onRemoteBite?: (remoteId: string, atk: number) => void;
}

export function stepGame2(
  state: Game2State,
  rawDtSec: number,
  input: InputState,
  opts?: StepGame2Options
): void {
  if (state.status === 'gameover') return;
  const cfg = getGame2Config();
  const dt = Math.min(0.1, Math.max(0, rawDtSec));
  const gameDt = dt * Math.max(0.1, cfg.zombie.timeScale);
  const p = state.player;
  const localId = opts?.localPlayerId ?? 'local';
  const isGuest = Boolean(opts?.isCoopGuest);

  if (!isGuest) {
    const cycleLen = Math.max(20, cfg.zombie.dayDurationSec + cfg.zombie.nightDurationSec);
    state.timeInCycleSec += gameDt;
    state.totalElapsedSec += gameDt;
    if (state.timeInCycleSec >= cycleLen) {
      state.timeInCycleSec -= cycleLen;
      state.day += 1;
      refreshDailyHouseLoot(state);
      if (state.day % 2 === 1) replenishVillageResources(state);
    }
  }

  // Only update local player movement/vitals when alive ('playing')
  if (state.status === 'playing') {
    let mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let my = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    if (mx !== 0 || my !== 0) {
      if (p.isSleeping) wakeUpFromBed(state);
      const len = Math.hypot(mx, my);
      mx /= len;
      my /= len;
      const speedPx = p.agility * state.tileSize * 0.36;
      p.walkAngle = Math.atan2(my, mx);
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

    // Sleeping in Safe House halves food & water drain!
    const sleepDrainMult = p.isSleeping && p.inSafeZone && state.safeHouse.durability > 0 ? 0.5 : 1;
    p.food = Math.max(0, p.food - (cfg.player.foodDrainPerMin / 60) * gameDt * sleepDrainMult);
    p.water = Math.max(0, p.water - (cfg.player.waterDrainPerMin / 60) * gameDt * sleepDrainMult);

    if (p.isSleeping && p.inSafeZone && state.safeHouse.durability > 0) {
      p.sanity = Math.min(p.maxSanity, p.sanity + (cfg.player.sleepSanityRegenPerMin / 60) * gameDt);
    } else {
      p.sanity = Math.max(0, p.sanity - (cfg.player.sanityDrainPerMin / 60) * gameDt);
    }

    if (p.inSafeZone && state.safeHouse.durability > 0) {
      const hpRate = cfg.player.safeHpRegenPerMin * (p.isSleeping ? cfg.player.sleepHpRegenMult : 1);
      p.hp = Math.min(p.maxHp, p.hp + (hpRate / 60) * gameDt);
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

    if (p.hp <= 0) killPlayer(state, '生命值归零');
    else if (p.sanity <= 0) killPlayer(state, '精神值归零（理智崩溃）');
    else if (p.food <= 0) killPlayer(state, '食物值归零（饥饿致死）');
    else if (p.water <= 0) killPlayer(state, '水分值归零（脱水致死）');
  }

  // Host/Solo authoritative Safe House door durability drain (if ANY alive player is inside Safe House & gate NOT reinforced!)
  if (!isGuest) {
    const anyoneInSafe =
      (state.status === 'playing' && p.inSafeZone) ||
      state.remotePlayers.some((rp) => rp.alive && rp.inSafeZone);
    if (anyoneInSafe && state.safeHouse.durability > 0 && !state.safeHouse.reinforced) {
      state.safeHouse.drainAccumSec += gameDt;
      const secPerDur = 60 / Math.max(0.01, cfg.player.safeHouseDrainPerMin);
      while (state.safeHouse.drainAccumSec >= secPerDur && state.safeHouse.durability > 0) {
        state.safeHouse.drainAccumSec -= secPerDur;
        state.safeHouse.durability = Math.max(0, state.safeHouse.durability - 1);
        emitSound(state, 'door_damage');
        addWorldFloat(state, state.safeHouse.doorX, state.safeHouse.doorY - 8, `房门耐久 -1`, '#fb923c');
      }
    }

    // Safe House Gate destroyed -> GAME OVER!
    if (state.safeHouse.durability <= 0) {
      state.status = 'gameover';
      state.deathReason = '安全区大门已被破坏，丧尸涌入安全区，游戏结束！';
      p.isSleeping = false;
      addSurvivalLog(state, `💀 ${state.deathReason}`, 'warn');
      return;
    }
  } else if (state.safeHouse.durability <= 0) {
    state.status = 'gameover';
    state.deathReason = '安全区大门已被破坏，丧尸涌入安全区，游戏结束！';
    p.isSleeping = false;
    return;
  }

  // Host/Solo authoritative Campfire cooking loop (runs continuously in background!)
  if (!isGuest) {
    stepCampfires(state, gameDt);
  }

  // Local drop pickup (when alive)
  if (state.status === 'playing') {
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
  }

  // Host/Solo authoritative Zombie spawning, 3-tile hearing + wall-LoS aggro, Threat priority & A* pathfinding!
  if (!isGuest) {
    const night = isNightTime(state);
    const spawnInterval = cfg.zombie.daySpawnIntervalSec / (night ? Math.max(1, cfg.zombie.nightSpawnRateMult) : 1);
    state.spawnAccumSec += gameDt;
    if (state.spawnAccumSec >= spawnInterval) {
      state.spawnAccumSec = 0;
      spawnOneZombieOutsideView(state);
    }

    const aggroPx = cfg.zombie.dayAggroTiles * (night ? cfg.zombie.nightAggroMult : 1) * state.tileSize;
    const hearingPx = (cfg.zombie.hearingRadiusTiles ?? 3) * state.tileSize;
    const despawnDistPx = Math.max(15, cfg.zombie.despawnDistTiles ?? 50) * state.tileSize;
    const despawnDelaySec = Math.max(0.1, cfg.zombie.despawnDelaySec ?? 1.0);
    const shIntact = state.safeHouse.durability > 0;

    // All alive players (including those inside Safe House) used for the 50-tile despawn check!
    const alivePlayers: Array<{ x: number; y: number }> = [];
    if (state.status === 'playing') alivePlayers.push({ x: p.x, y: p.y });
    for (const rp of state.remotePlayers) {
      if (rp.alive) alivePlayers.push({ x: rp.x, y: rp.y });
    }
    if (alivePlayers.length === 0) alivePlayers.push({ x: p.x, y: p.y });

    // Build candidate exposed target list (local player + alive remote teammates outside Safe House)
    const candidates: Array<{ id: string; x: number; y: number; isLocal: boolean }> = [];
    if (state.status === 'playing' && !(p.inSafeZone && shIntact)) {
      candidates.push({ id: localId, x: p.x, y: p.y, isLocal: true });
    }
    for (const rp of state.remotePlayers) {
      if (rp.alive && !(rp.inSafeZone && shIntact)) {
        candidates.push({ id: rp.id, x: rp.x, y: rp.y, isLocal: false });
      }
    }

    let nearestZombieDistPx = Infinity;
    let astarBudget = 8; // Cap A* recomputations per frame so 100-200 zombies stay silky smooth!
    const despawnIds = new Set<string>();

    for (const z of state.zombies) {
      // 50-tile 1-second despawn: only despawn when > 50 tiles away from ALL alive players for >= 1s!
      let minPlayerDist = Infinity;
      for (const ap of alivePlayers) {
        const dp = Math.hypot(ap.x - z.x, ap.y - z.y);
        if (dp < minPlayerDist) minPlayerDist = dp;
      }
      if (minPlayerDist > despawnDistPx) {
        z.despawnAccumSec = (z.despawnAccumSec ?? 0) + dt;
        if (z.despawnAccumSec >= despawnDelaySec) {
          despawnIds.add(z.id);
          continue;
        }
      } else {
        z.despawnAccumSec = 0;
      }
      if (z.hitFlashSec > 0) z.hitFlashSec = Math.max(0, z.hitFlashSec - dt);
      if (z.attackCooldownSec > 0) z.attackCooldownSec = Math.max(0, z.attackCooldownSec - dt);
      if (z.lungeAnimSec > 0) z.lungeAnimSec = Math.max(0, z.lungeAnimSec - dt);
      if (z.repathCooldownSec && z.repathCooldownSec > 0) {
        z.repathCooldownSec = Math.max(0, z.repathCooldownSec - dt);
      }
      if (z.threatTimerSec && z.threatTimerSec > 0) {
        z.threatTimerSec = Math.max(0, z.threatTimerSec - dt);
        if (z.threatTimerSec <= 0) z.threatTargetId = null;
      }

      if (Math.abs(z.knockVx) > 2 || Math.abs(z.knockVy) > 2) {
        const km = moveWithSlide(state, z.x, z.y, z.knockVx * dt, z.knockVy * dt, ZOMBIE_RADIUS, true);
        z.x = km.x;
        z.y = km.y;
        z.knockVx *= Math.pow(0.05, dt);
        z.knockVy *= Math.pow(0.05, dt);
      }

      const dLocal = Math.hypot(p.x - z.x, p.y - z.y);
      if (dLocal < nearestZombieDistPx) nearestZombieDistPx = dLocal;
      const speedPx = z.agility * state.tileSize * 0.36;

      // Pick target: 1) Attacker threat override -> 2) Nearest player detectable via 3-tile Hearing OR Wall-LoS Sight!
      let target: { id: string; x: number; y: number; isLocal: boolean; dist: number } | null = null;
      if (z.threatTargetId) {
        const threat = candidates.find((c) => c.id === z.threatTargetId);
        if (threat) {
          target = { ...threat, dist: Math.hypot(threat.x - z.x, threat.y - z.y) };
        } else {
          z.threatTargetId = null;
        }
      }
      if (!target) {
        let bestDist = Infinity;
        for (const c of candidates) {
          const d = Math.hypot(c.x - z.x, c.y - z.y);
          const heard = d <= hearingPx; // 3-tile hearing IGNORES walls & obstacles!
          const seen = d <= aggroPx && hasWallLineOfSight(state, z.x, z.y, c.x, c.y);
          if ((heard || seen) && d < bestDist) {
            bestDist = d;
            target = { ...c, dist: d };
          }
        }
      }

      const wasAggro = z.aggroed;
      z.aggroed = target !== null;
      if (!wasAggro && z.aggroed && state.growlCooldownSec <= 1.5) {
        state.growlCooldownSec = 4.5 + Math.random() * 3.5;
        emitSound(state, 'zombie_growl');
      }

      if (target) {
        const directClear = hasClearLineOfSight(state, z.x, z.y, target.x, target.y);
        let moveTargetX = target.x;
        let moveTargetY = target.y;

        if (!directClear) {
          // Use A* pathfinding (with per-frame budget) to navigate around boulders, trees, cars, AND through house doorways!
          if ((!z.path || z.path.length === 0 || (z.repathCooldownSec ?? 0) <= 0) && astarBudget > 0) {
            astarBudget--;
            z.path = findZombiePath(state, z.x, z.y, target.x, target.y);
            z.repathCooldownSec = 0.45 + Math.random() * 0.15;
          }
          if (z.path && z.path.length > 0) {
            while (z.path.length > 1 && Math.hypot(z.path[0].x - z.x, z.path[0].y - z.y) < 18) {
              z.path.shift();
            }
            moveTargetX = z.path[0].x;
            moveTargetY = z.path[0].y;
          }
        } else {
          z.path = undefined;
        }

        const mdx = moveTargetX - z.x;
        const mdy = moveTargetY - z.y;
        const mdist = Math.hypot(mdx, mdy);
        z.facingAngle = Math.atan2(mdy, mdx);

        if (target.dist > 24 && mdist > 2) {
          const prevX = z.x;
          const prevY = z.y;
          const m = moveWithSlide(
            state,
            z.x,
            z.y,
            (mdx / mdist) * speedPx * dt,
            (mdy / mdist) * speedPx * dt,
            ZOMBIE_RADIUS,
            true
          );
          z.x = m.x;
          z.y = m.y;
          z.walkPhase += dt * (z.agility * 1.25);

          // If wedged against a corner, force an immediate A* repath (within frame budget)!
          if (
            Math.hypot(z.x - prevX, z.y - prevY) < speedPx * dt * 0.25 &&
            (z.repathCooldownSec ?? 0) <= 0.2 &&
            astarBudget > 0
          ) {
            astarBudget--;
            z.path = findZombiePath(state, z.x, z.y, target.x, target.y);
            z.repathCooldownSec = 0.35;
          }
        }

        if (
          target.dist <= PLAYER_RADIUS + ZOMBIE_RADIUS + 8 &&
          z.attackCooldownSec <= 0 &&
          hasClearLineOfSight(state, z.x, z.y, target.x, target.y)
        ) {
          z.attackCooldownSec = cfg.zombie.attackIntervalSec;
          z.lungeAnimSec = 0.22;
          if (target.isLocal) {
            handleZombieBitePlayer(state, z);
          } else {
            opts?.onRemoteBite?.(target.id, z.atk);
          }
        }
      } else {
        z.path = undefined;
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

    if (despawnIds.size > 0) {
      state.zombies = state.zombies.filter((z) => !despawnIds.has(z.id));
    }

    state.growlCooldownSec = Math.max(0, state.growlCooldownSec - dt);
    if (state.growlCooldownSec <= 0 && nearestZombieDistPx <= 11 * state.tileSize) {
      state.growlCooldownSec = 5.5 + Math.random() * 4.5;
      emitSound(state, 'zombie_growl');
    }
  }

  for (const f of state.floats) {
    f.ageSec += dt;
    f.y -= 26 * dt;
  }
  state.floats = state.floats.filter((f) => f.ageSec < f.maxAgeSec);

  if (state.status === 'playing') {
    syncMainQuestState(state);
  }
}

/**
 * Host-side authoritative melee & harvest resolution for a remote Co-op teammate's swing.
 * Sets `z.threatTargetId = senderId` so zombies immediately prioritize the teammate who damaged them!
 */
export function applyRemotePlayerAttack(
  state: Game2State,
  senderId: string,
  px: number,
  py: number,
  targetX: number,
  targetY: number,
  atk: number,
  hasWeapon: boolean,
  toolKind: 'axe' | 'pickaxe' | 'hammer' | null,
  toolEff: number
): void {
  const cfg = getGame2Config();
  const angle = Math.atan2(targetY - py, targetX - px);
  const rangePx = (hasWeapon ? cfg.weapon.knifeRangeTiles : 1.15) * state.tileSize;

  let hitAny = false;
  const deadIds = new Set<string>();
  for (const z of state.zombies) {
    const dx = z.x - px;
    const dy = z.y - py;
    const dist = Math.hypot(dx, dy);
    if (dist > rangePx + ZOMBIE_RADIUS) continue;
    const angToZ = Math.atan2(dy, dx);
    let diff = angToZ - angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (dist > 26 && Math.abs(diff) > (65 * Math.PI) / 180) continue;
    if (!hasClearLineOfSight(state, px, py, z.x, z.y)) continue;

    hitAny = true;
    const dmg = Math.max(1, atk - z.def);
    z.hp = Math.max(0, z.hp - dmg);
    z.hitFlashSec = 0.16;
    z.aggroed = true;
    z.threatTargetId = senderId;
    z.threatTimerSec = 9.0;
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
      }
    }
  }
  if (deadIds.size > 0) state.zombies = state.zombies.filter((z) => !deadIds.has(z.id));
  if (hitAny || !toolKind || toolEff <= 0) return;

  // Remote harvest for trees / rocks / wrecked cars
  let bestTarget: WorldObstacle | null = null;
  let bestDist = Infinity;
  for (const o of state.obstacles) {
    if (o.kind !== 'tree' && o.kind !== 'rock' && o.kind !== 'car') continue;
    const ocx = o.x + o.w / 2;
    const ocy = o.y + o.h / 2;
    const dist = Math.hypot(ocx - px, ocy - py);
    if (dist > rangePx + Math.max(o.w, o.h) * 0.58) continue;
    if (!hasClearLineOfSight(state, px, py, ocx, ocy, o.id)) continue;
    if (dist < bestDist) {
      bestDist = dist;
      bestTarget = o;
    }
  }
  if (!bestTarget) return;
  const reqMap = { tree: 'axe', rock: 'pickaxe', car: 'hammer' } as const;
  if (reqMap[bestTarget.kind as 'tree' | 'rock' | 'car'] !== toolKind) return;

  const defaultMax =
    bestTarget.kind === 'tree'
      ? cfg.material.treeChopHits
      : bestTarget.kind === 'rock'
      ? cfg.material.rockMineHits
      : cfg.material.carBreakHits;
  bestTarget.maxHp = bestTarget.maxHp ?? defaultMax;
  bestTarget.hp = Math.max(0, (bestTarget.hp ?? bestTarget.maxHp) - toolEff);
  if (bestTarget.hp <= 0) {
    const ocx = bestTarget.x + bestTarget.w / 2;
    const ocy = bestTarget.y + bestTarget.h / 2;
    state.obstacles = state.obstacles.filter((o) => o.id !== bestTarget!.id);
    bumpObstacleVersion(state);
    const dropItemId = bestTarget.kind === 'tree' ? 'wood' : bestTarget.kind === 'rock' ? 'stone' : 'iron';
    const dropAmt =
      bestTarget.kind === 'tree'
        ? cfg.material.treeWoodYield
        : bestTarget.kind === 'rock'
        ? cfg.material.rockStoneYield
        : cfg.material.carIronYield;
    state.drops.push({
      id: `hdrop_${state.nextId++}`,
      x: ocx,
      y: ocy,
      item: createItemStack(`${dropItemId}_${state.nextId++}`, dropItemId, dropAmt),
      ageSec: 0,
      source: 'harvest',
    });
  }
}

/**
 * Guest-side handler when Host reports a zombie bit this client.
 */
export function applyDirectZombieBiteToLocalPlayer(state: Game2State, atk: number): void {
  if (state.status !== 'playing') return;
  handleZombieBitePlayer(state, {
    id: 'remote_zombie',
    x: state.player.x,
    y: state.player.y,
    facingAngle: 0,
    walkPhase: 0,
    hp: 20,
    maxHp: 20,
    atk,
    def: 5,
    agility: 5,
    attackCooldownSec: 1,
    hitFlashSec: 0,
    lungeAnimSec: 0,
    aggroed: true,
    wanderAngle: 0,
    wanderTimerSec: 1,
    knockVx: 0,
    knockVy: 0,
  });
}
