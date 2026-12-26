import { getActiveBalanceConfig } from './balance';
import { getRarityMeta, isHigherRarity, rollRarity } from './rarity';
import { generateFloorGrid } from '../generator/floorGenerator';
import { generateRandomSeed, SeededRNG } from '../generator/prng';
import { getMapTheme } from '../maps';
import {
  getRoleBaseStats,
  getRoleMeta,
  getRoleSkillPool,
  getSkillTemplate,
  skillPowerScale,
} from '../roles/skills';
import type {
  CombatLogEntry,
  DifficultyId,
  EquippedSkill,
  GameMode,
  GameState,
  LevelUpChoice,
  LiveCheatCommand,
  MonsterEntity,
  RarityId,
  RoleId,
  SkillKind,
  StatBoostKind,
  Tile,
} from './types';

export const STATE_VERSION = 3;
export const MAX_ACTIVE_SKILLS = 4;
export const MAX_PASSIVE_SKILLS = 4;
export const ACTIVE_HOTKEYS = ['Q', 'W', 'E', 'R'] as const;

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

export function hasBlockingModal(state: GameState): boolean {
  return (
    state.pendingLevelChoices !== null ||
    state.pendingChestSkill !== null ||
    state.pendingSkillReplace !== null
  );
}

export function findPassive(state: GameState, skillId: string): EquippedSkill | undefined {
  return state.player.passiveSkills.find((p) => p.skillId === skillId);
}

export function getEffectiveAtk(state: GameState): number {
  let atk = state.player.atk;
  if (state.player.furyBuffTurns > 0) {
    atk += state.player.furyAtkBonus;
  }
  const berserk = findPassive(state, 'wp_berserk');
  if (berserk && state.player.hp <= state.player.maxHp * 0.65) {
    atk += Math.round(3.5 * skillPowerScale(berserk.level, berserk.rarity));
  }
  return atk;
}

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
 * Returns the one-time monster distance clue recorded when this blank tile was flipped.
 * Once any of its nearest target monster tiles is revealed, the clue disappears permanently
 * and never re-points to another monster.
 */
export function getActiveTileClueDistance(state: GameState, tile: Tile): number | null {
  if (!tile.revealed || tile.content !== 'empty' || !tile.hasClue) return null;
  if (tile.clueDistance === undefined || !tile.clueTargets || tile.clueTargets.length === 0) {
    return null;
  }
  const resolved = tile.clueTargets.some((p) => state.grid[p.row]?.[p.col]?.revealed);
  return resolved ? null : tile.clueDistance;
}

function captureOneTimeClue(state: GameState, tile: Tile): number | null {
  let minDist = Infinity;
  let targets: Array<{ row: number; col: number }> = [];
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const t = state.grid[r][c];
      if (!t.revealed && t.content === 'monster' && t.monster && t.monster.hp > 0) {
        const d = Math.abs(r - tile.row) + Math.abs(c - tile.col);
        if (d < minDist) {
          minDist = d;
          targets = [{ row: r, col: c }];
        } else if (d === minDist) {
          targets.push({ row: r, col: c });
        }
      }
    }
  }
  if (!Number.isFinite(minDist) || targets.length === 0) {
    tile.clueDistance = undefined;
    tile.clueTargets = undefined;
    return null;
  }
  tile.clueDistance = minDist;
  tile.clueTargets = targets;
  return minDist;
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
  mapId = 'base_temple',
  customSeed?: string,
  mode: GameMode = 'solo',
  difficultyOverride?: DifficultyId
): GameState {
  const config = getActiveBalanceConfig();
  const difficulty = difficultyOverride ?? config.difficulty;
  const roleMeta = getRoleMeta(roleId);
  const stats = getRoleBaseStats(roleId);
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
      level: 1,
      xp: 0,
      xpToNext: Math.max(10, Math.round(config.baseXpToLevel)),
      hp: stats.baseHp,
      maxHp: stats.baseHp,
      shield: 0,
      atk: stats.baseAtk,
      def: stats.baseDef,
      mp: Math.min(stats.baseMaxMp, 5),
      maxMp: stats.baseMaxMp,
      activeSkills: [
        {
          skillId: roleMeta.starterSkillId,
          rarity: 'white',
          level: 1,
        },
      ],
      passiveSkills: [],
      guardTurns: 0,
      furyBuffTurns: 0,
      furyAtkBonus: 0,
      sanctuaryTurns: 0,
      iceBarrierTurns: 0,
      nextSpellBonus: 0,
      immortalShieldReady: false,
    },
    grid,
    pendingLevelUps: 0,
    pendingLevelChoices: null,
    pendingLevelIsMilestone: false,
    pendingChestSkill: null,
    pendingSkillReplace: null,
    logs: [],
    nextLogId: 1,
    monstersDefeated: 0,
    tilesFlipped: 0,
    chestsOpened: 0,
    recentEvents: [],
  };

  const starter = getSkillTemplate(roleMeta.starterSkillId);
  theme.hooks?.onFloorGenerated?.(state, new SeededRNG(`${seed}::hook::F1`));
  addLog(
    state,
    `踏入【${theme.name}】第 1/${state.maxFloors} 层（${roleMeta.name} · 初始技能【${starter.name}】），探索攒经验即可升级三选一！`,
    'system'
  );
  return state;
}

function gainMp(state: GameState, amount: number): void {
  state.player.mp = Math.min(state.player.maxMp, state.player.mp + amount);
}

/**
 * Adds Exploration XP and queues Level-Up 3-Choice modals whenever threshold is reached.
 */
function gainXp(state: GameState, amount: number): void {
  if (amount <= 0) return;
  const config = getActiveBalanceConfig();
  state.player.xp += amount;

  while (state.player.xp >= state.player.xpToNext) {
    state.player.xp -= state.player.xpToNext;
    state.player.level += 1;
    state.player.xpToNext = Math.max(
      12,
      Math.round(config.baseXpToLevel + (state.player.level - 1) * config.xpStepPerLevel)
    );
    state.pendingLevelUps += 1;
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + 5);
    gainMp(state, 1);
    addLog(
      state,
      `✨ 升级至 Lv.${state.player.level}${state.player.level % 5 === 0 ? '（每 5 级突破：必出全技能！）' : ''}！回复 5 生命与 1 魔力。`,
      'system'
    );
  }

  ensurePendingLevelChoices(state);
}

function makeStatChoice(
  rng: SeededRNG,
  rarity: RarityId,
  statKind: StatBoostKind,
  choiceId: string
): LevelUpChoice {
  const rank = getRarityMeta(rarity).rank; // 0..5
  if (statKind === 'atk') {
    const vals = [1, 2, 3, 5, 7, 10];
    const amt = vals[rank];
    return {
      choiceId,
      kind: 'stat_boost',
      rarity,
      title: `攻击力 +${amt}`,
      subtitle: '属性强化',
      description: `永久提升基础攻击力 +${amt} 点。`,
      icon: '⚔️',
      statKind,
      statAmount: amt,
    };
  }
  if (statKind === 'maxHp') {
    const vals = [10, 16, 24, 34, 48, 68];
    const amt = vals[rank];
    return {
      choiceId,
      kind: 'stat_boost',
      rarity,
      title: `生命上限 +${amt}`,
      subtitle: '属性强化',
      description: `永久提升生命上限 +${amt} 点，并立刻回复等量生命值。`,
      icon: '❤️',
      statKind,
      statAmount: amt,
    };
  }
  if (statKind === 'def') {
    const vals = [1, 1, 2, 2, 3, 4];
    const amt = vals[rank];
    return {
      choiceId,
      kind: 'stat_boost',
      rarity,
      title: `护甲 +${amt}`,
      subtitle: '属性强化',
      description: `永久提升护甲 +${amt} 点，并附赠 +${amt * 5} 点当前护盾。`,
      icon: '🛡️',
      statKind,
      statAmount: amt,
    };
  }
  if (statKind === 'maxMp') {
    const vals = [1, 1, 2, 2, 3, 4];
    const amt = vals[rank];
    return {
      choiceId,
      kind: 'stat_boost',
      rarity,
      title: `魔力上限 +${amt}`,
      subtitle: '属性强化',
      description: `永久提升魔力上限 +${amt} 点，并立刻回满 ${amt + 1} 点魔力。`,
      icon: '⚡',
      statKind,
      statAmount: amt,
    };
  }
  // hybrid
  const atkAmt = [1, 1, 2, 3, 4, 6][rank];
  const hpAmt = [6, 10, 16, 24, 34, 48][rank];
  const defAmt = rank >= 3 ? 2 : 1;
  return {
    choiceId,
    kind: 'stat_boost',
    rarity,
    title: `全能祝福（攻+${atkAmt} 血+${hpAmt} 甲+${defAmt}）`,
    subtitle: '综合属性',
    description: `永久提升攻击 +${atkAmt}、生命上限 +${hpAmt}（并回血）、护甲 +${defAmt}。`,
    icon: rng.next() < 0.5 ? '🌟' : '👑',
    statKind: 'hybrid',
    statAmount: rank,
  };
}

/**
 * Generates 3 choices for the next pending level-up.
 * Every 5th level (Lv.5, 10, 15...) guarantees ALL 3 options are skills!
 */
export function ensurePendingLevelChoices(state: GameState): void {
  if (
    state.status !== 'playing' ||
    state.pendingLevelUps <= 0 ||
    state.pendingLevelChoices !== null ||
    state.pendingChestSkill !== null ||
    state.pendingSkillReplace !== null
  ) {
    return;
  }

  const config = getActiveBalanceConfig();
  // Exact level number for this queued level-up
  const milestoneLevel = state.player.level - state.pendingLevelUps + 1;
  const isMilestone = milestoneLevel % 5 === 0;
  const rng = new SeededRNG(
    `${state.seed}::lvlup::L${milestoneLevel}::F${state.floor}::T${state.turn}::N${state.nextLogId}`
  );

  const rolePool = getRoleSkillPool(state.player.roleId);
  const ownedActiveIds = new Set(state.player.activeSkills.map((s) => s.skillId));
  const ownedPassiveIds = new Set(state.player.passiveSkills.map((s) => s.skillId));

  const unownedActives = rolePool.filter((s) => s.kind === 'active' && !ownedActiveIds.has(s.id));
  const unownedPassives = rolePool.filter((s) => s.kind === 'passive' && !ownedPassiveIds.has(s.id));

  const equippedUpgradables: Array<{ kind: SkillKind; index: number; eq: EquippedSkill }> = [
    ...state.player.activeSkills.map((eq, index) => ({ kind: 'active' as const, index, eq })),
    ...state.player.passiveSkills.map((eq, index) => ({ kind: 'passive' as const, index, eq })),
  ];

  const choices: LevelUpChoice[] = [];
  const usedSignatures = new Set<string>();
  const extraLuck = isMilestone ? 2.5 : 0;

  // Determine slot archetypes for the 3 cards
  let desiredKinds: Array<'new_active' | 'new_passive' | 'upgrade_skill' | 'stat_boost'>;
  if (isMilestone) {
    // Every 5th level: ALL 3 options are strictly skill options!
    desiredKinds = ['new_active', 'new_passive', 'upgrade_skill'];
  } else {
    // Normal level: rich mix of skills & stat boosts
    const roll = rng.next();
    if (roll < 0.36) {
      desiredKinds = ['new_active', 'new_passive', 'stat_boost'];
    } else if (roll < 0.68) {
      desiredKinds = ['new_active', 'upgrade_skill', 'stat_boost'];
    } else {
      desiredKinds = ['new_passive', 'upgrade_skill', 'stat_boost'];
    }
  }

  const tryCreateSkillChoice = (
    preferred: 'new_active' | 'new_passive' | 'upgrade_skill',
    idx: number
  ): LevelUpChoice | null => {
    const order: Array<'new_active' | 'new_passive' | 'upgrade_skill'> =
      preferred === 'new_active'
        ? ['new_active', 'new_passive', 'upgrade_skill']
        : preferred === 'new_passive'
          ? ['new_passive', 'new_active', 'upgrade_skill']
          : ['upgrade_skill', 'new_active', 'new_passive'];

    for (const kind of order) {
      if (kind === 'new_active') {
        const avail = unownedActives.filter((s) => !usedSignatures.has(`skill:${s.id}`));
        if (avail.length > 0) {
          const tpl = rng.pick(avail);
          const rarity = rollRarity(
            rng,
            milestoneLevel,
            state.floor,
            config,
            extraLuck,
            tpl.minRarity ?? 'white'
          );
          usedSignatures.add(`skill:${tpl.id}`);
          return {
            choiceId: `c_${state.nextLogId++}_${idx}`,
            kind: 'new_active',
            rarity,
            title: tpl.name,
            subtitle: `新主动技能 · ${tpl.tag} · ${tpl.cost}⚡`,
            description: tpl.description(1, rarity),
            icon: tpl.icon,
            skillId: tpl.id,
          };
        }
      } else if (kind === 'new_passive') {
        const avail = unownedPassives.filter((s) => !usedSignatures.has(`skill:${s.id}`));
        if (avail.length > 0) {
          const tpl = rng.pick(avail);
          const rarity = rollRarity(
            rng,
            milestoneLevel,
            state.floor,
            config,
            extraLuck,
            tpl.minRarity ?? 'white'
          );
          usedSignatures.add(`skill:${tpl.id}`);
          return {
            choiceId: `c_${state.nextLogId++}_${idx}`,
            kind: 'new_passive',
            rarity,
            title: tpl.name,
            subtitle: `新被动技能 · ${tpl.tag}`,
            description: tpl.description(1, rarity),
            icon: tpl.icon,
            skillId: tpl.id,
          };
        }
      } else if (kind === 'upgrade_skill') {
        const avail = equippedUpgradables.filter(
          (u) => !usedSignatures.has(`upg:${u.kind}:${u.index}`)
        );
        if (avail.length > 0) {
          const target = rng.pick(avail);
          const tpl = getSkillTemplate(target.eq.skillId);
          const rarity = rollRarity(rng, milestoneLevel, state.floor, config, extraLuck);
          const lvGain = getRarityMeta(rarity).upgradeLevels;
          const nextLv = target.eq.level + lvGain;
          const nextRarity = isHigherRarity(rarity, target.eq.rarity) ? rarity : target.eq.rarity;
          usedSignatures.add(`upg:${target.kind}:${target.index}`);
          return {
            choiceId: `c_${state.nextLogId++}_${idx}`,
            kind: 'upgrade_skill',
            rarity,
            title: `强化：${tpl.name}`,
            subtitle: `已有${target.kind === 'active' ? '主动' : '被动'} Lv.${target.eq.level} → Lv.${nextLv}${nextRarity !== target.eq.rarity ? ` · 品质升阶!` : ''}`,
            description: tpl.description(nextLv, nextRarity),
            icon: tpl.icon,
            skillId: tpl.id,
            upgradeSlotKind: target.kind,
            upgradeSlotIndex: target.index,
            levelGain: lvGain,
          };
        }
      }
    }
    return null;
  };

  const statPool: StatBoostKind[] = ['atk', 'maxHp', 'def', 'maxMp', 'hybrid'];

  for (let i = 0; i < 3; i++) {
    const want = desiredKinds[i];
    if (want !== 'stat_boost') {
      const skillCard = tryCreateSkillChoice(want, i);
      if (skillCard) {
        choices.push(skillCard);
        continue;
      }
    }
    // Stat boost card (or fallback if every single skill option was exhausted)
    const availStats = statPool.filter((st) => !usedSignatures.has(`stat:${st}`));
    const chosenStat = rng.pick(availStats.length > 0 ? availStats : statPool);
    usedSignatures.add(`stat:${chosenStat}`);
    const rarity = rollRarity(rng, milestoneLevel, state.floor, config, extraLuck);
    choices.push(makeStatChoice(rng, rarity, chosenStat, `c_${state.nextLogId++}_${i}`));
  }

  state.pendingLevelChoices = choices;
  state.pendingLevelIsMilestone = isMilestone;
}

export function selectLevelUpChoice(state: GameState, choiceId: string): ActionResult {
  if (!state.pendingLevelChoices) return { ok: false, sound: 'error' };
  const choice = state.pendingLevelChoices.find((c) => c.choiceId === choiceId);
  if (!choice) return { ok: false, sound: 'error' };

  const rarityMeta = getRarityMeta(choice.rarity);

  if (choice.kind === 'stat_boost') {
    const amt = choice.statAmount ?? 1;
    if (choice.statKind === 'atk') {
      state.player.atk += amt;
    } else if (choice.statKind === 'maxHp') {
      state.player.maxHp += amt;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + amt);
    } else if (choice.statKind === 'def') {
      state.player.def += amt;
      state.player.shield += amt * 5;
    } else if (choice.statKind === 'maxMp') {
      state.player.maxMp += amt;
      gainMp(state, amt + 1);
    } else if (choice.statKind === 'hybrid') {
      const rank = amt;
      const atkAmt = [1, 1, 2, 3, 4, 6][rank];
      const hpAmt = [6, 10, 16, 24, 34, 48][rank];
      const defAmt = rank >= 3 ? 2 : 1;
      state.player.atk += atkAmt;
      state.player.maxHp += hpAmt;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + hpAmt);
      state.player.def += defAmt;
    }
    addLog(state, `升级选择【${rarityMeta.name} · ${choice.title}】生效！`, 'loot');
    finishOneLevelUp(state);
    return { ok: true, sound: 'loot' };
  }

  if (choice.kind === 'upgrade_skill' && choice.upgradeSlotKind && choice.upgradeSlotIndex !== undefined) {
    const arr =
      choice.upgradeSlotKind === 'active'
        ? state.player.activeSkills
        : state.player.passiveSkills;
    const eq = arr[choice.upgradeSlotIndex];
    if (eq) {
      eq.level += choice.levelGain ?? 1;
      if (isHigherRarity(choice.rarity, eq.rarity)) {
        eq.rarity = choice.rarity;
      }
      const tpl = getSkillTemplate(eq.skillId);
      addLog(
        state,
        `强化技能【${tpl.name}】至 Lv.${eq.level}（${getRarityMeta(eq.rarity).name}）！`,
        'skill'
      );
    }
    finishOneLevelUp(state);
    return { ok: true, sound: 'skill' };
  }

  if ((choice.kind === 'new_active' || choice.kind === 'new_passive') && choice.skillId) {
    const kind: SkillKind = choice.kind === 'new_active' ? 'active' : 'passive';
    const arr = kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
    const maxSlots = kind === 'active' ? MAX_ACTIVE_SKILLS : MAX_PASSIVE_SKILLS;
    const tpl = getSkillTemplate(choice.skillId);

    if (arr.length < maxSlots) {
      arr.push({ skillId: choice.skillId, rarity: choice.rarity, level: 1 });
      addLog(
        state,
        `习得${kind === 'active' ? '主动' : '被动'}技能【${rarityMeta.name} · ${tpl.name}】！`,
        'skill'
      );
      finishOneLevelUp(state);
      return { ok: true, sound: 'skill' };
    }

    // Slots full -> prompt player to choose which existing skill slot to overwrite!
    state.pendingLevelChoices = null;
    state.pendingSkillReplace = {
      source: 'levelup',
      kind,
      skillId: choice.skillId,
      rarity: choice.rarity,
    };
    return { ok: true, sound: 'skill' };
  }

  return { ok: false };
}

function finishOneLevelUp(state: GameState): void {
  state.pendingLevelChoices = null;
  state.pendingLevelIsMilestone = false;
  state.pendingLevelUps = Math.max(0, state.pendingLevelUps - 1);
  ensurePendingLevelChoices(state);
}

/**
 * Resolves the Chest Skill Reward modal ('equip' or 'discard').
 */
export function resolveChestSkill(state: GameState, decision: 'accept' | 'discard'): ActionResult {
  const reward = state.pendingChestSkill;
  if (!reward) return { ok: false, sound: 'error' };
  const tpl = getSkillTemplate(reward.skillId);
  const rarityMeta = getRarityMeta(reward.rarity);

  if (decision === 'discard') {
    const xpGain = 14 + getRarityMeta(reward.rarity).rank * 6;
    state.pendingChestSkill = null;
    addLog(state, `分解宝箱技能【${tpl.name}】，转化为 +${xpGain} 探索经验！`, 'loot');
    gainXp(state, xpGain);
    return { ok: true, sound: 'loot' };
  }

  const arr = reward.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
  const maxSlots = reward.kind === 'active' ? MAX_ACTIVE_SKILLS : MAX_PASSIVE_SKILLS;

  // Already owned -> fuse & upgrade!
  if (reward.existingSlotIndex !== null && arr[reward.existingSlotIndex]) {
    const eq = arr[reward.existingSlotIndex];
    const lvGain = rarityMeta.upgradeLevels;
    eq.level += lvGain;
    if (isHigherRarity(reward.rarity, eq.rarity)) {
      eq.rarity = reward.rarity;
    }
    state.pendingChestSkill = null;
    addLog(
      state,
      `融合宝箱技能【${tpl.name}】！提升至 Lv.${eq.level}（${getRarityMeta(eq.rarity).name}）！`,
      'skill'
    );
    ensurePendingLevelChoices(state);
    return { ok: true, sound: 'skill' };
  }

  // Empty slot available -> equip immediately!
  if (arr.length < maxSlots) {
    arr.push({ skillId: reward.skillId, rarity: reward.rarity, level: 1 });
    state.pendingChestSkill = null;
    addLog(
      state,
      `装备宝箱掉落的${reward.kind === 'active' ? '主动' : '被动'}技能【${rarityMeta.name} · ${tpl.name}】！`,
      'skill'
    );
    ensurePendingLevelChoices(state);
    return { ok: true, sound: 'skill' };
  }

  // Slots full -> enter replace picker!
  state.pendingChestSkill = null;
  state.pendingSkillReplace = {
    source: 'chest',
    kind: reward.kind,
    skillId: reward.skillId,
    rarity: reward.rarity,
  };
  return { ok: true, sound: 'skill' };
}

/**
 * Overwrites one of the 4 full skill slots (or cancels replacement).
 */
export function confirmSkillReplace(state: GameState, slotIndex: number | null): ActionResult {
  const pending = state.pendingSkillReplace;
  if (!pending) return { ok: false, sound: 'error' };
  const tpl = getSkillTemplate(pending.skillId);
  const rarityMeta = getRarityMeta(pending.rarity);

  if (slotIndex === null) {
    state.pendingSkillReplace = null;
    const bonusXp = 12 + rarityMeta.rank * 5;
    addLog(state, `放弃替换【${tpl.name}】，转化为 +${bonusXp} 探索经验。`, 'info');
    if (pending.source === 'levelup') {
      finishOneLevelUp(state);
    }
    gainXp(state, bonusXp);
    return { ok: true, sound: 'loot' };
  }

  const arr = pending.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
  if (slotIndex < 0 || slotIndex >= arr.length) return { ok: false, sound: 'error' };

  const oldTpl = getSkillTemplate(arr[slotIndex].skillId);
  arr[slotIndex] = { skillId: pending.skillId, rarity: pending.rarity, level: 1 };
  state.pendingSkillReplace = null;

  addLog(
    state,
    `用【${rarityMeta.name} · ${tpl.name}】覆盖了原槽位的【${oldTpl.name}】！`,
    'skill'
  );

  if (pending.source === 'levelup') {
    finishOneLevelUp(state);
  } else {
    ensurePendingLevelChoices(state);
  }
  return { ok: true, sound: 'skill' };
}

// =========================================================================
// Combat & Exploration Core
// =========================================================================

function triggerClericSmitePassive(state: GameState): void {
  const p = findPassive(state, 'cp_holy_smite');
  if (!p) return;
  const monsters = getRevealedMonsters(state);
  if (monsters.length === 0) return;
  const target = monsters[state.turn % monsters.length];
  const dmg = Math.round(5 * skillPowerScale(p.level, p.rarity));
  addLog(state, `被动【圣光护佑】惩戒 ${target.monster.name}，造成 ${dmg} 点伤害！`, 'skill');
  damageMonster(state, target.tile, dmg, 'holy');
}

function triggerSpellEchoPassive(state: GameState): void {
  const p = findPassive(state, 'mp_spell_echo');
  if (!p) return;
  const monsters = getRevealedMonsters(state);
  if (monsters.length === 0) return;
  const target = monsters[(state.turn + 1) % monsters.length];
  const dmg = Math.round(5 * skillPowerScale(p.level, p.rarity));
  addLog(state, `被动【法术共鸣】对 ${target.monster.name} 追加 ${dmg} 点奥术伤害！`, 'skill');
  damageMonster(state, target.tile, dmg, 'skill');
}

function triggerPoisonOnAll(state: GameState, reason: string, extraBonus = 0): void {
  const monsters = getRevealedMonsters(state);
  let totalTriggered = 0;
  for (const { tile, monster } of monsters) {
    if (monster.status.poison > 0 && monster.hp > 0) {
      totalTriggered++;
      damageMonster(state, tile, monster.status.poison + extraBonus, 'poison');
    }
  }
  if (totalTriggered > 0) {
    addLog(state, `${reason}，触发 ${totalTriggered} 只中毒怪物的毒伤！`, 'skill');
  }
}

function shatterAdjacentTile(state: GameState, originRow: number, originCol: number): void {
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
  source: 'basic' | 'skill' | 'burn' | 'poison' | 'thorns' | 'holy'
): boolean {
  const m = tile.monster;
  if (!m || m.hp <= 0) return false;

  let mult = 1;
  if (m.status.armorBreak > 0 && source !== 'poison' && source !== 'burn') {
    mult *= 1.35;
  }
  const frostShatter = findPassive(state, 'mp_frost_shatter');
  if (frostShatter && m.status.frozen > 0 && (source === 'basic' || source === 'skill')) {
    mult *= 1 + (30 + 18 * skillPowerScale(frostShatter.level, frostShatter.rarity)) / 100;
  }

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
    const savedPoison = m.status.poison;
    const hadBurn = m.status.burn > 0;
    state.monstersDefeated++;

    addLog(state, `击败 ${m.isBoss ? '【Boss】' : ''}${m.name}，获得 +${m.epReward} 探索经验！`, 'loot');

    // Passive: Warrior Lifesteal
    const ls = findPassive(state, 'wp_lifesteal');
    if (ls) {
      const heal = Math.round(4 * skillPowerScale(ls.level, ls.rarity));
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
      addLog(state, `被动【嗜血战意】回复 +${heal} 生命。`, 'skill');
    }

    // Passive: Mage Ember Mana
    const ember = findPassive(state, 'mp_ember_mana');
    if (ember && hadBurn) {
      gainMp(state, 2);
      addLog(state, `被动【余烬回收】回复 +2 魔力！`, 'skill');
    }

    if (m.isBoss) {
      state.exitUnlocked = true;
      addLog(state, `🚪 本层守关 Boss 已被击败，下层石门封印已解除！`, 'system');
    }

    if (m.dropsKey) {
      state.keys += 1;
      addFloat(state, tile.row, tile.col, '+1 钥匙 🔑', '#ffd166');
      addLog(state, `首领固定掉落【宝箱钥匙 ×1】（当前持有 ${state.keys} 把）！`, 'loot');
    }

    tile.content = 'empty';
    tile.monster = undefined;
    tile.collected = true;
    tile.hasClue = false;

    // Passive: Cleric Venom Spread on death
    const spread = findPassive(state, 'cp_venom_spread');
    if (spread && savedPoison > 0) {
      const others = getRevealedMonsters(state);
      if (others.length > 0) {
        const nextT = others[state.turn % others.length];
        nextT.monster.status.poison += savedPoison;
        addFloat(state, nextT.tile.row, nextT.tile.col, `传染+${savedPoison}☠️`, '#80ed99');
        addLog(state, `被动【瘟疫传染】将 ${savedPoison} 层中毒传染给 ${nextT.monster.name}！`, 'skill');
      }
    }

    gainXp(state, m.epReward);
    return true;
  }

  return false;
}

function revealTileInternal(state: GameState, tile: Tile, fromEffect = false): void {
  if (tile.revealed) return;
  tile.revealed = true;
  state.tilesFlipped++;

  let mpGain = 1;
  const med = findPassive(state, 'mp_meditation');
  if (med) {
    mpGain += getRarityMeta(med.rarity).rank >= 4 || med.level >= 3 ? 2 : 1;
  }
  gainMp(state, mpGain);

  if (tile.content === 'empty') {
    tile.collected = true;
    if (tile.epAmount && tile.epAmount > 0) {
      addFloat(state, tile.row, tile.col, `+${tile.epAmount} 经验`, '#e9c46a');
      gainXp(state, tile.epAmount);
    }
    if (tile.hasClue) {
      const dist = captureOneTimeClue(state, tile);
      if (dist !== null) {
        addLog(state, `空白石板亮起感应符文：最近隐藏怪物距离此格 ${dist} 格（翻出该怪后线索消失）。`, 'info');
      }
    }
  } else if (tile.content === 'monster' && tile.monster) {
    // Passive: Mage Chill Aura
    if (findPassive(state, 'mp_chill_aura')) {
      tile.monster.countdown += 1;
    }
    addLog(
      state,
      `翻出${tile.monster.isBoss ? '【本层 Boss】' : ''} ${tile.monster.name}（生命 ${tile.monster.hp} / 攻击 ${tile.monster.atk} / 倒计时 ${tile.monster.countdown}）`,
      'enemy'
    );
  } else if (tile.content === 'key') {
    addLog(state, `发现散落的【宝箱钥匙】！点击拾取用于开启技能宝箱。`, 'loot');
  } else if (tile.content === 'exit') {
    addLog(
      state,
      state.exitUnlocked ? `发现已解除封印的下层石门！点击即可前往下一层。` : `发现下层石门，需先击败本层守关 Boss 才能解除封印。`,
      'system'
    );
  } else if (tile.content === 'chest') {
    addLog(state, `发现职业技能宝箱！消耗 1 把钥匙 + 1 回合可开启随机掉落当前职业技能。`, 'loot');
  } else if (tile.content === 'spring') {
    addLog(state, `发现圣洁泉水！点击饮用回复生命与魔力。`, 'loot');
  } else if (tile.content === 'monument') {
    addLog(state, `发现符文石碑！点击参悟获得大量探索经验。`, 'loot');
  }

  // Passive: Cleric Flip Poison
  const flipPoison = findPassive(state, 'cp_flip_poison');
  if (flipPoison) {
    const bonus = Math.max(0, Math.round((skillPowerScale(flipPoison.level, flipPoison.rarity) - 1) * 2));
    triggerPoisonOnAll(state, fromEffect ? '石板震开触发蚀骨' : '翻开石板触发蚀骨', bonus);
  }

  const theme = getMapTheme(state.mapId);
  theme.hooks?.onTileFlip?.(state, tile);
}

function advanceRound(state: GameState): void {
  if (state.status !== 'playing') return;
  state.turn++;

  const ember = findPassive(state, 'mp_ember_mana');
  const burnExtra = ember ? Math.max(1, Math.round(1.5 * skillPowerScale(ember.level, ember.rarity))) : 0;

  const monsters = getRevealedMonsters(state);
  for (const { tile, monster } of monsters) {
    if (monster.status.burn > 0 && monster.hp > 0) {
      const burnDmg = 2 + monster.status.burn * 2 + burnExtra;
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

  // Round-end passives
  if (state.status === 'playing') {
    const ironSkin = findPassive(state, 'wp_iron_skin');
    if (ironSkin) {
      const sh = Math.max(2, Math.round(2.5 * skillPowerScale(ironSkin.level, ironSkin.rarity)));
      state.player.shield += sh;
    }
    const vitality = findPassive(state, 'cp_blessed_vitality');
    if (vitality) {
      const heal = Math.max(2, Math.round(2.5 * skillPowerScale(vitality.level, vitality.rarity)));
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
    }
  }

  if (state.player.guardTurns > 0) state.player.guardTurns--;
  if (state.player.furyBuffTurns > 0) state.player.furyBuffTurns--;
  if (state.player.sanctuaryTurns > 0) state.player.sanctuaryTurns--;
  if (state.player.iceBarrierTurns > 0) state.player.iceBarrierTurns--;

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

  // Ice Barrier counter-freeze
  if (state.player.iceBarrierTurns > 0 && monster.hp > 0) {
    monster.status.frozen = Math.max(monster.status.frozen, 1);
    addFloat(state, tile.row, tile.col, '🧊反手冻结!', '#72efdd');
    addLog(state, `寒冰护体触发：反手冻结 ${monster.name} 1 回合！`, 'skill');
  }

  // Warrior Thorns passive
  const thorns = findPassive(state, 'wp_thorns');
  if (thorns && hadShield && monster.hp > 0) {
    const dmg = Math.round(4 * skillPowerScale(thorns.level, thorns.rarity)) + state.player.def;
    addLog(state, `被动【铁壁反震】对 ${monster.name} 反弹 ${dmg} 点伤害！`, 'skill');
    damageMonster(state, tile, dmg, 'thorns');
  }

  if (state.player.hp <= 0) {
    if (state.player.immortalShieldReady) {
      state.player.immortalShieldReady = false;
      state.player.hp = Math.max(10, Math.round(state.player.maxHp * 0.3));
      state.player.shield += 15;
      addLog(state, `🕊️ 【不朽圣契】生效！抵挡致命伤并恢复 30% 生命与 15 护盾！`, 'skill');
      return;
    }
    state.status = 'gameover';
    addLog(state, `你在第 ${state.floor}/${state.maxFloors} 层（Lv.${state.player.level}）力竭倒下……`, 'system');
  }
}

export interface ActionResult {
  ok: boolean;
  sound?: 'flip' | 'hit' | 'skill' | 'loot' | 'descend' | 'locked' | 'error';
  message?: string;
}

/**
 * Opens a class-specific skill chest for the active player's role (ready for multiplayer per-player drops).
 */
export function openSkillChestForPlayer(state: GameState, extraLuck = 3.5): void {
  const config = getActiveBalanceConfig();
  const rng = new SeededRNG(
    `${state.seed}::chest::F${state.floor}::C${state.chestsOpened}::N${state.nextLogId}`
  );
  const pool = getRoleSkillPool(state.player.roleId);
  const picked = rng.pick(pool);
  const rarity = rollRarity(
    rng,
    state.player.level,
    state.floor,
    config,
    extraLuck,
    picked.minRarity ?? 'white'
  );

  const arr = picked.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
  const existingIdx = arr.findIndex((s) => s.skillId === picked.id);

  state.pendingChestSkill = {
    skillId: picked.id,
    rarity,
    existingSlotIndex: existingIdx >= 0 ? existingIdx : null,
    kind: picked.kind,
  };
}

export function clickTile(state: GameState, row: number, col: number): ActionResult {
  if (state.status !== 'playing' || hasBlockingModal(state)) {
    return { ok: false, sound: 'error' };
  }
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
    addLog(state, `普攻 ${tile.monster.name}，造成 ${atk} 点基础伤害。`, 'player');

    // Passive: Mage Pyromania & Cleric Toxic Touch on basic attack
    const pyro = findPassive(state, 'mp_pyromania');
    if (pyro) {
      tile.monster.status.burn += Math.max(1, Math.round(skillPowerScale(pyro.level, pyro.rarity)));
    }
    const toxic = findPassive(state, 'cp_toxic_touch');
    if (toxic) {
      tile.monster.status.poison += Math.max(
        1,
        Math.round(1.5 * skillPowerScale(toxic.level, toxic.rarity))
      );
    }

    const killed = damageMonster(state, tile, atk, 'basic');
    gainMp(state, 1);

    const killChain = findPassive(state, 'wp_kill_chain');
    if (killed && killChain) {
      shatterAdjacentTile(state, row, col);
      const extraMp = Math.round(skillPowerScale(killChain.level, killChain.rarity)) >= 2 ? 2 : 1;
      gainMp(state, extraMp);
      addLog(state, `被动【斩杀连动】触发：不触发怪物回合，震开邻板并回 +${extraMp} 魔力！`, 'skill');
    } else {
      advanceRound(state);
    }
    return { ok: true, sound: 'hit' };
  }

  // Case 3: Key pickup
  if (tile.content === 'key' && !tile.collected) {
    tile.collected = true;
    state.keys += 1;
    addFloat(state, row, col, '+1 钥匙 🔑', '#ffd166');
    addLog(state, `拾取【神庙钥匙 ×1】（当前持有 ${state.keys} 把）。`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  // Case 4: Locked Skill Chest -> requires 1 Key + consumes 1 Turn -> drops a Class Skill!
  if (tile.content === 'chest' && !tile.collected) {
    if (state.keys <= 0) {
      addLog(state, `宝箱已上锁，需要消耗 1 把钥匙才能打开！`, 'system');
      return { ok: false, sound: 'locked', message: '需要 1 把钥匙才能打开宝箱' };
    }

    state.keys -= 1;
    tile.collected = true;
    state.chestsOpened++;

    openSkillChestForPlayer(state, 3.5);
    const pending = state.pendingChestSkill!;
    const tpl = getSkillTemplate(pending.skillId);
    const rMeta = getRarityMeta(pending.rarity);
    addFloat(state, row, col, `${tpl.icon} ${tpl.name}`, rMeta.color);
    addLog(
      state,
      `消耗 1 把钥匙与 1 回合开启宝箱，掉落【${rMeta.name} · ${tpl.name}】！`,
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

  // Case 6: Ancient Monument (grants Exploration XP!)
  if (tile.content === 'monument' && !tile.collected) {
    tile.collected = true;
    const xp = tile.epAmount ?? 16;
    addFloat(state, row, col, `+${xp} 经验`, '#e9c46a');
    addLog(state, `参悟符文石碑：获得 +${xp} 探索经验！`, 'loot');
    gainXp(state, xp);
    return { ok: true, sound: 'loot' };
  }

  // Case 7: Exit Portal (unlocked automatically once the floor's Boss is defeated!)
  if (tile.content === 'exit') {
    if (!state.exitUnlocked) {
      addLog(state, `下层石门被本层 Boss 封印，请先击败本层守关 Boss 解除封印！`, 'system');
      return { ok: false, sound: 'locked', message: '请先击败本层 Boss 解封石门' };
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
    addLog(state, `🏆 恭喜征服【${theme.name}】全部 ${state.maxFloors} 层，完成试炼！`, 'system');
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

  // Floor-entry passives
  const bulwark = findPassive(state, 'wp_bulwark');
  if (bulwark) {
    const sh = Math.round(14 * skillPowerScale(bulwark.level, bulwark.rarity));
    state.player.shield += sh;
    addLog(state, `被动【磐石庇佑】生效：获得 +${sh} 开局护盾！`, 'skill');
  }
  const grace = findPassive(state, 'cp_guardian_grace');
  if (grace) {
    const sh = Math.round(12 * skillPowerScale(grace.level, grace.rarity));
    state.player.shield += sh;
    gainMp(state, 2);
    addLog(state, `被动【圣盾恩典】生效：获得 +${sh} 护盾与 +2 魔力！`, 'skill');
  }

  theme.hooks?.onFloorGenerated?.(state, new SeededRNG(`${state.seed}::hook::F${state.floor}`));
  addLog(
    state,
    `踏入【${theme.name}】第 ${state.floor}/${state.maxFloors} 层（高品质技能掉率已提升！），回复 ${heal} 点生命。`,
    'system'
  );
  return { ok: true, sound: 'descend' };
}

/**
 * Casts an equipped active skill from slot 0..3 (Hotkeys Q / W / E / R).
 */
export function castActiveSkill(
  state: GameState,
  slotIndex: number,
  targetRow?: number,
  targetCol?: number
): ActionResult {
  if (state.status !== 'playing' || hasBlockingModal(state)) {
    return { ok: false, sound: 'error' };
  }
  clearRecentEvents(state);

  const eq = state.player.activeSkills[slotIndex];
  if (!eq) return { ok: false, sound: 'error', message: '该技能槽为空' };
  const tpl = getSkillTemplate(eq.skillId);

  if (state.player.mp < tpl.cost) {
    addLog(state, `魔力不足，释放【${tpl.name}】需要 ${tpl.cost} 点魔力。`, 'system');
    return { ok: false, sound: 'error', message: `需要 ${tpl.cost} 点魔力` };
  }

  const scale = skillPowerScale(eq.level, eq.rarity);
  const atk = getEffectiveAtk(state);
  const spellBonus = state.player.nextSpellBonus;
  let consumedSpellBonus = false;
  let skipRoundTick = !tpl.endsTurn;

  if (tpl.targetType === 'monster') {
    if (targetRow === undefined || targetCol === undefined) {
      return { ok: false, sound: 'error', message: '请选择目标怪物' };
    }
    const tile = state.grid[targetRow]?.[targetCol];
    if (!tile || !tile.revealed || tile.content !== 'monster' || !tile.monster || tile.monster.hp <= 0) {
      return { ok: false, sound: 'error', message: '请点击已显露的怪物' };
    }

    state.player.mp -= tpl.cost;
    let killed = false;

    switch (tpl.id) {
      case 'w_slash': {
        const pct = 1.35 + (eq.level - 1) * 0.15;
        const dmg = Math.round(atk * pct + 4 * scale + spellBonus);
        consumedSpellBonus = true;
        addLog(state, `释放【⚔️破阵斩】对 ${tile.monster.name} 造成 ${dmg} 点伤害！`, 'skill');
        killed = damageMonster(state, tile, dmg, 'skill');
        break;
      }
      case 'w_shield_bash': {
        const dmg = Math.round(atk + state.player.shield * 0.9 + 5 * scale + spellBonus);
        consumedSpellBonus = true;
        tile.monster.countdown += 1;
        addLog(state, `释放【🔨盾牌猛击】造成 ${dmg} 点伤害，目标倒计时 +1！`, 'skill');
        killed = damageMonster(state, tile, dmg, 'skill');
        break;
      }
      case 'w_heavy_cleave': {
        const dmg = Math.round(atk * 1.7 + 7 * scale + spellBonus);
        consumedSpellBonus = true;
        tile.monster.status.armorBreak = Math.max(tile.monster.status.armorBreak, 2);
        addLog(state, `释放【🪓裂地重斩】造成 ${dmg} 点爆发伤害并破甲！`, 'skill');
        killed = damageMonster(state, tile, dmg, 'skill');
        break;
      }
      case 'w_execute': {
        const isLow = tile.monster.hp <= tile.monster.maxHp * 0.5;
        const baseDmg = atk * 1.6 + 10 * scale + spellBonus;
        const dmg = Math.round(isLow ? baseDmg * 2 : baseDmg);
        consumedSpellBonus = true;
        addLog(
          state,
          `释放【🗡️断罪处决】${isLow ? '触发双倍斩杀！' : ''}造成 ${dmg} 点毁灭伤害！`,
          'skill'
        );
        killed = damageMonster(state, tile, dmg, 'skill');
        break;
      }
      case 'm_arcane_bolt': {
        const dmg = Math.round(atk + 7 * scale + spellBonus);
        consumedSpellBonus = true;
        addLog(state, `释放【✨奥术飞弹】对 ${tile.monster.name} 造成 ${dmg} 点法术伤害！`, 'skill');
        killed = damageMonster(state, tile, dmg, 'skill');
        break;
      }
      case 'm_frostbolt': {
        const dmg = Math.round(atk + 5 * scale + spellBonus);
        const turns = getRarityMeta(eq.rarity).rank >= 4 ? 3 : 2;
        consumedSpellBonus = true;
        tile.monster.status.frozen = Math.max(tile.monster.status.frozen, turns);
        addLog(state, `释放【❄️寒冰箭】造成 ${dmg} 点伤害并冰冻 ${turns} 回合！`, 'skill');
        killed = damageMonster(state, tile, dmg, 'skill');
        break;
      }
      case 'c_holy_smite': {
        const dmg = Math.round(atk + 7 * scale + spellBonus);
        const heal = Math.round(5 * scale);
        consumedSpellBonus = true;
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
        addLog(state, `释放【☀️圣光裁决】造成 ${dmg} 点圣光伤害并回复 ${heal} 生命！`, 'skill');
        killed = damageMonster(state, tile, dmg, 'holy');
        break;
      }
      case 'c_venom_curse': {
        const stacks = Math.round(4 * scale);
        tile.monster.status.poison += stacks;
        tile.monster.status.weakened = Math.max(tile.monster.status.weakened, 2);
        tile.monster.countdown += 1;
        addFloat(state, targetRow, targetCol, `+${stacks}☠️ 虚弱`, '#80ed99');
        addLog(state, `释放【☠️毒藤诅咒】施加 ${stacks} 层中毒、虚弱 2 轮且倒计时 +1！`, 'skill');
        break;
      }
      case 'c_toxic_detonate': {
        const mult = 2.2 + 0.4 * scale;
        const stacks = tile.monster.status.poison;
        const dmg = Math.round(stacks * mult + atk + spellBonus);
        consumedSpellBonus = true;
        tile.monster.status.poison = 0;
        addLog(state, `释放【💣剧毒引爆】引爆 ${stacks} 层毒素，造成 ${dmg} 点剧毒爆发！`, 'skill');
        killed = damageMonster(state, tile, dmg, 'poison');
        break;
      }
    }

    const killChain = findPassive(state, 'wp_kill_chain');
    if (killed && killChain) {
      shatterAdjacentTile(state, targetRow, targetCol);
      skipRoundTick = true;
      addLog(state, `被动【斩杀连动】触发：不触发怪物攻击回合！`, 'skill');
    }
  } else if (tpl.targetType === 'any_tile') {
    if (targetRow === undefined || targetCol === undefined) {
      return { ok: false, sound: 'error', message: '请选择目标石板' };
    }
    state.player.mp -= tpl.cost;

    if (tpl.id === 'm_fireball') {
      const dmg = Math.round(atk * 1.2 + 8 * scale + spellBonus);
      consumedSpellBonus = true;
      const targets = [
        [targetRow, targetCol],
        [targetRow - 1, targetCol],
        [targetRow + 1, targetCol],
        [targetRow, targetCol - 1],
        [targetRow, targetCol + 1],
      ];
      let hits = 0;
      let flipped = 0;
      for (const [r, c] of targets) {
        const t = state.grid[r]?.[c];
        if (!t) continue;
        if (!t.revealed) {
          revealTileInternal(state, t, true);
          flipped++;
        }
        if (t.content === 'monster' && t.monster && t.monster.hp > 0) {
          t.monster.status.burn += 2;
          damageMonster(state, t, dmg, 'skill');
          hits++;
        }
      }
      addLog(state, `释放【🔥爆裂火球】炸开 ${flipped} 块石板，命中 ${hits} 只怪物并挂灼烧！`, 'skill');
    }
  } else {
    // Non-targeted skills
    state.player.mp -= tpl.cost;

    switch (tpl.id) {
      case 'w_raise_shield': {
        const sh = Math.round(12 * scale) + state.player.def * 2;
        state.player.shield += sh;
        state.player.guardTurns = Math.max(state.player.guardTurns, 1);
        addLog(state, `释放【🛡️举盾坚守】获得 +${sh} 护盾，本轮受伤害减半！`, 'skill');
        break;
      }
      case 'w_blood_fury': {
        if (state.player.hp <= 5) {
          state.player.mp += tpl.cost;
          return { ok: false, sound: 'error', message: '生命值不足 6，无法释放' };
        }
        const atkBonus = Math.round(4 * scale);
        state.player.hp -= 5;
        state.player.furyBuffTurns = 3;
        state.player.furyAtkBonus = atkBonus;
        gainMp(state, 2);
        addLog(state, `释放【💢浴血狂袭】3 轮内攻击 +${atkBonus}，回复 2 魔力！`, 'skill');
        break;
      }
      case 'w_whirlwind': {
        const dmg = Math.round(atk * 1.15 + 6 * scale + spellBonus);
        consumedSpellBonus = true;
        const monsters = getRevealedMonsters(state);
        for (const { tile } of monsters) {
          damageMonster(state, tile, dmg, 'skill');
        }
        addLog(state, `释放【🌀旋风利刃】横扫全场 ${monsters.length} 只怪物，每只造成 ${dmg} 点伤害！`, 'skill');
        break;
      }
      case 'm_frost_nova': {
        const dmg = Math.round(6 * scale + spellBonus);
        const turns = getRarityMeta(eq.rarity).rank >= 3 ? 2 : 1;
        consumedSpellBonus = true;
        const monsters = getRevealedMonsters(state);
        for (const { tile, monster } of monsters) {
          monster.status.frozen = Math.max(monster.status.frozen, turns);
          damageMonster(state, tile, dmg, 'skill');
        }
        addLog(state, `释放【🌨️霜环新星】冻结全场 ${monsters.length} 只怪物 ${turns} 回合！`, 'skill');
        break;
      }
      case 'm_flame_storm': {
        const dmg = Math.round(atk + 7 * scale + spellBonus);
        consumedSpellBonus = true;
        const monsters = getRevealedMonsters(state);
        for (const { tile, monster } of monsters) {
          monster.status.burn += 2;
          damageMonster(state, tile, dmg, 'skill');
        }
        addLog(state, `释放【☄️烈焰风暴】灼烧全场 ${monsters.length} 只怪物，造成 ${dmg} 点伤害！`, 'skill');
        break;
      }
      case 'm_ice_barrier': {
        const sh = Math.round(12 * scale);
        state.player.shield += sh;
        state.player.iceBarrierTurns = 2;
        addLog(state, `释放【🧊寒冰护体】获得 +${sh} 护盾，2 轮内反手冻结攻击者！`, 'skill');
        break;
      }
      case 'm_mana_surge': {
        const bonus = Math.round(8 * scale);
        gainMp(state, 4);
        state.player.nextSpellBonus += bonus;
        addLog(state, `释放【🔮奥术涌流】回复 4 魔力，下一次伤害技能额外 +${bonus} 伤害！`, 'skill');
        break;
      }
      case 'c_heal': {
        const heal = Math.round(14 * scale);
        const before = state.player.hp;
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
        addLog(state, `释放【💚圣光愈合】回复 ${state.player.hp - before} 点生命！`, 'skill');
        triggerClericSmitePassive(state);
        break;
      }
      case 'c_divine_aegis': {
        const sh = Math.round(15 * scale);
        const dmg = Math.round(6 * scale + spellBonus);
        consumedSpellBonus = true;
        state.player.shield += sh;
        state.player.sanctuaryTurns = 1;
        const monsters = getRevealedMonsters(state);
        for (const { tile } of monsters) {
          damageMonster(state, tile, dmg, 'holy');
        }
        addLog(state, `释放【✨神圣庇护】获得 +${sh} 护盾，打击 ${monsters.length} 只怪物且本轮怪物伤害减半！`, 'skill');
        triggerClericSmitePassive(state);
        break;
      }
      case 'c_plague_spread': {
        const stacks = Math.round(3 * scale);
        const monsters = getRevealedMonsters(state);
        for (const { tile, monster } of monsters) {
          monster.status.poison += stacks;
          addFloat(state, tile.row, tile.col, `+${stacks}☠️`, '#80ed99');
        }
        addLog(state, `释放【🧪瘟疫扩散】使全场 ${monsters.length} 只怪物叠加 ${stacks} 层中毒！`, 'skill');
        triggerPoisonOnAll(state, '瘟疫爆发');
        break;
      }
      case 'c_immortal_vow': {
        const sh = Math.round(22 * scale);
        state.player.shield += sh;
        state.player.immortalShieldReady = true;
        addLog(state, `释放【🕊️不朽圣契】获得 +${sh} 护盾并附加一次免死圣契！`, 'skill');
        triggerClericSmitePassive(state);
        break;
      }
    }
  }

  if (consumedSpellBonus && spellBonus > 0) {
    state.player.nextSpellBonus = 0;
  }

  // Passive: Mage Spell Echo
  triggerSpellEchoPassive(state);

  if (!skipRoundTick) {
    advanceRound(state);
  }
  return { ok: true, sound: 'skill' };
}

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
      addLog(state, `[修改器] 获得 +${val} 探索经验！`, 'system');
      gainXp(state, val);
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
      addLog(state, `[修改器] 已清扫本层全部 ${count} 只怪物！`, 'system');
      break;
    }
    case 'reveal_all':
      for (let r = 0; r < state.rows; r++) {
        for (let c = 0; c < state.cols; c++) {
          state.grid[r][c].revealed = true;
        }
      }
      addLog(state, `[修改器] 已开启全图透视！`, 'system');
      break;
    case 'jump_floor':
      state.status = 'playing';
      descendNextFloor(state, val);
      addLog(state, `[修改器] 已传送至第 ${state.floor} 层！`, 'system');
      break;
    case 'force_level_up':
      addLog(state, `[修改器] 立刻提升 ${val} 级并触发升级三选一！`, 'system');
      for (let i = 0; i < val; i++) {
        gainXp(state, state.player.xpToNext - state.player.xp);
      }
      break;
    case 'grant_skill_chest':
      state.chestsOpened++;
      openSkillChestForPlayer(state, 4.0);
      addLog(state, `[修改器] 立刻开启 1 个高幸运职业技能宝箱！`, 'system');
      break;
  }
}
