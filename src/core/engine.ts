import { getActiveBalanceConfig } from './balance';
import { ALL_ITEM_IDS, getItemDef } from './items';
import { generateFloorGrid } from '../generator/floorGenerator';
import { generateRandomSeed, SeededRNG } from '../generator/prng';
import { getMapTheme } from '../maps';
import { getSpecDef } from '../roles/specs';
import type {
  CombatLogEntry,
  DifficultyId,
  GameMode,
  GameState,
  LiveCheatCommand,
  MonsterEntity,
  RoleId,
  SpecId,
  Tile,
  UpgradeKey,
} from './types';

export const STATE_VERSION = 2;

const DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

export function tileKey(row: number, col: number): string {
  return `${row},${col}`;
}

function addLog(
  state: GameState,
  text: string,
  tone: CombatLogEntry['tone'] = 'info'
): void {
  state.logs.unshift({
    id: state.nextLogId++,
    turn: state.turn,
    text,
    tone,
  });
  if (state.logs.length > 50) {
    state.logs.length = 50;
  }
}

function addFloat(
  state: GameState,
  row: number,
  col: number,
  text: string,
  color: string
): void {
  state.recentEvents.push({
    id: state.nextLogId++,
    row,
    col,
    text,
    color,
  });
}

export function clearRecentEvents(state: GameState): void {
  state.recentEvents = [];
}

export function getEffectiveAtk(state: GameState): number {
  const furyBonus = state.player.furyBuffTurns > 0 ? 5 + state.player.mastery * 2 : 0;
  return state.player.atk + furyBonus;
}

export function getUpgradeCost(state: GameState, key: UpgradeKey): number {
  const count = state.player.upgrades[key];
  const base: Record<UpgradeKey, number> = {
    atk: 25,
    hp: 20,
    def: 30,
    mastery: 35,
  };
  return base[key] + count * 15;
}

/**
 * Unflipped tiles locked by adjacent alive, non-frozen monsters.
 */
export function getLockedTileKeys(state: GameState): Set<string> {
  const locked = new Set<string>();
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const tile = state.grid[r][c];
      if (
        tile.revealed &&
        tile.content === 'monster' &&
        tile.monster &&
        tile.monster.hp > 0 &&
        tile.monster.status.frozen <= 0
      ) {
        for (const [dr, dc] of DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < state.rows && nc >= 0 && nc < state.cols) {
            if (!state.grid[nr][nc].revealed) {
              locked.add(tileKey(nr, nc));
            }
          }
        }
      }
    }
  }
  return locked;
}

/**
 * Progressive Exploration Rule:
 * An unflipped tile is reachable ONLY if at least one of its 4 orthogonal neighbors is ALREADY revealed.
 * On Turn 1, only the Entrance is revealed, so ONLY the 4 tiles adjacent to Entrance are reachable!
 */
export function getReachableTileKeys(state: GameState): Set<string> {
  const reachable = new Set<string>();
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      if (state.grid[r][c].revealed) {
        for (const [dr, dc] of DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < state.rows && nc >= 0 && nc < state.cols) {
            if (!state.grid[nr][nc].revealed) {
              reachable.add(tileKey(nr, nc));
            }
          }
        }
      }
    }
  }
  return reachable;
}

/**
 * Computes Manhattan distance from (row, col) to the nearest UNREVEALED monster (including Boss).
 * Returns null if no hidden monsters remain on this floor.
 */
export function getNearestHiddenMonsterDistance(
  state: GameState,
  row: number,
  col: number
): number | null {
  let minDist = Infinity;
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const t = state.grid[r][c];
      if (!t.revealed && t.content === 'monster' && t.monster && t.monster.hp > 0) {
        const d = Math.abs(r - row) + Math.abs(c - col);
        if (d < minDist) minDist = d;
      }
    }
  }
  return Number.isFinite(minDist) ? minDist : null;
}

export function getRevealedMonsters(state: GameState): Array<{ tile: Tile; monster: MonsterEntity }> {
  const list: Array<{ tile: Tile; monster: MonsterEntity }> = [];
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const tile = state.grid[r][c];
      if (tile.revealed && tile.content === 'monster' && tile.monster && tile.monster.hp > 0) {
        list.push({ tile, monster: tile.monster });
      }
    }
  }
  return list;
}

/**
 * Counts how many uncollected keys remain on the current floor (floor key tiles + alive Boss drops).
 */
export function countRemainingFloorKeys(state: GameState): number {
  let remaining = 0;
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const t = state.grid[r][c];
      if (t.content === 'key' && !t.collected) remaining++;
      if (t.content === 'monster' && t.monster && t.monster.hp > 0 && t.monster.dropsKey) remaining++;
    }
  }
  return remaining;
}

export function createNewRun(
  roleId: RoleId,
  specId: SpecId,
  mapId = 'base_temple',
  customSeed?: string,
  mode: GameMode = 'solo',
  difficultyOverride?: DifficultyId
): GameState {
  const config = getActiveBalanceConfig();
  const difficulty = difficultyOverride ?? config.difficulty;
  const spec = getSpecDef(specId);
  const theme = getMapTheme(mapId);
  const seed = customSeed?.trim() ? customSeed.trim().toUpperCase() : generateRandomSeed();
  const { rows, cols, entranceRow, entranceCol, grid } = generateFloorGrid(
    theme,
    mode,
    1,
    seed,
    config
  );

  const state: GameState = {
    version: STATE_VERSION,
    mode,
    difficulty,
    mapId: theme.id,
    seed,
    floor: 1,
    maxFloors: Math.max(1, Math.round(config.maxFloors)),
    turn: 1,
    rows,
    cols,
    entranceRow,
    entranceCol,
    keys: Math.max(0, Math.round(config.startingKeys)),
    exitUnlocked: false,
    status: 'playing',
    player: {
      roleId,
      specId,
      hp: spec.baseHp,
      maxHp: spec.baseHp,
      shield: specId === 'warrior_shield' ? 10 : 0,
      atk: spec.baseAtk,
      def: spec.baseDef,
      mp: Math.min(spec.baseMaxMp, 5),
      maxMp: spec.baseMaxMp,
      ep: 15,
      mastery: 0,
      inventory: [],
      guardTurns: 0,
      furyBuffTurns: 0,
      sanctuaryTurns: 0,
      upgrades: { atk: 0, hp: 0, def: 0, mastery: 0 },
    },
    grid,
    logs: [],
    nextLogId: 1,
    monstersDefeated: 0,
    tilesFlipped: 0,
    chestsOpened: 0,
    recentEvents: [],
  };

  theme.hooks?.onFloorGenerated?.(state, new SeededRNG(`${seed}::hook::F1`));
  addLog(
    state,
    `踏入【${theme.name}】第 1/${state.maxFloors} 层（${spec.roleName} · ${spec.name}），请从入口相邻四格开始探索！`,
    'system'
  );
  return state;
}

function gainMp(state: GameState, amount: number): void {
  state.player.mp = Math.min(state.player.maxMp, state.player.mp + amount);
}

function triggerClericSmitePassive(state: GameState): void {
  if (state.player.specId !== 'cleric_heal') return;
  const monsters = getRevealedMonsters(state);
  if (monsters.length === 0) return;
  const target = monsters[state.turn % monsters.length];
  const dmg = 5 + state.player.mastery * 2;
  addLog(state, `圣光护佑降下惩戒，对 ${target.monster.name} 造成 ${dmg} 点伤害！`, 'skill');
  damageMonster(state, target.tile, dmg, 'holy');
}

function triggerPoisonOnAll(state: GameState, reason: string): void {
  const monsters = getRevealedMonsters(state);
  let totalTriggered = 0;
  for (const { tile, monster } of monsters) {
    if (monster.status.poison > 0 && monster.hp > 0) {
      totalTriggered++;
      damageMonster(state, tile, monster.status.poison, 'poison');
    }
  }
  if (totalTriggered > 0) {
    addLog(state, `${reason}，触发 ${totalTriggered} 只中毒怪物的毒伤！`, 'skill');
  }
}

function shatterAdjacentTileForFury(state: GameState, originRow: number, originCol: number): void {
  const candidates: Tile[] = [];
  for (const [dr, dc] of DIRS) {
    const nr = originRow + dr;
    const nc = originCol + dc;
    if (nr >= 0 && nr < state.rows && nc >= 0 && nc < state.cols) {
      const t = state.grid[nr][nc];
      if (!t.revealed) candidates.push(t);
    }
  }
  if (candidates.length === 0) return;
  const chosen = candidates[(state.turn + originRow + originCol) % candidates.length];
  revealTileInternal(state, chosen, true);
  addLog(state, `斩杀震荡震开了 (${chosen.row + 1},${chosen.col + 1}) 的石板！`, 'skill');
}

function damageMonster(
  state: GameState,
  tile: Tile,
  rawDamage: number,
  source: 'basic' | 'skill' | 'burn' | 'poison' | 'thorns' | 'holy' | 'item'
): boolean {
  const m = tile.monster;
  if (!m || m.hp <= 0) return false;

  const mult = m.status.armorBreak > 0 && source !== 'poison' && source !== 'burn' ? 1.35 : 1;
  const dmg = Math.max(1, Math.round(rawDamage * mult));
  m.hp = Math.max(0, m.hp - dmg);

  const colorMap: Record<typeof source, string> = {
    basic: '#ffd166',
    skill: '#ff8a5b',
    burn: '#ff6b35',
    poison: '#80ed99',
    thorns: '#f4a261',
    holy: '#fff3b0',
    item: '#72efdd',
  };
  addFloat(state, tile.row, tile.col, `-${dmg}`, colorMap[source]);

  if (m.hp <= 0) {
    state.monstersDefeated++;
    state.player.ep += m.epReward;
    addLog(state, `击败 ${m.isBoss ? '【Boss】' : ''}${m.name}，获得 +${m.epReward} 探索点！`, 'loot');

    if (state.player.specId === 'mage_fire' && m.status.burn > 0) {
      gainMp(state, 1);
      addLog(state, `余烬回收：回复 1 点魔力。`, 'skill');
    }

    if (m.dropsKey) {
      state.keys += 1;
      addFloat(state, tile.row, tile.col, '+1 钥匙 🔑', '#ffd166');
      addLog(state, `首领固定掉落【神庙钥匙 ×1】（当前持有 ${state.keys} 把）！`, 'loot');
    }

    tile.content = 'empty';
    tile.monster = undefined;
    tile.collected = true;
    tile.hasClue = false;
    return true;
  }

  return false;
}

function revealTileInternal(state: GameState, tile: Tile, fromEffect = false): void {
  if (tile.revealed) return;
  tile.revealed = true;
  state.tilesFlipped++;
  gainMp(state, 1);

  if (tile.content === 'empty') {
    tile.collected = true;
    if (tile.epAmount && tile.epAmount > 0) {
      state.player.ep += tile.epAmount;
      addFloat(state, tile.row, tile.col, `+${tile.epAmount} EP`, '#e9c46a');
    }
    if (tile.hasClue) {
      const dist = getNearestHiddenMonsterDistance(state, tile.row, tile.col);
      if (dist !== null) {
        addLog(state, `空白石板亮起感应符文：最近隐藏怪物距离此格 ${dist} 格！`, 'info');
      }
    }
  } else if (tile.content === 'monster' && tile.monster) {
    addLog(
      state,
      `翻出${tile.monster.isBoss ? '【本层 Boss】' : ''} ${tile.monster.name}（生命 ${tile.monster.hp} / 攻击 ${tile.monster.atk} / 每${tile.monster.maxCountdown}回合攻击）`,
      'enemy'
    );
  } else if (tile.content === 'key') {
    addLog(state, `发现散落的【神庙钥匙】！点击拾取（可开宝箱或开下层石门）。`, 'loot');
  } else if (tile.content === 'exit') {
    addLog(
      state,
      state.exitUnlocked ? `发现已开启的下层石门！` : `发现下层石门（需消耗 1 把钥匙开启）。`,
      'system'
    );
  } else if (tile.content === 'chest') {
    addLog(state, `发现上锁的遗迹宝箱！消耗 1 把钥匙与 1 回合可开启获得法术或果实道具。`, 'loot');
  } else if (tile.content === 'spring') {
    addLog(state, `发现圣洁泉水！点击饮用回复生命与魔力。`, 'loot');
  } else if (tile.content === 'monument') {
    addLog(state, `发现符文石碑！点击参悟获得探索点。`, 'loot');
  }

  if (state.player.specId === 'cleric_poison') {
    triggerPoisonOnAll(state, fromEffect ? '石板震开触发蚀骨' : '翻开石板触发蚀骨');
  }

  const theme = getMapTheme(state.mapId);
  theme.hooks?.onTileFlip?.(state, tile);
}

function advanceRound(state: GameState): void {
  if (state.status !== 'playing') return;
  state.turn++;

  const monsters = getRevealedMonsters(state);
  for (const { tile, monster } of monsters) {
    if (monster.status.burn > 0 && monster.hp > 0) {
      const burnDmg = 2 + monster.status.burn * 2;
      const died = damageMonster(state, tile, burnDmg, 'burn');
      monster.status.burn = Math.max(0, monster.status.burn - 1);
      if (died) continue;
    }
    if (monster.status.poison > 0 && monster.hp > 0) {
      const died = damageMonster(state, tile, monster.status.poison, 'poison');
      if (died) continue;
    }

    if (monster.status.frozen > 0) {
      monster.status.frozen--;
      addFloat(state, tile.row, tile.col, '❄️冻结', '#72efdd');
    } else {
      monster.countdown--;
      if (monster.countdown <= 0) {
        executeMonsterAttack(state, tile, monster);
        monster.countdown = monster.maxCountdown;
      }
    }

    if (monster.status.armorBreak > 0) monster.status.armorBreak--;
    if (monster.status.weakened > 0) monster.status.weakened--;
  }

  if (state.player.guardTurns > 0) state.player.guardTurns--;
  if (state.player.furyBuffTurns > 0) state.player.furyBuffTurns--;
  if (state.player.sanctuaryTurns > 0) state.player.sanctuaryTurns--;

  const theme = getMapTheme(state.mapId);
  theme.hooks?.onRoundEnd?.(state);
}

function executeMonsterAttack(state: GameState, tile: Tile, monster: MonsterEntity): void {
  let incoming = monster.atk;
  if (monster.status.weakened > 0) {
    incoming = Math.max(1, Math.round(incoming * 0.65));
  }
  if (state.player.sanctuaryTurns > 0) {
    incoming = Math.max(1, Math.round(incoming * 0.5));
  }
  if (state.player.guardTurns > 0) {
    incoming = Math.max(1, Math.round(incoming * 0.5));
  }

  const afterDef = Math.max(1, incoming - state.player.def);
  const hadShield = state.player.shield > 0;

  let hpLoss = afterDef;
  if (state.player.shield > 0) {
    const absorbed = Math.min(state.player.shield, hpLoss);
    state.player.shield -= absorbed;
    hpLoss -= absorbed;
  }

  state.player.hp = Math.max(0, state.player.hp - hpLoss);
  addLog(
    state,
    `${monster.name} 发动攻击！造成 ${afterDef} 点伤害${hpLoss < afterDef ? `（护盾吸收 ${afterDef - hpLoss}）` : ''}。`,
    'enemy'
  );

  if (state.player.specId === 'warrior_shield' && hadShield && monster.hp > 0) {
    const thorns = 4 + state.player.def + state.player.mastery * 2;
    addLog(state, `铁壁反震对 ${monster.name} 反弹 ${thorns} 点伤害！`, 'skill');
    damageMonster(state, tile, thorns, 'thorns');
  }

  if (state.player.hp <= 0) {
    state.status = 'gameover';
    addLog(state, `你在第 ${state.floor}/${state.maxFloors} 层力竭倒下……可调整难度或复现同种子再战。`, 'system');
  }
}

export interface ActionResult {
  ok: boolean;
  sound?: 'flip' | 'hit' | 'skill' | 'loot' | 'descend' | 'locked' | 'error';
  message?: string;
}

export function clickTile(state: GameState, row: number, col: number): ActionResult {
  if (state.status !== 'playing') return { ok: false, sound: 'error' };
  clearRecentEvents(state);

  const tile = state.grid[row]?.[col];
  if (!tile) return { ok: false, sound: 'error' };

  // Case 1: Unflipped tile
  if (!tile.revealed) {
    const k = tileKey(row, col);
    const reachable = getReachableTileKeys(state);
    if (!reachable.has(k)) {
      addLog(state, `该石板距离过远，请先从入口或已翻开石板的相邻四格逐步探索过去。`, 'system');
      return { ok: false, sound: 'locked', message: '只能探索已翻开区域相邻的石板' };
    }
    const locked = getLockedTileKeys(state);
    if (locked.has(k)) {
      addLog(state, `该石板被周围未冻结的怪物封锁，请先清除或冰冻怪物！`, 'system');
      return { ok: false, sound: 'locked', message: '被相邻怪物封锁，先清怪！' };
    }
    revealTileInternal(state, tile, false);
    advanceRound(state);
    return { ok: true, sound: 'flip' };
  }

  // Case 2: Revealed alive monster -> Basic Attack
  if (tile.content === 'monster' && tile.monster && tile.monster.hp > 0) {
    const atk = getEffectiveAtk(state);
    addLog(state, `攻击 ${tile.monster.name}，造成 ${atk} 点基础伤害。`, 'player');
    const killed = damageMonster(state, tile, atk, 'basic');
    gainMp(state, 1);

    if (killed && state.player.specId === 'warrior_fury') {
      shatterAdjacentTileForFury(state, row, col);
      addLog(state, `斩杀连动触发：本次行动不触发怪物攻击回合！`, 'skill');
    } else {
      advanceRound(state);
    }
    return { ok: true, sound: 'hit' };
  }

  // Case 3: Key pickup (free action)
  if (tile.content === 'key' && !tile.collected) {
    tile.collected = true;
    state.keys += 1;
    addFloat(state, row, col, '+1 钥匙 🔑', '#ffd166');
    addLog(state, `拾取【神庙钥匙 ×1】（当前持有 ${state.keys} 把）。`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  // Case 4: Locked Chest -> requires 1 Key AND consumes 1 Turn -> grants 1 Spell or Fruit Item!
  if (tile.content === 'chest' && !tile.collected) {
    if (state.keys <= 0) {
      addLog(state, `宝箱已上锁，需要消耗 1 把【神庙钥匙】才能打开！`, 'system');
      return { ok: false, sound: 'locked', message: '需要 1 把钥匙才能打开宝箱' };
    }
    // Softlock prevention: protect the very last key on the floor if exit isn't unlocked yet
    if (state.keys === 1 && !state.exitUnlocked && countRemainingFloorKeys(state) === 0) {
      addLog(
        state,
        `这是本层最后一把钥匙且下层石门未开！为防止死局，请保留这把钥匙用来开启下层石门。`,
        'system'
      );
      return { ok: false, sound: 'locked', message: '本层最后一把钥匙需留给下层石门' };
    }

    state.keys -= 1;
    tile.collected = true;
    state.chestsOpened++;

    const rng = new SeededRNG(`${state.seed}::chest::F${state.floor}::${row}_${col}::${state.chestsOpened}`);
    const pickedId = rng.pick(ALL_ITEM_IDS);
    const itemDef = getItemDef(pickedId);
    state.player.inventory.push({
      uid: `item_${state.nextLogId++}`,
      itemId: pickedId,
    });

    addFloat(state, row, col, `${itemDef.icon} ${itemDef.name}`, itemDef.accentColor);
    addLog(
      state,
      `消耗 1 把钥匙与 1 回合开启宝箱，获得${itemDef.category === 'spell' ? '法术道具' : '果实道具'}【${itemDef.icon} ${itemDef.name}】！`,
      'loot'
    );
    advanceRound(state);
    return { ok: true, sound: 'loot' };
  }

  // Case 5: Healing Spring
  if (tile.content === 'spring' && !tile.collected) {
    tile.collected = true;
    const heal = tile.healAmount ?? 20;
    const before = state.player.hp;
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
    const actual = state.player.hp - before;
    gainMp(state, 3);
    addFloat(state, row, col, `+${actual} 生命`, '#80ed99');
    addLog(state, `饮用神庙圣泉：回复 ${actual} 点生命与 3 点魔力！`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  // Case 6: Ancient Monument
  if (tile.content === 'monument' && !tile.collected) {
    tile.collected = true;
    const ep = tile.epAmount ?? 14;
    state.player.ep += ep;
    addFloat(state, row, col, `+${ep} 探索点`, '#e9c46a');
    addLog(state, `参悟符文石碑：获得 +${ep} 探索点！`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  // Case 7: Exit Portal (1 Key to unlock, then click to descend)
  if (tile.content === 'exit') {
    if (!state.exitUnlocked) {
      if (state.keys <= 0) {
        addLog(state, `下层石门紧闭，请先击败本层 Boss 或寻找钥匙（需 1 把钥匙）！`, 'system');
        return { ok: false, sound: 'locked', message: '需要 1 把钥匙开启石门' };
      }
      state.keys -= 1;
      state.exitUnlocked = true;
      addFloat(state, row, col, '石门已开启!', '#72efdd');
      addLog(state, `消耗 1 把钥匙开启下层石门！再次点击石门即可前往下一层。`, 'system');
      return { ok: true, sound: 'loot' };
    }
    return descendNextFloor(state);
  }

  return { ok: false };
}

export function descendNextFloor(state: GameState, targetFloor?: number): ActionResult {
  const config = getActiveBalanceConfig();
  const theme = getMapTheme(state.mapId);
  const nextFloor = targetFloor ?? state.floor + 1;

  if (nextFloor > state.maxFloors) {
    state.status = 'victory';
    addLog(state, `恭喜征服【${theme.name}】全部 ${state.maxFloors} 层，完成试炼！`, 'system');
    return { ok: true, sound: 'descend' };
  }

  state.floor = Math.max(1, Math.min(state.maxFloors, nextFloor));
  state.exitUnlocked = false;
  const { rows, cols, entranceRow, entranceCol, grid } = generateFloorGrid(
    theme,
    state.mode,
    state.floor,
    state.seed,
    config
  );
  state.rows = rows;
  state.cols = cols;
  state.entranceRow = entranceRow;
  state.entranceCol = entranceCol;
  state.grid = grid;

  const heal = Math.round(state.player.maxHp * 0.15);
  state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
  gainMp(state, 2);

  theme.hooks?.onFloorGenerated?.(state, new SeededRNG(`${state.seed}::hook::F${state.floor}`));
  addLog(
    state,
    `踏入【${theme.name}】第 ${state.floor}/${state.maxFloors} 层！回复 ${heal} 点生命，请从入口四格开始探索。`,
    'system'
  );
  return { ok: true, sound: 'descend' };
}

/**
 * Uses a Spell Item (costs MP + 1 turn) or eats a Fruit Item (permanent stat + 1 turn).
 */
export function useInventoryItem(
  state: GameState,
  itemUid: string,
  targetRow?: number,
  targetCol?: number
): ActionResult {
  if (state.status !== 'playing') return { ok: false, sound: 'error' };
  clearRecentEvents(state);

  const idx = state.player.inventory.findIndex((i) => i.uid === itemUid);
  if (idx === -1) return { ok: false, sound: 'error', message: '道具不存在' };
  const entry = state.player.inventory[idx];
  const def = getItemDef(entry.itemId);

  if (def.category === 'spell') {
    if (state.player.mp < def.mpCost) {
      addLog(state, `魔力不足，释放【${def.name}】需要 ${def.mpCost} 点魔力。`, 'system');
      return { ok: false, sound: 'error', message: `需要 ${def.mpCost} 点魔力` };
    }

    if (def.targetType === 'monster') {
      if (targetRow === undefined || targetCol === undefined) {
        return { ok: false, sound: 'error', message: '请选择目标怪物' };
      }
      const tile = state.grid[targetRow]?.[targetCol];
      if (!tile || !tile.revealed || tile.content !== 'monster' || !tile.monster || tile.monster.hp <= 0) {
        return { ok: false, sound: 'error', message: '请点击已显露的怪物' };
      }

      state.player.mp -= def.mpCost;
      state.player.inventory.splice(idx, 1);

      if (def.id === 'spell_thunder') {
        const dmg = 18 + state.floor * 3;
        tile.monster.countdown += 1;
        addLog(state, `释放法术道具【⚡雷霆法印】造成 ${dmg} 点雷伤并使其倒计时 +1！`, 'skill');
        damageMonster(state, tile, dmg, 'item');
      } else if (def.id === 'spell_soul_siphon') {
        const dmg = 12 + state.floor * 2;
        const before = state.player.hp;
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + dmg);
        addLog(
          state,
          `释放法术道具【🩸汲魂圣杯】造成 ${dmg} 点伤害并吸取 ${state.player.hp - before} 点生命！`,
          'skill'
        );
        damageMonster(state, tile, dmg, 'item');
      }
    } else if (def.targetType === 'any_tile') {
      if (targetRow === undefined || targetCol === undefined) {
        return { ok: false, sound: 'error', message: '请选择目标石板' };
      }
      state.player.mp -= def.mpCost;
      state.player.inventory.splice(idx, 1);

      const dmg = 14 + state.floor * 2;
      const targets = [
        [targetRow, targetCol],
        [targetRow - 1, targetCol],
        [targetRow + 1, targetCol],
        [targetRow, targetCol - 1],
        [targetRow, targetCol + 1],
      ];
      let hits = 0;
      for (const [r, c] of targets) {
        const t = state.grid[r]?.[c];
        if (!t) continue;
        if (!t.revealed) revealTileInternal(state, t, true);
        if (t.content === 'monster' && t.monster && t.monster.hp > 0) {
          damageMonster(state, t, dmg, 'item');
          hits++;
        }
      }
      addLog(state, `释放法术道具【☄️陨石符石】轰击十字区域，命中 ${hits} 只怪物！`, 'skill');
    } else {
      state.player.mp -= def.mpCost;
      state.player.inventory.splice(idx, 1);

      if (def.id === 'spell_frost_crystal') {
        const monsters = getRevealedMonsters(state);
        for (const { monster } of monsters) {
          monster.status.frozen = Math.max(monster.status.frozen, 2);
        }
        addLog(state, `释放法术道具【❄️极寒水晶】冻结全场 ${monsters.length} 只怪物 2 回合！`, 'skill');
      } else if (def.id === 'spell_aegis_scroll') {
        const shield = 20 + state.floor * 3;
        state.player.shield += shield;
        addLog(state, `释放法术道具【🛡️圣盾卷轴】获得 +${shield} 点护盾！`, 'skill');
      }
    }

    // Spell items always consume 1 turn
    advanceRound(state);
    return { ok: true, sound: 'skill' };
  }

  // Fruit items: permanently boost stats & consume 1 turn
  state.player.inventory.splice(idx, 1);
  switch (def.id) {
    case 'fruit_power':
      state.player.atk += 2;
      addLog(state, `吃下【🍎绯红力果】（耗 1 回合）：永久攻击 +2（当前 ${state.player.atk}）！`, 'loot');
      break;
    case 'fruit_iron':
      state.player.def += 1;
      state.player.shield += 6;
      addLog(state, `吃下【🌰铁岩坚果】（耗 1 回合）：永久护甲 +1，并获得 +6 护盾！`, 'loot');
      break;
    case 'fruit_vitality':
      state.player.maxHp += 15;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 15);
      addLog(state, `吃下【🍑生命圣果】（耗 1 回合）：永久生命上限 +15 并回复 15 生命！`, 'loot');
      break;
    case 'fruit_mana':
      state.player.maxMp += 2;
      gainMp(state, 3);
      addLog(state, `吃下【🫐奥术蓝果】（耗 1 回合）：永久魔力上限 +2 并回复 3 魔力！`, 'loot');
      break;
    case 'fruit_golden':
      state.player.atk += 1;
      state.player.def += 1;
      state.player.maxHp += 10;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 10);
      addLog(state, `吃下【🍋秘纹金果】（耗 1 回合）：永久攻击 +1、护甲 +1、生命上限 +10！`, 'loot');
      break;
  }

  advanceRound(state);
  return { ok: true, sound: 'loot' };
}

export function castSkill(
  state: GameState,
  skillIndex: 0 | 1,
  targetRow?: number,
  targetCol?: number
): ActionResult {
  if (state.status !== 'playing') return { ok: false, sound: 'error' };
  clearRecentEvents(state);

  const spec = getSpecDef(state.player.specId);
  const skill = spec.skills[skillIndex];
  if (state.player.mp < skill.cost) {
    addLog(state, `魔力不足，释放【${skill.name}】需要 ${skill.cost} 点魔力。`, 'system');
    return { ok: false, sound: 'error', message: '魔力不足' };
  }

  const mLevel = state.player.mastery;
  const atk = getEffectiveAtk(state);
  let skipRoundTick = !skill.endsTurn;

  if (skill.targetType === 'monster') {
    if (targetRow === undefined || targetCol === undefined) {
      return { ok: false, sound: 'error', message: '请选择目标怪物' };
    }
    const tile = state.grid[targetRow]?.[targetCol];
    if (!tile || !tile.revealed || tile.content !== 'monster' || !tile.monster || tile.monster.hp <= 0) {
      return { ok: false, sound: 'error', message: '请点击已显露的怪物' };
    }

    state.player.mp -= skill.cost;

    switch (skill.id) {
      case 'shield_bash': {
        const dmg = Math.round(atk + state.player.shield * 0.8 + mLevel * 2);
        tile.monster.countdown += 1;
        addLog(state, `释放【盾牌猛击】造成 ${dmg} 点伤害，${tile.monster.name} 倒计时 +1！`, 'skill');
        damageMonster(state, tile, dmg, 'skill');
        break;
      }
      case 'heavy_cleave': {
        const dmg = Math.round(atk * 1.9 + mLevel * 3);
        tile.monster.status.armorBreak = Math.max(tile.monster.status.armorBreak, 2);
        addLog(state, `释放【裂地重斩】造成 ${dmg} 点爆发伤害并破甲！`, 'skill');
        const killed = damageMonster(state, tile, dmg, 'skill');
        if (killed && state.player.specId === 'warrior_fury') {
          shatterAdjacentTileForFury(state, targetRow, targetCol);
          skipRoundTick = true;
          addLog(state, `斩杀连动触发：本次行动不触发怪物攻击回合！`, 'skill');
        }
        break;
      }
      case 'frostbolt': {
        const dmg = atk + 4 + mLevel * 2;
        tile.monster.status.frozen = Math.max(tile.monster.status.frozen, 2);
        addLog(state, `释放【寒冰箭】造成 ${dmg} 点伤害并冰冻 2 回合，周围石板已解封！`, 'skill');
        damageMonster(state, tile, dmg, 'skill');
        break;
      }
      case 'venom_curse': {
        const stacks = 4 + mLevel;
        tile.monster.status.poison += stacks;
        tile.monster.status.weakened = Math.max(tile.monster.status.weakened, 2);
        tile.monster.countdown += 1;
        addFloat(state, targetRow, targetCol, `+${stacks}☠️ 虚弱`, '#80ed99');
        addLog(state, `释放【毒藤诅咒】施加 ${stacks} 层中毒、虚弱 2 轮，并使倒计时 +1！`, 'skill');
        break;
      }
    }
  } else if (skill.targetType === 'any_tile') {
    if (targetRow === undefined || targetCol === undefined) {
      return { ok: false, sound: 'error', message: '请选择目标石板' };
    }
    state.player.mp -= skill.cost;

    if (skill.id === 'fireball') {
      const dmg = Math.round(atk * 1.5 + 4 + mLevel * 3);
      const targets = [
        [targetRow, targetCol],
        [targetRow - 1, targetCol],
        [targetRow + 1, targetCol],
        [targetRow, targetCol - 1],
        [targetRow, targetCol + 1],
      ];
      let hitCount = 0;
      let flippedCount = 0;
      for (const [r, c] of targets) {
        const t = state.grid[r]?.[c];
        if (!t) continue;
        if (!t.revealed) {
          revealTileInternal(state, t, true);
          flippedCount++;
        }
        if (t.content === 'monster' && t.monster && t.monster.hp > 0) {
          t.monster.status.burn += 2;
          damageMonster(state, t, dmg, 'skill');
          hitCount++;
        }
      }
      addLog(
        state,
        `释放【爆裂火球】炸开 ${flippedCount} 块石板，命中 ${hitCount} 只怪物并附加灼烧！`,
        'skill'
      );
    }
  } else {
    state.player.mp -= skill.cost;

    switch (skill.id) {
      case 'raise_shield': {
        const gain = 12 + state.player.def * 2 + mLevel * 3;
        state.player.shield += gain;
        state.player.guardTurns = Math.max(state.player.guardTurns, 1);
        addLog(state, `释放【举盾坚守】获得 +${gain} 点护盾，本轮受伤害减半！`, 'skill');
        break;
      }
      case 'blood_fury': {
        if (state.player.hp <= 5) {
          state.player.mp += skill.cost;
          addLog(state, `生命值过低（需大于 5），无法释放【浴血狂袭】！`, 'system');
          return { ok: false, sound: 'error', message: '生命值不足' };
        }
        state.player.hp -= 5;
        state.player.furyBuffTurns = 3;
        gainMp(state, 2);
        addLog(state, `释放【浴血狂袭】消耗 5 生命，3 轮内攻击 +${5 + mLevel * 2}，回复 2 魔力！`, 'skill');
        break;
      }
      case 'frost_nova': {
        const monsters = getRevealedMonsters(state);
        const dmg = 6 + mLevel * 2;
        for (const { tile, monster } of monsters) {
          monster.status.frozen = Math.max(monster.status.frozen, 1);
          damageMonster(state, tile, dmg, 'skill');
        }
        addLog(state, `释放【霜环新星】冻结全场 ${monsters.length} 只怪物并解除所有石板封锁！`, 'skill');
        break;
      }
      case 'flame_storm': {
        const monsters = getRevealedMonsters(state);
        const dmg = Math.round(atk * 1.25 + 4 + mLevel * 2);
        for (const { tile, monster } of monsters) {
          monster.status.burn += 2;
          damageMonster(state, tile, dmg, 'skill');
        }
        addLog(state, `释放【烈焰风暴】灼烧全场 ${monsters.length} 只怪物，每只造成 ${dmg} 点伤害！`, 'skill');
        break;
      }
      case 'holy_heal': {
        const heal = 18 + mLevel * 4;
        const shield = 10 + mLevel * 2;
        const before = state.player.hp;
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
        state.player.shield += shield;
        addLog(
          state,
          `释放【圣光治愈】回复 ${state.player.hp - before} 点生命并获得 +${shield} 护盾！`,
          'skill'
        );
        triggerClericSmitePassive(state);
        break;
      }
      case 'divine_aegis': {
        const shield = 18 + mLevel * 3;
        const dmg = 8 + mLevel * 2;
        state.player.shield += shield;
        state.player.sanctuaryTurns = 1;
        const monsters = getRevealedMonsters(state);
        for (const { tile } of monsters) {
          damageMonster(state, tile, dmg, 'holy');
        }
        addLog(
          state,
          `释放【神圣庇护】获得 +${shield} 护盾，圣光打击 ${monsters.length} 只怪物且本轮怪物伤害减半！`,
          'skill'
        );
        triggerClericSmitePassive(state);
        break;
      }
      case 'plague_spread': {
        const stacks = 3 + mLevel;
        const monsters = getRevealedMonsters(state);
        for (const { tile, monster } of monsters) {
          monster.status.poison += stacks;
          addFloat(state, tile.row, tile.col, `+${stacks}☠️`, '#80ed99');
        }
        addLog(state, `释放【瘟疫扩散】使全场 ${monsters.length} 只怪物叠加 ${stacks} 层中毒！`, 'skill');
        triggerPoisonOnAll(state, '瘟疫爆发');
        break;
      }
    }
  }

  if (!skipRoundTick) {
    advanceRound(state);
  }
  return { ok: true, sound: 'skill' };
}

export function buyUpgrade(state: GameState, key: UpgradeKey): ActionResult {
  if (state.status !== 'playing') return { ok: false, sound: 'error' };
  const cost = getUpgradeCost(state, key);
  if (state.player.ep < cost) {
    addLog(state, `探索点不足（需要 ${cost} EP）。`, 'system');
    return { ok: false, sound: 'error', message: '探索点不足' };
  }

  state.player.ep -= cost;
  state.player.upgrades[key]++;

  switch (key) {
    case 'atk':
      state.player.atk += 2;
      addLog(state, `神庙强化：攻击力 +2（当前 ${state.player.atk}）`, 'loot');
      break;
    case 'hp':
      state.player.maxHp += 14;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 14);
      addLog(state, `神庙强化：生命上限 +14 并回复 14 生命！`, 'loot');
      break;
    case 'def':
      state.player.def += 1;
      addLog(state, `神庙强化：护甲 +1（当前 ${state.player.def}）`, 'loot');
      break;
    case 'mastery':
      state.player.mastery += 1;
      state.player.maxMp += 1;
      state.player.mp = Math.min(state.player.maxMp, state.player.mp + 1);
      addLog(state, `流派专精提升至 Lv.${state.player.mastery}，技能威力增强且魔力上限 +1！`, 'loot');
      break;
  }
  return { ok: true, sound: 'loot' };
}

/**
 * Applies real-time test / cheat commands sent from the standalone Windows .exe tuner.
 */
export function applyLiveCheat(state: GameState, cmd: LiveCheatCommand): void {
  clearRecentEvents(state);
  const val = cmd.value ?? 1;
  switch (cmd.action) {
    case 'full_restore':
      state.status = 'playing';
      state.player.hp = state.player.maxHp;
      state.player.mp = state.player.maxMp;
      state.player.shield += 20;
      addLog(state, `[修改器] 生命与魔力已回满，并附加 +20 护盾！`, 'system');
      break;
    case 'add_keys':
      state.keys += val;
      addLog(state, `[修改器] 获得 +${val} 把神庙钥匙（当前 ${state.keys} 把）！`, 'system');
      break;
    case 'add_ep':
      state.player.ep += val;
      addLog(state, `[修改器] 获得 +${val} 探索点！`, 'system');
      break;
    case 'add_atk':
      state.player.atk += val;
      addLog(state, `[修改器] 攻击力 +${val}（当前 ${state.player.atk}）！`, 'system');
      break;
    case 'add_def':
      state.player.def += val;
      addLog(state, `[修改器] 护甲 +${val}（当前 ${state.player.def}）！`, 'system');
      break;
    case 'kill_all_monsters': {
      let count = 0;
      for (let r = 0; r < state.rows; r++) {
        for (let c = 0; c < state.cols; c++) {
          const t = state.grid[r][c];
          if (t.content === 'monster' && t.monster && t.monster.hp > 0) {
            t.revealed = true;
            damageMonster(state, t, 99999, 'skill');
            count++;
          }
        }
      }
      addLog(state, `[修改器] 已清扫本层全部 ${count} 只怪物（含 Boss 钥匙掉落）！`, 'system');
      break;
    }
    case 'reveal_all':
      for (let r = 0; r < state.rows; r++) {
        for (let c = 0; c < state.cols; c++) {
          state.grid[r][c].revealed = true;
        }
      }
      addLog(state, `[修改器] 已开启全图透视（全部石板已翻开）！`, 'system');
      break;
    case 'jump_floor':
      state.status = 'playing';
      descendNextFloor(state, val);
      addLog(state, `[修改器] 已传送至第 ${state.floor} 层！`, 'system');
      break;
    case 'grant_random_items': {
      const rng = new SeededRNG(`cheat_${Date.now()}`);
      for (let i = 0; i < val; i++) {
        const id = rng.pick(ALL_ITEM_IDS);
        state.player.inventory.push({ uid: `cheat_item_${state.nextLogId++}`, itemId: id });
      }
      addLog(state, `[修改器] 已往道具背包发放 ${val} 件随机法术/果实道具！`, 'system');
      break;
    }
  }
}
