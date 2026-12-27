import { getActiveBalanceConfig } from '../core/balance';
import { getRarityMeta } from '../core/rarity';
import type { RarityId, RoleId, SkillKind, SkillRoleId, SkillTargetType } from '../core/types';

export interface RoleMeta {
  id: RoleId;
  name: string;
  title: string;
  color: string;
  tagline: string;
  starterSkillId: string;
}

export const ROLES: RoleMeta[] = [
  {
    id: 'warrior',
    name: '战士',
    title: '遗迹剑士',
    color: '#e06d44',
    tagline: '初始自带单体剑术，拥有 24 个专属主被动技能，前期运营攻防血，中后期成型盾甲/猛攻流',
    starterSkillId: 'w_slash',
  },
  {
    id: 'mage',
    name: '法师',
    title: '奥术学者',
    color: '#4ea8ff',
    tagline: '初始自带穿透奥术，拥有 24 个专属主被动技能，自由构筑冰霜控场或烈焰高倍爆发',
    starterSkillId: 'm_arcane_bolt',
  },
  {
    id: 'cleric',
    name: '牧师',
    title: '神庙祭司',
    color: '#f5c973',
    tagline: '初始自带单体治疗，拥有 24 个专属主被动技能，前期稳健续航，中后期成型圣光/剧毒流',
    starterSkillId: 'c_heal',
  },
];

export function getRoleMeta(roleId: RoleId): RoleMeta {
  return ROLES.find((r) => r.id === roleId) ?? ROLES[0];
}

export function getRoleBaseStats(roleId: RoleId) {
  return getActiveBalanceConfig().roleStats[roleId];
}

export interface ActiveSkillEffect {
  mode:
    | 'single_dmg'
    | 'aoe_dmg'
    | 'cross_blast'
    | 'self_buff'
    | 'detonate_poison'
    | 'detonate_burn'
    | 'scout_boss'
    | 'scan_2x2'
    | 'scout_treasure'
    | 'smoke_bomb'
    | 'recharge'
    | 'safe_pickaxe';
  isRanged?: boolean; // true = can hit ANY revealed monster or ANY covered tile ignoring distance!
  canBlindCast?: boolean; // true = can target covered stone slabs to ambush hidden monsters!
  baseFlat?: number;
  ratioScale?: number;
  pierce?: 'none' | 'half' | 'full';
  shieldFlat?: number;
  defShieldBase?: number;
  shieldDmgRatio?: number;
  healFlat?: number;
  lifestealPct?: number;
  mpGain?: number;
  selfHpCost?: number;
  guard?: boolean;
  sanctuary?: boolean;
  iceBarrier?: boolean;
  immortal?: boolean;
  atkBuffBase?: number;
  nextSpellBonusBase?: number;
  freezeTurns?: number;
  burnStacks?: number;
  poisonStacks?: number;
  armorBreakTurns?: number;
  weakenTurns?: number;
  delayCd?: number;
  executeBonus?: number; // extra mult when target <= 50% HP
  frozenDouble?: boolean; // extra mult when target is frozen
  isHealOrShield?: boolean;
}

export interface PassiveSkillEffect {
  hook:
    | 'thorns'
    | 'kill_chain'
    | 'round_shield'
    | 'kill_heal'
    | 'low_hp_atk'
    | 'floor_shield'
    | 'flat_atk'
    | 'flat_def'
    | 'basic_shield'
    | 'basic_splash'
    | 'basic_armor_break'
    | 'kill_xp'
    | 'frost_shatter'
    | 'ember_mana'
    | 'spell_echo'
    | 'flip_mp'
    | 'chill_aura'
    | 'basic_burn'
    | 'skill_shield'
    | 'basic_freeze'
    | 'crit_chance'
    | 'arcane_shell'
    | 'heal_smite'
    | 'flip_poison'
    | 'basic_poison'
    | 'round_heal'
    | 'poison_spread'
    | 'floor_grace'
    | 'poison_weaken'
    | 'kill_soul'
    | 'reveal_hidden_mobs'
    | 'kill_cd_reduce'
    | 'spring_boost'
    | 'xp_percent'
    | 'extra_clues'
    | 'floor_vitality';
  baseValue: number;
}

export interface FullSkillTemplate {
  id: string;
  roleId: SkillRoleId;
  kind: SkillKind;
  name: string;
  tag: string;
  icon: string;
  cost: number;
  cooldown: number; // Turn cooldown after casting (0 for passives)
  targetType: SkillTargetType;
  endsTurn: boolean;
  isStarter?: boolean;
  minRarity?: RarityId;
  active?: ActiveSkillEffect;
  passive?: PassiveSkillEffect;
  description(rarity: RarityId): string;
}

/**
 * Rarity-tiered attack formula:
 * - White / Green: flat base bonus (+ 1.0x ATK), emphasizing base stat economy early
 * - Blue / Purple: base bonus + 1.4x ~ 1.75x ATK multiplier
 * - Yellow / Red: massive 2.25x ~ 2.75x+ ATK multiplier!
 */
export function computeAtkFormula(
  rarity: RarityId,
  baseFlat: number,
  ratioScale = 1.0
): { ratio: number; flat: number; text: string } {
  const rm = getRarityMeta(rarity);
  const flat = Math.round(baseFlat * rm.flatBonus);
  if (rm.rank <= 1) {
    return { ratio: 1.0, flat, text: `攻击 + ${flat}` };
  }
  const ratio = Number((rm.atkRatio * ratioScale).toFixed(2));
  return { ratio, flat, text: `${ratio}倍攻击 + ${flat}` };
}

/** Neutral passive "探查" (np_monster_eye): hidden regular mobs revealed per floor by rarity */
export const PROBE_REVEAL_COUNTS: Record<RarityId, number> = {
  white: 2,
  green: 4,
  blue: 6,
  purple: 9,
  yellow: 14,
  red: 20,
};

/** Neutral passive "迅捷" (np_quick_cd): kill threshold and CD reduction by rarity */
export const SWIFT_CD_RULES: Record<
  RarityId,
  { killsNeeded: number; cdReduce: number; resetAll?: boolean }
> = {
  white: { killsNeeded: 3, cdReduce: 1 },
  green: { killsNeeded: 2, cdReduce: 1 },
  blue: { killsNeeded: 1, cdReduce: 1 },
  purple: { killsNeeded: 1, cdReduce: 2 },
  yellow: { killsNeeded: 1, cdReduce: 3 },
  red: { killsNeeded: 1, cdReduce: 999, resetAll: true },
};

/** Neutral passive "感知" (np_danger_sense): extra blank-tile monster distance clue chance (%) */
export const SENSE_CLUE_BONUS_PCT: Record<RarityId, number> = {
  white: 10,
  green: 20,
  blue: 30,
  purple: 40,
  yellow: 50,
  red: 75,
};

function defaultCooldownFor(
  cost: number,
  active: ActiveSkillEffect,
  isStarter?: boolean,
  minRarity?: RarityId
): number {
  if (active.mode === 'scout_boss' || active.immortal) return 4;
  if (active.mode === 'scout_treasure' || active.mode === 'smoke_bomb' || active.mode === 'recharge') return 3;
  if (active.mode === 'scan_2x2' || active.mode === 'safe_pickaxe') return 2;
  if (isStarter) return active.mode === 'self_buff' ? 2 : 1;
  if (minRarity === 'purple') return 4;
  if (active.mode === 'aoe_dmg' || active.mode === 'cross_blast' || cost >= 4) return 3;
  return 2;
}

function makeActive(
  id: string,
  roleId: SkillRoleId,
  name: string,
  tag: string,
  icon: string,
  cost: number,
  targetType: SkillTargetType,
  _endsTurn: boolean,
  active: ActiveSkillEffect,
  descFn: (r: RarityId) => string,
  extra?: { isStarter?: boolean; minRarity?: RarityId; cooldown?: number }
): FullSkillTemplate {
  const normalizedActive: ActiveSkillEffect = {
    ...active,
    isRanged:
      active.isRanged ??
      (roleId === 'mage' ||
        roleId === 'neutral' ||
        (roleId === 'cleric' && targetType !== 'none')),
    canBlindCast:
      active.canBlindCast ??
      (targetType === 'monster' || targetType === 'any_tile'),
  };
  // Global active skill cooldown baseline: all active skills +3 turns!
  const cooldown =
    (extra?.cooldown ?? defaultCooldownFor(cost, normalizedActive, extra?.isStarter, extra?.minRarity)) + 3;
  return {
    id,
    roleId,
    kind: 'active',
    name,
    tag,
    icon,
    cost,
    cooldown,
    targetType,
    endsTurn: true,
    active: normalizedActive,
    description: descFn,
    isStarter: extra?.isStarter,
    minRarity: extra?.minRarity,
  };
}

function makePassive(
  id: string,
  roleId: SkillRoleId,
  name: string,
  tag: string,
  icon: string,
  passive: PassiveSkillEffect,
  descFn: (r: RarityId) => string,
  minRarity?: RarityId
): FullSkillTemplate {
  return {
    id,
    roleId,
    kind: 'passive',
    name,
    tag,
    icon,
    cost: 0,
    cooldown: 0,
    targetType: 'none',
    endsTurn: false,
    passive,
    description: descFn,
    minRarity,
  };
}

const SKILL_LIST: FullSkillTemplate[] = [
  // =========================================================================
  // 🔴 战士 WARRIOR — 12 Active + 12 Passive = 24 Distinct Skills
  // =========================================================================
  makeActive(
    'w_slash', 'warrior', '破阵斩', '初始近战', '⚔️', 3, 'monster', true,
    { mode: 'single_dmg', baseFlat: 4, ratioScale: 1.0, pierce: 'none', isRanged: false },
    (r) => `近战剑术（可盲劈相邻未翻板触发双倍偷袭）：造成（${computeAtkFormula(r, 4, 1.0).text}）物理伤害；偷袭命中怪时伤害翻倍且本回合不反击。`,
    { isStarter: true }
  ),
  makeActive(
    'w_raise_shield', 'warrior', '举盾坚守', '盾甲', '🛡️', 2, 'none', true,
    { mode: 'self_buff', shieldFlat: 6, defShieldBase: 1, guard: true, isHealOrShield: true },
    (r) => {
      const rm = getRarityMeta(r);
      const dm = rm.rank <= 1 ? 1 : rm.rank <= 3 ? 2 : 3;
      return `耗1回合：获得（${Math.round(6 * rm.flatBonus)} + 防御×${dm}）护盾，本轮受伤害减半。`;
    }
  ),
  makeActive(
    'w_shield_bash', 'warrior', '盾牌猛击', '盾甲', '🔨', 3, 'monster', true,
    { mode: 'single_dmg', baseFlat: 2, ratioScale: 0.9, shieldDmgRatio: 0.7, delayCd: 1, pierce: 'none' },
    (r) => {
      const rm = getRarityMeta(r);
      const sr = rm.rank <= 1 ? 0.5 : rm.rank <= 3 ? 0.9 : 1.4;
      return `单体控制：造成（攻击 + 护盾×${sr} + ${Math.round(2 * rm.flatBonus)}）伤害，并使目标倒计时 +1。`;
    }
  ),
  makeActive(
    'w_heavy_cleave', 'warrior', '裂地重斩', '猛攻', '🪓', 3, 'monster', true,
    { mode: 'single_dmg', baseFlat: 4, ratioScale: 1.1, pierce: 'half', armorBreakTurns: 2 },
    (r) => `破甲重击：穿透半数防御造成（${computeAtkFormula(r, 4, 1.1).text}）伤害，并破甲 2 轮。`
  ),
  makeActive(
    'w_blood_fury', 'warrior', '浴血狂袭', '猛攻', '💢', 2, 'none', true,
    { mode: 'self_buff', selfHpCost: 5, atkBuffBase: 3.0, mpGain: 3 },
    (r) => `耗1回合（耗5生命）：3 轮内攻击 +${Math.round(3.0 * getRarityMeta(r).utilityMult)}，并回复 3 魔力。`
  ),
  makeActive(
    'w_whirlwind', 'warrior', '旋风利刃', '猛攻', '🌀', 4, 'none', true,
    { mode: 'aoe_dmg', baseFlat: 3, ratioScale: 0.85, pierce: 'none' },
    (r) => `全场横扫：对所有已显露怪物造成（${computeAtkFormula(r, 3, 0.85).text}）范围物理伤害。`
  ),
  makeActive(
    'w_execute', 'warrior', '断罪处决', '猛攻', '🗡️', 3, 'monster', true,
    { mode: 'single_dmg', baseFlat: 5, ratioScale: 1.15, pierce: 'half', executeBonus: 1.7 },
    (r) => `斩杀绝技：造成（${computeAtkFormula(r, 5, 1.15).text}）穿透伤害；目标生命 ≤50% 时伤害 ×1.7！`,
    { minRarity: 'blue' }
  ),
  makeActive(
    'w_iron_wall', 'warrior', '钢铁壁垒', '盾甲', '🏰', 3, 'none', true,
    { mode: 'aoe_dmg', baseFlat: 2, ratioScale: 0.5, shieldFlat: 7, defShieldBase: 1, weakenTurns: 2, isHealOrShield: true },
    (r) => {
      const rm = getRarityMeta(r);
      return `铜墙铁壁：获得（${Math.round(7 * rm.flatBonus)} + 防御）护盾，并使全场怪物虚弱 2 轮（攻-35%）。`;
    }
  ),
  makeActive(
    'w_vampire_strike', 'warrior', '嗜血猛击', '猛攻', '🩸', 3, 'monster', true,
    { mode: 'single_dmg', baseFlat: 3, ratioScale: 0.95, pierce: 'none', lifestealPct: 0.55 },
    (r) => `吸血战技：造成（${computeAtkFormula(r, 3, 0.95).text}）伤害，并回复相当于伤害 55% 的生命。`
  ),
  makeActive(
    'w_taunt_roar', 'warrior', '战吼威慑', '盾甲', '📣', 2, 'none', true,
    { mode: 'aoe_dmg', baseFlat: 1, ratioScale: 0.4, weakenTurns: 2, delayCd: 1, shieldFlat: 3, isHealOrShield: true },
    (r) => `全场压制：获得 +${Math.round(3 * getRarityMeta(r).flatBonus)} 护盾，全场怪物虚弱 2 轮且倒计时 +1。`
  ),
  makeActive(
    'w_sunder_wave', 'warrior', '震地冲击', '猛攻', '💥', 3, 'any_tile', true,
    { mode: 'cross_blast', baseFlat: 3, ratioScale: 0.9, pierce: 'half', armorBreakTurns: 2 },
    (r) => `十字震裂：对十字 5 格怪物造成（${computeAtkFormula(r, 3, 0.9).text}）伤害并破甲，同时震开石板！`
  ),
  makeActive(
    'w_titan_slam', 'warrior', '泰坦重锤', '盾甲', '⚒️', 4, 'monster', true,
    { mode: 'single_dmg', baseFlat: 6, ratioScale: 1.25, pierce: 'full', delayCd: 2 },
    (r) => `无视防御重击：造成（${computeAtkFormula(r, 6, 1.25).text}）真实伤害，并使目标倒计时 +2！`,
    { minRarity: 'purple' }
  ),

  // Warrior 12 Passives
  makePassive('wp_thorns', 'warrior', '铁壁反震', '盾甲被动', '🦔', { hook: 'thorns', baseValue: 2.5 },
    (r) => `拥有护盾受击时，反弹（${Math.round(2.5 * getRarityMeta(r).utilityMult)} + 防御）无视护甲伤害。`),
  makePassive('wp_kill_chain', 'warrior', '斩杀连动', '猛攻被动', '⚡', { hook: 'kill_chain', baseValue: 1 },
    (r) => `击杀怪物时不触发怪物攻击回合，震开周围 1 块石板并回 +${getRarityMeta(r).rank >= 4 ? 2 : 1} 魔力！`, 'blue'),
  makePassive('wp_iron_skin', 'warrior', '钢铁之躯', '盾甲被动', '🧱', { hook: 'round_shield', baseValue: 1.5 },
    (r) => `每回合结束自动获得 +${Math.max(1, Math.round(1.5 * getRarityMeta(r).utilityMult))} 点护盾。`),
  makePassive('wp_lifesteal', 'warrior', '嗜血战意', '猛攻被动', '🩸', { hook: 'kill_heal', baseValue: 2.2 },
    (r) => `每次击杀怪物回复 +${Math.round(2.2 * getRarityMeta(r).utilityMult)} 点生命值。`),
  makePassive('wp_berserk', 'warrior', '狂战血脉', '猛攻被动', '🔥', { hook: 'low_hp_atk', baseValue: 2.0 },
    (r) => `生命低于 60% 时，常驻获得 +${Math.round(2.0 * getRarityMeta(r).utilityMult)} 点攻击力。`),
  makePassive('wp_bulwark', 'warrior', '磐石庇佑', '盾甲被动', '🛡️', { hook: 'floor_shield', baseValue: 7 },
    (r) => `每进入新楼层立刻获得 +${Math.round(7 * getRarityMeta(r).utilityMult)} 点护盾。`),
  makePassive('wp_blade_mastery', 'warrior', '剑术修养', '基础被动', '🗡️', { hook: 'flat_atk', baseValue: 1.6 },
    (r) => `常驻提升攻击力 +${Math.max(1, Math.round(1.6 * getRarityMeta(r).utilityMult))} 点。`),
  makePassive('wp_heavy_armor', 'warrior', '重甲精通', '基础被动', '🦺', { hook: 'flat_def', baseValue: 1.0 },
    (r) => `常驻提升防御力 +${Math.max(1, Math.round(1.0 * getRarityMeta(r).utilityMult))} 点。`),
  makePassive('wp_shield_strike', 'warrior', '攻守兼备', '盾甲被动', '🔰', { hook: 'basic_shield', baseValue: 1.8 },
    (r) => `每次普通攻击获得 +${Math.max(1, Math.round(1.8 * getRarityMeta(r).utilityMult))} 点护盾。`),
  makePassive('wp_cleave_splash', 'warrior', '顺劈溅射', '猛攻被动', '🌪️', { hook: 'basic_splash', baseValue: 0.45 },
    (r) => `普攻时顺带对另 1 只随机怪物造成 ${Math.min(100, Math.round(45 * getRarityMeta(r).utilityMult))}% 攻击的溅射伤害。`),
  makePassive('wp_armor_crush', 'warrior', '碎甲重拳', '猛攻被动', '🥊', { hook: 'basic_armor_break', baseValue: 2 },
    () => `普通攻击命中时，给目标附加 2 轮破甲（无视半数护甲且受伤 +30%）。`),
  makePassive('wp_war_spoils', 'warrior', '战利品嗅觉', '运营被动', '💰', { hook: 'kill_xp', baseValue: 2.5 },
    (r) => `每次击杀怪物额外获得 +${Math.round(2.5 * getRarityMeta(r).utilityMult)} 点探索经验（加速发育！）。`),

  // =========================================================================
  // 🔵 法师 MAGE — 12 Active + 12 Passive = 24 Distinct Skills
  // =========================================================================
  makeActive(
    'm_arcane_bolt', 'mage', '奥术飞弹', '初始远程', '✨', 3, 'monster', true,
    { mode: 'single_dmg', baseFlat: 5, ratioScale: 1.0, pierce: 'half', isRanged: true },
    (r) => `远程法术（无视距离 · 盲打任意未翻板触发双倍偷袭）：穿透50%防御造成（${computeAtkFormula(r, 5, 1.0).text}）伤害。`,
    { isStarter: true }
  ),
  makeActive(
    'm_frostbolt', 'mage', '寒冰箭', '冰系', '❄️', 2, 'monster', true,
    { mode: 'single_dmg', baseFlat: 2, ratioScale: 0.85, pierce: 'half', freezeTurns: 2 },
    (r) => `冰霜控制：造成（${computeAtkFormula(r, 2, 0.85).text}）穿透冰伤并冰冻 ${getRarityMeta(r).rank >= 4 ? 3 : 2} 回合。`
  ),
  makeActive(
    'm_frost_nova', 'mage', '霜环新星', '冰系', '🌨️', 4, 'none', true,
    { mode: 'aoe_dmg', baseFlat: 3, ratioScale: 0.65, pierce: 'half', freezeTurns: 1 },
    (r) => `全场冰冻：冻结全部已显露怪物 ${getRarityMeta(r).rank >= 3 ? 2 : 1} 回合，并造成（${computeAtkFormula(r, 3, 0.65).text}）冰伤。`
  ),
  makeActive(
    'm_fireball', 'mage', '爆裂火球', '火系', '🔥', 3, 'any_tile', true,
    { mode: 'cross_blast', baseFlat: 4, ratioScale: 1.05, pierce: 'half', burnStacks: 2 },
    (r) => `十字轰炸：对十字 5 格怪物造成（${computeAtkFormula(r, 4, 1.05).text}）火伤并挂灼烧，同时炸开石板！`
  ),
  makeActive(
    'm_flame_storm', 'mage', '烈焰风暴', '火系', '☄️', 4, 'none', true,
    { mode: 'aoe_dmg', baseFlat: 4, ratioScale: 0.9, pierce: 'half', burnStacks: 2 },
    (r) => `全场烈焰：对所有已显露怪物造成（${computeAtkFormula(r, 4, 0.9).text}）穿透火伤并挂 2 层灼烧。`
  ),
  makeActive(
    'm_ice_barrier', 'mage', '寒冰护体', '冰系', '🧊', 2, 'none', true,
    { mode: 'self_buff', shieldFlat: 7, iceBarrier: true, isHealOrShield: true },
    (r) => `耗1回合：获得 +${Math.round(7 * getRarityMeta(r).flatBonus)} 护盾，2 轮内反手冻结攻击者 1 回合！`
  ),
  makeActive(
    'm_mana_surge', 'mage', '奥术涌流', '奥术', '🔮', 1, 'none', true,
    { mode: 'self_buff', mpGain: 5, nextSpellBonusBase: 6 },
    (r) => `耗1回合：回复 5 魔力，下一次释放伤害技能额外 +${Math.round(6 * getRarityMeta(r).flatBonus)} 伤害！`,
    { minRarity: 'blue' }
  ),
  makeActive(
    'm_pyroblast', 'mage', '炎爆术', '火系', '🌋', 4, 'monster', true,
    { mode: 'single_dmg', baseFlat: 7, ratioScale: 1.3, pierce: 'half', burnStacks: 3 },
    (r) => `超高倍单体核爆：造成（${computeAtkFormula(r, 7, 1.3).text}）穿透火伤并附加 3 层灼烧！`,
    { minRarity: 'blue' }
  ),
  makeActive(
    'm_blizzard_lance', 'mage', '极冰长枪', '冰系', '🔱', 3, 'monster', true,
    { mode: 'single_dmg', baseFlat: 4, ratioScale: 1.05, pierce: 'full', frozenDouble: true },
    (r) => `碎冰必杀（无视防御）：造成（${computeAtkFormula(r, 4, 1.05).text}）冰伤，目标已冰冻时伤害翻倍！`
  ),
  makeActive(
    'm_ignite_burst', 'mage', '燃烬引爆', '火系', '💣', 3, 'monster', true,
    { mode: 'detonate_burn', baseFlat: 3, pierce: 'full' },
    (r) => {
      const m = Number((2.2 + 0.65 * getRarityMeta(r).utilityMult).toFixed(1));
      return `灼烧引爆（无视防御）：引爆目标全部灼烧层数，造成（层数 × ${m} + 攻击）爆发伤害！`;
    }
  ),
  makeActive(
    'm_arcane_shield', 'mage', '奥术护壁', '奥术', '🔷', 2, 'none', true,
    { mode: 'self_buff', shieldFlat: 6, mpGain: 3, isHealOrShield: true },
    (r) => `耗1回合：获得 +${Math.round(6 * getRarityMeta(r).flatBonus)} 护盾并回复 3 点魔力。`
  ),
  makeActive(
    'm_chain_lightning', 'mage', '连锁闪电', '奥术', '⚡', 4, 'none', true,
    { mode: 'aoe_dmg', baseFlat: 5, ratioScale: 1.0, pierce: 'full', delayCd: 1 },
    (r) => `全体雷罚（无视防御）：对所有怪物造成（${computeAtkFormula(r, 5, 1.0).text}）雷伤并倒计时 +1！`,
    { minRarity: 'purple' }
  ),

  // Mage 12 Passives
  makePassive('mp_frost_shatter', 'mage', '碎冰增幅', '冰系被动', '💎', { hook: 'frost_shatter', baseValue: 24 },
    (r) => `命中已冰冻怪物时，伤害额外提升 +${Math.round(24 * getRarityMeta(r).utilityMult)}%！`),
  makePassive('mp_ember_mana', 'mage', '余烬回收', '火系被动', '🕯️', { hook: 'ember_mana', baseValue: 1.2 },
    (r) => `灼烧每轮伤害 +${Math.max(1, Math.round(1.2 * getRarityMeta(r).utilityMult))}，击杀灼烧怪回复 +2 魔力。`),
  makePassive('mp_spell_echo', 'mage', '法术共鸣', '奥术被动', '🌟', { hook: 'spell_echo', baseValue: 3.0 },
    (r) => `每次释放主动技能后，对随机 1 只怪物追加 ${Math.round(3.0 * getRarityMeta(r).utilityMult)} 点穿透伤害。`),
  makePassive('mp_meditation', 'mage', '奥术冥想', '奥术被动', '📘', { hook: 'flip_mp', baseValue: 1 },
    (r) => `每次翻开新石板额外多回复 +${getRarityMeta(r).rank >= 4 ? 2 : 1} 点魔力值。`),
  makePassive('mp_chill_aura', 'mage', '寒霜光环', '冰系被动', '🌬️', { hook: 'chill_aura', baseValue: 1 },
    () => `翻出的所有新怪物初始攻击倒计时额外 +1（稳占先手！）。`, 'blue'),
  makePassive('mp_pyromania', 'mage', '炽焰引燃', '火系被动', '🔥', { hook: 'basic_burn', baseValue: 0.9 },
    (r) => `普通攻击命中时，给目标附加 ${Math.max(1, Math.round(0.9 * getRarityMeta(r).utilityMult))} 层灼烧。`),
  makePassive('mp_arcane_focus', 'mage', '奥术专注', '基础被动', '🪄', { hook: 'flat_atk', baseValue: 1.6 },
    (r) => `常驻提升攻击/法强 +${Math.max(1, Math.round(1.6 * getRarityMeta(r).utilityMult))} 点。`),
  makePassive('mp_mana_shield', 'mage', '魔力护膜', '奥术被动', '🫧', { hook: 'skill_shield', baseValue: 2.5 },
    (r) => `每次释放主动技能自动获得 +${Math.round(2.5 * getRarityMeta(r).utilityMult)} 点护盾。`),
  makePassive('mp_frost_touch', 'mage', '霜冻之触', '冰系被动', '🧤', { hook: 'basic_freeze', baseValue: 22 },
    (r) => `普通攻击有 ${Math.min(75, Math.round(22 * getRarityMeta(r).utilityMult))}% 概率直接冰冻目标 1 回合。`),
  makePassive('mp_wisdom_scroll', 'mage', '博学秘典', '运营被动', '📜', { hook: 'kill_xp', baseValue: 2.5 },
    (r) => `每次击杀怪物额外获得 +${Math.round(2.5 * getRarityMeta(r).utilityMult)} 点探索经验。`),
  makePassive('mp_elemental_crit', 'mage', '元素暴击', '火系被动', '🎯', { hook: 'crit_chance', baseValue: 14 },
    (r) => `普攻与技能获得 ${Math.min(65, Math.round(14 * getRarityMeta(r).utilityMult))}% 暴击率（暴击造成 1.6 倍伤害）。`),
  makePassive('mp_arcane_shell', 'mage', '秘法护体', '基础被动', '🛡️', { hook: 'arcane_shell', baseValue: 1.0 },
    (r) => `常驻防御 +${Math.max(1, Math.round(1.0 * getRarityMeta(r).utilityMult))}，且进层额外回 2 魔力。`),

  // =========================================================================
  // 🟡 牧师 CLERIC — 12 Active + 12 Passive = 24 Distinct Skills
  // =========================================================================
  makeActive(
    'c_heal', 'cleric', '圣光愈合', '初始治疗', '💚', 4, 'none', true,
    { mode: 'self_buff', healFlat: 10, isHealOrShield: true },
    (r) => `单体治疗（耗1回合）：立刻回复 ${Math.round(10 * getRarityMeta(r).flatBonus)} 点生命值。`,
    { isStarter: true }
  ),
  makeActive(
    'c_divine_aegis', 'cleric', '神圣庇护', '医疗', '✨', 3, 'none', true,
    { mode: 'aoe_dmg', baseFlat: 3, ratioScale: 0.6, pierce: 'full', shieldFlat: 7, sanctuary: true, isHealOrShield: true },
    (r) => {
      const rm = getRarityMeta(r);
      return `护盾群伤：获得 +${Math.round(7 * rm.flatBonus)} 护盾，全场造成 ${Math.round(3 * rm.flatBonus)} 穿透圣伤，本轮怪伤减半。`;
    }
  ),
  makeActive(
    'c_holy_smite', 'cleric', '圣光裁决', '医疗', '☀️', 2, 'monster', true,
    { mode: 'single_dmg', baseFlat: 3, ratioScale: 0.95, pierce: 'half', healFlat: 3, isHealOrShield: true },
    (r) => `惩戒续航：造成（${computeAtkFormula(r, 3, 0.95).text}）穿透圣伤，并回复 ${Math.round(3 * getRarityMeta(r).flatBonus)} 生命。`
  ),
  makeActive(
    'c_venom_curse', 'cleric', '毒藤诅咒', '毒系', '☠️', 2, 'monster', true,
    { mode: 'single_dmg', baseFlat: 1, ratioScale: 0.5, pierce: 'full', poisonStacks: 2.5, weakenTurns: 2, delayCd: 1 },
    (r) => `毒控单体：施加 ${Math.round(2.5 * getRarityMeta(r).flatBonus)} 层中毒（无视防御）、虚弱 2 轮且倒计时 +1。`
  ),
  makeActive(
    'c_plague_spread', 'cleric', '瘟疫扩散', '毒系', '🧪', 3, 'none', true,
    { mode: 'aoe_dmg', baseFlat: 1, ratioScale: 0.3, pierce: 'full', poisonStacks: 2.0 },
    (r) => `全体叠毒：给全场已显露怪物施加 ${Math.round(2.0 * getRarityMeta(r).flatBonus)} 层中毒并立刻结算一次毒伤！`
  ),
  makeActive(
    'c_toxic_detonate', 'cleric', '剧毒引爆', '毒系', '💣', 3, 'monster', true,
    { mode: 'detonate_poison', baseFlat: 2, pierce: 'full' },
    (r) => {
      const m = Number((1.7 + 0.55 * getRarityMeta(r).utilityMult).toFixed(1));
      return `剧毒爆发（无视防御）：引爆目标全部中毒层数，造成（层数 × ${m} + 攻击）爆发伤害！`;
    },
    { minRarity: 'blue' }
  ),
  makeActive(
    'c_immortal_vow', 'cleric', '不朽圣契', '医疗', '🕊️', 4, 'none', true,
    { mode: 'self_buff', shieldFlat: 12, immortal: true, isHealOrShield: true },
    (r) => `耗1回合：获得 +${Math.round(12 * getRarityMeta(r).flatBonus)} 护盾并附加一次免死圣契！`,
    { minRarity: 'purple' }
  ),
  makeActive(
    'c_holy_beam', 'cleric', '审判圣柱', '医疗', '🌩️', 3, 'monster', true,
    { mode: 'single_dmg', baseFlat: 6, ratioScale: 1.2, pierce: 'full' },
    (r) => `高倍神圣打击（无视防御）：对单体造成（${computeAtkFormula(r, 6, 1.2).text}）穿透圣光伤害！`,
    { minRarity: 'blue' }
  ),
  makeActive(
    'c_venom_bomb', 'cleric', '毒雾爆弹', '毒系', '🫧', 3, 'any_tile', true,
    { mode: 'cross_blast', baseFlat: 2, ratioScale: 0.65, pierce: 'full', poisonStacks: 2.2 },
    (r) => `十字毒爆：炸开十字 5 格石板，对范围内怪物造成伤害并叠加 ${Math.round(2.2 * getRarityMeta(r).flatBonus)} 层中毒！`
  ),
  makeActive(
    'c_blessed_shield', 'cleric', '祝福圣盾', '医疗', '🛡️', 2, 'none', true,
    { mode: 'self_buff', shieldFlat: 6, healFlat: 5, isHealOrShield: true },
    (r) => {
      const rm = getRarityMeta(r);
      return `耗1回合：获得 +${Math.round(6 * rm.flatBonus)} 护盾并回复 ${Math.round(5 * rm.flatBonus)} 生命。`;
    }
  ),
  makeActive(
    'c_soul_drain', 'cleric', '蚀魂吸取', '毒系', '🟣', 3, 'monster', true,
    { mode: 'single_dmg', baseFlat: 4, ratioScale: 0.95, pierce: 'full', lifestealPct: 0.75, poisonStacks: 1.5 },
    (r) => `吸血毒咒（无视防御）：造成（${computeAtkFormula(r, 4, 0.95).text}）伤害，回复 75% 生命并挂毒。`
  ),
  makeActive(
    'c_radiant_wrath', 'cleric', '圣域天罚', '医疗', '👑', 4, 'none', true,
    { mode: 'aoe_dmg', baseFlat: 5, ratioScale: 1.05, pierce: 'full', healFlat: 6, isHealOrShield: true },
    (r) => `终极神罚（无视防御）：全场造成（${computeAtkFormula(r, 5, 1.05).text}）圣光伤害并回复 ${Math.round(6 * getRarityMeta(r).flatBonus)} 生命！`,
    { minRarity: 'purple' }
  ),

  // Cleric 12 Passives
  makePassive('cp_holy_smite', 'cleric', '圣光护佑', '医疗被动', '🌟', { hook: 'heal_smite', baseValue: 3.5 },
    (r) => `释放治疗/护盾技能时，对随机 1 只怪物降下 ${Math.round(3.5 * getRarityMeta(r).utilityMult)} 点穿透圣伤。`),
  makePassive('cp_flip_poison', 'cleric', '蚀骨翻板', '毒系被动', '🌿', { hook: 'flip_poison', baseValue: 1.2 },
    (r) => `每翻开一块新石板，全场中毒怪物立刻结算一次毒伤（额外 +${Math.max(0, Math.round((getRarityMeta(r).utilityMult - 1) * 1.5))}）！`),
  makePassive('cp_toxic_touch', 'cleric', '剧毒之触', '毒系被动', '🐍', { hook: 'basic_poison', baseValue: 1.1 },
    (r) => `普通攻击命中时，自动附加 ${Math.max(1, Math.round(1.1 * getRarityMeta(r).utilityMult))} 层中毒。`),
  makePassive('cp_blessed_vitality', 'cleric', '祝福生机', '医疗被动', '🍀', { hook: 'round_heal', baseValue: 1.5 },
    (r) => `每回合结束自动回复 +${Math.max(1, Math.round(1.5 * getRarityMeta(r).utilityMult))} 点生命值。`),
  makePassive('cp_venom_spread', 'cleric', '瘟疫传染', '毒系被动', '🦠', { hook: 'poison_spread', baseValue: 1 },
    () => `中毒怪物死亡时，将其全部中毒层数传染给随机另一只已显露怪物！`),
  makePassive('cp_guardian_grace', 'cleric', '圣盾恩典', '医疗被动', '🔔', { hook: 'floor_grace', baseValue: 6.5 },
    (r) => `每进入新楼层获得 +${Math.round(6.5 * getRarityMeta(r).utilityMult)} 点护盾并额外回 2 魔力。`),
  makePassive('cp_devotion', 'cleric', '虔诚信仰', '基础被动', '📿', { hook: 'flat_atk', baseValue: 1.5 },
    (r) => `常驻提升攻击力 +${Math.max(1, Math.round(1.5 * getRarityMeta(r).utilityMult))} 点。`),
  makePassive('cp_sanctified_robe', 'cleric', '圣洁法袍', '基础被动', '🧥', { hook: 'flat_def', baseValue: 1.0 },
    (r) => `常驻提升防御力 +${Math.max(1, Math.round(1.0 * getRarityMeta(r).utilityMult))} 点。`),
  makePassive('cp_toxic_weaken', 'cleric', '神经毒素', '毒系被动', '🧬', { hook: 'poison_weaken', baseValue: 2 },
    () => `攻击已中毒的怪物时，使其虚弱 2 轮（攻击力 -35%）。`),
  makePassive('cp_sacred_ward', 'cleric', '圣言结界', '医疗被动', '💠', { hook: 'skill_shield', baseValue: 2.6 },
    (r) => `每次释放主动技能自动获得 +${Math.round(2.6 * getRarityMeta(r).utilityMult)} 点护盾。`),
  makePassive('cp_alchemist_eye', 'cleric', '秘药学识', '运营被动', '⚗️', { hook: 'kill_xp', baseValue: 2.5 },
    (r) => `每次击杀怪物额外获得 +${Math.round(2.5 * getRarityMeta(r).utilityMult)} 点探索经验。`),
  makePassive('cp_soul_harvest', 'cleric', '灵魂滋养', '医疗被动', '🕯️', { hook: 'kill_soul', baseValue: 2.0 },
    (r) => `每次击杀怪物回复 +${Math.round(2.0 * getRarityMeta(r).utilityMult)} 生命与 +1 魔力。`),

  // =========================================================================
  // ⚪ 中立 NEUTRAL — 6 Active + 6 Passive = 12 Universal Skills (All Classes!)
  // =========================================================================
  makeActive(
    'n_boss_radar', 'neutral', '寻龙罗盘', '中立探查', '🧭', 2, 'none', true,
    { mode: 'scout_boss', isRanged: true },
    (r) =>
      getRarityMeta(r).rank >= 4
        ? `中立探查：精准标记本层守关 Boss 格（直接翻开或技能攻击均可双倍偷袭！），并附赠 +10 护盾！`
        : `中立探查：感应并标记本层守关 Boss 所在石板（👑标记，直接翻开或技能攻击均可触发双倍偷袭！）`,
    { cooldown: 4 }
  ),
  makeActive(
    'n_scan_2x2', 'neutral', '区域侦测', '中立探查', '🔍', 2, 'any_tile', true,
    { mode: 'scan_2x2', isRanged: true, canBlindCast: true },
    (r) =>
      getRarityMeta(r).rank >= 4
        ? `中立侦测（远程）：探查目标为左上角的 2×2 区域有无隐藏怪物，并自动安全翻开区域内无怪格！`
        : `中立侦测（远程）：探查目标为左上角的 2×2 区域内是否有隐藏怪物，并在石板上标记安全/危险！`,
    { cooldown: 2 }
  ),
  makeActive(
    'n_treasure_sense', 'neutral', '寻宝罗盘', '中立探查', '🗝️', 2, 'none', true,
    { mode: 'scout_treasure', isRanged: true },
    () => `中立探查：透视标记本层所有尚未翻开的技能宝箱、钥匙与圣泉所在的石板！`,
    { cooldown: 3 }
  ),
  makeActive(
    'n_smoke_bomb', 'neutral', '遗迹烟雾弹', '中立战术', '💨', 2, 'none', true,
    { mode: 'smoke_bomb', isRanged: true, weakenTurns: 2, delayCd: 1 },
    (r) =>
      `中立战术：投掷烟雾弹使全场所有已显露怪物攻击倒计时 +${getRarityMeta(r).rank >= 3 ? 2 : 1} 并虚弱 2 轮！`,
    { cooldown: 3 }
  ),
  makeActive(
    'n_recharge', 'neutral', '战术调息', '中立战术', '⏳', 0, 'none', true,
    { mode: 'recharge', isRanged: true },
    (r) => {
      const mp = Math.round(2 + getRarityMeta(r).rank * 0.8);
      const cdCut = getRarityMeta(r).rank >= 3 ? 2 : 1;
      return `中立调息（0⚡·耗1回合）：立刻回复 +${mp} 魔力，并使其他所有冷却中技能冷却 -${cdCut} 回合！`;
    },
    { cooldown: 3 }
  ),
  makeActive(
    'n_safe_pickaxe', 'neutral', '破石飞镐', '中立探查', '⛏️', 2, 'any_tile', true,
    { mode: 'safe_pickaxe', isRanged: true, baseFlat: 3, pierce: 'half' },
    (r) => `中立远程：隔空翻开全图任意 1 块未翻石板；若下方藏怪则触发双倍偷袭造成 ${Math.round(3 * getRarityMeta(r).flatBonus) * 2} 伤害且本回合不反击！`,
    { cooldown: 2 }
  ),

  // Neutral 6 Passives
  makePassive(
    'np_monster_eye', 'neutral', '探查', '中立探查被动', '👁️',
    { hook: 'reveal_hidden_mobs', baseValue: 2 },
    (r) =>
      `每进入新楼层，自动标记出 ${PROBE_REVEAL_COUNTS[r]} 个未翻开小怪的位置（👁️潜怪预警，直接翻开或用技能均可触发双倍偷袭）！`
  ),
  makePassive(
    'np_quick_cd', 'neutral', '迅捷', '中立战术被动', '⏱️',
    { hook: 'kill_cd_reduce', baseValue: 1 },
    (r) => {
      const rule = SWIFT_CD_RULES[r];
      if (rule.resetAll) return `每击杀 1 只怪物时，所有主动技能立刻刷新冷却！`;
      return `每击杀 ${rule.killsNeeded} 只怪物时，所有冷却中的主动技能冷却时间 -${rule.cdReduce} 回合！`;
    }
  ),
  makePassive(
    'np_spring_blessing', 'neutral', '回复', '中立运营被动', '💧',
    { hook: 'spring_boost', baseValue: 6 },
    (r) => `饮用圣泉与进入新楼层时，额外多回复 +${Math.round(6 * getRarityMeta(r).utilityMult)} 点生命与 +1 魔力。`
  ),
  makePassive(
    'np_treasure_hunter', 'neutral', '博学', '中立运营被动', '📚',
    { hook: 'xp_percent', baseValue: 20 },
    (r) => `获得的所有探索经验额外提升 +${Math.round(20 * getRarityMeta(r).utilityMult)}%（加速升级三选一！）。`
  ),
  makePassive(
    'np_danger_sense', 'neutral', '感知', '中立探查被动', '🔮',
    { hook: 'extra_clues', baseValue: 10 },
    (r) => `空白地板浮现怪物距离提示的概率额外提升 +${SENSE_CLUE_BONUS_PCT[r]}%！`
  ),
  makePassive(
    'np_stone_heart', 'neutral', '坚韧', '中立生存被动', '🪨',
    { hook: 'floor_vitality', baseValue: 5 },
    (r) => `每进入新楼层，永久增加 +${Math.round(5 * getRarityMeta(r).utilityMult)} 生命上限并回复等量生命。`
  ),
];

export const ALL_SKILLS: Record<string, FullSkillTemplate> = Object.fromEntries(
  SKILL_LIST.map((s) => [s.id, s])
);

export function getSkillTemplate(skillId: string): FullSkillTemplate {
  return ALL_SKILLS[skillId] ?? ALL_SKILLS.w_slash;
}

/**
 * Returns the skill pool available to a class (class-specific skills + neutral skills!).
 */
export function getRoleSkillPool(
  roleId: RoleId,
  kind?: SkillKind,
  includeNeutral = true
): FullSkillTemplate[] {
  return SKILL_LIST.filter(
    (s) =>
      (s.roleId === roleId || (includeNeutral && s.roleId === 'neutral')) &&
      (kind === undefined || s.kind === kind)
  );
}
