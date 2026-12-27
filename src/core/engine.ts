import { getActiveBalanceConfig } from './balance';
import { getNextRarity, getRarityMeta, RARITIES, rollRarity } from './rarity';
import { generateFloorGrid } from '../generator/floorGenerator';
import { generateRandomSeed, SeededRNG } from '../generator/prng';
import { getMapTheme } from '../maps';
import {
  computeAtkFormula,
  getRoleBaseStats,
  getRoleMeta,
  getRoleSkillPool,
  getSkillTemplate,
  PROBE_REVEAL_COUNTS,
  SENSE_CLUE_BONUS_PCT,
  SWIFT_CD_RULES,
  type PassiveSkillEffect,
} from '../roles/skills';
import type {
  CombatLogEntry,
  DifficultyId,
  GameMode,
  GameState,
  LevelUpChoice,
  LiveCheatCommand,
  MonsterEntity,
  RarityId,
  RoleId,
  SkillInstance,
  SkillKind,
  StatBoostKind,
  Tile,
} from './types';

export const STATE_VERSION = 4;
export const MAX_ACTIVE_SKILLS = 4;
export const MAX_PASSIVE_SKILLS = 4;
export const MAX_SKILL_BAG = 10;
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

function nextUid(state: GameState, prefix: string): string {
  return `${prefix}_${state.nextLogId++}`;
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
    state.pendingSynthesis !== null ||
    state.pendingBagOverflow !== null
  );
}

function getPassivesByHook(
  state: GameState,
  hook: PassiveSkillEffect['hook']
): Array<{ inst: SkillInstance; baseValue: number; utilityMult: number }> {
  const out: Array<{ inst: SkillInstance; baseValue: number; utilityMult: number }> = [];
  for (const inst of state.player.passiveSkills) {
    const tpl = getSkillTemplate(inst.skillId);
    if (tpl.passive && tpl.passive.hook === hook) {
      out.push({
        inst,
        baseValue: tpl.passive.baseValue,
        utilityMult: getRarityMeta(inst.rarity).utilityMult,
      });
    }
  }
  return out;
}

export function getEffectiveAtk(state: GameState): number {
  let atk = state.player.atk;
  if (state.player.furyBuffTurns > 0) {
    atk += state.player.furyAtkBonus;
  }
  for (const p of getPassivesByHook(state, 'flat_atk')) {
    atk += Math.max(1, Math.round(p.baseValue * p.utilityMult));
  }
  if (state.player.hp <= state.player.maxHp * 0.6) {
    for (const p of getPassivesByHook(state, 'low_hp_atk')) {
      atk += Math.round(p.baseValue * p.utilityMult);
    }
  }
  return atk;
}

export function getEffectiveDef(state: GameState): number {
  let def = state.player.def;
  for (const p of getPassivesByHook(state, 'flat_def')) {
    def += Math.max(1, Math.round(p.baseValue * p.utilityMult));
  }
  for (const p of getPassivesByHook(state, 'arcane_shell')) {
    def += Math.max(1, Math.round(p.baseValue * p.utilityMult));
  }
  return def;
}

/**
 * Only alive, non-frozen monsters ALREADY ENGAGED in melee reach lock their adjacent unflipped tiles!
 * Distant unconnected pre-revealed monsters do NOT lock their surrounding tiles,
 * so melee players can rush over by flipping tiles right up to them and engage them!
 */
export function getLockedTileKeys(state: GameState): Set<string> {
  const locked = new Set<string>();
  const meleeSet = getMeleeReachableMonsterKeys(state);
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const tile = state.grid[r][c];
      if (
        tile.revealed &&
        tile.content === 'monster' &&
        tile.monster &&
        tile.monster.hp > 0 &&
        tile.monster.status.frozen <= 0 &&
        meleeSet.has(tileKey(r, c))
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
 * BFS from Entrance across revealed walkable tiles:
 * - `walkable`: revealed tiles without an alive monster (you can move through them)
 * - `meleeMonsters`: revealed alive monsters directly adjacent to `walkable` (melee-attackable!)
 * - `adjacentCovered`: unflipped stone slabs adjacent to `walkable` (explorable / melee blind-castable!)
 */
export function computeConnectedReach(state: GameState): {
  walkable: Set<string>;
  meleeMonsters: Set<string>;
  adjacentCovered: Set<string>;
} {
  const walkable = new Set<string>();
  const meleeMonsters = new Set<string>();
  const adjacentCovered = new Set<string>();

  const startKey = tileKey(state.entranceRow, state.entranceCol);
  const queue: Array<{ r: number; c: number }> = [{ r: state.entranceRow, c: state.entranceCol }];
  walkable.add(startKey);

  while (queue.length > 0) {
    const { r, c } = queue.shift()!;
    for (const [dr, dc] of DIRS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= state.rows || nc < 0 || nc >= state.cols) continue;
      const nk = tileKey(nr, nc);
      const nt = state.grid[nr][nc];
      if (!nt.revealed) {
        adjacentCovered.add(nk);
      } else if (nt.content === 'pit') {
        // Revealed impassable chasm obstacle: cannot walk through or explore past it!
        continue;
      } else if (nt.content === 'monster' && nt.monster && nt.monster.hp > 0) {
        meleeMonsters.add(nk);
      } else if (!walkable.has(nk)) {
        walkable.add(nk);
        queue.push({ r: nr, c: nc });
      }
    }
  }

  return { walkable, meleeMonsters, adjacentCovered };
}

export function getReachableTileKeys(state: GameState): Set<string> {
  return computeConnectedReach(state).adjacentCovered;
}

export function getMeleeReachableMonsterKeys(state: GameState): Set<string> {
  return computeConnectedReach(state).meleeMonsters;
}

/**
 * Single source of truth for whether a skill in `slotIndex` can target tile (row, col).
 * - Ranged skills (`isRanged: true`) ignore distance and can hit ANY revealed monster OR ANY covered tile!
 * - Melee skills (`isRanged: false`) can hit any melee-reachable revealed monster OR any adjacent covered tile!
 */
export function canTargetTileForSkill(
  state: GameState,
  slotIndex: number,
  row: number,
  col: number
): boolean {
  const eq = state.player.activeSkills[slotIndex];
  if (!eq) return false;
  const tpl = getSkillTemplate(eq.skillId);
  const eff = tpl.active;
  if (!eff || tpl.targetType === 'none') return false;

  const tile = state.grid[row]?.[col];
  if (!tile) return false;

  const isRanged = eff.isRanged === true;
  const k = tileKey(row, col);

  // Cross-blast / scout / pickaxe skills
  if (tpl.targetType === 'any_tile') {
    if (eff.mode === 'safe_pickaxe') {
      return !tile.revealed;
    }
    if (isRanged) return true;
    const reach = computeConnectedReach(state);
    return reach.walkable.has(k) || reach.meleeMonsters.has(k) || reach.adjacentCovered.has(k);
  }

  // Targeted monster skills: can target revealed alive monster OR covered tile (blind ambush!)
  if (tile.revealed) {
    if (tile.content !== 'monster' || !tile.monster || tile.monster.hp <= 0) return false;
    if (isRanged) return true;
    return getMeleeReachableMonsterKeys(state).has(k);
  }

  // Covered stone slab (blind-cast ambush!)
  if (!eff.canBlindCast) return false;
  if (isRanged) return true;
  return getReachableTileKeys(state).has(k);
}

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

export function countAliveMonstersOnFloor(state: GameState): number {
  let count = 0;
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const t = state.grid[r][c];
      if (t.content === 'monster' && t.monster && t.monster.hp > 0) count++;
    }
  }
  return count;
}

export function getRemainingMonsterStats(state: {
  rows: number;
  cols: number;
  grid: Tile[][];
}): { totalAlive: number; revealedAlive: number; bossAlive: boolean } {
  let totalAlive = 0;
  let revealedAlive = 0;
  let bossAlive = false;
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const t = state.grid[r][c];
      if (t.content === 'monster' && t.monster && t.monster.hp > 0) {
        totalAlive++;
        if (t.revealed) revealedAlive++;
        if (t.monster.isBoss) bossAlive = true;
      }
    }
  }
  return { totalAlive, revealedAlive, bossAlive };
}

function revealAllRemainingAfterClear(state: GameState): void {
  let revealedAny = 0;
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const t = state.grid[r][c];
      if (!t.revealed) {
        revealTileInternal(state, t, true);
        revealedAny++;
      }
    }
  }
  if (revealedAny > 0) {
    addLog(state, `🌟 本层所有怪物已肃清！剩余 ${revealedAny} 块石板已自动全部翻开！`, 'system');
  }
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
    keys: 0,
    exitUnlocked: false,
    status: 'playing',
    player: {
      roleId,
      level: 1,
      xp: 0,
      xpToNext: Math.max(12, Math.round(config.baseXpToLevel)),
      hp: stats.baseHp,
      maxHp: stats.baseHp,
      shield: 0,
      atk: stats.baseAtk,
      def: stats.baseDef,
      mp: Math.min(stats.baseMaxMp, 4),
      maxMp: stats.baseMaxMp,
      activeSkills: [
        {
          uid: 'starter_0',
          skillId: roleMeta.starterSkillId,
          rarity: 'white',
        },
      ],
      passiveSkills: [],
      skillBag: [],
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
    pendingSynthesis: null,
    pendingBagOverflow: null,
    logs: [],
    nextLogId: 1,
    monstersDefeated: 0,
    tilesFlipped: 0,
    chestsOpened: 0,
    synthesesDone: 0,
    recentEvents: [],
  };

  const starter = getSkillTemplate(roleMeta.starterSkillId);
  theme.hooks?.onFloorGenerated?.(state, new SeededRNG(`${seed}::hook::F1`));
  addLog(
    state,
    `踏入【${theme.name}】第 1/${state.maxFloors} 层（${roleMeta.name} · 初始技能【${starter.name}】），前期注重运营属性与白绿过渡，凑齐 3 个同色技能可三合一升阶！`,
    'system'
  );
  return state;
}

function gainMp(state: GameState, amount: number): void {
  state.player.mp = Math.min(state.player.maxMp, state.player.mp + amount);
}

function gainXp(state: GameState, amount: number): void {
  if (amount <= 0) return;
  const config = getActiveBalanceConfig();
  let pctBonus = 0;
  for (const p of getPassivesByHook(state, 'xp_percent')) {
    pctBonus += Math.round(p.baseValue * p.utilityMult);
  }
  const finalAmount = Math.max(1, Math.round(amount * (1 + pctBonus / 100)));
  state.player.xp += finalAmount;

  while (state.player.xp >= state.player.xpToNext) {
    state.player.xp -= state.player.xpToNext;
    state.player.level += 1;
    state.player.xpToNext = Math.max(
      14,
      Math.round(config.baseXpToLevel + (state.player.level - 1) * config.xpStepPerLevel)
    );
    state.pendingLevelUps += 1;
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + 4);
    gainMp(state, 1);
    addLog(
      state,
      `✨ 升级至 Lv.${state.player.level}${state.player.level % 5 === 0 ? '（每 5 级突破：必出全技能！）' : ''}！`,
      'system'
    );
  }

  ensurePendingLevelChoices(state);
}

// =========================================================================
// Single-Stat Cards & Level-Up 3-Choice (Strict 1 Stat per Option!)
// =========================================================================

function makeSingleStatChoice(
  rarity: RarityId,
  statKind: StatBoostKind,
  choiceId: string
): LevelUpChoice {
  const rank = getRarityMeta(rarity).rank;
  if (statKind === 'atk') {
    const vals = [1, 2, 3, 4, 6, 8];
    const amt = vals[rank];
    return {
      choiceId,
      kind: 'stat_boost',
      rarity,
      title: `攻击力 +${amt}`,
      subtitle: '单一属性强化',
      description: `永久提升攻击力 +${amt} 点。`,
      icon: '⚔️',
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
      title: `防御力 +${amt}`,
      subtitle: '单一属性强化',
      description: `永久提升防御力 +${amt} 点（每次受击直接减伤）。`,
      icon: '🛡️',
      statKind,
      statAmount: amt,
    };
  }
  if (statKind === 'maxHp') {
    const vals = [8, 12, 18, 26, 36, 50];
    const amt = vals[rank];
    return {
      choiceId,
      kind: 'stat_boost',
      rarity,
      title: `生命上限 +${amt}`,
      subtitle: '单一属性强化',
      description: `永久提升生命上限 +${amt} 点，并回复等量生命值。`,
      icon: '❤️',
      statKind,
      statAmount: amt,
    };
  }
  const vals = [1, 1, 2, 2, 3, 4];
  const amt = vals[rank];
  return {
    choiceId,
    kind: 'stat_boost',
    rarity,
    title: `魔力上限 +${amt}`,
    subtitle: '单一属性强化',
    description: `永久提升魔力上限 +${amt} 点，并回复 +${amt} 魔力。`,
    icon: '⚡',
    statKind: 'maxMp',
    statAmount: amt,
  };
}

export function ensurePendingLevelChoices(state: GameState): void {
  if (
    state.status !== 'playing' ||
    state.pendingLevelUps <= 0 ||
    state.pendingLevelChoices !== null ||
    state.pendingChestSkill !== null ||
    state.pendingSynthesis !== null ||
    state.pendingBagOverflow !== null
  ) {
    return;
  }

  const config = getActiveBalanceConfig();
  const milestoneLevel = state.player.level - state.pendingLevelUps + 1;
  const isMilestone = milestoneLevel % 5 === 0;
  const rng = new SeededRNG(
    `${state.seed}::lvlup::L${milestoneLevel}::F${state.floor}::T${state.turn}::N${state.nextLogId}`
  );

  const actives = getRoleSkillPool(state.player.roleId, 'active');
  const passives = getRoleSkillPool(state.player.roleId, 'passive');
  const statPool: StatBoostKind[] = ['atk', 'def', 'maxHp', 'maxMp'];

  const choices: LevelUpChoice[] = [];
  const usedKeys = new Set<string>();
  const extraStageBonus = isMilestone ? 1.8 : 0;

  let slotKinds: Array<'new_active' | 'new_passive' | 'stat_boost'>;
  if (isMilestone) {
    slotKinds = rng.next() < 0.5 ? ['new_active', 'new_passive', 'new_active'] : ['new_active', 'new_passive', 'new_passive'];
  } else {
    const r = rng.next();
    if (r < 0.34) slotKinds = ['new_active', 'stat_boost', 'stat_boost'];
    else if (r < 0.68) slotKinds = ['new_passive', 'stat_boost', 'stat_boost'];
    else slotKinds = ['new_active', 'new_passive', 'stat_boost'];
  }

  for (let i = 0; i < 3; i++) {
    const want = slotKinds[i];
    if (want === 'stat_boost') {
      const availStats = statPool.filter((s) => !usedKeys.has(`stat:${s}`));
      const statKind = rng.pick(availStats.length > 0 ? availStats : statPool);
      usedKeys.add(`stat:${statKind}`);
      const rarity = rollRarity(rng, milestoneLevel, state.floor, config, extraStageBonus);
      choices.push(makeSingleStatChoice(rarity, statKind, `c_${state.nextLogId++}_${i}`));
    } else {
      const rarity = rollRarity(rng, milestoneLevel, state.floor, config, extraStageBonus);
      const rarityRank = RARITIES[rarity].rank;
      const pool = (want === 'new_active' ? actives : passives).filter(
        (s) =>
          !usedKeys.has(`skill:${s.id}`) &&
          (s.minRarity === undefined || RARITIES[s.minRarity].rank <= rarityRank)
      );
      const fallback = (want === 'new_active' ? actives : passives).filter(
        (s) => !usedKeys.has(`skill:${s.id}`)
      );
      const tpl = rng.pick(pool.length > 0 ? pool : fallback);
      usedKeys.add(`skill:${tpl.id}`);
      const alreadyEquipped =
        want === 'new_active'
          ? state.player.activeSkills.some((s) => s.skillId === tpl.id)
          : state.player.passiveSkills.some((s) => s.skillId === tpl.id);
      choices.push({
        choiceId: `c_${state.nextLogId++}_${i}`,
        kind: want,
        rarity,
        title: tpl.name,
        subtitle: `${want === 'new_active' ? `主动技能 · ${tpl.cost}⚡ · CD${tpl.cooldown}` : '被动技能'} · ${tpl.roleId === 'neutral' ? '中立/' : ''}${tpl.tag}${alreadyEquipped ? '（入背包可合成）' : ''}`,
        description: tpl.description(rarity),
        icon: tpl.icon,
        skillId: tpl.id,
      });
    }
  }

  state.pendingLevelChoices = choices;
  state.pendingLevelIsMilestone = isMilestone;
}

function applyHiddenMobSightPassive(state: GameState): void {
  const sights = getPassivesByHook(state, 'reveal_hidden_mobs');
  if (sights.length === 0) return;
  let wantCount = 0;
  for (const p of sights) {
    wantCount += PROBE_REVEAL_COUNTS[p.inst.rarity];
  }

  const hiddenMobs: Tile[] = [];
  let alreadyMarked = 0;
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const t = state.grid[r][c];
      if (!t.revealed && t.content === 'monster' && t.monster && !t.monster.isBoss && t.monster.hp > 0) {
        if (t.scoutMark === 'monster') alreadyMarked++;
        else hiddenMobs.push(t);
      }
    }
  }
  const toMark = Math.max(0, wantCount - alreadyMarked);
  if (toMark === 0 || hiddenMobs.length === 0) return;

  const rng = new SeededRNG(`${state.seed}::sight::F${state.floor}::T${state.turn}`);
  rng.shuffle(hiddenMobs);
  const picked = hiddenMobs.slice(0, toMark);
  for (const t of picked) {
    t.scoutMark = 'monster';
  }
  addLog(state, `👁️ 被动【探查】生效：已透视标记本层 ${picked.length} 只未翻开小怪的位置！`, 'skill');
}

function acquireSkill(
  state: GameState,
  skillId: string,
  rarity: RarityId,
  source: 'levelup' | 'chest' | 'synthesis'
): boolean {
  const tpl = getSkillTemplate(skillId);
  const rm = getRarityMeta(rarity);
  const bar = tpl.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
  const maxBar = tpl.kind === 'active' ? MAX_ACTIVE_SKILLS : MAX_PASSIVE_SKILLS;
  const hasSameEquipped = bar.some((s) => s.skillId === skillId);

  if (bar.length < maxBar && !hasSameEquipped) {
    bar.push({ uid: nextUid(state, 'sk'), skillId, rarity, currentCd: 0 });
    addLog(state, `装备${tpl.kind === 'active' ? '主动' : '被动'}技能【${rm.name} · ${tpl.name}】！`, 'skill');
    if (tpl.passive?.hook === 'reveal_hidden_mobs') {
      applyHiddenMobSightPassive(state);
    }
    return true;
  }

  if (state.player.skillBag.length < MAX_SKILL_BAG) {
    state.player.skillBag.push({ uid: nextUid(state, 'sk'), skillId, rarity, currentCd: 0 });
    addLog(
      state,
      `【${rm.name} · ${tpl.name}】已存入技能背包（${state.player.skillBag.length}/${MAX_SKILL_BAG}，可随时替换或三合一合成）！`,
      'loot'
    );
    return true;
  }

  state.pendingBagOverflow = {
    source,
    skillId,
    rarity,
    kind: tpl.kind,
  };
  return false;
}

function finishOneLevelUp(state: GameState): void {
  state.pendingLevelChoices = null;
  state.pendingLevelIsMilestone = false;
  state.pendingLevelUps = Math.max(0, state.pendingLevelUps - 1);
  ensurePendingLevelChoices(state);
}

export function selectLevelUpChoice(state: GameState, choiceId: string): ActionResult {
  if (!state.pendingLevelChoices) return { ok: false, sound: 'error' };
  const choice = state.pendingLevelChoices.find((c) => c.choiceId === choiceId);
  if (!choice) return { ok: false, sound: 'error' };

  const rm = getRarityMeta(choice.rarity);

  if (choice.kind === 'stat_boost') {
    const amt = choice.statAmount ?? 1;
    if (choice.statKind === 'atk') {
      state.player.atk += amt;
    } else if (choice.statKind === 'def') {
      state.player.def += amt;
    } else if (choice.statKind === 'maxHp') {
      state.player.maxHp += amt;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + amt);
    } else if (choice.statKind === 'maxMp') {
      state.player.maxMp += amt;
      gainMp(state, amt);
    }
    addLog(state, `升级选择【${rm.name} · ${choice.title}】！`, 'loot');
    finishOneLevelUp(state);
    return { ok: true, sound: 'loot' };
  }

  if ((choice.kind === 'new_active' || choice.kind === 'new_passive') && choice.skillId) {
    state.pendingLevelChoices = null;
    const placed = acquireSkill(state, choice.skillId, choice.rarity, 'levelup');
    if (placed) {
      finishOneLevelUp(state);
    }
    return { ok: true, sound: 'skill' };
  }

  return { ok: false };
}

// =========================================================================
// Skill Bag Management, Swapping & 3-in-1 Synthesis (3-Choice!)
// =========================================================================

export function equipFromBag(
  state: GameState,
  bagUid: string,
  replaceSlotIndex?: number
): ActionResult {
  const bagIdx = state.player.skillBag.findIndex((s) => s.uid === bagUid);
  if (bagIdx === -1) return { ok: false, sound: 'error', message: '背包中未找到该技能' };

  const item = state.player.skillBag[bagIdx];
  const tpl = getSkillTemplate(item.skillId);
  const bar = tpl.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
  const maxBar = tpl.kind === 'active' ? MAX_ACTIVE_SKILLS : MAX_PASSIVE_SKILLS;
  const sameEquippedIdx = bar.findIndex((s) => s.skillId === item.skillId);

  if (replaceSlotIndex !== undefined && replaceSlotIndex >= 0 && replaceSlotIndex < bar.length) {
    if (sameEquippedIdx !== -1 && sameEquippedIdx !== replaceSlotIndex) {
      return { ok: false, sound: 'error', message: '技能栏中已装备同名技能，请直接替换同名槽位' };
    }
    const old = bar[replaceSlotIndex];
    bar[replaceSlotIndex] = item;
    state.player.skillBag[bagIdx] = old;
    addLog(
      state,
      `已用【${getRarityMeta(item.rarity).shortName}·${tpl.name}】替换【${getRarityMeta(old.rarity).shortName}·${getSkillTemplate(old.skillId).name}】。`,
      'skill'
    );
    if (tpl.passive?.hook === 'reveal_hidden_mobs') applyHiddenMobSightPassive(state);
    return { ok: true, sound: 'skill' };
  }

  if (sameEquippedIdx !== -1) {
    const old = bar[sameEquippedIdx];
    bar[sameEquippedIdx] = item;
    state.player.skillBag[bagIdx] = old;
    addLog(
      state,
      `已将栏位中的【${tpl.name}】换为【${getRarityMeta(item.rarity).name}】版本（旧版退回背包）。`,
      'skill'
    );
    if (tpl.passive?.hook === 'reveal_hidden_mobs') applyHiddenMobSightPassive(state);
    return { ok: true, sound: 'skill' };
  }

  if (bar.length < maxBar) {
    state.player.skillBag.splice(bagIdx, 1);
    bar.push(item);
    addLog(state, `从背包装备了【${getRarityMeta(item.rarity).shortName}·${tpl.name}】！`, 'skill');
    if (tpl.passive?.hook === 'reveal_hidden_mobs') applyHiddenMobSightPassive(state);
    return { ok: true, sound: 'skill' };
  }

  return { ok: false, sound: 'error', message: '技能栏已满，请选择要替换的技能槽' };
}

export function unequipToBag(state: GameState, kind: SkillKind, slotIndex: number): ActionResult {
  const bar = kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
  if (slotIndex < 0 || slotIndex >= bar.length) return { ok: false, sound: 'error' };
  if (kind === 'active' && bar.length <= 1) {
    return { ok: false, sound: 'error', message: '至少需要保留 1 个主动技能在技能栏中' };
  }
  if (state.player.skillBag.length >= MAX_SKILL_BAG) {
    return { ok: false, sound: 'error', message: '技能背包已满（10/10），请先合成或清理背包' };
  }
  const [removed] = bar.splice(slotIndex, 1);
  state.player.skillBag.push(removed);
  const tpl = getSkillTemplate(removed.skillId);
  addLog(state, `已将【${getRarityMeta(removed.rarity).shortName}·${tpl.name}】卸下放入背包。`, 'info');
  return { ok: true, sound: 'flip' };
}

export function discardFromBag(state: GameState, bagUid: string): ActionResult {
  const idx = state.player.skillBag.findIndex((s) => s.uid === bagUid);
  if (idx === -1) return { ok: false, sound: 'error' };
  const [removed] = state.player.skillBag.splice(idx, 1);
  const tpl = getSkillTemplate(removed.skillId);
  const xp = 6 + getRarityMeta(removed.rarity).rank * 4;
  addLog(state, `分解背包中的【${getRarityMeta(removed.rarity).shortName}·${tpl.name}】，获得 +${xp} 经验。`, 'loot');
  gainXp(state, xp);
  return { ok: true, sound: 'loot' };
}

export function startBagSynthesis(state: GameState, bagUids: string[]): ActionResult {
  if (hasBlockingModal(state)) return { ok: false, sound: 'error' };
  const uniqueUids = Array.from(new Set(bagUids));
  if (uniqueUids.length !== 3) {
    return { ok: false, sound: 'error', message: '请选择恰好 3 个同品质技能进行合成' };
  }

  const items: SkillInstance[] = [];
  for (const uid of uniqueUids) {
    const found = state.player.skillBag.find((s) => s.uid === uid);
    if (!found) return { ok: false, sound: 'error', message: '所选技能不在背包中' };
    items.push(found);
  }

  const baseRarity = items[0].rarity;
  if (!items.every((i) => i.rarity === baseRarity)) {
    return { ok: false, sound: 'error', message: '必须选择 3 个相同品质的技能！' };
  }

  const nextRarity = getNextRarity(baseRarity);
  if (!nextRarity) {
    return { ok: false, sound: 'error', message: '红色神话已是最高品质，无法继续合成' };
  }

  const uidSet = new Set(uniqueUids);
  state.player.skillBag = state.player.skillBag.filter((s) => !uidSet.has(s.uid));
  state.synthesesDone++;

  const rng = new SeededRNG(
    `${state.seed}::synth::S${state.synthesesDone}::F${state.floor}::T${state.turn}::N${state.nextLogId}`
  );
  const nextRank = RARITIES[nextRarity].rank;
  const eligible = getRoleSkillPool(state.player.roleId).filter(
    (s) => s.minRarity === undefined || RARITIES[s.minRarity].rank <= nextRank
  );
  const picked = rng.shuffle([...eligible]).slice(0, 3);

  state.pendingSynthesis = {
    targetRarity: nextRarity,
    choices: picked.map((tpl, i) => ({
      choiceId: `syn_${state.nextLogId++}_${i}`,
      skillId: tpl.id,
      rarity: nextRarity,
      kind: tpl.kind,
    })),
  };

  addLog(
    state,
    `✨ 3 个【${getRarityMeta(baseRarity).shortName}】技能三合一合成 → 请从 3 个【${getRarityMeta(nextRarity).name}】技能中选 1 个！`,
    'skill'
  );
  return { ok: true, sound: 'skill' };
}

export function selectSynthesisChoice(state: GameState, choiceId: string): ActionResult {
  const syn = state.pendingSynthesis;
  if (!syn) return { ok: false, sound: 'error' };
  const chosen = syn.choices.find((c) => c.choiceId === choiceId);
  if (!chosen) return { ok: false, sound: 'error' };

  state.pendingSynthesis = null;
  acquireSkill(state, chosen.skillId, chosen.rarity, 'synthesis');
  ensurePendingLevelChoices(state);
  return { ok: true, sound: 'loot' };
}

export function resolveChestSkill(state: GameState, decision: 'accept' | 'discard'): ActionResult {
  const reward = state.pendingChestSkill;
  if (!reward) return { ok: false, sound: 'error' };
  const tpl = getSkillTemplate(reward.skillId);
  const rm = getRarityMeta(reward.rarity);

  state.pendingChestSkill = null;
  if (decision === 'discard') {
    const xp = 10 + rm.rank * 5;
    addLog(state, `分解宝箱技能【${rm.shortName}·${tpl.name}】，转化为 +${xp} 经验。`, 'loot');
    gainXp(state, xp);
    return { ok: true, sound: 'loot' };
  }

  acquireSkill(state, reward.skillId, reward.rarity, 'chest');
  ensurePendingLevelChoices(state);
  return { ok: true, sound: 'skill' };
}

export function resolveBagOverflow(state: GameState, replaceBagUid: string | null): ActionResult {
  const ov = state.pendingBagOverflow;
  if (!ov) return { ok: false, sound: 'error' };
  const tpl = getSkillTemplate(ov.skillId);
  const rm = getRarityMeta(ov.rarity);

  state.pendingBagOverflow = null;
  if (replaceBagUid === null) {
    const xp = 8 + rm.rank * 4;
    addLog(state, `技能背包已满，放弃【${rm.shortName}·${tpl.name}】转化为 +${xp} 经验。`, 'info');
    if (ov.source === 'levelup') finishOneLevelUp(state);
    gainXp(state, xp);
    return { ok: true, sound: 'loot' };
  }

  const idx = state.player.skillBag.findIndex((s) => s.uid === replaceBagUid);
  if (idx >= 0) {
    const old = state.player.skillBag[idx];
    state.player.skillBag[idx] = { uid: nextUid(state, 'sk'), skillId: ov.skillId, rarity: ov.rarity };
    addLog(
      state,
      `背包已满：用【${rm.shortName}·${tpl.name}】替换了【${getSkillTemplate(old.skillId).name}】。`,
      'skill'
    );
  }
  if (ov.source === 'levelup') finishOneLevelUp(state);
  else ensurePendingLevelChoices(state);
  return { ok: true, sound: 'skill' };
}

// =========================================================================
// Combat Engine (All 72 Skills & Monster DEF)
// =========================================================================

function rollCritMult(state: GameState, seedOffset: number): number {
  const crits = getPassivesByHook(state, 'crit_chance');
  if (crits.length === 0) return 1;
  let totalChance = 0;
  for (const p of crits) {
    totalChance += Math.min(65, Math.round(p.baseValue * p.utilityMult));
  }
  const rng = new SeededRNG(`${state.seed}::crit::T${state.turn}::${seedOffset}`);
  return rng.next() * 100 < Math.min(80, totalChance) ? 1.6 : 1;
}

function triggerHealSmitePassives(state: GameState): void {
  for (const p of getPassivesByHook(state, 'heal_smite')) {
    const monsters = getRevealedMonsters(state);
    if (monsters.length === 0) return;
    const target = monsters[state.turn % monsters.length];
    const dmg = Math.round(p.baseValue * p.utilityMult);
    addLog(state, `被动【圣光护佑】惩戒 ${target.monster.name}，造成 ${dmg} 点穿透伤害！`, 'skill');
    damageMonster(state, target.tile, dmg, 'holy', 'full');
  }
}

function triggerSkillCastPassives(state: GameState): void {
  for (const p of getPassivesByHook(state, 'spell_echo')) {
    const monsters = getRevealedMonsters(state);
    if (monsters.length > 0) {
      const target = monsters[(state.turn + 1) % monsters.length];
      const dmg = Math.round(p.baseValue * p.utilityMult);
      addLog(state, `被动【法术共鸣】对 ${target.monster.name} 追加 ${dmg} 点伤害！`, 'skill');
      damageMonster(state, target.tile, dmg, 'skill', 'half');
    }
  }
  for (const p of getPassivesByHook(state, 'skill_shield')) {
    const sh = Math.round(p.baseValue * p.utilityMult);
    state.player.shield += sh;
  }
}

function triggerPoisonOnAll(state: GameState, reason: string, extraBonus = 0): void {
  const monsters = getRevealedMonsters(state);
  let totalTriggered = 0;
  for (const { tile, monster } of monsters) {
    if (monster.status.poison > 0 && monster.hp > 0) {
      totalTriggered++;
      damageMonster(state, tile, monster.status.poison + extraBonus, 'poison', 'full');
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
  source: 'basic' | 'skill' | 'burn' | 'poison' | 'thorns' | 'holy',
  pierce: 'none' | 'half' | 'full' = 'none',
  isAmbush = false
): { killed: boolean; dealt: number } {
  const m = tile.monster;
  if (!m || m.hp <= 0) return { killed: false, dealt: 0 };

  let effectiveDef = m.def;
  if (m.status.armorBreak > 0) effectiveDef = Math.floor(effectiveDef * 0.5);
  if (pierce === 'half') effectiveDef = Math.floor(effectiveDef * 0.5);
  else if (pierce === 'full') effectiveDef = 0;

  let mult = 1;
  if (m.status.armorBreak > 0 && source !== 'poison' && source !== 'burn') {
    mult *= 1.3;
  }
  if (m.status.frozen > 0 && (source === 'basic' || source === 'skill')) {
    for (const p of getPassivesByHook(state, 'frost_shatter')) {
      mult *= 1 + (p.baseValue * p.utilityMult) / 100;
    }
  }
  if (source === 'basic' || source === 'skill') {
    mult *= rollCritMult(state, tile.row * 10 + tile.col);
  }

  const baseDmg = Math.max(1, Math.round(rawDamage * mult) - effectiveDef);
  const dmg = isAmbush ? baseDmg * 2 : baseDmg;
  m.hp = Math.max(0, m.hp - dmg);

  const colorMap: Record<typeof source, string> = {
    basic: '#ffd166',
    skill: '#ff8a5b',
    burn: '#ff6b35',
    poison: '#80ed99',
    thorns: '#f4a261',
    holy: '#fff3b0',
  };
  addFloat(
    state,
    tile.row,
    tile.col,
    isAmbush ? `🎯偷袭-${dmg}` : `-${dmg}`,
    isAmbush ? '#72efdd' : colorMap[source]
  );

  if (m.hp <= 0) {
    const savedPoison = m.status.poison;
    const hadBurn = m.status.burn > 0;
    state.monstersDefeated++;

    let extraXp = 0;
    for (const p of getPassivesByHook(state, 'kill_xp')) {
      extraXp += Math.round(p.baseValue * p.utilityMult);
    }
    const totalXp = m.epReward + extraXp;
    addLog(state, `击败 ${m.isBoss ? '【Boss】' : ''}${m.name}，获得 +${totalXp} 探索经验！`, 'loot');

    for (const p of getPassivesByHook(state, 'kill_heal')) {
      const heal = Math.round(p.baseValue * p.utilityMult);
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
    }
    for (const p of getPassivesByHook(state, 'kill_soul')) {
      const heal = Math.round(p.baseValue * p.utilityMult);
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
      gainMp(state, 1);
    }
    const swiftPassives = getPassivesByHook(state, 'kill_cd_reduce');
    if (swiftPassives.length > 0) {
      state.player.swiftKillCounter = (state.player.swiftKillCounter ?? 0) + 1;
      for (const p of swiftPassives) {
        const rule = SWIFT_CD_RULES[p.inst.rarity];
        if (state.player.swiftKillCounter % rule.killsNeeded === 0) {
          if (rule.resetAll) {
            for (const sk of state.player.activeSkills) sk.currentCd = 0;
            for (const sk of state.player.skillBag) sk.currentCd = 0;
            addLog(state, `⏱️ 被动【迅捷】触发：所有主动技能冷却立刻刷新！`, 'skill');
          } else {
            for (const sk of state.player.activeSkills) {
              if ((sk.currentCd ?? 0) > 0) sk.currentCd = Math.max(0, (sk.currentCd ?? 0) - rule.cdReduce);
            }
            for (const sk of state.player.skillBag) {
              if ((sk.currentCd ?? 0) > 0) sk.currentCd = Math.max(0, (sk.currentCd ?? 0) - rule.cdReduce);
            }
            addLog(state, `⏱️ 被动【迅捷】触发：所有主动技能冷却 -${rule.cdReduce} 回合！`, 'skill');
          }
        }
      }
    }
    if (hadBurn && getPassivesByHook(state, 'ember_mana').length > 0) {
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

    if (savedPoison > 0 && getPassivesByHook(state, 'poison_spread').length > 0) {
      const others = getRevealedMonsters(state);
      if (others.length > 0) {
        const nextT = others[state.turn % others.length];
        nextT.monster.status.poison += savedPoison;
        addFloat(state, nextT.tile.row, nextT.tile.col, `传染+${savedPoison}☠️`, '#80ed99');
        addLog(state, `被动【瘟疫传染】将 ${savedPoison} 层中毒传染给 ${nextT.monster.name}！`, 'skill');
      }
    }

    gainXp(state, totalXp);

    // Clear-all-monsters bonus: immediately reveal all remaining stone slabs on this floor!
    if (countAliveMonstersOnFloor(state) === 0) {
      revealAllRemainingAfterClear(state);
    }

    return { killed: true, dealt: dmg };
  }

  return { killed: false, dealt: dmg };
}

function revealTileInternal(state: GameState, tile: Tile, fromEffect = false): void {
  if (tile.revealed) return;
  tile.revealed = true;
  state.tilesFlipped++;

  let mpGain = 1;
  for (const p of getPassivesByHook(state, 'flip_mp')) {
    mpGain += getRarityMeta(p.inst.rarity).rank >= 4 ? 2 : 1;
  }
  gainMp(state, mpGain);

  if (tile.content === 'empty') {
    tile.collected = true;
    tile.scoutMark = undefined;
    if (tile.epAmount && tile.epAmount > 0) {
      addFloat(state, tile.row, tile.col, `+${tile.epAmount} 经验`, '#e9c46a');
      gainXp(state, tile.epAmount);
    }
    if (!tile.hasClue) {
      const extraCluePassives = getPassivesByHook(state, 'extra_clues');
      if (extraCluePassives.length > 0) {
        const extraPct = Math.min(
          100,
          extraCluePassives.reduce((s, p) => s + SENSE_CLUE_BONUS_PCT[p.inst.rarity], 0)
        );
        const baseP = Math.max(0, Math.min(0.99, getActiveBalanceConfig().emptyClueChance));
        // Convert additive +extraPct% total probability into conditional roll on non-clue empty tiles
        const condProb = Math.min(1, (extraPct / 100) / Math.max(0.01, 1 - baseP));
        const rng = new SeededRNG(`${state.seed}::xclue::F${state.floor}::${tile.row}_${tile.col}`);
        if (rng.next() < condProb) tile.hasClue = true;
      }
    }
    if (tile.hasClue) {
      const dist = captureOneTimeClue(state, tile);
      if (dist !== null) {
        addLog(state, `空白石板亮起感应符文：最近隐藏怪物距离此格 ${dist} 格（翻出该怪后消失）。`, 'info');
      }
    }
  } else {
    tile.scoutMark = undefined;
  }
  if (tile.content === 'monster' && tile.monster) {
    if (getPassivesByHook(state, 'chill_aura').length > 0) {
      tile.monster.countdown += 1;
    }
    addLog(
      state,
      `翻出${tile.monster.isBoss ? '【本层 Boss】' : ''} ${tile.monster.name}（血 ${tile.monster.hp} / 攻 ${tile.monster.atk} / 防 ${tile.monster.def}）`,
      'enemy'
    );
  } else if (tile.content === 'key') {
    addLog(state, `发现【宝箱钥匙】！点击拾取用于开启技能宝箱。`, 'loot');
  } else if (tile.content === 'exit') {
    addLog(
      state,
      state.exitUnlocked ? `发现已解除封印的下层石门！` : `发现下层石门，需先击败本层守关 Boss 解除封印。`,
      'system'
    );
  } else if (tile.content === 'chest') {
    addLog(state, `发现职业技能宝箱！消耗 1 把钥匙 + 1 回合可开启随机掉落当前职业技能。`, 'loot');
  } else if (tile.content === 'spring') {
    addLog(state, `发现圣洁泉水！点击饮用回复生命与魔力。`, 'loot');
  } else if (tile.content === 'monument') {
    addLog(state, `发现符文石碑！点击参悟获得探索经验。`, 'loot');
  } else if (tile.content === 'pit') {
    addFloat(state, tile.row, tile.col, '🕳️ 深坑!', '#9c8c78');
    addLog(state, `翻开石板下方竟是一道【深坑障碍】！无法跨越，必须绕路探索。`, 'info');
  }

  const flipPoisons = getPassivesByHook(state, 'flip_poison');
  if (flipPoisons.length > 0) {
    const bonus = flipPoisons.reduce(
      (sum, p) => sum + Math.max(0, Math.round((p.utilityMult - 1) * 1.5)),
      0
    );
    triggerPoisonOnAll(state, fromEffect ? '石板震开触发蚀骨' : '翻开石板触发蚀骨', bonus);
  }

  const theme = getMapTheme(state.mapId);
  theme.hooks?.onTileFlip?.(state, tile);
}

function advanceRound(state: GameState, justCastSkillUid?: string): void {
  if (state.status !== 'playing') return;
  state.turn++;

  // Tick down active skill cooldowns (excluding the skill just cast on this exact turn!)
  for (const sk of state.player.activeSkills) {
    if (sk.uid !== justCastSkillUid && (sk.currentCd ?? 0) > 0) {
      sk.currentCd = Math.max(0, (sk.currentCd ?? 0) - 1);
    }
  }
  for (const sk of state.player.skillBag) {
    if ((sk.currentCd ?? 0) > 0) {
      sk.currentCd = Math.max(0, (sk.currentCd ?? 0) - 1);
    }
  }

  let burnExtra = 0;
  for (const p of getPassivesByHook(state, 'ember_mana')) {
    burnExtra += Math.max(1, Math.round(p.baseValue * p.utilityMult));
  }

  const meleeSet = getMeleeReachableMonsterKeys(state);
  const monsters = getRevealedMonsters(state);
  for (const { tile, monster } of monsters) {
    // Monsters ambushed by a blind skill on an unflipped tile skip attacking on this turn!
    if (monster.ambushedThisTurn) {
      monster.ambushedThisTurn = false;
      continue;
    }

    if (monster.status.burn > 0 && monster.hp > 0) {
      const burnDmg = 2 + monster.status.burn * 2 + burnExtra;
      const res = damageMonster(state, tile, burnDmg, 'burn', 'full');
      monster.status.burn = Math.max(0, monster.status.burn - 1);
      if (res.killed) continue;
    }
    if (monster.status.poison > 0 && monster.hp > 0) {
      const res = damageMonster(state, tile, monster.status.poison, 'poison', 'full');
      if (res.killed) continue;
    }

    if (monster.actedThisTurn) {
      // Already traded blows simultaneously during player's basic attack this turn
      monster.actedThisTurn = false;
    } else if (monster.status.frozen > 0) {
      monster.status.frozen--;
      addFloat(state, tile.row, tile.col, '❄️冻结', '#72efdd');
    } else {
      monster.countdown--;
      if (monster.countdown <= 0) {
        executeMonsterAttack(state, tile, monster);
        const isAdjacentOrConnected = meleeSet.has(tileKey(tile.row, tile.col));
        // Connected/engaged monsters reset to maxCountdown (1 for regular mobs, 2 for Boss);
        // distant unconnected pre-revealed monsters recharge over 4 turns to pressure without impossible wipes!
        monster.countdown = isAdjacentOrConnected ? monster.maxCountdown : Math.max(4, monster.maxCountdown);
      }
    }

    if (monster.status.armorBreak > 0) monster.status.armorBreak--;
    if (monster.status.weakened > 0) monster.status.weakened--;
  }

  if (state.status === 'playing') {
    for (const p of getPassivesByHook(state, 'round_shield')) {
      state.player.shield += Math.max(1, Math.round(p.baseValue * p.utilityMult));
    }
    for (const p of getPassivesByHook(state, 'round_heal')) {
      const heal = Math.max(1, Math.round(p.baseValue * p.utilityMult));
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

function executeMonsterAttack(
  state: GameState,
  tile: Tile,
  monster: MonsterEntity,
  isAmbush = false
): void {
  let incoming = monster.atk;
  if (monster.status.weakened > 0) incoming = Math.max(1, Math.round(incoming * 0.65));
  if (state.player.sanctuaryTurns > 0) incoming = Math.max(1, Math.round(incoming * 0.5));
  if (state.player.guardTurns > 0) incoming = Math.max(1, Math.round(incoming * 0.5));

  const effDef = getEffectiveDef(state);
  const baseAfterDef = Math.max(1, incoming - effDef);
  const afterDef = isAmbush ? baseAfterDef * 2 : baseAfterDef;
  const hadShield = state.player.shield > 0;

  let hpLoss = afterDef;
  if (state.player.shield > 0) {
    const absorbed = Math.min(state.player.shield, hpLoss);
    state.player.shield -= absorbed;
    hpLoss -= absorbed;
  }

  state.player.hp = Math.max(0, state.player.hp - hpLoss);
  if (isAmbush) {
    addFloat(state, tile.row, tile.col, `⚠️偷袭×2!`, '#ff4d6d');
  }
  addLog(
    state,
    `${isAmbush ? '⚠️ 【怪物偷袭·双倍伤害】' : ''}${monster.name} 发动${isAmbush ? '偷袭' : '攻击'}！造成 ${afterDef} 点伤害${hpLoss < afterDef ? `（护盾吸收 ${afterDef - hpLoss}）` : ''}。`,
    'enemy'
  );

  if (state.player.iceBarrierTurns > 0 && monster.hp > 0) {
    monster.status.frozen = Math.max(monster.status.frozen, 1);
    addFloat(state, tile.row, tile.col, '🧊反手冻结!', '#72efdd');
  }

  if (hadShield && monster.hp > 0) {
    for (const p of getPassivesByHook(state, 'thorns')) {
      const dmg = Math.round(p.baseValue * p.utilityMult) + effDef;
      addLog(state, `被动【铁壁反震】对 ${monster.name} 反弹 ${dmg} 点伤害！`, 'skill');
      damageMonster(state, tile, dmg, 'thorns', 'full');
    }
  }

  if (state.player.hp <= 0) {
    if (state.player.immortalShieldReady) {
      state.player.immortalShieldReady = false;
      state.player.hp = Math.max(10, Math.round(state.player.maxHp * 0.3));
      state.player.shield += 12;
      addLog(state, `🕊️ 【不朽圣契】生效！抵挡致命伤并恢复 30% 生命！`, 'skill');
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

export function openSkillChestForPlayer(state: GameState, extraStageBonus = 1.6): void {
  const config = getActiveBalanceConfig();
  const rng = new SeededRNG(
    `${state.seed}::chest::F${state.floor}::C${state.chestsOpened}::N${state.nextLogId}`
  );
  const rarity = rollRarity(rng, state.player.level, state.floor, config, extraStageBonus);
  const rank = RARITIES[rarity].rank;
  const pool = getRoleSkillPool(state.player.roleId).filter(
    (s) => s.minRarity === undefined || RARITIES[s.minRarity].rank <= rank
  );
  const picked = rng.pick(pool.length > 0 ? pool : getRoleSkillPool(state.player.roleId));

  state.pendingChestSkill = {
    skillId: picked.id,
    rarity,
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

  if (tile.revealed && tile.content === 'pit') {
    return { ok: false, sound: 'locked', message: '深坑障碍格，无法通行，请绕路探索！' };
  }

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
    const wasScoutedMonster = tile.scoutMark === 'monster' || tile.scoutMark === 'boss';
    revealTileInternal(state, tile, false);

    if (tile.content === 'monster' && tile.monster && tile.monster.hp > 0) {
      if (wasScoutedMonster) {
        // Player Ambush! Flipping a tile already pinpointed by scouting triggers a 2x basic ambush strike,
        // and the ambushed monster cannot counterattack this turn!
        const m = tile.monster;
        const mName = m.name;
        const atk = getEffectiveAtk(state);
        for (const p of getPassivesByHook(state, 'basic_shield')) {
          state.player.shield += Math.max(1, Math.round(p.baseValue * p.utilityMult));
        }
        if (getPassivesByHook(state, 'basic_armor_break').length > 0) {
          m.status.armorBreak = Math.max(m.status.armorBreak, 2);
        }
        for (const p of getPassivesByHook(state, 'basic_burn')) {
          m.status.burn += Math.max(1, Math.round(p.baseValue * p.utilityMult));
        }
        for (const p of getPassivesByHook(state, 'basic_poison')) {
          m.status.poison += Math.max(1, Math.round(p.baseValue * p.utilityMult));
        }
        if (m.status.poison > 0 && getPassivesByHook(state, 'poison_weaken').length > 0) {
          m.status.weakened = Math.max(m.status.weakened, 2);
        }
        for (const p of getPassivesByHook(state, 'basic_freeze')) {
          const rng = new SeededRNG(`${state.seed}::frz::T${state.turn}::${row}_${col}`);
          if (rng.next() * 100 < Math.min(75, Math.round(p.baseValue * p.utilityMult))) {
            m.status.frozen = Math.max(m.status.frozen, 1);
          }
        }

        const res = damageMonster(state, tile, atk, 'basic', 'none', true);
        if (!res.killed && tile.monster) {
          tile.monster.ambushedThisTurn = true;
        }
        addLog(
          state,
          `🎯 【玩家偷袭·双倍伤害】翻开已探查的 ${mName} 发动偷袭，造成 ${res.dealt} 点双倍伤害${res.killed ? '（直接秒杀！）' : '（本回合不反击！）'}`,
          'skill'
        );

        const killChains = getPassivesByHook(state, 'kill_chain');
        if (res.killed && killChains.length > 0) {
          shatterAdjacentTile(state, row, col);
          const extraMp = getRarityMeta(killChains[0].inst.rarity).rank >= 4 ? 2 : 1;
          gainMp(state, extraMp);
          addLog(state, `被动【斩杀连动】触发：跳过其余怪物回合，震开邻板并回 +${extraMp} 魔力！`, 'skill');
        } else {
          advanceRound(state);
        }
        return { ok: true, sound: 'hit' };
      } else {
        // Monster Ambush! Blindly flipping an unscouted monster triggers a 2x ambush strike against the player!
        // (Unless prevented by Mage passive "寒霜光环" which grants +1 countdown for first-strike safety)
        if (getPassivesByHook(state, 'chill_aura').length === 0) {
          executeMonsterAttack(state, tile, tile.monster, true);
          if (tile.monster && tile.monster.hp > 0) {
            tile.monster.actedThisTurn = true;
            tile.monster.countdown = tile.monster.maxCountdown;
          }
        }
        if (state.status === 'playing') {
          advanceRound(state);
        }
        return { ok: true, sound: 'flip' };
      }
    }

    advanceRound(state);
    return { ok: true, sound: 'flip' };
  }

  if (tile.content === 'monster' && tile.monster && tile.monster.hp > 0) {
    const meleeSet = getMeleeReachableMonsterKeys(state);
    if (!meleeSet.has(tileKey(row, col))) {
      addLog(state, `距离过远！普通攻击无法触及未连通的远方怪物，请先翻板冲过去或使用远程技能！`, 'system');
      return { ok: false, sound: 'locked', message: '距离过远，请翻板靠近或用远程技能！' };
    }

    const atk = getEffectiveAtk(state);
    const m = tile.monster;

    // Simultaneous basic-attack rule:
    // If target monster is not frozen and ready to attack this turn (countdown <= 1),
    // player & monster strike AT THE SAME TIME — even if player one-shots the monster, player still takes its hit!
    const wasFrozen = m.status.frozen > 0;
    const monsterTradesSimultaneously = !wasFrozen && m.countdown <= 1;
    const monsterSnapshot: MonsterEntity = {
      ...m,
      hp: 0, // Used if monster dies during simultaneous exchange (no thorns/iceBarrier counter on a corpse)
      status: { ...m.status },
    };

    for (const p of getPassivesByHook(state, 'basic_shield')) {
      state.player.shield += Math.max(1, Math.round(p.baseValue * p.utilityMult));
    }
    if (getPassivesByHook(state, 'basic_armor_break').length > 0) {
      m.status.armorBreak = Math.max(m.status.armorBreak, 2);
    }
    for (const p of getPassivesByHook(state, 'basic_burn')) {
      m.status.burn += Math.max(1, Math.round(p.baseValue * p.utilityMult));
    }
    for (const p of getPassivesByHook(state, 'basic_poison')) {
      m.status.poison += Math.max(1, Math.round(p.baseValue * p.utilityMult));
    }
    if (m.status.poison > 0 && getPassivesByHook(state, 'poison_weaken').length > 0) {
      m.status.weakened = Math.max(m.status.weakened, 2);
    }
    for (const p of getPassivesByHook(state, 'basic_freeze')) {
      const rng = new SeededRNG(`${state.seed}::frz::T${state.turn}::${row}_${col}`);
      if (rng.next() * 100 < Math.min(75, Math.round(p.baseValue * p.utilityMult))) {
        m.status.frozen = Math.max(m.status.frozen, 1);
      }
    }

    const res = damageMonster(state, tile, atk, 'basic', 'none');
    addLog(
      state,
      `${monsterTradesSimultaneously ? '⚔️ 同步交锋！' : ''}普攻 ${monsterSnapshot.name}（目标防御 ${monsterSnapshot.def}），造成 ${res.dealt} 点伤害。`,
      'player'
    );
    gainMp(state, 1);

    // Resolve target monster's simultaneous counter-strike right alongside the player's basic attack!
    if (monsterTradesSimultaneously && state.status === 'playing') {
      executeMonsterAttack(state, tile, res.killed ? monsterSnapshot : m);
      if (!res.killed && tile.monster && tile.monster.hp > 0) {
        tile.monster.actedThisTurn = true;
        tile.monster.countdown = tile.monster.maxCountdown;
      }
    }

    if (state.status !== 'playing') {
      return { ok: true, sound: 'hit' };
    }

    // Passive: basic splash
    for (const p of getPassivesByHook(state, 'basic_splash')) {
      const others = getRevealedMonsters(state).filter((x) => x.tile !== tile);
      if (others.length > 0) {
        const sp = others[state.turn % others.length];
        const spDmg = Math.max(1, Math.round(atk * Math.min(1, p.baseValue * p.utilityMult)));
        damageMonster(state, sp.tile, spDmg, 'skill', 'none');
      }
    }

    const killChains = getPassivesByHook(state, 'kill_chain');
    if (res.killed && killChains.length > 0) {
      shatterAdjacentTile(state, row, col);
      const extraMp = getRarityMeta(killChains[0].inst.rarity).rank >= 4 ? 2 : 1;
      gainMp(state, extraMp);
      addLog(state, `被动【斩杀连动】触发：跳过其余怪物回合，震开邻板并回 +${extraMp} 魔力！`, 'skill');
    } else {
      advanceRound(state);
    }
    return { ok: true, sound: 'hit' };
  }

  if (tile.content === 'key' && !tile.collected) {
    tile.collected = true;
    state.keys += 1;
    addFloat(state, row, col, '+1 钥匙 🔑', '#ffd166');
    addLog(state, `拾取【宝箱钥匙 ×1】（当前持有 ${state.keys} 把）。`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'chest' && !tile.collected) {
    if (state.keys <= 0) {
      addLog(state, `宝箱已上锁，需要消耗 1 把钥匙才能打开！`, 'system');
      return { ok: false, sound: 'locked', message: '需要 1 把钥匙才能打开宝箱' };
    }

    state.keys -= 1;
    tile.collected = true;
    state.chestsOpened++;

    openSkillChestForPlayer(state, 1.6);
    const pending = state.pendingChestSkill!;
    const tpl = getSkillTemplate(pending.skillId);
    const rm = getRarityMeta(pending.rarity);
    addFloat(state, row, col, `${tpl.icon} ${tpl.name}`, rm.color);
    addLog(state, `消耗 1 把钥匙与 1 回合开启宝箱，掉落【${rm.name} · ${tpl.name}】！`, 'loot');
    advanceRound(state);
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'spring' && !tile.collected) {
    tile.collected = true;
    let heal = tile.healAmount ?? 16;
    let extraMp = 0;
    for (const p of getPassivesByHook(state, 'spring_boost')) {
      heal += Math.round(p.baseValue * p.utilityMult);
      extraMp += 1;
    }
    const before = state.player.hp;
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
    const actual = state.player.hp - before;
    gainMp(state, 3 + extraMp);
    addFloat(state, row, col, `+${actual} 生命`, '#80ed99');
    addLog(state, `饮用神庙圣泉：回复 ${actual} 点生命与 ${3 + extraMp} 点魔力！`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'monument' && !tile.collected) {
    tile.collected = true;
    const xp = tile.epAmount ?? 14;
    addFloat(state, row, col, `+${xp} 经验`, '#e9c46a');
    addLog(state, `参悟符文石碑：获得 +${xp} 探索经验！`, 'loot');
    gainXp(state, xp);
    return { ok: true, sound: 'loot' };
  }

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

  let heal = Math.round(state.player.maxHp * 0.12);
  let extraMp = 0;
  for (const p of getPassivesByHook(state, 'spring_boost')) {
    heal += Math.round(p.baseValue * p.utilityMult);
    extraMp += 1;
  }
  for (const p of getPassivesByHook(state, 'floor_vitality')) {
    const bonusHp = Math.round(p.baseValue * p.utilityMult);
    state.player.maxHp += bonusHp;
    heal += bonusHp;
  }
  state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
  gainMp(state, 2 + extraMp);

  // Reset skill cooldowns on entering a new floor
  for (const sk of state.player.activeSkills) sk.currentCd = 0;
  for (const sk of state.player.skillBag) sk.currentCd = 0;

  for (const p of getPassivesByHook(state, 'floor_shield')) {
    state.player.shield += Math.round(p.baseValue * p.utilityMult);
  }
  for (const p of getPassivesByHook(state, 'floor_grace')) {
    state.player.shield += Math.round(p.baseValue * p.utilityMult);
    gainMp(state, 2);
  }
  if (getPassivesByHook(state, 'arcane_shell').length > 0) {
    gainMp(state, 2);
  }

  // Trigger neutral passive: mark 3-5 hidden regular monsters on the new floor!
  applyHiddenMobSightPassive(state);

  theme.hooks?.onFloorGenerated?.(state, new SeededRNG(`${state.seed}::hook::F${state.floor}`));
  addLog(state, `踏入【${theme.name}】第 ${state.floor}/${state.maxFloors} 层，回复 ${heal} 点生命。`, 'system');
  return { ok: true, sound: 'descend' };
}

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
  const eff = tpl.active;
  if (!eff) return { ok: false, sound: 'error' };

  if ((eq.currentCd ?? 0) > 0) {
    addLog(state, `【${tpl.name}】正在冷却中（还剩 ${eq.currentCd} 回合）。`, 'system');
    return { ok: false, sound: 'error', message: `冷却中（剩 ${eq.currentCd} 回合）` };
  }
  if (state.player.mp < tpl.cost) {
    addLog(state, `魔力不足，释放【${tpl.name}】需要 ${tpl.cost} 点魔力。`, 'system');
    return { ok: false, sound: 'error', message: `需要 ${tpl.cost} 点魔力` };
  }
  if (eff.selfHpCost && state.player.hp <= eff.selfHpCost) {
    return { ok: false, sound: 'error', message: `生命值需大于 ${eff.selfHpCost}` };
  }

  const rm = getRarityMeta(eq.rarity);
  const atk = getEffectiveAtk(state);
  const def = getEffectiveDef(state);
  const spellBonus = state.player.nextSpellBonus;
  let consumedSpellBonus = false;
  // Every active skill consumes 1 turn! (Only Warrior kill-chain passive can refund turn on kill)
  let skipRoundTick = false;

  if (tpl.targetType === 'monster') {
    if (targetRow === undefined || targetCol === undefined) {
      return { ok: false, sound: 'error', message: '请选择目标怪物或未翻石板' };
    }
    if (!canTargetTileForSkill(state, slotIndex, targetRow, targetCol)) {
      return {
        ok: false,
        sound: 'locked',
        message: eff.isRanged ? '请选择怪物或未翻石板' : '近战技能只能攻击已连通的怪物或相邻未翻石板',
      };
    }

    const tile = state.grid[targetRow][targetCol];
    state.player.mp -= tpl.cost;
    // Set cooldown BEFORE damage resolution so "迅捷" kill-cooldown reduction/reset applies to this skill too!
    eq.currentCd = tpl.cooldown;

    const wasHidden = !tile.revealed;
    if (wasHidden) {
      revealTileInternal(state, tile, true);
    }

    // If blind-cast hit a covered tile with NO monster underneath: tile is flipped, skill misses, turn ends!
    if (tile.content !== 'monster' || !tile.monster || tile.monster.hp <= 0) {
      addFloat(state, targetRow, targetCol, '未命中怪', '#a99881');
      addLog(
        state,
        `【${rm.shortName}·${tpl.icon}${tpl.name}】击碎了 (${targetRow + 1},${targetCol + 1}) 石板，但下方没有怪物。`,
        'info'
      );
      triggerSkillCastPassives(state);
      advanceRound(state, eq.uid);
      return { ok: true, sound: 'flip' };
    }

    const m = tile.monster;
    let rawDmg = 0;

    if (eff.mode === 'detonate_poison') {
      const mult = 1.7 + 0.55 * rm.utilityMult;
      rawDmg = Math.round(m.status.poison * mult + atk + spellBonus);
      m.status.poison = 0;
      consumedSpellBonus = true;
    } else if (eff.mode === 'detonate_burn') {
      const mult = 2.2 + 0.65 * rm.utilityMult;
      rawDmg = Math.round(m.status.burn * mult + atk + spellBonus);
      m.status.burn = 0;
      consumedSpellBonus = true;
    } else {
      const f = computeAtkFormula(eq.rarity, eff.baseFlat ?? 2, eff.ratioScale ?? 1.0);
      rawDmg = atk * f.ratio + f.flat + spellBonus;
      if (eff.shieldDmgRatio) {
        const sr = rm.rank <= 1 ? 0.5 : rm.rank <= 3 ? 0.9 : 1.4;
        rawDmg = atk + state.player.shield * sr + Math.round((eff.baseFlat ?? 2) * rm.flatBonus) + spellBonus;
      }
      if (eff.executeBonus && m.hp <= m.maxHp * 0.5) rawDmg *= eff.executeBonus;
      if (eff.frozenDouble && m.status.frozen > 0) rawDmg *= 2;
      consumedSpellBonus = true;
    }

    if (eff.armorBreakTurns) m.status.armorBreak = Math.max(m.status.armorBreak, eff.armorBreakTurns);
    if (eff.weakenTurns) m.status.weakened = Math.max(m.status.weakened, eff.weakenTurns);
    if (eff.delayCd) m.countdown += eff.delayCd;
    if (eff.freezeTurns) {
      const ft = rm.rank >= 4 ? eff.freezeTurns + 1 : eff.freezeTurns;
      m.status.frozen = Math.max(m.status.frozen, ft);
    }
    if (eff.burnStacks) m.status.burn += eff.burnStacks;
    if (eff.poisonStacks) m.status.poison += Math.round(eff.poisonStacks * rm.flatBonus);

    const mName = m.name;
    const res = damageMonster(state, tile, rawDmg, 'skill', eff.pierce ?? 'none', wasHidden);
    if (wasHidden && !res.killed && tile.monster) {
      // Player Ambush rule: hitting a hidden monster (scouted or blind-cast) deals 2x damage and prevents counterattack this turn!
      tile.monster.ambushedThisTurn = true;
    }

    if (eff.healFlat) {
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + Math.round(eff.healFlat * rm.flatBonus));
    }
    if (eff.lifestealPct && res.dealt > 0) {
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + Math.round(res.dealt * eff.lifestealPct));
    }
    addLog(
      state,
      `${wasHidden ? '🎯 【玩家偷袭·双倍伤害】' : ''}释放【${rm.shortName}·${tpl.icon}${tpl.name}】对 ${mName} 造成 ${res.dealt} 点${wasHidden ? '双倍偷袭' : ''}伤害${wasHidden && !res.killed ? '（本回合不反击！）' : '！'}`,
      'skill'
    );

    if (res.killed && getPassivesByHook(state, 'kill_chain').length > 0) {
      shatterAdjacentTile(state, targetRow, targetCol);
      skipRoundTick = true;
      addLog(state, `被动【斩杀连动】触发：不触发怪物攻击回合！`, 'skill');
    }
  } else if (tpl.targetType === 'any_tile') {
    if (targetRow === undefined || targetCol === undefined) {
      return { ok: false, sound: 'error', message: '请选择目标石板' };
    }
    if (!canTargetTileForSkill(state, slotIndex, targetRow, targetCol)) {
      return { ok: false, sound: 'locked', message: '目标超出技能范围' };
    }
    state.player.mp -= tpl.cost;
    eq.currentCd = tpl.cooldown;

    if (eff.mode === 'scan_2x2') {
      // Clamp top-left so edge clicks still scan a full 2x2 block!
      const r0 = Math.min(targetRow, state.rows - 2);
      const c0 = Math.min(targetCol, state.cols - 2);
      const block: Tile[] = [];
      let hiddenCount = 0;
      for (let dr = 0; dr <= 1; dr++) {
        for (let dc = 0; dc <= 1; dc++) {
          const t = state.grid[r0 + dr]?.[c0 + dc];
          if (!t) continue;
          block.push(t);
          if (!t.revealed && t.content === 'monster' && t.monster && t.monster.hp > 0) {
            hiddenCount++;
          }
        }
      }
      if (hiddenCount > 0) {
        for (const t of block) {
          if (!t.revealed && t.scoutMark !== 'boss' && t.scoutMark !== 'monster') {
            t.scoutMark = 'scan_danger';
          }
        }
        addFloat(state, r0, c0, `⚠️ 藏怪×${hiddenCount}`, '#ff6b6b');
        addLog(
          state,
          `🔍 【区域侦测】探查 (${r0 + 1},${c0 + 1}) 2×2 区域：发现 ${hiddenCount} 只隐藏怪物（已红框预警）！`,
          'skill'
        );
      } else {
        for (const t of block) {
          if (!t.revealed) {
            if (rm.rank >= 4) revealTileInternal(state, t, true);
            else t.scoutMark = 'scan_safe';
          }
        }
        addFloat(state, r0, c0, '✓ 2×2安全', '#67c288');
        addLog(
          state,
          `🔍 【区域侦测】探查 (${r0 + 1},${c0 + 1}) 2×2 区域：无隐藏怪物（安全区）${rm.rank >= 4 ? '，高阶侦测已自动安全翻开！' : '！'}`,
          'skill'
        );
      }
    } else if (eff.mode === 'safe_pickaxe') {
      const t = state.grid[targetRow][targetCol];
      const wasHidden = !t.revealed;
      if (wasHidden) revealTileInternal(state, t, true);
      if (t.content === 'monster' && t.monster && t.monster.hp > 0) {
        const mobName = t.monster.name;
        const dmg = Math.round((eff.baseFlat ?? 3) * rm.flatBonus);
        const res = damageMonster(state, t, dmg, 'skill', eff.pierce ?? 'half', wasHidden);
        if (wasHidden && !res.killed && t.monster) {
          t.monster.ambushedThisTurn = true;
        }
        addLog(
          state,
          `⛏️ 【破石飞镐${wasHidden ? '·双倍偷袭' : ''}】翻开并击中 ${mobName} 造成 ${res.dealt} 点伤害${wasHidden && !res.killed ? '（本回合不反击！）' : '！'}`,
          'skill'
        );
      } else {
        addLog(state, `⛏️ 【破石飞镐】安全翻开了 (${targetRow + 1},${targetCol + 1}) 石板。`, 'skill');
      }
    } else {
      const f = computeAtkFormula(eq.rarity, eff.baseFlat ?? 3, eff.ratioScale ?? 1.0);
      const rawDmg = Math.round(atk * f.ratio + f.flat + spellBonus);
      consumedSpellBonus = true;

      const coords = [
        [targetRow, targetCol],
        [targetRow - 1, targetCol],
        [targetRow + 1, targetCol],
        [targetRow, targetCol - 1],
        [targetRow, targetCol + 1],
      ];
      let hits = 0;
      for (const [r, c] of coords) {
        const t = state.grid[r]?.[c];
        if (!t) continue;
        const wasHidden = !t.revealed;
        if (wasHidden) revealTileInternal(state, t, true);
        if (t.content === 'monster' && t.monster && t.monster.hp > 0) {
          if (eff.burnStacks) t.monster.status.burn += eff.burnStacks;
          if (eff.poisonStacks) t.monster.status.poison += Math.round(eff.poisonStacks * rm.flatBonus);
          if (eff.armorBreakTurns) t.monster.status.armorBreak = Math.max(t.monster.status.armorBreak, eff.armorBreakTurns);
          const res = damageMonster(state, t, rawDmg, 'skill', eff.pierce ?? 'half', wasHidden);
          if (wasHidden && !res.killed && t.monster) {
            t.monster.ambushedThisTurn = true;
          }
          hits++;
        }
      }
      addLog(state, `释放【${rm.shortName}·${tpl.icon}${tpl.name}】轰击十字区域，命中 ${hits} 只怪物（未翻出潜怪触发双倍偷袭且本回合不反击）！`, 'skill');
    }
  } else {
    // Non-targeted AOE, Self-Buff, or Neutral Scouting/Utility (always consumes 1 turn!)
    state.player.mp -= tpl.cost;
    eq.currentCd = tpl.cooldown;
    if (eff.selfHpCost) state.player.hp -= eff.selfHpCost;

    if (eff.mode === 'scout_boss') {
      let bossTile: Tile | null = null;
      for (let r = 0; r < state.rows; r++) {
        for (let c = 0; c < state.cols; c++) {
          const t = state.grid[r][c];
          if (t.content === 'monster' && t.monster && t.monster.isBoss && t.monster.hp > 0) {
            bossTile = t;
          }
        }
      }
      if (rm.rank >= 4) state.player.shield += 10;
      if (!bossTile) {
        addLog(state, `🧭 【寻龙罗盘】：本层 Boss 已被击败！`, 'info');
      } else if (bossTile.revealed) {
        addLog(state, `🧭 【寻龙罗盘】：Boss 已显露在 (${bossTile.row + 1},${bossTile.col + 1})。`, 'info');
      } else {
        bossTile.scoutMark = 'boss';
        addFloat(state, bossTile.row, bossTile.col, '👑 Boss在此!', '#ffd166');
        addLog(
          state,
          `🧭 【寻龙罗盘】锁定本层守关 Boss 位于 (${bossTile.row + 1},${bossTile.col + 1})（已标记👑）！`,
          'skill'
        );
      }
    } else if (eff.mode === 'scout_treasure') {
      let marked = 0;
      for (let r = 0; r < state.rows; r++) {
        for (let c = 0; c < state.cols; c++) {
          const t = state.grid[r][c];
          if (!t.revealed && (t.content === 'chest' || t.content === 'key' || t.content === 'spring')) {
            t.scoutMark = 'treasure';
            marked++;
          }
        }
      }
      addLog(state, `🗝️ 【寻宝罗盘】标记了本层 ${marked} 处未翻开的宝箱/钥匙/圣泉位置！`, 'skill');
    } else if (eff.mode === 'smoke_bomb') {
      const delay = rm.rank >= 3 ? 2 : 1;
      const monsters = getRevealedMonsters(state);
      for (const { monster } of monsters) {
        monster.countdown += delay;
        monster.status.weakened = Math.max(monster.status.weakened, 2);
      }
      addLog(state, `💨 【遗迹烟雾弹】使全场 ${monsters.length} 只怪物倒计时 +${delay} 并虚弱 2 轮！`, 'skill');
    } else if (eff.mode === 'recharge') {
      const mp = Math.round(2 + rm.rank * 0.8);
      const cdCut = rm.rank >= 3 ? 2 : 1;
      gainMp(state, mp);
      for (const sk of state.player.activeSkills) {
        if (sk.uid !== eq.uid && (sk.currentCd ?? 0) > 0) {
          sk.currentCd = Math.max(0, (sk.currentCd ?? 0) - cdCut);
        }
      }
      addLog(state, `⏳ 【战术调息】回复 +${mp} 魔力，其他技能冷却 -${cdCut} 回合！`, 'skill');
    } else {
      if (eff.shieldFlat) {
        const defMult = eff.defShieldBase ? (rm.rank <= 1 ? 1 : rm.rank <= 3 ? 2 : 3) : 0;
        state.player.shield += Math.round(eff.shieldFlat * rm.flatBonus) + def * defMult;
      }
      if (eff.healFlat) {
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + Math.round(eff.healFlat * rm.flatBonus));
      }
      if (eff.mpGain) gainMp(state, eff.mpGain);
      if (eff.guard) state.player.guardTurns = Math.max(state.player.guardTurns, 1);
      if (eff.sanctuary) state.player.sanctuaryTurns = Math.max(state.player.sanctuaryTurns, 1);
      if (eff.iceBarrier) state.player.iceBarrierTurns = Math.max(state.player.iceBarrierTurns, 2);
      if (eff.immortal) state.player.immortalShieldReady = true;
      if (eff.atkBuffBase) {
        state.player.furyBuffTurns = 3;
        state.player.furyAtkBonus = Math.round(eff.atkBuffBase * rm.utilityMult);
      }
      if (eff.nextSpellBonusBase) {
        state.player.nextSpellBonus += Math.round(eff.nextSpellBonusBase * rm.flatBonus);
      }

      if (eff.mode === 'aoe_dmg') {
        const f = computeAtkFormula(eq.rarity, eff.baseFlat ?? 2, eff.ratioScale ?? 0.8);
        const rawDmg = Math.round(atk * f.ratio + f.flat + spellBonus);
        consumedSpellBonus = true;
        const meleeSet = eff.isRanged ? null : getMeleeReachableMonsterKeys(state);
        const monsters = getRevealedMonsters(state).filter(
          ({ tile }) => meleeSet === null || meleeSet.has(tileKey(tile.row, tile.col))
        );
        for (const { tile, monster } of monsters) {
          if (eff.freezeTurns) {
            const ft = rm.rank >= 3 ? eff.freezeTurns + 1 : eff.freezeTurns;
            monster.status.frozen = Math.max(monster.status.frozen, ft);
          }
          if (eff.burnStacks) monster.status.burn += eff.burnStacks;
          if (eff.poisonStacks) monster.status.poison += Math.round(eff.poisonStacks * rm.flatBonus);
          if (eff.weakenTurns) monster.status.weakened = Math.max(monster.status.weakened, eff.weakenTurns);
          if (eff.delayCd) monster.countdown += eff.delayCd;
          if ((eff.baseFlat ?? 0) > 0) {
            damageMonster(state, tile, rawDmg, 'skill', eff.pierce ?? 'none');
          }
        }
        if (eff.poisonStacks) {
          triggerPoisonOnAll(state, '瘟疫爆发');
        }
        addLog(state, `释放【${rm.shortName}·${tpl.icon}${tpl.name}】覆盖 ${monsters.length} 只怪物！`, 'skill');
      } else {
        addLog(state, `释放【${rm.shortName}·${tpl.icon}${tpl.name}】（耗 1 回合）！`, 'skill');
      }
    }
  }

  if (consumedSpellBonus && spellBonus > 0) state.player.nextSpellBonus = 0;
  if (eff.isHealOrShield) triggerHealSmitePassives(state);
  triggerSkillCastPassives(state);

  if (!skipRoundTick) {
    advanceRound(state, eq.uid);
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
      addLog(state, `[修改器] 获得 +${val} 把钥匙！`, 'system');
      break;
    case 'add_ep':
      addLog(state, `[修改器] 获得 +${val} 探索经验！`, 'system');
      gainXp(state, val);
      break;
    case 'add_atk':
      state.player.atk += val;
      addLog(state, `[修改器] 攻击力 +${val}！`, 'system');
      break;
    case 'add_def':
      state.player.def += val;
      addLog(state, `[修改器] 防御力 +${val}！`, 'system');
      break;
    case 'kill_all_monsters': {
      let count = 0;
      for (let r = 0; r < state.rows; r++) {
        for (let c = 0; c < state.cols; c++) {
          const t = state.grid[r][c];
          if (t.content === 'monster' && t.monster && t.monster.hp > 0) {
            t.revealed = true;
            damageMonster(state, t, 99999, 'skill', 'full');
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
      addLog(state, `[修改器] 立刻提升 ${val} 级！`, 'system');
      for (let i = 0; i < val; i++) {
        gainXp(state, state.player.xpToNext - state.player.xp);
      }
      break;
    case 'grant_skill_chest':
      state.chestsOpened++;
      openSkillChestForPlayer(state, 2.5);
      addLog(state, `[修改器] 立刻开启 1 个职业技能宝箱！`, 'system');
      break;
  }
}
