import { generateFloorGrid } from '../generator/floorGenerator';
import { generateRandomSeed, SeededRNG } from '../generator/prng';
import { getMapTheme } from '../maps';
import { getSpecDef } from '../roles/specs';
import type {
  CombatLogEntry,
  GameMode,
  GameState,
  MonsterEntity,
  RoleId,
  SpecId,
  Tile,
  UpgradeKey,
} from './types';

export const STATE_VERSION = 1;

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
  if (state.logs.length > 40) {
    state.logs.length = 40;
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
 * Computes set of unflipped tiles currently locked by adjacent alive, non-frozen monsters.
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
            const neighbor = state.grid[nr][nc];
            if (!neighbor.revealed) {
              locked.add(tileKey(nr, nc));
            }
          }
        }
      }
    }
  }
  return locked;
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

export function createNewRun(
  roleId: RoleId,
  specId: SpecId,
  mapId = 'base_temple',
  customSeed?: string,
  mode: GameMode = 'solo'
): GameState {
  const spec = getSpecDef(specId);
  const theme = getMapTheme(mapId);
  const seed = customSeed?.trim() ? customSeed.trim().toUpperCase() : generateRandomSeed();
  const { rows, cols, grid } = generateFloorGrid(theme, mode, 1, seed);

  const state: GameState = {
    version: STATE_VERSION,
    mode,
    mapId: theme.id,
    seed,
    floor: 1,
    turn: 1,
    rows,
    cols,
    hasKey: false,
    status: 'playing',
    player: {
      roleId,
      specId,
      hp: spec.baseHp,
      maxHp: spec.baseHp,
      shield: specId === 'warrior_shield' ? 8 : 0,
      atk: spec.baseAtk,
      def: spec.baseDef,
      mp: Math.min(spec.baseMaxMp, 4),
      maxMp: spec.baseMaxMp,
      ep: 15,
      mastery: 0,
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
    recentEvents: [],
  };

  theme.hooks?.onFloorGenerated?.(state, new SeededRNG(`${seed}::hook::F1`));
  addLog(
    state,
    `踏入【${theme.name}】第 1 层（${spec.roleName} · ${spec.name}），种子：${seed}`,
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
  const dmg = 4 + state.player.mastery * 2;
  addLog(state, `圣光护佑降下惩戒，对 ${target.monster.name} 造成 ${dmg} 点伤害！`, 'skill');
  damageMonster(state, target.tile, dmg, 'holy');
}

function triggerPoisonOnAll(state: GameState, reason: string): void {
  const monsters = getRevealedMonsters(state);
  let totalTriggered = 0;
  for (const { tile, monster } of monsters) {
    if (monster.status.poison > 0 && monster.hp > 0) {
      const dmg = monster.status.poison;
      totalTriggered++;
      damageMonster(state, tile, dmg, 'poison');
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

/**
 * Applies damage to a monster and handles death rewards & spec passives.
 * Returns true if the monster died from this hit.
 */
function damageMonster(
  state: GameState,
  tile: Tile,
  rawDamage: number,
  source: 'basic' | 'skill' | 'burn' | 'poison' | 'thorns' | 'holy'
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
  };
  addFloat(state, tile.row, tile.col, `-${dmg}`, colorMap[source]);

  if (m.hp <= 0) {
    state.monstersDefeated++;
    state.player.ep += m.epReward;
    addLog(state, `击败 ${m.name}，获得 +${m.epReward} 探索点！`, 'loot');

    // Fire Mage passive: killing a burning monster restores 1 MP
    if (state.player.specId === 'mage_fire' && m.status.burn > 0) {
      gainMp(state, 1);
      addLog(state, `余烬回收：回复 1 点能量。`, 'skill');
    }

    if (m.dropsKey) {
      state.hasKey = true;
      addFloat(state, tile.row, tile.col, '获得神庙钥匙!', '#ffd166');
      addLog(state, `首领掉落了【神庙钥匙】，下层石门已解锁！`, 'loot');
    }

    // Clear tile cleanly
    tile.content = 'empty';
    tile.monster = undefined;
    tile.collected = true;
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
      addFloat(state, tile.row, tile.col, `+${tile.epAmount} 探索点`, '#e9c46a');
    }
  } else if (tile.content === 'monster' && tile.monster) {
    addLog(
      state,
      `翻出 ${tile.monster.name}（生命 ${tile.monster.hp} / 攻击 ${tile.monster.atk} / 倒计时 ${tile.monster.countdown}）`,
      'enemy'
    );
  } else if (tile.content === 'key') {
    addLog(state, `发现【神庙钥匙】！点击拾取以开启下层石门。`, 'loot');
  } else if (tile.content === 'exit') {
    addLog(
      state,
      state.hasKey ? `发现下层石门！已持有钥匙，点击即可进入下一层。` : `发现下层石门，需要先找到神庙钥匙。`,
      'system'
    );
  } else if (tile.content === 'chest') {
    addLog(state, `发现古代宝箱！点击开启领取探索点。`, 'loot');
  } else if (tile.content === 'spring') {
    addLog(state, `发现圣洁泉水！点击饮用回复生命与能量。`, 'loot');
  } else if (tile.content === 'monument') {
    addLog(state, `发现符文石碑！点击参悟获得探索点。`, 'loot');
  }

  // Poison Cleric passive: every flipped tile triggers poison on all poisoned monsters!
  if (state.player.specId === 'cleric_poison') {
    triggerPoisonOnAll(state, fromEffect ? '石板震开触发蚀骨' : '翻开石板触发蚀骨');
  }

  // Pluggable MapTheme hook
  const theme = getMapTheme(state.mapId);
  theme.hooks?.onTileFlip?.(state, tile);
}

function advanceRound(state: GameState): void {
  if (state.status !== 'playing') return;
  state.turn++;

  const monsters = getRevealedMonsters(state);
  for (const { tile, monster } of monsters) {
    // Burn & Poison round-end ticks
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

    // Countdown tick or Frozen melt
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

    // Decay debuffs
    if (monster.status.armorBreak > 0) monster.status.armorBreak--;
    if (monster.status.weakened > 0) monster.status.weakened--;
  }

  // Decay player temporary buffs
  if (state.player.guardTurns > 0) state.player.guardTurns--;
  if (state.player.furyBuffTurns > 0) state.player.furyBuffTurns--;
  if (state.player.sanctuaryTurns > 0) state.player.sanctuaryTurns--;

  // Pluggable MapTheme round-end hook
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

  // Shield Warrior passive: Thorns when attacked while shielded
  if (state.player.specId === 'warrior_shield' && hadShield && monster.hp > 0) {
    const thorns = 3 + state.player.def + state.player.mastery * 2;
    addLog(state, `铁壁反震对 ${monster.name} 反弹 ${thorns} 点伤害！`, 'skill');
    damageMonster(state, tile, thorns, 'thorns');
  }

  if (state.player.hp <= 0) {
    state.status = 'gameover';
    addLog(state, `你在第 ${state.floor} 层力竭倒下……可重新挑战或复现同一种子。`, 'system');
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
    const locked = getLockedTileKeys(state);
    if (locked.has(tileKey(row, col))) {
      addLog(state, `该石板被周围未冻结的怪物封锁，请先解决或冰冻怪物！`, 'system');
      return { ok: false, sound: 'locked', message: '被相邻怪物封锁' };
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
      addLog(state, `斩杀连动触发：本次行动不推进怪物倒计时！`, 'skill');
    } else {
      advanceRound(state);
    }
    return { ok: true, sound: 'hit' };
  }

  // Case 3: Pickups & Exit
  if (tile.content === 'key' && !tile.collected) {
    tile.collected = true;
    state.hasKey = true;
    addFloat(state, row, col, '获得钥匙!', '#ffd166');
    addLog(state, `拾取【神庙钥匙】，下层石门已解锁！`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'chest' && !tile.collected) {
    tile.collected = true;
    const ep = tile.epAmount ?? 20;
    state.player.ep += ep;
    gainMp(state, 2);
    addFloat(state, row, col, `+${ep} EP / +2 能量`, '#ffd166');
    addLog(state, `开启遗迹宝箱：获得 +${ep} 探索点与 +2 能量！`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'spring' && !tile.collected) {
    tile.collected = true;
    const heal = tile.healAmount ?? 20;
    const before = state.player.hp;
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
    const actual = state.player.hp - before;
    gainMp(state, 3);
    addFloat(state, row, col, `+${actual} 生命`, '#80ed99');
    addLog(state, `饮用神庙圣泉：回复 ${actual} 点生命与 3 点能量！`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'monument' && !tile.collected) {
    tile.collected = true;
    const ep = tile.epAmount ?? 12;
    state.player.ep += ep;
    addFloat(state, row, col, `+${ep} 探索点`, '#e9c46a');
    addLog(state, `参悟符文石碑：获得 +${ep} 探索点！`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'exit') {
    if (!state.hasKey) {
      addLog(state, `下层石门紧闭，请先找到【神庙钥匙】！`, 'system');
      return { ok: false, sound: 'locked', message: '尚未获得钥匙' };
    }
    return descendNextFloor(state);
  }

  return { ok: false };
}

export function descendNextFloor(state: GameState): ActionResult {
  const theme = getMapTheme(state.mapId);
  if (state.floor >= theme.maxFloors) {
    state.status = 'victory';
    addLog(state, `恭喜通关【${theme.name}】全部 ${theme.maxFloors} 层！`, 'system');
    return { ok: true, sound: 'descend' };
  }

  state.floor++;
  state.hasKey = false;
  const { rows, cols, grid } = generateFloorGrid(theme, state.mode, state.floor, state.seed);
  state.rows = rows;
  state.cols = cols;
  state.grid = grid;

  // Small floor-clear recovery
  const heal = Math.round(state.player.maxHp * 0.12);
  state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
  gainMp(state, 2);

  theme.hooks?.onFloorGenerated?.(state, new SeededRNG(`${state.seed}::hook::F${state.floor}`));
  addLog(
    state,
    `进入【${theme.name}】第 ${state.floor} 层${state.floor % 10 === 0 ? '（首领层！）' : ''}，回复 ${heal} 点生命。`,
    'system'
  );
  return { ok: true, sound: 'descend' };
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
    addLog(state, `能量不足，释放【${skill.name}】需要 ${skill.cost} 点能量。`, 'system');
    return { ok: false, sound: 'error', message: '能量不足' };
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
          addLog(state, `斩杀连动触发：本次行动不推进怪物倒计时！`, 'skill');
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
        addLog(
          state,
          `释放【毒藤诅咒】施加 ${stacks} 层中毒、虚弱 2 轮，并使倒计时 +1！`,
          'skill'
        );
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
    // Non-targeted instant skills
    state.player.mp -= skill.cost;

    switch (skill.id) {
      case 'raise_shield': {
        const gain = 10 + state.player.def * 2 + mLevel * 3;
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
        addLog(state, `释放【浴血狂袭】消耗 5 生命，3 轮内攻击 +${5 + mLevel * 2}，回复 2 能量！`, 'skill');
        break;
      }
      case 'frost_nova': {
        const monsters = getRevealedMonsters(state);
        const dmg = 5 + mLevel * 2;
        for (const { tile, monster } of monsters) {
          monster.status.frozen = Math.max(monster.status.frozen, 1);
          damageMonster(state, tile, dmg, 'skill');
        }
        addLog(state, `释放【霜环新星】冻结全场 ${monsters.length} 只怪物并解除所有石板封锁！`, 'skill');
        break;
      }
      case 'flame_storm': {
        const monsters = getRevealedMonsters(state);
        const dmg = Math.round(atk * 1.2 + 4 + mLevel * 2);
        for (const { tile, monster } of monsters) {
          monster.status.burn += 2;
          damageMonster(state, tile, dmg, 'skill');
        }
        addLog(state, `释放【烈焰风暴】灼烧全场 ${monsters.length} 只怪物，每只造成 ${dmg} 点伤害！`, 'skill');
        break;
      }
      case 'holy_heal': {
        const heal = 16 + mLevel * 4;
        const shield = 8 + mLevel * 2;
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
        const shield = 16 + mLevel * 3;
        const dmg = 7 + mLevel * 2;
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
      state.player.maxHp += 12;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 12);
      addLog(state, `神庙强化：生命上限 +12 并回复 12 生命！`, 'loot');
      break;
    case 'def':
      state.player.def += 1;
      addLog(state, `神庙强化：护甲 +1（当前 ${state.player.def}）`, 'loot');
      break;
    case 'mastery':
      state.player.mastery += 1;
      state.player.maxMp += 1;
      state.player.mp = Math.min(state.player.maxMp, state.player.mp + 1);
      addLog(state, `流派专精提升至 Lv.${state.player.mastery}，技能威力增强且能量上限 +1！`, 'loot');
      break;
  }
  return { ok: true, sound: 'loot' };
}
