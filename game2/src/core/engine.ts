import { getGame2Config } from './config';
import {
  addItemToPlayerBag,
  canSynthesizeItems,
  computeSynthesizedDurability,
  consumeItemFromBag,
  countItemInBag,
  createItemStack,
  ITEM_META,
  syncPlayerBagSize,
} from './items';
import type {
  Game2LiveCheat,
  Game2State,
  ItemStack,
  SafeHouseState,
  WorldObstacle,
  ZombieEntity,
} from './types';

export const TILE_SIZE = 48;
export const MAP_TILES_W = 52;
export const MAP_TILES_H = 52;
const PLAYER_RADIUS = 14;
const ZOMBIE_RADIUS = 14;

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export type GearSlotRef =
  | { loc: 'bag'; index: number }
  | { loc: 'mainHand' }
  | { loc: 'bodyArmor' };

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
  if (state.logs.length > 50) state.logs.length = 50;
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
  const cfg = getGame2Config();
  const knife = state.player.equipment.mainHand;
  const bonus = knife && knife.itemId === 'white_knife' && (knife.durability ?? 0) > 0 ? cfg.weapon.knifeAtk : 0;
  return state.player.baseAtk + bonus;
}

export function getPlayerEffectiveDef(state: Game2State): number {
  const cfg = getGame2Config();
  const armor = state.player.equipment.bodyArmor;
  const bonus = armor && armor.itemId === 'white_armor' && (armor.durability ?? 0) > 0 ? cfg.armor.whiteDef : 0;
  return state.player.baseDef + bonus;
}

function pointInSafeHouse(sh: SafeHouseState, x: number, y: number, pad = 0): boolean {
  return x >= sh.x + pad && x <= sh.x + sh.w - pad && y >= sh.y + pad && y <= sh.y + sh.h - pad;
}

function buildVillageWorld(seed: string): { safeHouse: SafeHouseState; obstacles: WorldObstacle[] } {
  const rng = seededRandom(seed);
  const T = TILE_SIZE;
  const cx = Math.floor(MAP_TILES_W / 2);
  const cy = Math.floor(MAP_TILES_H / 2);

  // Central Safe House (7x6 tiles interior, ringed by solid walls, 2-tile wide front door on south wall!)
  const shX = (cx - 3) * T;
  const shY = (cy - 3) * T;
  const shW = 7 * T;
  const shH = 6 * T;
  const wallT = 16;
  const doorW = 2 * T;
  const doorX = shX + shW / 2;
  const doorY = shY + shH;

  const cfg = getGame2Config();
  const safeHouse: SafeHouseState = {
    x: shX,
    y: shY,
    w: shW,
    h: shH,
    doorX,
    doorY,
    doorW,
    durability: cfg.player.safeHouseMaxDurability,
    maxDurability: cfg.player.safeHouseMaxDurability,
    drainAccumSec: 0,
  };

  const obstacles: WorldObstacle[] = [
    // North wall
    { id: 'sh_n', kind: 'wall', x: shX - wallT, y: shY - wallT, w: shW + wallT * 2, h: wallT },
    // West wall
    { id: 'sh_w', kind: 'wall', x: shX - wallT, y: shY, w: wallT, h: shH + wallT },
    // East wall
    { id: 'sh_e', kind: 'wall', x: shX + shW, y: shY, w: wallT, h: shH + wallT },
    // South-left wall (leaves central 2-tile doorway open for player!)
    {
      id: 'sh_sl',
      kind: 'wall',
      x: shX,
      y: shY + shH,
      w: (shW - doorW) / 2,
      h: wallT,
    },
    // South-right wall
    {
      id: 'sh_sr',
      kind: 'wall',
      x: shX + (shW + doorW) / 2,
      y: shY + shH,
      w: (shW - doorW) / 2,
      h: wallT,
    },
  ];

  // Abandoned village huts (solid ruins around the novice village)
  const hutSpots: Array<[number, number, number, number]> = [
    [cx - 12, cy - 10, 4, 3],
    [cx + 8, cy - 11, 4, 3],
    [cx - 13, cy + 7, 4, 3],
    [cx + 9, cy + 7, 4, 3],
    [cx - 2, cy - 16, 4, 3],
    [cx - 2, cy + 13, 4, 3],
  ];
  hutSpots.forEach(([tx, ty, tw, th], idx) => {
    obstacles.push({
      id: `hut_${idx}`,
      kind: 'hut',
      x: tx * T,
      y: ty * T,
      w: tw * T,
      h: th * T,
    });
  });

  // Scatter trees & boulders across the village outskirts (never blocking roads or safe house)
  let obsIdx = 0;
  for (let i = 0; i < 85; i++) {
    const tx = 2 + Math.floor(rng() * (MAP_TILES_W - 4));
    const ty = 2 + Math.floor(rng() * (MAP_TILES_H - 4));
    // Keep cross roads and central safe house clear
    if (Math.abs(tx - cx) <= 5 && Math.abs(ty - cy) <= 6) continue;
    if (Math.abs(tx - cx) <= 1 || Math.abs(ty - cy) <= 1) continue;

    const px = tx * T + 6;
    const py = ty * T + 6;
    const isTree = rng() < 0.65;
    const w = isTree ? 34 : 30;
    const h = isTree ? 34 : 26;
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
    });
  }

  return { safeHouse, obstacles };
}

export function createNewGame2State(customSeed?: string): Game2State {
  const cfg = getGame2Config();
  const seed = (customSeed ?? '').trim() || `VLG-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const { safeHouse, obstacles } = buildVillageWorld(seed);

  const starterArmor = createItemStack('starter_armor', 'white_armor', 1);
  const starterKnife = createItemStack('starter_knife', 'white_knife', 1);

  const bag: Array<ItemStack | null> = Array.from({ length: cfg.armor.whiteBagSlots }, () => null);

  const state: Game2State = {
    version: 1,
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
      inSafeZone: true,
      equipment: {
        mainHand: starterKnife,
        offHand: null,
        bodyArmor: starterArmor,
      },
      bag,
    },
    safeHouse,
    obstacles,
    zombies: [],
    drops: [],
    floats: [],
    logs: [],
    nextId: 100,
    spawnAccumSec: 0,
    coopSleepingCount: 0,
    coopPartySize: 1,
  };

  // Pre-populate a few zombies outside the player's 5-tile vision radius so the village feels alive immediately!
  for (let i = 0; i < 6; i++) {
    spawnOneZombieOutsideView(state);
  }

  addSurvivalLog(
    state,
    `你苏醒在末日新手村的安全屋内！WASD 移动、鼠标左键挥刀攻击丧尸，出门搜集物资并守住房门耐久！`,
    'system'
  );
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
  if (x < radius + 16 || x > worldW - radius - 16 || y < radius + 16 || y > worldH - radius - 16) {
    return true;
  }
  // Zombies CANNOT enter Safe House while safeHouse.durability > 0!
  if (isZombie && state.safeHouse.durability > 0) {
    const sh = state.safeHouse;
    if (circleRectCollides(x, y, radius + 6, sh.x - 10, sh.y - 10, sh.w + 20, sh.h + 26)) {
      return true;
    }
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
  const minDistPx = (cfg.zombie.viewRadiusTiles + 1.2) * T;
  const maxDistPx = (cfg.zombie.viewRadiusTiles + 11) * T;
  const worldW = state.mapTilesW * T;
  const worldH = state.mapTilesH * T;

  for (let attempt = 0; attempt < 25; attempt++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = minDistPx + Math.random() * (maxDistPx - minDistPx);
    const zx = Math.max(T * 2, Math.min(worldW - T * 2, state.player.x + Math.cos(angle) * dist));
    const zy = Math.max(T * 2, Math.min(worldH - T * 2, state.player.y + Math.sin(angle) * dist));

    const actualDist = Math.hypot(zx - state.player.x, zy - state.player.y);
    if (actualDist <= cfg.zombie.viewRadiusTiles * T + 18) continue;
    if (pointInSafeHouse(state.safeHouse, zx, zy, -40)) continue;
    if (isBlockedForEntity(state, zx, zy, ZOMBIE_RADIUS, true)) continue;

    const z: ZombieEntity = {
      id: `z_${state.nextId++}`,
      x: zx,
      y: zy,
      hp: cfg.zombie.hp,
      maxHp: cfg.zombie.hp,
      atk: cfg.zombie.atk,
      def: cfg.zombie.def,
      agility: cfg.zombie.agility,
      attackCooldownSec: 0,
      hitFlashSec: 0,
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
  addSurvivalLog(state, `💀 生存终止：${reason}（坚持了 ${state.day} 天，击杀 ${state.kills} 只丧尸）`, 'warn');
}

function handleZombieBitePlayer(state: Game2State, zombie: ZombieEntity): void {
  const cfg = getGame2Config();
  const p = state.player;
  p.isSleeping = false;
  p.hitFlashSec = 0.25;

  const armor = p.equipment.bodyArmor;
  const hasIntactArmor = armor !== null && (armor.durability ?? 0) > 0;
  const effectiveDef = getPlayerEffectiveDef(state);

  if (hasIntactArmor && armor) {
    // Armor absorbs durability hit
    armor.durability = Math.max(0, (armor.durability ?? 1) - 1);
    if (effectiveDef < zombie.atk) {
      const dmg = zombie.atk - effectiveDef;
      p.hp = Math.max(0, p.hp - dmg);
      addWorldFloat(state, p.x, p.y - 22, `-${dmg} HP`, '#ff6b6b');
      addSurvivalLog(state, `丧尸咬击穿透防具，扣除 ${dmg} 生命（防具耐久 ${armor.durability}/${armor.maxDurability}）。`, 'combat');
    } else {
      addWorldFloat(state, p.x, p.y - 22, `🛡️格挡(耐久-1)`, '#93c5fd');
    }

    if (armor.durability <= 0) {
      p.equipment.bodyArmor = null;
      syncPlayerBagSize(p);
      addWorldFloat(state, p.x, p.y - 38, `💥 防具损坏!`, '#facc15');
      addSurvivalLog(state, `⚠️ 你的【${ITEM_META[armor.itemId].name}】耐久归 0 已彻底损坏！裸装被咬将会中毒！`, 'warn');
    }
  } else {
    // Unarmored hit -> HP damage + POISON (5 HP/s for 5s)!
    const dmg = effectiveDef < zombie.atk ? zombie.atk - effectiveDef : 0;
    if (dmg > 0) {
      p.hp = Math.max(0, p.hp - dmg);
      addWorldFloat(state, p.x, p.y - 22, `-${dmg} ☠️中毒!`, '#a3e635');
    } else {
      addWorldFloat(state, p.x, p.y - 22, `☠️中毒!`, '#a3e635');
    }
    p.poison = {
      remainingSec: cfg.player.unarmoredPoisonSec,
      tickAccumSec: 0,
      dps: cfg.player.unarmoredPoisonDps,
    };
    addSurvivalLog(
      state,
      `☠️ 无防具遭到丧尸抓咬！扣除 ${dmg} 生命并陷入中毒（${cfg.player.unarmoredPoisonSec} 秒内每秒 -${cfg.player.unarmoredPoisonDps} 血）！`,
      'warn'
    );
  }

  if (p.hp <= 0) {
    killPlayer(state, '生命值归零（被丧尸击杀）');
  }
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
  p.slashAnimSec = 0.18;
  p.attackCooldownSec = cfg.weapon.knifeCooldownSec;

  const hasKnife = p.equipment.mainHand !== null && (p.equipment.mainHand.durability ?? 0) > 0;
  const rangePx = (hasKnife ? cfg.weapon.knifeRangeTiles : 1.15) * state.tileSize;
  const atk = getPlayerEffectiveAtk(state);

  let hitAny = false;
  const deadIds = new Set<string>();

  for (const z of state.zombies) {
    const dx = z.x - p.x;
    const dy = z.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist > rangePx + ZOMBIE_RADIUS) continue;

    // Check melee arc (±65 degrees around mouse click direction, or point-blank <= 26px)
    const angToZ = Math.atan2(dy, dx);
    let diff = angToZ - angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (dist > 26 && Math.abs(diff) > (65 * Math.PI) / 180) continue;

    hitAny = true;
    const dmg = Math.max(1, atk - z.def);
    z.hp = Math.max(0, z.hp - dmg);
    z.hitFlashSec = 0.16;
    z.aggroed = true;
    const nx = dist > 0.1 ? dx / dist : Math.cos(angle);
    const ny = dist > 0.1 ? dy / dist : Math.sin(angle);
    z.knockVx = nx * 210;
    z.knockVy = ny * 210;
    addWorldFloat(state, z.x, z.y - 20, `-${dmg}`, '#fde047');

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
        });
        const meta = ITEM_META[drop.itemId];
        addWorldFloat(state, z.x, z.y - 34, `${meta.icon} ${meta.name}`, '#4ade80');
      }
    }
  }

  if (deadIds.size > 0) {
    state.zombies = state.zombies.filter((z) => !deadIds.has(z.id));
  }

  if (hitAny && hasKnife && p.equipment.mainHand) {
    p.equipment.mainHand.durability = Math.max(0, (p.equipment.mainHand.durability ?? 1) - 1);
    if (p.equipment.mainHand.durability <= 0) {
      const brokenName = ITEM_META[p.equipment.mainHand.itemId].name;
      p.equipment.mainHand = null;
      addWorldFloat(state, p.x, p.y - 34, `🔪 武器损坏!`, '#facc15');
      addSurvivalLog(state, `⚠️ 主手武器【${brokenName}】耐久耗尽已损坏！`, 'warn');
    }
  }

  return true;
}

export function togglePlayerSleep(state: Game2State): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const p = state.player;
  if (!p.inSafeZone) {
    return { ok: false, message: '安全区以外无法休息睡觉，请先回到安全屋！' };
  }
  if (state.safeHouse.durability <= 0) {
    return { ok: false, message: '安全屋房门已破损，请先修复房门后再休息！' };
  }
  p.isSleeping = !p.isSleeping;
  state.coopSleepingCount = p.isSleeping ? 1 : 0;
  addSurvivalLog(
    state,
    p.isSleeping
      ? `🛏️ 开始在安全屋休息（精神 +${getGame2Config().player.sleepSanityRegenPerMin}/分，回血加倍）。`
      : `☀️ 结束休息，起身戒备。`,
    'info'
  );
  return { ok: true };
}

export function skipNightBySleeping(state: Game2State): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const cfg = getGame2Config();
  const p = state.player;
  if (!p.inSafeZone) {
    return { ok: false, message: '安全区以外无法睡觉跳过夜晚！' };
  }
  if (state.safeHouse.durability <= 0) {
    return { ok: false, message: '房门已破损，无法安全跳过夜晚！' };
  }
  if (!isNightTime(state)) {
    return { ok: false, message: '现在是白天，只有夜晚才能通过睡觉跳过黑夜。' };
  }
  if (state.coopPartySize > 1 && state.coopSleepingCount < state.coopPartySize) {
    return {
      ok: false,
      message: `多人联机需等待所有玩家进入休息状态（当前 ${state.coopSleepingCount}/${state.coopPartySize}）！`,
    };
  }

  const cycleTotal = cfg.zombie.dayDurationSec + cfg.zombie.nightDurationSec;
  const remainingNightSec = Math.max(1, cycleTotal - state.timeInCycleSec);
  const mins = remainingNightSec / 60;

  const foodCost = mins * cfg.player.foodDrainPerMin;
  const waterCost = mins * cfg.player.waterDrainPerMin;
  if (p.food - foodCost <= 0 || p.water - waterCost <= 0) {
    return {
      ok: false,
      message: `剩余夜晚需消耗约 ${Math.ceil(foodCost)} 食物与 ${Math.ceil(waterCost)} 水分，当前补给不足会饿死/渴死，请先吃喝！`,
    };
  }

  // Apply sleep recovery & survival costs across the skipped night
  p.food = Math.max(1, p.food - foodCost);
  p.water = Math.max(1, p.water - waterCost);
  p.sanity = Math.min(p.maxSanity, p.sanity + mins * cfg.player.sleepSanityRegenPerMin);
  p.hp = Math.min(
    p.maxHp,
    p.hp + mins * cfg.player.safeHpRegenPerMin * cfg.player.sleepHpRegenMult
  );
  state.safeHouse.durability = Math.max(
    0,
    state.safeHouse.durability - Math.floor(mins * cfg.player.safeHouseDrainPerMin)
  );
  p.poison = null;
  p.isSleeping = false;
  state.coopSleepingCount = 0;

  state.day += 1;
  state.timeInCycleSec = 0;
  state.totalElapsedSec += remainingNightSec;
  addSurvivalLog(
    state,
    `🌅 你在安全屋睡过了黑夜，迎来第 ${state.day} 天清晨！（精神回复至 ${Math.round(p.sanity)}，生命 ${Math.round(p.hp)}）`,
    'system'
  );
  return { ok: true };
}

export function repairSafeHouseDoor(state: Game2State): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const cfg = getGame2Config();
  const sh = state.safeHouse;
  if (sh.durability >= sh.maxDurability) {
    return { ok: false, message: '安全屋房门耐久已满，无需修复！' };
  }
  const needWood = cfg.material.repairDoorWoodCost;
  const needStone = cfg.material.repairDoorStoneCost;
  const hasWood = countItemInBag(state.player, 'wood');
  const hasStone = countItemInBag(state.player, 'stone');
  if (hasWood < needWood || hasStone < needStone) {
    return {
      ok: false,
      message: `修门需要 ${needWood} 木材 + ${needStone} 石头（当前：${hasWood} 木 / ${hasStone} 石）`,
    };
  }
  consumeItemFromBag(state.player, 'wood', needWood);
  consumeItemFromBag(state.player, 'stone', needStone);
  const gain = cfg.player.repairDoorDurability;
  sh.durability = Math.min(sh.maxDurability, sh.durability + gain);
  addWorldFloat(state, sh.doorX, sh.doorY - 12, `🔨 房门 +${gain} 耐久`, '#4ade80');
  addSurvivalLog(
    state,
    `🔨 消耗 ${needWood} 木材与 ${needStone} 石头修复安全屋房门，耐久恢复至 ${sh.durability}/${sh.maxDurability}！`,
    'loot'
  );
  return { ok: true };
}

export function useOrEquipBagSlot(state: Game2State, slotIdx: number): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const p = state.player;
  const stack = p.bag[slotIdx];
  if (!stack) return { ok: false };
  const cfg = getGame2Config();
  const meta = ITEM_META[stack.itemId];

  if (stack.itemId === 'rice' || stack.itemId === 'flour') {
    const val = stack.itemId === 'rice' ? cfg.food.riceRestore : cfg.food.flourRestore;
    p.food = Math.min(p.maxFood, p.food + val);
    stack.count--;
    if (stack.count <= 0) p.bag[slotIdx] = null;
    addWorldFloat(state, p.x, p.y - 22, `+${val} 食物`, '#fbbf24');
    addSurvivalLog(state, `食用了 1 份【${meta.name}】，回复 +${val} 食物。`, 'loot');
    return { ok: true };
  }

  if (stack.itemId === 'water_bottle') {
    const val = cfg.water.waterRestore;
    p.water = Math.min(p.maxWater, p.water + val);
    stack.count--;
    if (stack.count <= 0) p.bag[slotIdx] = null;
    addWorldFloat(state, p.x, p.y - 22, `+${val} 水分`, '#38bdf8');
    addSurvivalLog(state, `饮用了 1 瓶【${meta.name}】，回复 +${val} 水分。`, 'loot');
    return { ok: true };
  }

  if (stack.itemId === 'bandage') {
    const val = cfg.medicine.bandageHealHp;
    p.hp = Math.min(p.maxHp, p.hp + val);
    stack.count--;
    if (stack.count <= 0) p.bag[slotIdx] = null;
    addWorldFloat(state, p.x, p.y - 22, `+${val} 生命`, '#4ade80');
    addSurvivalLog(state, `使用【急救绷带】，回复 +${val} 生命值。`, 'loot');
    return { ok: true };
  }

  if (stack.itemId === 'antidote') {
    p.poison = null;
    p.hp = Math.min(p.maxHp, p.hp + cfg.medicine.antidoteHealHp);
    p.sanity = Math.min(p.maxSanity, p.sanity + cfg.medicine.antidoteRestoreSanity);
    stack.count--;
    if (stack.count <= 0) p.bag[slotIdx] = null;
    addWorldFloat(state, p.x, p.y - 22, `解毒成功!`, '#4ade80');
    addSurvivalLog(state, `使用【解毒血清】，清除了中毒状态并回复生命与精神！`, 'loot');
    return { ok: true };
  }

  if (stack.category === 'weapon') {
    const prev = p.equipment.mainHand;
    p.equipment.mainHand = stack;
    p.bag[slotIdx] = prev;
    addSurvivalLog(state, `主手已装备【${meta.name}】（耐久 ${stack.durability}/${stack.maxDurability}）。`, 'info');
    return { ok: true };
  }

  if (stack.category === 'armor') {
    const prev = p.equipment.bodyArmor;
    p.equipment.bodyArmor = stack;
    p.bag[slotIdx] = prev;
    syncPlayerBagSize(p);
    addSurvivalLog(state, `已穿戴【${meta.name}】（防御 +${cfg.armor.whiteDef}，耐久 ${stack.durability}/${stack.maxDurability}）。`, 'info');
    return { ok: true };
  }

  return { ok: false, message: '材料用于修复安全屋房门，无法直接使用' };
}

function getStackAtRef(state: Game2State, ref: GearSlotRef): ItemStack | null {
  if (ref.loc === 'mainHand') return state.player.equipment.mainHand;
  if (ref.loc === 'bodyArmor') return state.player.equipment.bodyArmor;
  return state.player.bag[ref.index] ?? null;
}

function setStackAtRef(state: Game2State, ref: GearSlotRef, val: ItemStack | null): void {
  if (ref.loc === 'mainHand') state.player.equipment.mainHand = val;
  else if (ref.loc === 'bodyArmor') state.player.equipment.bodyArmor = val;
  else state.player.bag[ref.index] = val;
}

export function synthesizeTwoGearSlots(
  state: Game2State,
  targetRef: GearSlotRef,
  sacrificeRef: GearSlotRef
): { ok: boolean; message?: string } {
  if (state.status !== 'playing') return { ok: false };
  const a = getStackAtRef(state, targetRef);
  const b = getStackAtRef(state, sacrificeRef);
  if (!canSynthesizeItems(a, b) || !a || !b) {
    return { ok: false, message: '必须选择两件同款同品质的装备或武器才能合成！' };
  }
  const newDur = computeSynthesizedDurability(a, b);
  a.durability = newDur;
  setStackAtRef(state, sacrificeRef, null);
  syncPlayerBagSize(state.player);
  const meta = ITEM_META[a.itemId];
  addWorldFloat(state, state.player.x, state.player.y - 28, `✨合成耐久→${newDur}!`, '#facc15');
  addSurvivalLog(
    state,
    `✨ 合成成功！两件【${meta.name}】合并为 1 件（耐久 +25% 加成 → ${newDur}/${a.maxDurability}）！`,
    'loot'
  );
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
      addSurvivalLog(state, `[修改器] 全状态已回满并清除中毒！`, 'system');
      break;
    case 'give_materials':
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'wood', 10));
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'stone', 10));
      addSurvivalLog(state, `[修改器] 已发放 +10 木材与 +10 石头！`, 'loot');
      break;
    case 'give_food_water':
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'rice', 10));
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'flour', 10));
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'water_bottle', 10));
      addSurvivalLog(state, `[修改器] 已发放米×10、面×10、饮用水×10！`, 'loot');
      break;
    case 'give_knife_pair':
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'white_knife', 1, 4));
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'white_knife', 1, 4));
      addSurvivalLog(state, `[修改器] 已发放两把 4 耐久小刀（可合成 10 耐久小刀测试）！`, 'loot');
      break;
    case 'give_armor_pair':
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'white_armor', 1, 4));
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'white_armor', 1, 4));
      addSurvivalLog(state, `[修改器] 已发放两件 4 耐久白装！`, 'loot');
      break;
    case 'give_medicine':
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'bandage', 5));
      addItemToPlayerBag(p, createItemStack(`ch_${state.nextId++}`, 'antidote', 5));
      addSurvivalLog(state, `[修改器] 已发放绷带×5 与解毒血清×5！`, 'loot');
      break;
    case 'toggle_day_night':
      if (isNightTime(state)) {
        state.timeInCycleSec = 0;
        state.day += 1;
        addSurvivalLog(state, `[修改器] 已切换至第 ${state.day} 天白天！`, 'system');
      } else {
        state.timeInCycleSec = cfg.zombie.dayDurationSec + 1;
        addSurvivalLog(state, `[修改器] 已切换至夜晚（丧尸刷新与索敌翻倍）！`, 'warn');
      }
      break;
    case 'spawn_zombies': {
      let c = 0;
      for (let i = 0; i < (cmd.value ?? 4); i++) {
        if (spawnOneZombieOutsideView(state)) c++;
      }
      addSurvivalLog(state, `[修改器] 在视角外刷新了 ${c} 只丧尸！`, 'combat');
      break;
    }
    case 'clear_zombies':
      state.zombies = [];
      addSurvivalLog(state, `[修改器] 已清空全场丧尸！`, 'system');
      break;
    case 'repair_house_full':
      state.safeHouse.durability = state.safeHouse.maxDurability;
      addSurvivalLog(state, `[修改器] 安全屋房门耐久已回满！`, 'system');
      break;
  }
}

/**
 * Main real-time simulation step (called at ~60fps via requestAnimationFrame).
 */
export function stepGame2(state: Game2State, rawDtSec: number, input: InputState): void {
  if (state.status !== 'playing') return;
  const cfg = getGame2Config();
  const dt = Math.min(0.1, Math.max(0, rawDtSec));
  const gameDt = dt * Math.max(0.1, cfg.zombie.timeScale);
  const p = state.player;

  // 1. Update day/night cycle
  const cycleLen = Math.max(20, cfg.zombie.dayDurationSec + cfg.zombie.nightDurationSec);
  const wasNight = isNightTime(state);
  state.timeInCycleSec += gameDt;
  state.totalElapsedSec += gameDt;
  if (state.timeInCycleSec >= cycleLen) {
    state.timeInCycleSec -= cycleLen;
    state.day += 1;
    addSurvivalLog(state, `🌅 第 ${state.day} 天破晓来临！丧尸索敌与刷新恢复正常。`, 'system');
  } else if (!wasNight && isNightTime(state)) {
    addSurvivalLog(state, `🌙 夜幕降临！丧尸刷新频率翻倍，索敌范围翻倍至 ${cfg.zombie.dayAggroTiles * cfg.zombie.nightAggroMult} 格！`, 'warn');
  }

  // 2. Player WASD movement (speed proportional to Agility!)
  let mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let my = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (mx !== 0 || my !== 0) {
    if (p.isSleeping) {
      p.isSleeping = false;
      state.coopSleepingCount = 0;
    }
    const len = Math.hypot(mx, my);
    mx /= len;
    my /= len;
    const speedPx = p.agility * state.tileSize * 0.36;
    const moved = moveWithSlide(state, p.x, p.y, mx * speedPx * dt, my * speedPx * dt, PLAYER_RADIUS, false);
    p.x = moved.x;
    p.y = moved.y;
  }

  // Update Safe Zone membership
  const wasInSafe = p.inSafeZone;
  p.inSafeZone = pointInSafeHouse(state.safeHouse, p.x, p.y, 4);
  if (!p.inSafeZone && p.isSleeping) {
    p.isSleeping = false;
    state.coopSleepingCount = 0;
  }
  if (!wasInSafe && p.inSafeZone) {
    addSurvivalLog(state, `🏠 进入安全屋：丧尸无法闯入，但房门每分钟将损耗 ${cfg.player.safeHouseDrainPerMin} 点耐久。`, 'info');
  }

  // Cooldowns & VFX timers
  if (p.attackCooldownSec > 0) p.attackCooldownSec = Math.max(0, p.attackCooldownSec - dt);
  if (p.slashAnimSec > 0) p.slashAnimSec = Math.max(0, p.slashAnimSec - dt);
  if (p.hitFlashSec > 0) p.hitFlashSec = Math.max(0, p.hitFlashSec - dt);

  // 3. Survival stats drain & Safe House durability/regen
  // Food & Water: 5/min (1 per 12s)
  p.food = Math.max(0, p.food - (cfg.player.foodDrainPerMin / 60) * gameDt);
  p.water = Math.max(0, p.water - (cfg.player.waterDrainPerMin / 60) * gameDt);

  // Sanity: Sleeping +15/min, awake -10/min
  if (p.isSleeping && p.inSafeZone && state.safeHouse.durability > 0) {
    p.sanity = Math.min(p.maxSanity, p.sanity + (cfg.player.sleepSanityRegenPerMin / 60) * gameDt);
  } else {
    p.sanity = Math.max(0, p.sanity - (cfg.player.sanityDrainPerMin / 60) * gameDt);
  }

  // Safe House durability (-1/min ONLY when player is inside!) & Safe Zone HP regen (+5/min, 2x when sleeping)
  if (p.inSafeZone && state.safeHouse.durability > 0) {
    const hpRate = cfg.player.safeHpRegenPerMin * (p.isSleeping ? cfg.player.sleepHpRegenMult : 1);
    p.hp = Math.min(p.maxHp, p.hp + (hpRate / 60) * gameDt);

    state.safeHouse.drainAccumSec += gameDt;
    const secPerDur = 60 / Math.max(0.01, cfg.player.safeHouseDrainPerMin);
    while (state.safeHouse.drainAccumSec >= secPerDur && state.safeHouse.durability > 0) {
      state.safeHouse.drainAccumSec -= secPerDur;
      state.safeHouse.durability = Math.max(0, state.safeHouse.durability - 1);
      addWorldFloat(state, state.safeHouse.doorX, state.safeHouse.doorY - 8, `房门耐久 -1`, '#fb923c');
      if (state.safeHouse.durability <= 0) {
        addSurvivalLog(state, `🚨 安全屋房门被丧尸撞破！丧尸现在可以闯入屋内，请尽快用木材和石头修复！`, 'warn');
      }
    }
  }

  // 4. Poison DOT (5s, -5 HP/s when bitten without armor)
  if (p.poison) {
    p.poison.remainingSec -= dt;
    p.poison.tickAccumSec += dt;
    while (p.poison.tickAccumSec >= 1.0) {
      p.poison.tickAccumSec -= 1.0;
      p.hp = Math.max(0, p.hp - p.poison.dps);
      addWorldFloat(state, p.x, p.y - 24, `☠️-${p.poison.dps}`, '#a3e635');
    }
    if (p.poison.remainingSec <= 0) {
      p.poison = null;
    }
  }

  // Check instant death conditions (Sanity / Food / Water / HP <= 0)
  if (p.hp <= 0) return killPlayer(state, '生命值归零');
  if (p.sanity <= 0) return killPlayer(state, '精神值归零（理智崩溃）');
  if (p.food <= 0) return killPlayer(state, '食物值归零（饥饿致死）');
  if (p.water <= 0) return killPlayer(state, '水分值归零（脱水致死）');

  // 5. Auto-pickup nearby ground drops
  const remainingDrops = [];
  for (const d of state.drops) {
    d.ageSec += dt;
    const dist = Math.hypot(d.x - p.x, d.y - p.y);
    if (dist <= 30) {
      const ok = addItemToPlayerBag(p, d.item);
      if (ok) {
        const meta = ITEM_META[d.item.itemId];
        const durTxt = d.item.durability !== undefined ? `(${d.item.durability}/${d.item.maxDurability})` : '';
        addWorldFloat(state, p.x, p.y - 28, `+${meta.icon}${meta.name}${durTxt}`, '#4ade80');
        addSurvivalLog(state, `拾取【${meta.name}${durTxt}】。`, 'loot');
        continue;
      }
    }
    remainingDrops.push(d);
  }
  state.drops = remainingDrops;

  // 6. Zombie Spawning (strictly outside 5-tile view radius; 2x rate at night!)
  const night = isNightTime(state);
  const spawnInterval =
    cfg.zombie.daySpawnIntervalSec / (night ? Math.max(1, cfg.zombie.nightSpawnRateMult) : 1);
  state.spawnAccumSec += gameDt;
  if (state.spawnAccumSec >= spawnInterval) {
    state.spawnAccumSec = 0;
    spawnOneZombieOutsideView(state);
  }

  // 7. Zombie AI & Attacks (aggro range 10 tiles day / 20 tiles night!)
  const aggroPx = cfg.zombie.dayAggroTiles * (night ? cfg.zombie.nightAggroMult : 1) * state.tileSize;
  for (const z of state.zombies) {
    if (z.hitFlashSec > 0) z.hitFlashSec = Math.max(0, z.hitFlashSec - dt);
    if (z.attackCooldownSec > 0) z.attackCooldownSec = Math.max(0, z.attackCooldownSec - dt);

    // Apply knockback decay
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
    const speedPx = z.agility * state.tileSize * 0.36;

    const canTargetPlayer = !(p.inSafeZone && state.safeHouse.durability > 0);
    z.aggroed = dist <= aggroPx;

    if (z.aggroed) {
      // If player is inside an intact Safe House, zombies lurk/press toward the door from outside
      const goalX = canTargetPlayer ? p.x : state.safeHouse.doorX;
      const goalY = canTargetPlayer ? p.y : state.safeHouse.doorY + 28;
      const gdx = goalX - z.x;
      const gdy = goalY - z.y;
      const gdist = Math.hypot(gdx, gdy);
      if (gdist > (canTargetPlayer ? 24 : 36)) {
        const m = moveWithSlide(
          state,
          z.x,
          z.y,
          (gdx / gdist) * speedPx * dt,
          (gdy / gdist) * speedPx * dt,
          ZOMBIE_RADIUS,
          true
        );
        z.x = m.x;
        z.y = m.y;
      }

      if (canTargetPlayer && dist <= PLAYER_RADIUS + ZOMBIE_RADIUS + 8 && z.attackCooldownSec <= 0) {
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
      const m = moveWithSlide(
        state,
        z.x,
        z.y,
        Math.cos(z.wanderAngle) * speedPx * 0.45 * dt,
        Math.sin(z.wanderAngle) * speedPx * 0.45 * dt,
        ZOMBIE_RADIUS,
        true
      );
      z.x = m.x;
      z.y = m.y;
    }
  }

  // 8. Floating texts update
  for (const f of state.floats) {
    f.ageSec += dt;
    f.y -= 26 * dt;
  }
  state.floats = state.floats.filter((f) => f.ageSec < f.maxAgeSec);
}
