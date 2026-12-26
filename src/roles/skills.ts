import { getRarityMeta } from '../core/rarity';
import type { RarityId, RoleId, SkillTemplate } from '../core/types';
import { getActiveBalanceConfig } from '../core/balance';

export interface RoleMeta {
  id: RoleId;
  name: string;
  title: string;
  color: string;
  tagline: string;
  starterSkillId: string;
  starterSummary: string;
}

export const ROLES: RoleMeta[] = [
  {
    id: 'warrior',
    name: '战士',
    title: '遗迹剑士',
    color: '#e06d44',
    tagline: '初始自带单体剑术，局内自由构筑盾甲铁壁、猛攻斩杀或双修流派',
    starterSkillId: 'w_slash',
    starterSummary: '初始技能：【破阵斩】（单体剑术攻击）',
  },
  {
    id: 'mage',
    name: '法师',
    title: '奥术学者',
    color: '#4ea8ff',
    tagline: '初始自带单体奥术，局内自由构筑冰霜控场、烈焰轰炸或冰火双修',
    starterSkillId: 'm_arcane_bolt',
    starterSummary: '初始技能：【奥术飞弹】（单体法术伤害）',
  },
  {
    id: 'cleric',
    name: '牧师',
    title: '神庙祭司',
    color: '#f5c973',
    tagline: '初始自带单体治疗，局内自由构筑圣光护盾、剧毒蚀骨或医毒双修',
    starterSkillId: 'c_heal',
    starterSummary: '初始技能：【圣光愈合】（单体生命治疗）',
  },
];

export function getRoleMeta(roleId: RoleId): RoleMeta {
  return ROLES.find((r) => r.id === roleId) ?? ROLES[0];
}

export function getRoleBaseStats(roleId: RoleId) {
  return getActiveBalanceConfig().roleStats[roleId];
}

/** Helper scaling factor combining skill rarity + skill level */
export function skillPowerScale(level: number, rarity: RarityId): number {
  const mult = getRarityMeta(rarity).powerMult;
  return mult * (1 + (level - 1) * 0.28);
}

export const ALL_SKILLS: Record<string, SkillTemplate> = {
  // =========================================================================
  // 🔴 战士 WARRIOR (1 Starter + 6 Active + 6 Passive)
  // =========================================================================
  w_slash: {
    id: 'w_slash',
    roleId: 'warrior',
    kind: 'active',
    name: '破阵斩',
    tag: '初始剑术',
    icon: '⚔️',
    cost: 2,
    targetType: 'monster',
    endsTurn: true,
    isStarter: true,
    description: (lv, r) => {
      const bonus = Math.round(4 * skillPowerScale(lv, r));
      const pct = Math.round((1.35 + (lv - 1) * 0.15) * 100);
      return `单体剑术：对选定怪物造成（${pct}%攻击 + ${bonus}）点物理伤害。`;
    },
  },
  w_raise_shield: {
    id: 'w_raise_shield',
    roleId: 'warrior',
    kind: 'active',
    name: '举盾坚守',
    tag: '盾甲',
    icon: '🛡️',
    cost: 2,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const sh = Math.round(12 * skillPowerScale(lv, r));
      return `瞬发（不耗回合）：获得（${sh} + 护甲×2）点护盾，本轮受到伤害减半。`;
    },
  },
  w_shield_bash: {
    id: 'w_shield_bash',
    roleId: 'warrior',
    kind: 'active',
    name: '盾牌猛击',
    tag: '盾甲',
    icon: '🔨',
    cost: 3,
    targetType: 'monster',
    endsTurn: true,
    description: (lv, r) => {
      const bonus = Math.round(5 * skillPowerScale(lv, r));
      return `单体控制：造成（攻击 + 护盾×0.9 + ${bonus}）伤害，并使目标攻击倒计时 +1。`;
    },
  },
  w_heavy_cleave: {
    id: 'w_heavy_cleave',
    roleId: 'warrior',
    kind: 'active',
    name: '裂地重斩',
    tag: '猛攻',
    icon: '🪓',
    cost: 2,
    targetType: 'monster',
    endsTurn: true,
    description: (lv, r) => {
      const bonus = Math.round(7 * skillPowerScale(lv, r));
      return `爆发破甲：对单体造成（170%攻击 + ${bonus}）伤害，附加 2 轮破甲（受伤 +35%）。`;
    },
  },
  w_blood_fury: {
    id: 'w_blood_fury',
    roleId: 'warrior',
    kind: 'active',
    name: '浴血狂袭',
    tag: '猛攻',
    icon: '💢',
    cost: 2,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const atkGain = Math.round(4 * skillPowerScale(lv, r));
      return `瞬发（不耗回合）：消耗 5 点生命，3 轮内攻击 +${atkGain}，并回复 2 点魔力。`;
    },
  },
  w_whirlwind: {
    id: 'w_whirlwind',
    roleId: 'warrior',
    kind: 'active',
    name: '旋风利刃',
    tag: '猛攻',
    icon: '🌀',
    cost: 4,
    targetType: 'none',
    endsTurn: true,
    minRarity: 'green',
    description: (lv, r) => {
      const bonus = Math.round(6 * skillPowerScale(lv, r));
      return `全场横扫：对所有已显露怪物造成（115%攻击 + ${bonus}）点范围物理伤害。`;
    },
  },
  w_execute: {
    id: 'w_execute',
    roleId: 'warrior',
    kind: 'active',
    name: '断罪处决',
    tag: '猛攻',
    icon: '🗡️',
    cost: 3,
    targetType: 'monster',
    endsTurn: true,
    minRarity: 'blue',
    description: (lv, r) => {
      const bonus = Math.round(10 * skillPowerScale(lv, r));
      return `斩杀绝技：造成（160%攻击 + ${bonus}）伤害；目标生命低于 50% 时伤害翻倍！`;
    },
  },

  // Warrior Passives
  wp_thorns: {
    id: 'wp_thorns',
    roleId: 'warrior',
    kind: 'passive',
    name: '铁壁反震',
    tag: '盾甲被动',
    icon: '🦔',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const dmg = Math.round(4 * skillPowerScale(lv, r));
      return `拥有护盾受击时，反弹（${dmg} + 护甲）点伤害给攻击者。`;
    },
  },
  wp_kill_chain: {
    id: 'wp_kill_chain',
    roleId: 'warrior',
    kind: 'passive',
    name: '斩杀连动',
    tag: '猛攻被动',
    icon: '⚡',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    minRarity: 'green',
    description: (lv, r) => {
      const extraMp = Math.round(skillPowerScale(lv, r)) >= 2 ? 2 : 1;
      return `击杀怪物时本次行动不触发怪物回合，震开周围 1 块石板并额外回 ${extraMp} 魔力！`;
    },
  },
  wp_iron_skin: {
    id: 'wp_iron_skin',
    roleId: 'warrior',
    kind: 'passive',
    name: '钢铁之躯',
    tag: '盾甲被动',
    icon: '🧱',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const sh = Math.max(2, Math.round(2.5 * skillPowerScale(lv, r)));
      return `每回合结束自动获得 +${sh} 点护盾。`;
    },
  },
  wp_lifesteal: {
    id: 'wp_lifesteal',
    roleId: 'warrior',
    kind: 'passive',
    name: '嗜血战意',
    tag: '猛攻被动',
    icon: '🩸',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const heal = Math.round(4 * skillPowerScale(lv, r));
      return `每次击杀怪物立刻回复 ${heal} 点生命值。`;
    },
  },
  wp_berserk: {
    id: 'wp_berserk',
    roleId: 'warrior',
    kind: 'passive',
    name: '狂战血脉',
    tag: '猛攻被动',
    icon: '🔥',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const bonus = Math.round(3.5 * skillPowerScale(lv, r));
      return `生命值低于 65% 时，常驻获得 +${bonus} 点额外攻击力。`;
    },
  },
  wp_bulwark: {
    id: 'wp_bulwark',
    roleId: 'warrior',
    kind: 'passive',
    name: '磐石庇佑',
    tag: '盾甲被动',
    icon: '🏰',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const sh = Math.round(14 * skillPowerScale(lv, r));
      return `每进入新楼层立刻获得 +${sh} 点开局护盾。`;
    },
  },

  // =========================================================================
  // 🔵 法师 MAGE (1 Starter + 6 Active + 6 Passive)
  // =========================================================================
  m_arcane_bolt: {
    id: 'm_arcane_bolt',
    roleId: 'mage',
    kind: 'active',
    name: '奥术飞弹',
    tag: '初始法术',
    icon: '✨',
    cost: 2,
    targetType: 'monster',
    endsTurn: true,
    isStarter: true,
    description: (lv, r) => {
      const dmg = Math.round(7 * skillPowerScale(lv, r));
      return `单体法术：对选定怪物造成（攻击 + ${dmg}）点精准奥术伤害。`;
    },
  },
  m_frostbolt: {
    id: 'm_frostbolt',
    roleId: 'mage',
    kind: 'active',
    name: '寒冰箭',
    tag: '冰系',
    icon: '❄️',
    cost: 2,
    targetType: 'monster',
    endsTurn: true,
    description: (lv, r) => {
      const dmg = Math.round(5 * skillPowerScale(lv, r));
      const turns = getRarityMeta(r).rank >= 4 ? 3 : 2;
      return `单体强控：造成（攻击 + ${dmg}）冰伤并冰冻 ${turns} 回合（暂停攻击并解除封锁）。`;
    },
  },
  m_frost_nova: {
    id: 'm_frost_nova',
    roleId: 'mage',
    kind: 'active',
    name: '霜环新星',
    tag: '冰系',
    icon: '🌨️',
    cost: 4,
    targetType: 'none',
    endsTurn: true,
    minRarity: 'green',
    description: (lv, r) => {
      const dmg = Math.round(6 * skillPowerScale(lv, r));
      const turns = getRarityMeta(r).rank >= 3 ? 2 : 1;
      return `全场控场：冻结所有已显露怪物 ${turns} 回合，并造成 ${dmg} 点范围冰伤。`;
    },
  },
  m_fireball: {
    id: 'm_fireball',
    roleId: 'mage',
    kind: 'active',
    name: '爆裂火球',
    tag: '火系',
    icon: '🔥',
    cost: 3,
    targetType: 'any_tile',
    endsTurn: true,
    description: (lv, r) => {
      const dmg = Math.round(8 * skillPowerScale(lv, r));
      return `十字轰炸：对十字 5 格怪物造成（120%攻击 + ${dmg}）火伤并挂灼烧，同时炸开未翻石板！`;
    },
  },
  m_flame_storm: {
    id: 'm_flame_storm',
    roleId: 'mage',
    kind: 'active',
    name: '烈焰风暴',
    tag: '火系',
    icon: '☄️',
    cost: 4,
    targetType: 'none',
    endsTurn: true,
    minRarity: 'green',
    description: (lv, r) => {
      const dmg = Math.round(7 * skillPowerScale(lv, r));
      return `全场爆发：对所有已显露怪物造成（攻击 + ${dmg}）火伤，并叠加 2 层灼烧。`;
    },
  },
  m_ice_barrier: {
    id: 'm_ice_barrier',
    roleId: 'mage',
    kind: 'active',
    name: '寒冰护体',
    tag: '冰系',
    icon: '🧊',
    cost: 2,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const sh = Math.round(12 * skillPowerScale(lv, r));
      return `瞬发（不耗回合）：获得 +${sh} 点寒冰护盾，2 轮内反手冻结攻击你的怪物 1 回合！`;
    },
  },
  m_mana_surge: {
    id: 'm_mana_surge',
    roleId: 'mage',
    kind: 'active',
    name: '奥术涌流',
    tag: '奥术',
    icon: '🔮',
    cost: 1,
    targetType: 'none',
    endsTurn: false,
    minRarity: 'blue',
    description: (lv, r) => {
      const bonus = Math.round(8 * skillPowerScale(lv, r));
      return `瞬发（不耗回合）：回复 4 点魔力，且下一次释放伤害技能额外 +${bonus} 伤害！`;
    },
  },

  // Mage Passives
  mp_frost_shatter: {
    id: 'mp_frost_shatter',
    roleId: 'mage',
    kind: 'passive',
    name: '碎冰增幅',
    tag: '冰系被动',
    icon: '💎',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const pct = Math.round(30 + 18 * skillPowerScale(lv, r));
      return `攻击或施法命中已冻结怪物时，伤害额外提升 +${pct}%！`;
    },
  },
  mp_ember_mana: {
    id: 'mp_ember_mana',
    roleId: 'mage',
    kind: 'passive',
    name: '余烬回收',
    tag: '火系被动',
    icon: '🕯️',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const bonus = Math.max(1, Math.round(1.5 * skillPowerScale(lv, r)));
      return `灼烧每轮伤害额外 +${bonus}，且击杀灼烧中的怪物立刻回复 2 点魔力。`;
    },
  },
  mp_spell_echo: {
    id: 'mp_spell_echo',
    roleId: 'mage',
    kind: 'passive',
    name: '法术共鸣',
    tag: '奥术被动',
    icon: '🌟',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    minRarity: 'green',
    description: (lv, r) => {
      const dmg = Math.round(5 * skillPowerScale(lv, r));
      return `每次释放主动技能后，自动对随机 1 只怪物追加 ${dmg} 点奥术弹伤害。`;
    },
  },
  mp_meditation: {
    id: 'mp_meditation',
    roleId: 'mage',
    kind: 'passive',
    name: '奥术冥想',
    tag: '奥术被动',
    icon: '📘',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const mp = getRarityMeta(r).rank >= 4 || lv >= 3 ? 2 : 1;
      return `每次翻开新石板时，额外多回复 +${mp} 点魔力值。`;
    },
  },
  mp_chill_aura: {
    id: 'mp_chill_aura',
    roleId: 'mage',
    kind: 'passive',
    name: '寒霜光环',
    tag: '冰系被动',
    icon: '🌬️',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    minRarity: 'blue',
    description: () => `翻出的所有新怪物初始攻击倒计时额外 +1（让你稳占先手！）。`,
  },
  mp_pyromania: {
    id: 'mp_pyromania',
    roleId: 'mage',
    kind: 'passive',
    name: '炽焰引燃',
    tag: '火系被动',
    icon: '💥',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const stacks = Math.max(1, Math.round(skillPowerScale(lv, r)));
      return `普通攻击也会给目标附加 ${stacks} 层灼烧（每轮结束持续掉血）。`;
    },
  },

  // =========================================================================
  // 🟡 牧师 CLERIC (1 Starter + 6 Active + 6 Passive)
  // =========================================================================
  c_heal: {
    id: 'c_heal',
    roleId: 'cleric',
    kind: 'active',
    name: '圣光愈合',
    tag: '初始治疗',
    icon: '💚',
    cost: 2,
    targetType: 'none',
    endsTurn: false,
    isStarter: true,
    description: (lv, r) => {
      const heal = Math.round(14 * skillPowerScale(lv, r));
      return `单体治疗（瞬发）：立刻回复 ${heal} 点生命值（联机可治疗指定队友）。`;
    },
  },
  c_divine_aegis: {
    id: 'c_divine_aegis',
    roleId: 'cleric',
    kind: 'active',
    name: '神圣庇护',
    tag: '医疗',
    icon: '✨',
    cost: 3,
    targetType: 'none',
    endsTurn: true,
    description: (lv, r) => {
      const sh = Math.round(15 * skillPowerScale(lv, r));
      const dmg = Math.round(6 * skillPowerScale(lv, r));
      return `护盾群伤：获得 +${sh} 护盾，圣光打击全场造成 ${dmg} 伤害，且本轮怪物伤害减半。`;
    },
  },
  c_holy_smite: {
    id: 'c_holy_smite',
    roleId: 'cleric',
    kind: 'active',
    name: '圣光裁决',
    tag: '医疗',
    icon: '☀️',
    cost: 2,
    targetType: 'monster',
    endsTurn: true,
    description: (lv, r) => {
      const dmg = Math.round(7 * skillPowerScale(lv, r));
      const heal = Math.round(5 * skillPowerScale(lv, r));
      return `惩戒续航：对单体造成（攻击 + ${dmg}）圣光伤害，并回复 ${heal} 点生命。`;
    },
  },
  c_venom_curse: {
    id: 'c_venom_curse',
    roleId: 'cleric',
    kind: 'active',
    name: '毒藤诅咒',
    tag: '毒系',
    icon: '☠️',
    cost: 2,
    targetType: 'monster',
    endsTurn: true,
    description: (lv, r) => {
      const stacks = Math.round(4 * skillPowerScale(lv, r));
      return `毒控单体：施加 ${stacks} 层中毒、虚弱 2 轮（攻 -35%），并使倒计时 +1。`;
    },
  },
  c_plague_spread: {
    id: 'c_plague_spread',
    roleId: 'cleric',
    kind: 'active',
    name: '瘟疫扩散',
    tag: '毒系',
    icon: '🧪',
    cost: 3,
    targetType: 'none',
    endsTurn: true,
    minRarity: 'green',
    description: (lv, r) => {
      const stacks = Math.round(3 * skillPowerScale(lv, r));
      return `全体叠毒：给全场已显露怪物施加 ${stacks} 层中毒，并立刻结算一次全场毒伤！`;
    },
  },
  c_toxic_detonate: {
    id: 'c_toxic_detonate',
    roleId: 'cleric',
    kind: 'active',
    name: '剧毒引爆',
    tag: '毒系',
    icon: '💣',
    cost: 3,
    targetType: 'monster',
    endsTurn: true,
    minRarity: 'blue',
    description: (lv, r) => {
      const mult = (2.2 + 0.4 * skillPowerScale(lv, r)).toFixed(1);
      return `剧毒爆发：引爆目标身上全部中毒层数，立刻造成（中毒层数 × ${mult} + 攻击）点爆发伤害！`;
    },
  },
  c_immortal_vow: {
    id: 'c_immortal_vow',
    roleId: 'cleric',
    kind: 'active',
    name: '不朽圣契',
    tag: '医疗',
    icon: '🕊️',
    cost: 4,
    targetType: 'none',
    endsTurn: false,
    minRarity: 'purple',
    description: (lv, r) => {
      const sh = Math.round(22 * skillPowerScale(lv, r));
      return `瞬发（不耗回合）：获得 +${sh} 护盾，并附加一次免死圣契（抵挡致命伤回血至 30%）。`;
    },
  },

  // Cleric Passives
  cp_holy_smite: {
    id: 'cp_holy_smite',
    roleId: 'cleric',
    kind: 'passive',
    name: '圣光护佑',
    tag: '医疗被动',
    icon: '🌟',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const dmg = Math.round(5 * skillPowerScale(lv, r));
      return `每次释放治疗或护盾技能，对随机 1 只怪物降下 ${dmg} 点圣光惩戒。`;
    },
  },
  cp_flip_poison: {
    id: 'cp_flip_poison',
    roleId: 'cleric',
    kind: 'passive',
    name: '蚀骨翻板',
    tag: '毒系被动',
    icon: '🌿',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const bonus = Math.max(0, Math.round((skillPowerScale(lv, r) - 1) * 2));
      return `每翻开一块新石板，全场中毒怪物立刻结算一次毒伤${bonus > 0 ? `（额外 +${bonus}）` : ''}！`;
    },
  },
  cp_toxic_touch: {
    id: 'cp_toxic_touch',
    roleId: 'cleric',
    kind: 'passive',
    name: '剧毒之触',
    tag: '毒系被动',
    icon: '🐍',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const stacks = Math.max(1, Math.round(1.5 * skillPowerScale(lv, r)));
      return `普通攻击命中怪物时，自动附加 ${stacks} 层中毒。`;
    },
  },
  cp_blessed_vitality: {
    id: 'cp_blessed_vitality',
    roleId: 'cleric',
    kind: 'passive',
    name: '祝福生机',
    tag: '医疗被动',
    icon: '🍀',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const heal = Math.max(2, Math.round(2.5 * skillPowerScale(lv, r)));
      return `每回合结束自动回复 +${heal} 点生命值。`;
    },
  },
  cp_venom_spread: {
    id: 'cp_venom_spread',
    roleId: 'cleric',
    kind: 'passive',
    name: '瘟疫传染',
    tag: '毒系被动',
    icon: '🦠',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    minRarity: 'green',
    description: () => `中毒的怪物死亡时，将其身上的全部中毒层数传染给另一只随机怪物！`,
  },
  cp_guardian_grace: {
    id: 'cp_guardian_grace',
    roleId: 'cleric',
    kind: 'passive',
    name: '圣盾恩典',
    tag: '医疗被动',
    icon: '🔔',
    cost: 0,
    targetType: 'none',
    endsTurn: false,
    description: (lv, r) => {
      const sh = Math.round(12 * skillPowerScale(lv, r));
      return `每进入新楼层获得 +${sh} 点圣盾并额外回复 2 点魔力。`;
    },
  },
};

export function getSkillTemplate(skillId: string): SkillTemplate {
  return ALL_SKILLS[skillId] ?? ALL_SKILLS.w_slash;
}

export function getRoleSkillPool(roleId: RoleId, kind?: 'active' | 'passive'): SkillTemplate[] {
  return Object.values(ALL_SKILLS).filter(
    (s) => s.roleId === roleId && (kind === undefined || s.kind === kind)
  );
}
