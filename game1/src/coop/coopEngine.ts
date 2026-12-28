import { getActiveBalanceConfig } from '../core/balance';
import { getNextRarity, getRarityMeta, RARITIES, rollRarity } from '../core/rarity';
import {
  ACTIVE_HOTKEYS,
  MAX_ACTIVE_SKILLS,
  MAX_PASSIVE_SKILLS,
  MAX_SKILL_BAG,
  tileKey,
} from '../core/engine';
import type {
  BalanceConfig,
  DifficultyId,
  LevelUpChoice,
  MonsterEntity,
  RarityId,
  RoleId,
  SkillInstance,
  StatBoostKind,
  Tile,
} from '../core/types';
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
import {
  COOP_STATE_VERSION,
  type CoopAction,
  type CoopGameState,
  type CoopHeroState,
} from './coopTypes';

export { ACTIVE_HOTKEYS, MAX_ACTIVE_SKILLS, MAX_PASSIVE_SKILLS, MAX_SKILL_BAG, tileKey };

const DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

const PLAYER_BADGE_COLORS = ['#e06d44', '#4ea8ff', '#52d17a'];

export interface CoopActionResult {
  ok: boolean;
  sound?: 'flip' | 'hit' | 'skill' | 'loot' | 'descend' | 'locked' | 'error';
  message?: string;
}

function addLog(
  state: CoopGameState,
  text: string,
  tone: 'info' | 'player' | 'enemy' | 'loot' | 'skill' | 'system' = 'info'
): void {
  state.logs.unshift({ id: state.nextLogId++, turn: state.round, text, tone });
  if (state.logs.length > 60) state.logs.length = 60;
}

function addFloat(state: CoopGameState, row: number, col: number, text: string, color: string): void {
  state.recentEvents.push({ row, col, text, color });
}

function clearRecentEvents(state: CoopGameState): void {
  state.recentEvents = [];
}

function nextUid(state: CoopGameState, prefix: string): string {
  return `${prefix}_${state.nextLogId++}_${state.round}`;
}

export function getHeroById(state: CoopGameState, playerId: string): CoopHeroState | undefined {
  return state.players.find((p) => p.playerId === playerId);
}

export function getActiveHero(state: CoopGameState): CoopHeroState {
  return state.players[state.activePlayerIndex] ?? state.players[0];
}

export function hasHeroBlockingModal(hero: CoopHeroState): boolean {
  return (
    hero.pendingBagOverflow !== null ||
    hero.pendingSynthesis !== null ||
    hero.pendingChestSkill !== null ||
    hero.pendingLevelChoices !== null
  );
}

function getHeroPassives(
  hero: CoopHeroState,
  hook: PassiveSkillEffect['hook']
): Array<{ inst: SkillInstance; baseValue: number; utilityMult: number }> {
  const out: Array<{ inst: SkillInstance; baseValue: number; utilityMult: number }> = [];
  for (const inst of hero.passiveSkills) {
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

function getTeamPassives(
  state: CoopGameState,
  hook: PassiveSkillEffect['hook']
): Array<{ hero: CoopHeroState; inst: SkillInstance; baseValue: number; utilityMult: number }> {
  const out: Array<{ hero: CoopHeroState; inst: SkillInstance; baseValue: number; utilityMult: number }> = [];
  for (const h of state.players) {
    if (h.downed) continue;
    for (const p of getHeroPassives(h, hook)) {
      out.push({ hero: h, ...p });
    }
  }
  return out;
}

export function getCoopHeroEffectiveAtk(hero: CoopHeroState): number {
  let atk = hero.atk + (hero.furyBuffTurns > 0 ? hero.furyAtkBonus : 0);
  for (const p of getHeroPassives(hero, 'flat_atk')) {
    atk += Math.max(1, Math.round(p.baseValue * p.utilityMult));
  }
  if (hero.hp < hero.maxHp * 0.6) {
    for (const p of getHeroPassives(hero, 'low_hp_atk')) {
      atk += Math.round(p.baseValue * p.utilityMult);
    }
  }
  return atk;
}

export function getCoopHeroEffectiveDef(hero: CoopHeroState): number {
  let def = hero.def;
  for (const p of getHeroPassives(hero, 'flat_def')) {
    def += Math.max(1, Math.round(p.baseValue * p.utilityMult));
  }
  for (const p of getHeroPassives(hero, 'arcane_shell')) {
    def += Math.max(1, Math.round(p.baseValue * p.utilityMult));
  }
  return def;
}

export function computeCoopReach(state: CoopGameState): {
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

export function getCoopLockedTileKeys(state: CoopGameState): Set<string> {
  const locked = new Set<string>();
  const meleeSet = computeCoopReach(state).meleeMonsters;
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
          if (nr >= 0 && nr < state.rows && nc >= 0 && nc < state.cols && !state.grid[nr][nc].revealed) {
            locked.add(tileKey(nr, nc));
          }
        }
      }
    }
  }
  return locked;
}

export function canCoopHeroTargetTile(
  state: CoopGameState,
  hero: CoopHeroState,
  slotIndex: number,
  row: number,
  col: number
): boolean {
  const eq = hero.activeSkills[slotIndex];
  if (!eq) return false;
  const tpl = getSkillTemplate(eq.skillId);
  const eff = tpl.active;
  if (!eff || tpl.targetType === 'none') return false;

  const tile = state.grid[row]?.[col];
  if (!tile) return false;

  const isRanged = eff.isRanged === true;
  const k = tileKey(row, col);

  if (tpl.targetType === 'any_tile') {
    if (eff.mode === 'safe_pickaxe') return !tile.revealed;
    if (isRanged) return true;
    const reach = computeCoopReach(state);
    return reach.walkable.has(k) || reach.meleeMonsters.has(k) || reach.adjacentCovered.has(k);
  }

  if (tile.revealed) {
    if (tile.content !== 'monster' || !tile.monster || tile.monster.hp <= 0) return false;
    if (isRanged) return true;
    return computeCoopReach(state).meleeMonsters.has(k);
  }

  if (!eff.canBlindCast) return false;
  if (isRanged) return true;
  return computeCoopReach(state).adjacentCovered.has(k);
}

export function getCoopActiveClueDistance(state: CoopGameState, tile: Tile): number | null {
  if (!tile.revealed || tile.content !== 'empty' || !tile.hasClue) return null;
  if (tile.clueDistance === undefined || !tile.clueTargets || tile.clueTargets.length === 0) return null;
  const stillHidden = tile.clueTargets.some(({ row, col }) => {
    const t = state.grid[row]?.[col];
    return t && !t.revealed && t.content === 'monster' && t.monster && t.monster.hp > 0;
  });
  return stillHidden ? tile.clueDistance : null;
}

function captureOneTimeClue(state: CoopGameState, tile: Tile): number | null {
  let minDist = Infinity;
  const targets: Array<{ row: number; col: number }> = [];
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const t = state.grid[r][c];
      if (!t.revealed && t.content === 'monster' && t.monster && t.monster.hp > 0) {
        const d = Math.abs(r - tile.row) + Math.abs(c - tile.col);
        if (d < minDist) {
          minDist = d;
          targets.length = 0;
          targets.push({ row: r, col: c });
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

function getRevealedMonsters(state: CoopGameState): Array<{ tile: Tile; monster: MonsterEntity }> {
  const out: Array<{ tile: Tile; monster: MonsterEntity }> = [];
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const tile = state.grid[r][c];
      if (tile.revealed && tile.content === 'monster' && tile.monster && tile.monster.hp > 0) {
        out.push({ tile, monster: tile.monster });
      }
    }
  }
  return out;
}

function countAliveMonsters(state: CoopGameState): number {
  let count = 0;
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const t = state.grid[r][c];
      if (t.content === 'monster' && t.monster && t.monster.hp > 0) count++;
    }
  }
  return count;
}

function buildCoopFloorConfig(base: BalanceConfig, playerCount: number): BalanceConfig {
  const hpScale = playerCount >= 3 ? 1.68 : 1.32;
  const extraMobs = playerCount >= 3 ? 4 : 2;
  return {
    ...base,
    chestsPerFloor: Math.max(base.chestsPerFloor, playerCount),
    baseMonstersPerFloor: base.baseMonstersPerFloor + extraMobs,
    monsterHpMult: Number((base.monsterHpMult * hpScale).toFixed(2)),
    bossHpMult: Number((base.bossHpMult * hpScale).toFixed(2)),
  };
}

export function createCoopRun(
  roster: Array<{ playerId: string; name: string; roleId: RoleId }>,
  mapId: string,
  customSeed: string,
  difficulty: DifficultyId,
  slotId?: string
): CoopGameState {
  const baseConfig = getActiveBalanceConfig();
  const coopConfig = buildCoopFloorConfig(baseConfig, roster.length);
  const theme = getMapTheme(mapId);
  const seed = customSeed.trim() || generateRandomSeed();

  const { rows, cols, entranceRow, entranceCol, grid } = generateFloorGrid(
    theme,
    'coop',
    1,
    seed,
    coopConfig
  );

  const players: CoopHeroState[] = roster.map((m, idx) => {
    const roleMeta = getRoleMeta(m.roleId);
    const stats = getRoleBaseStats(m.roleId);
    return {
      playerId: m.playerId,
      name: m.name.trim() || `玩家${idx + 1}`,
      badgeColor: PLAYER_BADGE_COLORS[idx % PLAYER_BADGE_COLORS.length],
      downed: false,
      tauntTurns: 0,
      roleId: m.roleId,
      level: 1,
      xp: 0,
      xpToNext: baseConfig.baseXpToLevel,
      hp: stats.baseHp,
      maxHp: stats.baseHp,
      shield: 0,
      atk: stats.baseAtk,
      def: stats.baseDef,
      mp: Math.min(stats.baseMaxMp, 4),
      maxMp: stats.baseMaxMp,
      activeSkills: [{ uid: `${m.playerId}_starter_0`, skillId: roleMeta.starterSkillId, rarity: 'white', currentCd: 0 }],
      passiveSkills: [],
      skillBag: [],
      guardTurns: 0,
      furyBuffTurns: 0,
      furyAtkBonus: 0,
      sanctuaryTurns: 0,
      iceBarrierTurns: 0,
      nextSpellBonus: 0,
      immortalShieldReady: false,
      swiftKillCounter: 0,
      pendingLevelUps: 0,
      pendingLevelChoices: null,
      pendingLevelIsMilestone: false,
      pendingChestSkill: null,
      pendingSynthesis: null,
      pendingBagOverflow: null,
    };
  });

  const state: CoopGameState = {
    version: COOP_STATE_VERSION,
    slotId: slotId ?? `coop_${Date.now()}_${seed}`,
    seed,
    mapId,
    difficulty,
    floor: 1,
    maxFloors: baseConfig.maxFloors,
    rows,
    cols,
    entranceRow,
    entranceCol,
    round: 1,
    activePlayerIndex: 0,
    actedPlayerIdsThisRound: [],
    justCastSkillUidsThisRound: [],
    keys: 0,
    exitUnlocked: false,
    status: 'playing',
    players,
    grid,
    logs: [],
    nextLogId: 1,
    monstersDefeated: 0,
    tilesFlipped: 0,
    chestsOpened: 0,
    synthesesDone: 0,
    recentEvents: [],
  };

  const partyDesc = players.map((p) => `${p.name}(${getRoleMeta(p.roleId).name})`).join(' + ');
  addLog(
    state,
    `🤝 ${players.length} 人联机小队【${partyDesc}】踏入【${theme.name}】第 1/${state.maxFloors} 层（${rows}×${cols} 大神庙）！`,
    'system'
  );
  addLog(
    state,
    `联机协作规则：全员依次各行动 1 次后结算怪物回合；战士护盾可嘲讽承伤，牧师治疗可救助/复活队友，宝箱掉落开启者职业技能！`,
    'info'
  );
  return state;
}

function gainHeroMp(hero: CoopHeroState, amount: number): void {
  hero.mp = Math.min(hero.maxMp, hero.mp + amount);
}

function makeSingleStatChoice(rarity: RarityId, statKind: StatBoostKind, choiceId: string): LevelUpChoice {
  const rank = RARITIES[rarity].rank;
  if (statKind === 'atk') {
    const val = [1, 2, 3, 4, 6, 8][rank];
    return {
      choiceId,
      kind: 'stat_boost',
      rarity,
      statKind,
      statAmount: val,
      title: `攻击强化 +${val}`,
      subtitle: '单属性成长 · 攻击',
      description: `永久提升攻击力 +${val}（提升普攻与高阶技能倍率基数）。`,
      icon: '⚔️',
    };
  }
  if (statKind === 'def') {
    const val = [1, 1, 2, 2, 3, 4][rank];
    return {
      choiceId,
      kind: 'stat_boost',
      rarity,
      statKind,
      statAmount: val,
      title: `护甲强化 +${val}`,
      subtitle: '单属性成长 · 防御',
      description: `永久提升防御力 +${val}，直接减免每次受击伤害。`,
      icon: '🛡️',
    };
  }
  if (statKind === 'maxHp') {
    const val = [8, 13, 19, 27, 38, 52][rank];
    return {
      choiceId,
      kind: 'stat_boost',
      rarity,
      statKind,
      statAmount: val,
      title: `生命强化 +${val}`,
      subtitle: '单属性成长 · 生命上限',
      description: `永久提升生命上限 +${val} 并立即回复等量生命。`,
      icon: '❤️',
    };
  }
  const val = [1, 2, 2, 3, 4, 5][rank];
  return {
    choiceId,
    kind: 'stat_boost',
    rarity,
    statKind,
    statAmount: val,
    title: `魔力强化 +${val}`,
    subtitle: '单属性成长 · 魔力上限',
    description: `永久提升魔力上限 +${val} 并立即回复等量魔力。`,
    icon: '⚡',
  };
}

function ensureHeroLevelChoices(state: CoopGameState, hero: CoopHeroState): void {
  if (hero.pendingLevelChoices || hero.pendingLevelUps <= 0 || state.status !== 'playing') return;

  const config = getActiveBalanceConfig();
  const milestoneLevel = hero.level - hero.pendingLevelUps + 1;
  const isMilestone = milestoneLevel % 5 === 0;
  const extraStageBonus = isMilestone ? 1.8 : 0;

  const rng = new SeededRNG(
    `${state.seed}::coop_lv::${hero.playerId}::${milestoneLevel}::F${state.floor}::R${state.round}`
  );
  const actives = getRoleSkillPool(hero.roleId, 'active');
  const passives = getRoleSkillPool(hero.roleId, 'passive');

  const slotKinds: Array<'stat_boost' | 'new_active' | 'new_passive'> = isMilestone
    ? ['new_active', 'new_passive', rng.next() < 0.55 ? 'new_active' : 'new_passive']
    : ['stat_boost', rng.next() < 0.55 ? 'new_active' : 'new_passive', rng.next() < 0.5 ? 'stat_boost' : 'new_passive'];

  const usedKeys = new Set<string>();
  const statPool: StatBoostKind[] = ['atk', 'def', 'maxHp', 'maxMp'];
  const choices: LevelUpChoice[] = [];

  for (let i = 0; i < 3; i++) {
    const want = slotKinds[i];
    if (want === 'stat_boost') {
      const avail = statPool.filter((s) => !usedKeys.has(`stat:${s}`));
      const statKind = rng.pick(avail.length > 0 ? avail : statPool);
      usedKeys.add(`stat:${statKind}`);
      const rarity = rollRarity(rng, milestoneLevel, state.floor, config, extraStageBonus);
      choices.push(makeSingleStatChoice(rarity, statKind, `cc_${state.nextLogId++}_${i}`));
    } else {
      const rarity = rollRarity(rng, milestoneLevel, state.floor, config, extraStageBonus);
      const rarityRank = RARITIES[rarity].rank;
      const pool = (want === 'new_active' ? actives : passives).filter(
        (s) => !usedKeys.has(`skill:${s.id}`) && (s.minRarity === undefined || RARITIES[s.minRarity].rank <= rarityRank)
      );
      const fallback = (want === 'new_active' ? actives : passives).filter((s) => !usedKeys.has(`skill:${s.id}`));
      const tpl = rng.pick(pool.length > 0 ? pool : fallback);
      usedKeys.add(`skill:${tpl.id}`);
      const alreadyEquipped =
        want === 'new_active'
          ? hero.activeSkills.some((s) => s.skillId === tpl.id)
          : hero.passiveSkills.some((s) => s.skillId === tpl.id);
      choices.push({
        choiceId: `cc_${state.nextLogId++}_${i}`,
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

  hero.pendingLevelChoices = choices;
  hero.pendingLevelIsMilestone = isMilestone;
}

function gainHeroXp(state: CoopGameState, hero: CoopHeroState, amount: number): void {
  if (amount <= 0) return;
  const config = getActiveBalanceConfig();
  let pctBonus = 0;
  for (const p of getHeroPassives(hero, 'xp_percent')) {
    pctBonus += Math.round(p.baseValue * p.utilityMult);
  }
  const finalAmt = Math.max(1, Math.round(amount * (1 + pctBonus / 100)));
  hero.xp += finalAmt;

  while (hero.xp >= hero.xpToNext) {
    hero.xp -= hero.xpToNext;
    hero.level += 1;
    hero.xpToNext = Math.max(14, Math.round(config.baseXpToLevel + (hero.level - 1) * config.xpStepPerLevel));
    hero.pendingLevelUps += 1;
    if (!hero.downed) {
      hero.hp = Math.min(hero.maxHp, hero.hp + 4);
      gainHeroMp(hero, 1);
    }
    addLog(state, `✨ ${hero.name} 升级至 Lv.${hero.level}！`, 'system');
  }
  ensureHeroLevelChoices(state, hero);
}

function gainPartyXp(state: CoopGameState, amount: number): void {
  for (const h of state.players) {
    if (!h.downed) gainHeroXp(state, h, amount);
  }
}

function applyTeamHiddenMobSight(state: CoopGameState): void {
  const sights = getTeamPassives(state, 'reveal_hidden_mobs');
  if (sights.length === 0) return;
  let wantCount = 0;
  for (const p of sights) wantCount += PROBE_REVEAL_COUNTS[p.inst.rarity];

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

  const rng = new SeededRNG(`${state.seed}::coop_sight::F${state.floor}::R${state.round}`);
  rng.shuffle(hiddenMobs);
  const picked = hiddenMobs.slice(0, toMark);
  for (const t of picked) t.scoutMark = 'monster';
  addLog(state, `👁️ 队伍被动【探查】生效：已为全队透视标记 ${picked.length} 只未翻开小怪！`, 'skill');
}

function acquireHeroSkill(
  state: CoopGameState,
  hero: CoopHeroState,
  skillId: string,
  rarity: RarityId,
  source: 'levelup' | 'chest' | 'synthesis'
): boolean {
  const tpl = getSkillTemplate(skillId);
  const rm = getRarityMeta(rarity);
  const bar = tpl.kind === 'active' ? hero.activeSkills : hero.passiveSkills;
  const maxBar = tpl.kind === 'active' ? MAX_ACTIVE_SKILLS : MAX_PASSIVE_SKILLS;
  const hasSame = bar.some((s) => s.skillId === skillId);

  if (bar.length < maxBar && !hasSame) {
    bar.push({ uid: nextUid(state, `${hero.playerId}_sk`), skillId, rarity, currentCd: 0 });
    addLog(state, `${hero.name} 装备了【${rm.shortName}·${tpl.name}】！`, 'skill');
    if (tpl.passive?.hook === 'reveal_hidden_mobs') applyTeamHiddenMobSight(state);
    return true;
  }

  if (hero.skillBag.length < MAX_SKILL_BAG) {
    hero.skillBag.push({ uid: nextUid(state, `${hero.playerId}_sk`), skillId, rarity, currentCd: 0 });
    addLog(state, `${hero.name} 将【${rm.shortName}·${tpl.name}】收入技能背包。`, 'loot');
    return true;
  }

  hero.pendingBagOverflow = { source, skillId, rarity, kind: tpl.kind };
  return false;
}

function triggerPoisonOnAll(state: CoopGameState, actor: CoopHeroState, reason: string, extraBonus = 0): void {
  const monsters = getRevealedMonsters(state);
  for (const { tile, monster } of monsters) {
    if (monster.status.poison > 0) {
      const dmg = monster.status.poison + extraBonus;
      damageMonsterCoop(state, actor, tile, dmg, 'poison', 'full');
    }
  }
  if (monsters.some((m) => m.monster.status.poison > 0)) {
    addLog(state, `${reason}，全场中毒怪物结算毒伤！`, 'skill');
  }
}

function revealAllRemainingAfterClear(state: CoopGameState): void {
  let revealedCount = 0;
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const t = state.grid[r][c];
      if (!t.revealed) {
        t.revealed = true;
        t.scoutMark = undefined;
        revealedCount++;
        if (t.content === 'empty') {
          t.collected = true;
          t.hasClue = false;
          if (t.epAmount && t.epAmount > 0) gainPartyXp(state, t.epAmount);
        }
      }
    }
  }
  if (revealedCount > 0) {
    addLog(state, `✨ 本层怪物已全部肃清！自动翻开剩余 ${revealedCount} 块石板！`, 'system');
  }
}

function damageMonsterCoop(
  state: CoopGameState,
  actor: CoopHeroState,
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
  if (m.status.armorBreak > 0 && source !== 'poison' && source !== 'burn') mult *= 1.3;
  if (m.status.frozen > 0 && (source === 'basic' || source === 'skill')) {
    for (const p of getHeroPassives(actor, 'frost_shatter')) {
      mult *= 1 + (p.baseValue * p.utilityMult) / 100;
    }
  }
  if (source === 'basic' || source === 'skill') {
    const crits = getHeroPassives(actor, 'crit_chance');
    if (crits.length > 0) {
      const chance = Math.min(65, crits.reduce((s, p) => s + Math.round(p.baseValue * p.utilityMult), 0));
      const rng = new SeededRNG(`${state.seed}::ccrit::R${state.round}::${tile.row}_${tile.col}::${state.nextLogId}`);
      if (rng.next() * 100 < chance) mult *= 1.6;
    }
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

    let actorExtraXp = 0;
    for (const p of getHeroPassives(actor, 'kill_xp')) {
      actorExtraXp += Math.round(p.baseValue * p.utilityMult);
    }
    addLog(state, `${actor.name} 击败 ${m.isBoss ? '【Boss】' : ''}${m.name}，全队共享 +${m.epReward} 经验！`, 'loot');

    for (const p of getHeroPassives(actor, 'kill_heal')) {
      actor.hp = Math.min(actor.maxHp, actor.hp + Math.round(p.baseValue * p.utilityMult));
    }
    for (const p of getHeroPassives(actor, 'kill_soul')) {
      actor.hp = Math.min(actor.maxHp, actor.hp + Math.round(p.baseValue * p.utilityMult));
      gainHeroMp(actor, 1);
    }

    const swiftPassives = getHeroPassives(actor, 'kill_cd_reduce');
    if (swiftPassives.length > 0) {
      actor.swiftKillCounter = (actor.swiftKillCounter ?? 0) + 1;
      for (const p of swiftPassives) {
        const rule = SWIFT_CD_RULES[p.inst.rarity];
        if (actor.swiftKillCounter % rule.killsNeeded === 0) {
          if (rule.resetAll) {
            for (const sk of actor.activeSkills) sk.currentCd = 0;
            for (const sk of actor.skillBag) sk.currentCd = 0;
            addLog(state, `⏱️ ${actor.name} 被动【迅捷】触发：全主动技能刷新冷却！`, 'skill');
          } else {
            for (const sk of actor.activeSkills) {
              if ((sk.currentCd ?? 0) > 0) sk.currentCd = Math.max(0, (sk.currentCd ?? 0) - rule.cdReduce);
            }
            addLog(state, `⏱️ ${actor.name} 被动【迅捷】触发：主动技能冷却 -${rule.cdReduce}！`, 'skill');
          }
        }
      }
    }

    if (hadBurn && getHeroPassives(actor, 'ember_mana').length > 0) {
      gainHeroMp(actor, 2);
    }

    if (m.isBoss) {
      state.exitUnlocked = true;
      addLog(state, `🚪 本层守关 Boss 已被全队击败，下层石门封印已解除！`, 'system');
    }

    if (m.dropsKey) {
      state.keys += 1;
      addFloat(state, tile.row, tile.col, '+1 钥匙 🔑', '#ffd166');
      addLog(state, `首领固定掉落【共享宝箱钥匙 ×1】（当前持有 ${state.keys} 把）！`, 'loot');
    }

    tile.content = 'empty';
    tile.monster = undefined;
    tile.collected = true;
    tile.hasClue = false;

    if (savedPoison > 0 && getHeroPassives(actor, 'poison_spread').length > 0) {
      const others = getRevealedMonsters(state);
      if (others.length > 0) {
        const nextT = others[state.round % others.length];
        nextT.monster.status.poison += savedPoison;
        addFloat(state, nextT.tile.row, nextT.tile.col, `传染+${savedPoison}☠️`, '#80ed99');
      }
    }

    gainPartyXp(state, m.epReward);
    if (actorExtraXp > 0 && !actor.downed) gainHeroXp(state, actor, actorExtraXp);

    if (countAliveMonsters(state) === 0) {
      revealAllRemainingAfterClear(state);
    }

    return { killed: true, dealt: dmg };
  }

  return { killed: false, dealt: dmg };
}

function revealTileCoop(state: CoopGameState, actor: CoopHeroState, tile: Tile, fromEffect = false): void {
  if (tile.revealed) return;
  tile.revealed = true;
  state.tilesFlipped++;

  let mpGain = 1;
  for (const p of getHeroPassives(actor, 'flip_mp')) {
    mpGain += getRarityMeta(p.inst.rarity).rank >= 4 ? 2 : 1;
  }
  gainHeroMp(actor, mpGain);

  if (tile.content === 'empty') {
    tile.collected = true;
    tile.scoutMark = undefined;
    if (tile.epAmount && tile.epAmount > 0) {
      addFloat(state, tile.row, tile.col, `+${tile.epAmount} 经验`, '#e9c46a');
      gainPartyXp(state, tile.epAmount);
    }
    if (!tile.hasClue) {
      const extraClues = getTeamPassives(state, 'extra_clues');
      if (extraClues.length > 0) {
        const extraPct = Math.min(100, extraClues.reduce((s, p) => s + SENSE_CLUE_BONUS_PCT[p.inst.rarity], 0));
        const baseP = Math.max(0, Math.min(0.99, getActiveBalanceConfig().emptyClueChance));
        const condProb = Math.min(1, (extraPct / 100) / Math.max(0.01, 1 - baseP));
        const rng = new SeededRNG(`${state.seed}::cxclue::F${state.floor}::${tile.row}_${tile.col}`);
        if (rng.next() < condProb) tile.hasClue = true;
      }
    }
    if (tile.hasClue) {
      const dist = captureOneTimeClue(state, tile);
      if (dist !== null) {
        addLog(state, `空白石板亮起感应符文：最近隐藏怪物距此 ${dist} 格。`, 'info');
      }
    }
  } else {
    tile.scoutMark = undefined;
  }

  if (tile.content === 'monster' && tile.monster) {
    if (getTeamPassives(state, 'chill_aura').length > 0) {
      tile.monster.countdown += 1;
    }
    addLog(
      state,
      `${actor.name} 翻出${tile.monster.isBoss ? '【本层 Boss】' : ''} ${tile.monster.name}（血 ${tile.monster.hp} / 攻 ${tile.monster.atk} / 防 ${tile.monster.def}）`,
      'enemy'
    );
  } else if (tile.content === 'pit') {
    addFloat(state, tile.row, tile.col, '🕳️ 深坑!', '#9c8c78');
    addLog(state, `${actor.name} 翻出【深坑障碍】，小队必须绕路探索！`, 'info');
  } else if (tile.content === 'chest') {
    addLog(state, `发现技能宝箱！谁开启就会掉落谁的职业技能。`, 'loot');
  } else if (tile.content === 'key') {
    addLog(state, `发现共享【宝箱钥匙】！`, 'loot');
  } else if (tile.content === 'spring') {
    addLog(state, `发现神庙圣泉！饮用可回复全队生命与魔力。`, 'loot');
  } else if (tile.content === 'exit') {
    addLog(state, state.exitUnlocked ? `发现已解封的下层石门！` : `发现下层石门，需先击败 Boss 解封。`, 'system');
  }

  const flipPoisons = getHeroPassives(actor, 'flip_poison');
  if (flipPoisons.length > 0) {
    const bonus = flipPoisons.reduce((s, p) => s + Math.max(0, Math.round((p.utilityMult - 1) * 1.5)), 0);
    triggerPoisonOnAll(state, actor, fromEffect ? `${actor.name} 震开石板触发蚀骨` : `${actor.name} 翻板触发蚀骨`, bonus);
  }
}

function pickMonsterTargetHero(state: CoopGameState, monsterIdx: number): CoopHeroState | null {
  const alive = state.players.filter((p) => !p.downed);
  if (alive.length === 0) return null;

  // 1. Taunting hero (Warrior guard/taunt) always draws aggro!
  const taunter = alive.find((p) => p.tauntTurns > 0);
  if (taunter) return taunter;

  // 2. Shielded Warrior naturally fronts for teammates
  const shieldedTank = alive.find((p) => p.roleId === 'warrior' && p.shield > 0);
  if (shieldedTank) return shieldedTank;

  // 3. Otherwise rotate fairly across alive heroes
  return alive[(state.round + monsterIdx) % alive.length];
}

function executeMonsterAttackOnHero(
  state: CoopGameState,
  tile: Tile,
  monster: MonsterEntity,
  target: CoopHeroState,
  isAmbush = false
): void {
  if (target.downed) return;
  let incoming = monster.atk;
  if (monster.status.weakened > 0) incoming = Math.max(1, Math.round(incoming * 0.65));
  if (target.sanctuaryTurns > 0) incoming = Math.max(1, Math.round(incoming * 0.5));
  if (target.guardTurns > 0) incoming = Math.max(1, Math.round(incoming * 0.5));

  const effDef = getCoopHeroEffectiveDef(target);
  const baseAfterDef = Math.max(1, incoming - effDef);
  const afterDef = isAmbush ? baseAfterDef * 2 : baseAfterDef;
  const hadShield = target.shield > 0;

  let hpLoss = afterDef;
  if (target.shield > 0) {
    const absorbed = Math.min(target.shield, hpLoss);
    target.shield -= absorbed;
    hpLoss -= absorbed;
  }

  target.hp = Math.max(0, target.hp - hpLoss);
  if (isAmbush) addFloat(state, tile.row, tile.col, `⚠️偷袭×2!`, '#ff4d6d');
  addLog(
    state,
    `${isAmbush ? '⚠️ 【怪物偷袭·双倍伤害】' : ''}${monster.name} 攻击了 ${target.name}！造成 ${afterDef} 点伤害${hpLoss < afterDef ? `（护盾吸收 ${afterDef - hpLoss}）` : ''}。`,
    'enemy'
  );

  if (target.iceBarrierTurns > 0 && monster.hp > 0) {
    monster.status.frozen = Math.max(monster.status.frozen, 1);
    addFloat(state, tile.row, tile.col, '🧊反手冻结!', '#72efdd');
  }

  if (hadShield && monster.hp > 0) {
    for (const p of getHeroPassives(target, 'thorns')) {
      const dmg = Math.round(p.baseValue * p.utilityMult) + effDef;
      damageMonsterCoop(state, target, tile, dmg, 'thorns', 'full');
    }
  }

  if (target.hp <= 0) {
    if (target.immortalShieldReady) {
      target.immortalShieldReady = false;
      target.hp = Math.max(10, Math.round(target.maxHp * 0.3));
      target.shield += 12;
      addLog(state, `🕊️ ${target.name} 触发【不朽圣契】，抵挡致命伤！`, 'skill');
      return;
    }
    target.downed = true;
    addLog(state, `💀 ${target.name} 重伤倒地！（牧师治疗技能或通过本层石门可拉起复活）`, 'system');
    if (state.players.every((p) => p.downed)) {
      state.status = 'gameover';
      addLog(state, `全队在第 ${state.floor}/${state.maxFloors} 层力竭倒下……`, 'system');
    }
  }
}

function advanceCoopRound(state: CoopGameState): void {
  if (state.status !== 'playing') return;
  state.round++;

  const justCastSet = new Set(state.justCastSkillUidsThisRound);
  for (const h of state.players) {
    for (const sk of h.activeSkills) {
      if (!justCastSet.has(sk.uid) && (sk.currentCd ?? 0) > 0) {
        sk.currentCd = Math.max(0, (sk.currentCd ?? 0) - 1);
      }
    }
    for (const sk of h.skillBag) {
      if ((sk.currentCd ?? 0) > 0) sk.currentCd = Math.max(0, (sk.currentCd ?? 0) - 1);
    }
  }

  let burnExtra = 0;
  for (const p of getTeamPassives(state, 'ember_mana')) {
    burnExtra += Math.max(1, Math.round(p.baseValue * p.utilityMult));
  }

  const meleeSet = computeCoopReach(state).meleeMonsters;
  const monsters = getRevealedMonsters(state);
  const firstAlive = state.players.find((p) => !p.downed) ?? state.players[0];

  monsters.forEach(({ tile, monster }, idx) => {
    if (state.status !== 'playing') return;
    if (monster.ambushedThisTurn) {
      monster.ambushedThisTurn = false;
      return;
    }
    if (monster.status.burn > 0 && monster.hp > 0) {
      const burnDmg = 2 + monster.status.burn * 2 + burnExtra;
      const res = damageMonsterCoop(state, firstAlive, tile, burnDmg, 'burn', 'full');
      monster.status.burn = Math.max(0, monster.status.burn - 1);
      if (res.killed) return;
    }
    if (monster.status.poison > 0 && monster.hp > 0) {
      const res = damageMonsterCoop(state, firstAlive, tile, monster.status.poison, 'poison', 'full');
      if (res.killed) return;
    }

    if (monster.actedThisTurn) {
      monster.actedThisTurn = false;
    } else if (monster.status.frozen > 0) {
      monster.status.frozen--;
      addFloat(state, tile.row, tile.col, '❄️冻结', '#72efdd');
    } else {
      monster.countdown--;
      if (monster.countdown <= 0) {
        const victim = pickMonsterTargetHero(state, idx);
        if (victim) executeMonsterAttackOnHero(state, tile, monster, victim, false);
        const engaged = meleeSet.has(tileKey(tile.row, tile.col));
        monster.countdown = engaged ? monster.maxCountdown : Math.max(4, monster.maxCountdown);
      }
    }

    if (monster.status.armorBreak > 0) monster.status.armorBreak--;
    if (monster.status.weakened > 0) monster.status.weakened--;
  });

  if (state.status === 'playing') {
    for (const h of state.players) {
      if (h.downed) continue;
      for (const p of getHeroPassives(h, 'round_shield')) {
        h.shield += Math.max(1, Math.round(p.baseValue * p.utilityMult));
      }
      for (const p of getHeroPassives(h, 'round_heal')) {
        h.hp = Math.min(h.maxHp, h.hp + Math.round(p.baseValue * p.utilityMult));
      }
      if (h.guardTurns > 0) h.guardTurns--;
      if (h.tauntTurns > 0) h.tauntTurns--;
      if (h.furyBuffTurns > 0) h.furyBuffTurns--;
      if (h.sanctuaryTurns > 0) h.sanctuaryTurns--;
      if (h.iceBarrierTurns > 0) h.iceBarrierTurns--;
    }
  }

  state.actedPlayerIdsThisRound = [];
  state.justCastSkillUidsThisRound = [];
  const nextAliveIdx = state.players.findIndex((p) => !p.downed);
  if (nextAliveIdx >= 0) state.activePlayerIndex = nextAliveIdx;
}

function finishHeroTurn(state: CoopGameState, hero: CoopHeroState, justCastSkillUid?: string): void {
  if (state.status !== 'playing') return;
  if (!state.actedPlayerIdsThisRound.includes(hero.playerId)) {
    state.actedPlayerIdsThisRound.push(hero.playerId);
  }
  if (justCastSkillUid) {
    state.justCastSkillUidsThisRound.push(justCastSkillUid);
  }

  // Find next alive hero who hasn't acted yet in this team round
  const n = state.players.length;
  for (let step = 1; step <= n; step++) {
    const idx = (state.activePlayerIndex + step) % n;
    const cand = state.players[idx];
    if (!cand.downed && !state.actedPlayerIdsThisRound.includes(cand.playerId)) {
      state.activePlayerIndex = idx;
      return;
    }
  }

  // Everyone alive has acted -> resolve monsters & start next team round!
  advanceCoopRound(state);
}

function descendCoopFloor(state: CoopGameState): CoopActionResult {
  const baseConfig = getActiveBalanceConfig();
  const coopConfig = buildCoopFloorConfig(baseConfig, state.players.length);
  const theme = getMapTheme(state.mapId);
  const nextFloor = state.floor + 1;

  if (nextFloor > state.maxFloors) {
    state.status = 'victory';
    addLog(state, `🏆 恭喜联机小队征服【${theme.name}】全部 ${state.maxFloors} 层，携手通关！`, 'system');
    return { ok: true, sound: 'descend' };
  }

  state.floor = nextFloor;
  state.exitUnlocked = false;
  const { rows, cols, entranceRow, entranceCol, grid } = generateFloorGrid(
    theme,
    'coop',
    state.floor,
    state.seed,
    coopConfig
  );
  state.rows = rows;
  state.cols = cols;
  state.entranceRow = entranceRow;
  state.entranceCol = entranceCol;
  state.grid = grid;
  state.actedPlayerIdsThisRound = [];
  state.justCastSkillUidsThisRound = [];
  state.activePlayerIndex = 0;

  for (const h of state.players) {
    if (h.downed) {
      h.downed = false;
      h.hp = Math.max(12, Math.round(h.maxHp * 0.45));
      addLog(state, `✨ ${h.name} 在新楼层苏醒复活（生命 ${h.hp}/${h.maxHp}）！`, 'loot');
    } else {
      let heal = Math.round(h.maxHp * 0.15);
      let extraMp = 0;
      for (const p of getHeroPassives(h, 'spring_boost')) {
        heal += Math.round(p.baseValue * p.utilityMult);
        extraMp += 1;
      }
      for (const p of getHeroPassives(h, 'floor_vitality')) {
        const bh = Math.round(p.baseValue * p.utilityMult);
        h.maxHp += bh;
        heal += bh;
      }
      h.hp = Math.min(h.maxHp, h.hp + heal);
      gainHeroMp(h, 2 + extraMp);
    }
    for (const sk of h.activeSkills) sk.currentCd = 0;
    for (const sk of h.skillBag) sk.currentCd = 0;
    for (const p of getHeroPassives(h, 'floor_shield')) h.shield += Math.round(p.baseValue * p.utilityMult);
    for (const p of getHeroPassives(h, 'floor_grace')) {
      h.shield += Math.round(p.baseValue * p.utilityMult);
      gainHeroMp(h, 2);
    }
    if (getHeroPassives(h, 'arcane_shell').length > 0) gainHeroMp(h, 2);
  }

  applyTeamHiddenMobSight(state);
  addLog(state, `🚪 小队步入【${theme.name}】第 ${state.floor}/${state.maxFloors} 层，全员技能冷却已重置！`, 'system');
  return { ok: true, sound: 'descend' };
}

function handleCoopClickTile(state: CoopGameState, hero: CoopHeroState, row: number, col: number): CoopActionResult {
  const tile = state.grid[row]?.[col];
  if (!tile) return { ok: false, sound: 'error' };
  if (tile.revealed && tile.content === 'pit') {
    return { ok: false, sound: 'locked', message: '深坑障碍格，无法通行，请绕路探索！' };
  }

  if (!tile.revealed) {
    const k = tileKey(row, col);
    const reach = computeCoopReach(state);
    if (!reach.adjacentCovered.has(k)) {
      return { ok: false, sound: 'locked', message: '只能探索已翻开区域相邻的石板' };
    }
    if (getCoopLockedTileKeys(state).has(k)) {
      return { ok: false, sound: 'locked', message: '被相邻怪物封锁，先清怪！' };
    }

    const wasScoutedMonster = tile.scoutMark === 'monster' || tile.scoutMark === 'boss';
    revealTileCoop(state, hero, tile, false);

    if (tile.content === 'monster' && tile.monster && tile.monster.hp > 0) {
      if (wasScoutedMonster) {
        const m = tile.monster;
        const mName = m.name;
        const atk = getCoopHeroEffectiveAtk(hero);
        for (const p of getHeroPassives(hero, 'basic_shield')) hero.shield += Math.max(1, Math.round(p.baseValue * p.utilityMult));
        if (getHeroPassives(hero, 'basic_armor_break').length > 0) m.status.armorBreak = Math.max(m.status.armorBreak, 2);
        for (const p of getHeroPassives(hero, 'basic_burn')) m.status.burn += Math.max(1, Math.round(p.baseValue * p.utilityMult));
        for (const p of getHeroPassives(hero, 'basic_poison')) m.status.poison += Math.max(1, Math.round(p.baseValue * p.utilityMult));
        const res = damageMonsterCoop(state, hero, tile, atk, 'basic', 'none', true);
        if (!res.killed && tile.monster) tile.monster.ambushedThisTurn = true;
        addLog(
          state,
          `🎯 【玩家偷袭·双倍伤害】${hero.name} 翻开已探查的 ${mName} 造成 ${res.dealt} 伤害${res.killed ? '（秒杀！）' : '（本回合不反击！）'}`,
          'skill'
        );
        finishHeroTurn(state, hero);
        return { ok: true, sound: 'hit' };
      } else {
        if (getTeamPassives(state, 'chill_aura').length === 0) {
          executeMonsterAttackOnHero(state, tile, tile.monster, hero, true);
          if (tile.monster && tile.monster.hp > 0) {
            tile.monster.actedThisTurn = true;
            tile.monster.countdown = tile.monster.maxCountdown;
          }
        }
        finishHeroTurn(state, hero);
        return { ok: true, sound: 'flip' };
      }
    }

    finishHeroTurn(state, hero);
    return { ok: true, sound: 'flip' };
  }

  // Basic attack on revealed melee monster (simultaneous trade!)
  if (tile.content === 'monster' && tile.monster && tile.monster.hp > 0) {
    if (!computeCoopReach(state).meleeMonsters.has(tileKey(row, col))) {
      return { ok: false, sound: 'locked', message: '距离过远，请翻板靠近或让法师远程攻击！' };
    }
    const atk = getCoopHeroEffectiveAtk(hero);
    const m = tile.monster;
    const wasFrozen = m.status.frozen > 0;
    const tradesSimultaneously = !wasFrozen && m.countdown <= 1;
    const snap: MonsterEntity = { ...m, hp: 0, status: { ...m.status } };

    for (const p of getHeroPassives(hero, 'basic_shield')) hero.shield += Math.max(1, Math.round(p.baseValue * p.utilityMult));
    if (getHeroPassives(hero, 'basic_armor_break').length > 0) m.status.armorBreak = Math.max(m.status.armorBreak, 2);
    for (const p of getHeroPassives(hero, 'basic_burn')) m.status.burn += Math.max(1, Math.round(p.baseValue * p.utilityMult));
    for (const p of getHeroPassives(hero, 'basic_poison')) m.status.poison += Math.max(1, Math.round(p.baseValue * p.utilityMult));
    if (m.status.poison > 0 && getHeroPassives(hero, 'poison_weaken').length > 0) m.status.weakened = Math.max(m.status.weakened, 2);

    const res = damageMonsterCoop(state, hero, tile, atk, 'basic', 'none');
    addLog(
      state,
      `${tradesSimultaneously ? '⚔️ 同步交锋！' : ''}${hero.name} 普攻 ${snap.name} 造成 ${res.dealt} 点伤害。`,
      'player'
    );
    gainHeroMp(hero, 1);

    if (tradesSimultaneously && state.status === 'playing') {
      executeMonsterAttackOnHero(state, tile, res.killed ? snap : m, hero, false);
      if (!res.killed && tile.monster && tile.monster.hp > 0) {
        tile.monster.actedThisTurn = true;
        tile.monster.countdown = tile.monster.maxCountdown;
      }
    }

    if (state.status !== 'playing') return { ok: true, sound: 'hit' };

    for (const p of getHeroPassives(hero, 'basic_splash')) {
      const others = getRevealedMonsters(state).filter((x) => x.tile !== tile);
      if (others.length > 0) {
        const sp = others[state.round % others.length];
        damageMonsterCoop(state, hero, sp.tile, Math.max(1, Math.round(atk * Math.min(1, p.baseValue * p.utilityMult))), 'skill', 'none');
      }
    }

    finishHeroTurn(state, hero);
    return { ok: true, sound: 'hit' };
  }

  // Free pickups
  if (tile.content === 'key' && !tile.collected) {
    tile.collected = true;
    state.keys += 1;
    addFloat(state, row, col, '+1 钥匙 🔑', '#ffd166');
    addLog(state, `${hero.name} 拾取【共享钥匙 ×1】（共 ${state.keys} 把）。`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'chest' && !tile.collected) {
    if (state.keys <= 0) return { ok: false, sound: 'locked', message: '需要 1 把钥匙才能打开宝箱' };
    state.keys -= 1;
    tile.collected = true;
    state.chestsOpened++;
    const config = getActiveBalanceConfig();
    const rng = new SeededRNG(`${state.seed}::cchest::F${state.floor}::C${state.chestsOpened}::${hero.playerId}`);
    const rarity = rollRarity(rng, hero.level, state.floor, config, 1.6);
    const rank = RARITIES[rarity].rank;
    const pool = getRoleSkillPool(hero.roleId).filter(
      (s) => s.minRarity === undefined || RARITIES[s.minRarity].rank <= rank
    );
    const picked = rng.pick(pool.length > 0 ? pool : getRoleSkillPool(hero.roleId));
    hero.pendingChestSkill = { skillId: picked.id, rarity, kind: picked.kind };
    const rm = getRarityMeta(rarity);
    addFloat(state, row, col, `${picked.icon} ${picked.name}`, rm.color);
    addLog(state, `${hero.name} 开启职业宝箱，掉落【${rm.name}·${picked.name}】！`, 'loot');
    finishHeroTurn(state, hero);
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'spring' && !tile.collected) {
    tile.collected = true;
    const baseHeal = tile.healAmount ?? 16;
    for (const h of state.players) {
      if (h.downed) continue;
      let heal = baseHeal;
      let extraMp = 0;
      for (const p of getHeroPassives(h, 'spring_boost')) {
        heal += Math.round(p.baseValue * p.utilityMult);
        extraMp += 1;
      }
      h.hp = Math.min(h.maxHp, h.hp + heal);
      gainHeroMp(h, 3 + extraMp);
    }
    addFloat(state, row, col, `全队回复 +${baseHeal}`, '#80ed99');
    addLog(state, `${hero.name} 触发圣洁泉水：全队回复生命与魔力！`, 'loot');
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'monument' && !tile.collected) {
    tile.collected = true;
    const xp = tile.epAmount ?? 14;
    addFloat(state, row, col, `全队 +${xp} 经验`, '#e9c46a');
    addLog(state, `${hero.name} 参悟符文石碑：全队共享 +${xp} 经验！`, 'loot');
    gainPartyXp(state, xp);
    return { ok: true, sound: 'loot' };
  }

  if (tile.content === 'exit') {
    if (!state.exitUnlocked) return { ok: false, sound: 'locked', message: '请先击败本层 Boss 解封石门' };
    return descendCoopFloor(state);
  }

  return { ok: false };
}

function handleCoopCastSkill(
  state: CoopGameState,
  hero: CoopHeroState,
  slotIndex: number,
  targetRow?: number,
  targetCol?: number
): CoopActionResult {
  const eq = hero.activeSkills[slotIndex];
  if (!eq) return { ok: false, sound: 'error', message: '技能槽为空' };
  const tpl = getSkillTemplate(eq.skillId);
  const eff = tpl.active;
  if (!eff) return { ok: false, sound: 'error' };

  if ((eq.currentCd ?? 0) > 0) return { ok: false, sound: 'error', message: `冷却中（剩 ${eq.currentCd} 回合）` };
  if (hero.mp < tpl.cost) return { ok: false, sound: 'error', message: `需要 ${tpl.cost} 点魔力` };
  if (eff.selfHpCost && hero.hp <= eff.selfHpCost) return { ok: false, sound: 'error', message: `生命需大于 ${eff.selfHpCost}` };

  const rm = getRarityMeta(eq.rarity);
  const atk = getCoopHeroEffectiveAtk(hero);
  const def = getCoopHeroEffectiveDef(hero);
  const spellBonus = hero.nextSpellBonus;
  let consumedSpellBonus = false;

  if (tpl.targetType === 'monster') {
    if (targetRow === undefined || targetCol === undefined) return { ok: false, sound: 'error', message: '请选择目标' };
    if (!canCoopHeroTargetTile(state, hero, slotIndex, targetRow, targetCol)) {
      return { ok: false, sound: 'locked', message: eff.isRanged ? '请选择怪物或未翻石板' : '近战技能只能攻击已连通怪或相邻未翻板' };
    }

    const tile = state.grid[targetRow][targetCol];
    hero.mp -= tpl.cost;
    eq.currentCd = tpl.cooldown;

    const wasHidden = !tile.revealed;
    if (wasHidden) revealTileCoop(state, hero, tile, true);

    if (tile.content !== 'monster' || !tile.monster || tile.monster.hp <= 0) {
      addFloat(state, targetRow, targetCol, '未命中怪', '#a99881');
      addLog(state, `${hero.name} 释放【${tpl.name}】击碎 (${targetRow + 1},${targetCol + 1})，下方无怪。`, 'info');
      finishHeroTurn(state, hero, eq.uid);
      return { ok: true, sound: 'flip' };
    }

    const m = tile.monster;
    const mName = m.name;
    let rawDmg = 0;
    if (eff.mode === 'detonate_poison') {
      rawDmg = Math.round(m.status.poison * (1.7 + 0.55 * rm.utilityMult) + atk + spellBonus);
      m.status.poison = 0;
      consumedSpellBonus = true;
    } else if (eff.mode === 'detonate_burn') {
      rawDmg = Math.round(m.status.burn * (2.2 + 0.65 * rm.utilityMult) + atk + spellBonus);
      m.status.burn = 0;
      consumedSpellBonus = true;
    } else {
      const f = computeAtkFormula(eq.rarity, eff.baseFlat ?? 2, eff.ratioScale ?? 1.0);
      rawDmg = atk * f.ratio + f.flat + spellBonus;
      if (eff.shieldDmgRatio) {
        const sr = rm.rank <= 1 ? 0.5 : rm.rank <= 3 ? 0.9 : 1.4;
        rawDmg = atk + hero.shield * sr + Math.round((eff.baseFlat ?? 2) * rm.flatBonus) + spellBonus;
      }
      if (eff.executeBonus && m.hp <= m.maxHp * 0.5) rawDmg *= eff.executeBonus;
      if (eff.frozenDouble && m.status.frozen > 0) rawDmg *= 2;
      consumedSpellBonus = true;
    }

    if (eff.armorBreakTurns) m.status.armorBreak = Math.max(m.status.armorBreak, eff.armorBreakTurns);
    if (eff.weakenTurns) m.status.weakened = Math.max(m.status.weakened, eff.weakenTurns);
    if (eff.delayCd) m.countdown += eff.delayCd;
    if (eff.freezeTurns) m.status.frozen = Math.max(m.status.frozen, rm.rank >= 4 ? eff.freezeTurns + 1 : eff.freezeTurns);
    if (eff.burnStacks) m.status.burn += eff.burnStacks;
    if (eff.poisonStacks) m.status.poison += Math.round(eff.poisonStacks * rm.flatBonus);

    const res = damageMonsterCoop(state, hero, tile, rawDmg, 'skill', eff.pierce ?? 'none', wasHidden);
    if (wasHidden && !res.killed && tile.monster) tile.monster.ambushedThisTurn = true;

    if (eff.healFlat) {
      const healAmt = Math.round(eff.healFlat * rm.flatBonus);
      const needy = [...state.players].filter((p) => !p.downed).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] ?? hero;
      needy.hp = Math.min(needy.maxHp, needy.hp + healAmt);
    }
    if (eff.lifestealPct && res.dealt > 0) {
      hero.hp = Math.min(hero.maxHp, hero.hp + Math.round(res.dealt * eff.lifestealPct));
    }
    addLog(
      state,
      `${wasHidden ? '🎯 【玩家偷袭·双倍伤害】' : ''}${hero.name} 释放【${rm.shortName}·${tpl.name}】对 ${mName} 造成 ${res.dealt} 点伤害！`,
      'skill'
    );
  } else if (tpl.targetType === 'any_tile') {
    if (targetRow === undefined || targetCol === undefined) return { ok: false, sound: 'error', message: '请选择目标石板' };
    if (!canCoopHeroTargetTile(state, hero, slotIndex, targetRow, targetCol)) {
      return { ok: false, sound: 'locked', message: '目标超出技能范围' };
    }
    hero.mp -= tpl.cost;
    eq.currentCd = tpl.cooldown;

    if (eff.mode === 'scan_2x2') {
      const r0 = Math.min(targetRow, state.rows - 2);
      const c0 = Math.min(targetCol, state.cols - 2);
      const block: Tile[] = [];
      let hiddenCount = 0;
      for (let dr = 0; dr <= 1; dr++) {
        for (let dc = 0; dc <= 1; dc++) {
          const t = state.grid[r0 + dr]?.[c0 + dc];
          if (!t) continue;
          block.push(t);
          if (!t.revealed && t.content === 'monster' && t.monster && t.monster.hp > 0) hiddenCount++;
        }
      }
      if (hiddenCount > 0) {
        for (const t of block) if (!t.revealed && t.scoutMark !== 'boss' && t.scoutMark !== 'monster') t.scoutMark = 'scan_danger';
        addFloat(state, r0, c0, `⚠️ 藏怪×${hiddenCount}`, '#ff6b6b');
        addLog(state, `🔍 ${hero.name} 侦测 2×2 区域：发现 ${hiddenCount} 只隐藏怪物！`, 'skill');
      } else {
        for (const t of block) {
          if (!t.revealed) {
            if (rm.rank >= 4) revealTileCoop(state, hero, t, true);
            else t.scoutMark = 'scan_safe';
          }
        }
        addFloat(state, r0, c0, '✓ 2×2安全', '#67c288');
        addLog(state, `🔍 ${hero.name} 侦测 2×2 区域：完全安全！`, 'skill');
      }
    } else if (eff.mode === 'safe_pickaxe') {
      const t = state.grid[targetRow][targetCol];
      const wasHidden = !t.revealed;
      if (wasHidden) revealTileCoop(state, hero, t, true);
      if (t.content === 'monster' && t.monster && t.monster.hp > 0) {
        const mobName = t.monster.name;
        const dmg = Math.round((eff.baseFlat ?? 3) * rm.flatBonus);
        const res = damageMonsterCoop(state, hero, t, dmg, 'skill', eff.pierce ?? 'half', wasHidden);
        if (wasHidden && !res.killed && t.monster) t.monster.ambushedThisTurn = true;
        addLog(state, `⛏️ ${hero.name} 破石飞镐双倍偷袭 ${mobName} 造成 ${res.dealt} 伤害！`, 'skill');
      } else {
        addLog(state, `⛏️ ${hero.name} 隔空安全翻开了 (${targetRow + 1},${targetCol + 1})。`, 'skill');
      }
    } else {
      const f = computeAtkFormula(eq.rarity, eff.baseFlat ?? 3, eff.ratioScale ?? 1.0);
      const rawDmg = Math.round(atk * f.ratio + f.flat + spellBonus);
      consumedSpellBonus = true;
      const coords = [[targetRow, targetCol], [targetRow - 1, targetCol], [targetRow + 1, targetCol], [targetRow, targetCol - 1], [targetRow, targetCol + 1]];
      let hits = 0;
      for (const [r, c] of coords) {
        const t = state.grid[r]?.[c];
        if (!t) continue;
        const wasHidden = !t.revealed;
        if (wasHidden) revealTileCoop(state, hero, t, true);
        if (t.content === 'monster' && t.monster && t.monster.hp > 0) {
          if (eff.burnStacks) t.monster.status.burn += eff.burnStacks;
          if (eff.poisonStacks) t.monster.status.poison += Math.round(eff.poisonStacks * rm.flatBonus);
          if (eff.armorBreakTurns) t.monster.status.armorBreak = Math.max(t.monster.status.armorBreak, eff.armorBreakTurns);
          const res = damageMonsterCoop(state, hero, t, rawDmg, 'skill', eff.pierce ?? 'half', wasHidden);
          if (wasHidden && !res.killed && t.monster) t.monster.ambushedThisTurn = true;
          hits++;
        }
      }
      addLog(state, `${hero.name} 释放【${tpl.name}】十字轰击，命中 ${hits} 只怪物！`, 'skill');
    }
  } else {
    hero.mp -= tpl.cost;
    eq.currentCd = tpl.cooldown;
    if (eff.selfHpCost) hero.hp -= eff.selfHpCost;

    if (eff.mode === 'scout_boss') {
      const bossTile = state.grid.flat().find((t) => t.content === 'monster' && t.monster?.isBoss && t.monster.hp > 0);
      if (rm.rank >= 4) hero.shield += 10;
      if (bossTile && !bossTile.revealed) {
        bossTile.scoutMark = 'boss';
        addFloat(state, bossTile.row, bossTile.col, '👑 Boss在此!', '#ffd166');
        addLog(state, `🧭 ${hero.name} 【寻龙罗盘】为全队标记出 Boss 位置（可双倍偷袭）！`, 'skill');
      } else {
        addLog(state, `🧭 ${hero.name} 【寻龙罗盘】：Boss 已现身或已被击败。`, 'info');
      }
    } else if (eff.mode === 'scout_treasure') {
      let marked = 0;
      for (const t of state.grid.flat()) {
        if (!t.revealed && (t.content === 'chest' || t.content === 'key' || t.content === 'spring')) {
          t.scoutMark = 'treasure';
          marked++;
        }
      }
      addLog(state, `🗝️ ${hero.name} 【寻宝罗盘】为全队标记了 ${marked} 处宝物/圣泉！`, 'skill');
    } else if (eff.mode === 'smoke_bomb') {
      const delay = rm.rank >= 3 ? 2 : 1;
      const mobs = getRevealedMonsters(state);
      for (const { monster } of mobs) {
        monster.countdown += delay;
        monster.status.weakened = Math.max(monster.status.weakened, 2);
      }
      addLog(state, `💨 ${hero.name} 投掷烟雾弹：全场 ${mobs.length} 只怪物倒计时 +${delay} 且虚弱！`, 'skill');
    } else if (eff.mode === 'recharge') {
      const mp = Math.round(2 + rm.rank * 0.8);
      const cdCut = rm.rank >= 3 ? 2 : 1;
      gainHeroMp(hero, mp);
      for (const sk of hero.activeSkills) if (sk.uid !== eq.uid && (sk.currentCd ?? 0) > 0) sk.currentCd = Math.max(0, (sk.currentCd ?? 0) - cdCut);
      addLog(state, `⏳ ${hero.name} 战术调息：+${mp} 魔力，其余技能 CD -${cdCut}！`, 'skill');
    } else {
      // Team-friendly Cleric healing/shielding + Warrior Taunt!
      const isClericSupport = hero.roleId === 'cleric' && eff.isHealOrShield;
      const isWarriorTank = hero.roleId === 'warrior' && (eff.guard || eff.shieldFlat);
      if (isWarriorTank) hero.tauntTurns = Math.max(hero.tauntTurns, 2);

      if (isClericSupport) {
        const healAmt = eff.healFlat ? Math.round(eff.healFlat * rm.flatBonus) : 0;
        const shieldAmt = eff.shieldFlat ? Math.round(eff.shieldFlat * rm.flatBonus) : 0;
        if (eff.mode === 'aoe_dmg' || eff.immortal) {
          // Team-wide Cleric blessing!
          for (const mate of state.players) {
            if (mate.downed && healAmt > 0) {
              mate.downed = false;
              mate.hp = Math.max(8, Math.min(mate.maxHp, healAmt));
              addLog(state, `✨ ${hero.name} 的神圣祝福将 ${mate.name} 拉起复活！`, 'skill');
            } else if (!mate.downed) {
              if (healAmt > 0) mate.hp = Math.min(mate.maxHp, mate.hp + healAmt);
              if (shieldAmt > 0) mate.shield += shieldAmt;
              if (eff.sanctuary) mate.sanctuaryTurns = Math.max(mate.sanctuaryTurns, 1);
              if (eff.immortal) mate.immortalShieldReady = true;
            }
          }
        } else {
          // Single-target Cleric heal/shield -> prioritizes reviving downed teammate, else lowest-HP teammate!
          const downedMate = state.players.find((p) => p.downed);
          if (downedMate && healAmt > 0) {
            downedMate.downed = false;
            downedMate.hp = Math.max(8, Math.min(downedMate.maxHp, healAmt));
            if (shieldAmt > 0) downedMate.shield += shieldAmt;
            addLog(state, `💚 ${hero.name} 释放【${tpl.name}】复活了队友 ${downedMate.name}（回复 ${downedMate.hp} 生命）！`, 'skill');
          } else {
            const needy = [...state.players].filter((p) => !p.downed).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] ?? hero;
            if (healAmt > 0) needy.hp = Math.min(needy.maxHp, needy.hp + healAmt);
            if (shieldAmt > 0) needy.shield += shieldAmt;
            addLog(state, `💚 ${hero.name} 释放【${tpl.name}】为 ${needy.name} 回复${healAmt > 0 ? ` +${healAmt} 生命` : ''}${shieldAmt > 0 ? ` +${shieldAmt} 护盾` : ''}！`, 'skill');
          }
        }
      } else {
        if (eff.shieldFlat) {
          const defMult = eff.defShieldBase ? (rm.rank <= 1 ? 1 : rm.rank <= 3 ? 2 : 3) : 0;
          hero.shield += Math.round(eff.shieldFlat * rm.flatBonus) + def * defMult;
        }
        if (eff.healFlat) hero.hp = Math.min(hero.maxHp, hero.hp + Math.round(eff.healFlat * rm.flatBonus));
        if (eff.guard) hero.guardTurns = Math.max(hero.guardTurns, 1);
        if (eff.iceBarrier) hero.iceBarrierTurns = Math.max(hero.iceBarrierTurns, 2);
        if (eff.mpGain) gainHeroMp(hero, eff.mpGain);
        if (eff.atkBuffBase) {
          hero.furyBuffTurns = 3;
          hero.furyAtkBonus = Math.round(eff.atkBuffBase * rm.utilityMult);
        }
        if (eff.nextSpellBonusBase) hero.nextSpellBonus += Math.round(eff.nextSpellBonusBase * rm.flatBonus);
      }

      if (eff.mode === 'aoe_dmg') {
        const f = computeAtkFormula(eq.rarity, eff.baseFlat ?? 2, eff.ratioScale ?? 0.8);
        const rawDmg = Math.round(atk * f.ratio + f.flat + spellBonus);
        consumedSpellBonus = true;
        const meleeSet = eff.isRanged ? null : computeCoopReach(state).meleeMonsters;
        const mobs = getRevealedMonsters(state).filter(({ tile }) => meleeSet === null || meleeSet.has(tileKey(tile.row, tile.col)));
        for (const { tile, monster } of mobs) {
          if (eff.freezeTurns) monster.status.frozen = Math.max(monster.status.frozen, rm.rank >= 3 ? eff.freezeTurns + 1 : eff.freezeTurns);
          if (eff.burnStacks) monster.status.burn += eff.burnStacks;
          if (eff.poisonStacks) monster.status.poison += Math.round(eff.poisonStacks * rm.flatBonus);
          if (eff.weakenTurns) monster.status.weakened = Math.max(monster.status.weakened, eff.weakenTurns);
          if (eff.delayCd) monster.countdown += eff.delayCd;
          if ((eff.baseFlat ?? 0) > 0) damageMonsterCoop(state, hero, tile, rawDmg, 'skill', eff.pierce ?? 'none');
        }
        if (eff.poisonStacks) triggerPoisonOnAll(state, hero, `${hero.name} 瘟疫爆发`);
        addLog(
          state,
          `${hero.name} 释放【${rm.shortName}·${tpl.name}】覆盖 ${mobs.length} 只怪物${isWarriorTank ? '（🛡️嘲讽护卫全队！）' : '！'}`,
          'skill'
        );
      } else if (!isClericSupport) {
        addLog(
          state,
          `${hero.name} 释放【${rm.shortName}·${tpl.name}】${isWarriorTank ? '（🛡️嘲讽护卫全队 2 轮！）' : '！'}`,
          'skill'
        );
      }
    }
  }

  if (consumedSpellBonus && spellBonus > 0) hero.nextSpellBonus = 0;

  // Cast passives
  for (const p of getHeroPassives(hero, 'skill_shield')) hero.shield += Math.round(p.baseValue * p.utilityMult);
  for (const p of getHeroPassives(hero, 'spell_echo')) {
    const mobs = getRevealedMonsters(state);
    if (mobs.length > 0) {
      const target = mobs[state.round % mobs.length];
      damageMonsterCoop(state, hero, target.tile, Math.round(p.baseValue * p.utilityMult), 'skill', 'half');
    }
  }
  if (eff.isHealOrShield) {
    for (const p of getHeroPassives(hero, 'heal_smite')) {
      const mobs = getRevealedMonsters(state);
      if (mobs.length > 0) {
        const target = mobs[state.round % mobs.length];
        damageMonsterCoop(state, hero, target.tile, Math.round(p.baseValue * p.utilityMult), 'holy', 'full');
      }
    }
  }

  finishHeroTurn(state, hero, eq.uid);
  return { ok: true, sound: 'skill' };
}

/**
 * Single authoritative entry point for EVERY co-op player action (both online P2P and local hot-seat!).
 */
export function dispatchCoopAction(
  state: CoopGameState,
  actorPlayerId: string,
  action: CoopAction
): CoopActionResult {
  const hero = getHeroById(state, actorPlayerId);
  if (!hero) return { ok: false, sound: 'error', message: '未找到该队友' };

  if (action.type === 'chat') {
    const clean = action.text.trim().slice(0, 60);
    if (!clean) return { ok: false };
    addLog(state, `💬 ${hero.name}：${clean}`, 'info');
    return { ok: true };
  }

  if (state.status !== 'playing') return { ok: false, sound: 'error' };
  clearRecentEvents(state);

  // Per-hero modal & bag actions (usable anytime without blocking other teammates!)
  if (action.type === 'select_levelup') {
    if (!hero.pendingLevelChoices) return { ok: false, sound: 'error' };
    const ch = hero.pendingLevelChoices.find((c) => c.choiceId === action.choiceId);
    if (!ch) return { ok: false, sound: 'error' };
    if (ch.kind === 'stat_boost') {
      const amt = ch.statAmount ?? 1;
      if (ch.statKind === 'atk') hero.atk += amt;
      else if (ch.statKind === 'def') hero.def += amt;
      else if (ch.statKind === 'maxHp') {
        hero.maxHp += amt;
        if (!hero.downed) hero.hp = Math.min(hero.maxHp, hero.hp + amt);
      } else if (ch.statKind === 'maxMp') {
        hero.maxMp += amt;
        gainHeroMp(hero, amt);
      }
      addLog(state, `${hero.name} 升级选择了【${ch.title}】。`, 'loot');
      hero.pendingLevelChoices = null;
      hero.pendingLevelIsMilestone = false;
      hero.pendingLevelUps = Math.max(0, hero.pendingLevelUps - 1);
      ensureHeroLevelChoices(state, hero);
      return { ok: true, sound: 'loot' };
    }
    if (ch.skillId) {
      hero.pendingLevelChoices = null;
      const placed = acquireHeroSkill(state, hero, ch.skillId, ch.rarity, 'levelup');
      if (placed) {
        hero.pendingLevelIsMilestone = false;
        hero.pendingLevelUps = Math.max(0, hero.pendingLevelUps - 1);
        ensureHeroLevelChoices(state, hero);
      }
      return { ok: true, sound: 'skill' };
    }
    return { ok: false };
  }

  if (action.type === 'resolve_chest') {
    const ch = hero.pendingChestSkill;
    if (!ch) return { ok: false, sound: 'error' };
    hero.pendingChestSkill = null;
    if (action.decision === 'discard') {
      const xp = 10 + getRarityMeta(ch.rarity).rank * 5;
      addLog(state, `${hero.name} 分解宝箱技能，获得 +${xp} 经验。`, 'loot');
      gainHeroXp(state, hero, xp);
    } else {
      acquireHeroSkill(state, hero, ch.skillId, ch.rarity, 'chest');
    }
    return { ok: true, sound: 'loot' };
  }

  if (action.type === 'select_synthesis') {
    const syn = hero.pendingSynthesis;
    if (!syn) return { ok: false, sound: 'error' };
    const picked = syn.choices.find((c) => c.choiceId === action.choiceId);
    if (!picked) return { ok: false, sound: 'error' };
    hero.pendingSynthesis = null;
    acquireHeroSkill(state, hero, picked.skillId, picked.rarity, 'synthesis');
    ensureHeroLevelChoices(state, hero);
    return { ok: true, sound: 'loot' };
  }

  if (action.type === 'resolve_overflow') {
    const ov = hero.pendingBagOverflow;
    if (!ov) return { ok: false, sound: 'error' };
    hero.pendingBagOverflow = null;
    if (action.replaceUid) {
      const idx = hero.skillBag.findIndex((s) => s.uid === action.replaceUid);
      if (idx >= 0) {
        hero.skillBag[idx] = { uid: nextUid(state, `${hero.playerId}_sk`), skillId: ov.skillId, rarity: ov.rarity, currentCd: 0 };
      }
    } else {
      gainHeroXp(state, hero, 8 + getRarityMeta(ov.rarity).rank * 4);
    }
    if (ov.source === 'levelup') {
      hero.pendingLevelIsMilestone = false;
      hero.pendingLevelUps = Math.max(0, hero.pendingLevelUps - 1);
      ensureHeroLevelChoices(state, hero);
    }
    return { ok: true, sound: 'loot' };
  }

  if (action.type === 'equip_bag') {
    const bagIdx = hero.skillBag.findIndex((s) => s.uid === action.bagUid);
    if (bagIdx < 0) return { ok: false, sound: 'error' };
    const item = hero.skillBag[bagIdx];
    const tpl = getSkillTemplate(item.skillId);
    const bar = tpl.kind === 'active' ? hero.activeSkills : hero.passiveSkills;
    const maxBar = tpl.kind === 'active' ? MAX_ACTIVE_SKILLS : MAX_PASSIVE_SKILLS;
    const sameIdx = bar.findIndex((s) => s.skillId === item.skillId);

    if (action.replaceSlotIndex !== undefined && action.replaceSlotIndex >= 0 && action.replaceSlotIndex < bar.length) {
      if (sameIdx !== -1 && sameIdx !== action.replaceSlotIndex) return { ok: false, sound: 'error', message: '请替换同名槽位' };
      const old = bar[action.replaceSlotIndex];
      bar[action.replaceSlotIndex] = item;
      hero.skillBag[bagIdx] = old;
    } else if (sameIdx !== -1) {
      const old = bar[sameIdx];
      bar[sameIdx] = item;
      hero.skillBag[bagIdx] = old;
    } else if (bar.length < maxBar) {
      hero.skillBag.splice(bagIdx, 1);
      bar.push(item);
    } else {
      return { ok: false, sound: 'error', message: '技能栏已满，请选择替换槽位' };
    }
    if (tpl.passive?.hook === 'reveal_hidden_mobs') applyTeamHiddenMobSight(state);
    return { ok: true, sound: 'skill' };
  }

  if (action.type === 'unequip_bag') {
    const bar = action.kind === 'active' ? hero.activeSkills : hero.passiveSkills;
    if (action.slotIndex < 0 || action.slotIndex >= bar.length) return { ok: false, sound: 'error' };
    if (action.kind === 'active' && bar.length <= 1) return { ok: false, sound: 'error', message: '至少保留 1 个主动技能' };
    if (hero.skillBag.length >= MAX_SKILL_BAG) return { ok: false, sound: 'error', message: '技能背包已满' };
    const [removed] = bar.splice(action.slotIndex, 1);
    hero.skillBag.push(removed);
    return { ok: true, sound: 'flip' };
  }

  if (action.type === 'discard_bag') {
    const idx = hero.skillBag.findIndex((s) => s.uid === action.bagUid);
    if (idx < 0) return { ok: false, sound: 'error' };
    const [removed] = hero.skillBag.splice(idx, 1);
    gainHeroXp(state, hero, 6 + getRarityMeta(removed.rarity).rank * 4);
    return { ok: true, sound: 'loot' };
  }

  if (action.type === 'start_synth') {
    if (hasHeroBlockingModal(hero)) return { ok: false, sound: 'error' };
    const uids = Array.from(new Set(action.bagUids));
    if (uids.length !== 3) return { ok: false, sound: 'error', message: '请选择 3 个同品质技能' };
    const items = uids.map((id) => hero.skillBag.find((s) => s.uid === id)).filter(Boolean) as SkillInstance[];
    if (items.length !== 3 || !items.every((x) => x.rarity === items[0].rarity)) {
      return { ok: false, sound: 'error', message: '必须选择 3 个同品质技能' };
    }
    const nextR = getNextRarity(items[0].rarity);
    if (!nextR) return { ok: false, sound: 'error', message: '已是最高神话品质' };

    const uidSet = new Set(uids);
    hero.skillBag = hero.skillBag.filter((s) => !uidSet.has(s.uid));
    state.synthesesDone++;

    const rng = new SeededRNG(`${state.seed}::csyn::${hero.playerId}::${state.synthesesDone}::${state.round}`);
    const nextRank = RARITIES[nextR].rank;
    const eligible = getRoleSkillPool(hero.roleId).filter((s) => s.minRarity === undefined || RARITIES[s.minRarity].rank <= nextRank);
    const picked = rng.shuffle([...eligible]).slice(0, 3);
    hero.pendingSynthesis = {
      targetRarity: nextR,
      choices: picked.map((tpl, i) => ({
        choiceId: `csyn_${state.nextLogId++}_${i}`,
        skillId: tpl.id,
        rarity: nextR,
        kind: tpl.kind,
      })),
    };
    addLog(state, `✨ ${hero.name} 三合一合成出【${getRarityMeta(nextR).name}】三选一！`, 'skill');
    return { ok: true, sound: 'skill' };
  }

  // Board / Turn-based actions -> MUST be this hero's turn!
  const activeHero = getActiveHero(state);
  if (activeHero.playerId !== hero.playerId) {
    return { ok: false, sound: 'locked', message: `当前是【${activeHero.name}】的行动回合，请稍候！` };
  }
  if (hero.downed) return { ok: false, sound: 'error', message: '你当前处于倒地状态，等待牧师拉起或进下层复活' };
  if (hasHeroBlockingModal(hero)) return { ok: false, sound: 'error', message: '请先完成当前升级/宝箱/合成选择' };

  if (action.type === 'pass_turn') {
    gainHeroMp(hero, 1);
    addLog(state, `${hero.name} 选择蓄力待机（+1 魔力）。`, 'info');
    finishHeroTurn(state, hero);
    return { ok: true, sound: 'flip' };
  }

  if (action.type === 'click_tile') {
    return handleCoopClickTile(state, hero, action.row, action.col);
  }

  if (action.type === 'cast_skill') {
    return handleCoopCastSkill(state, hero, action.slotIndex, action.targetRow, action.targetCol);
  }

  return { ok: false };
}
