import { getActiveBalanceConfig } from '../core/balance';
import type { RoleId, SpecDef, SpecId } from '../core/types';

export interface RoleMeta {
  id: RoleId;
  name: string;
  title: string;
  color: string;
  tagline: string;
  specs: [SpecId, SpecId];
}

export const ROLES: RoleMeta[] = [
  {
    id: 'warrior',
    name: '战士',
    title: '遗迹先驱',
    color: '#d96b43',
    tagline: '盾甲铁壁承伤反震，或猛攻斩杀连动破阵',
    specs: ['warrior_shield', 'warrior_fury'],
  },
  {
    id: 'mage',
    name: '法师',
    title: '奥术学者',
    color: '#4ea8de',
    tagline: '冰系冻结控场解封，或火系范围爆破清场',
    specs: ['mage_ice', 'mage_fire'],
  },
  {
    id: 'cleric',
    name: '牧师',
    title: '神庙祭司',
    color: '#e5b35a',
    tagline: '医疗护盾续航惩戒，或剧毒翻板持续蚀骨控场',
    specs: ['cleric_heal', 'cleric_poison'],
  },
];

const BASE_SPECS: Record<SpecId, SpecDef> = {
  warrior_shield: {
    id: 'warrior_shield',
    roleId: 'warrior',
    roleName: '战士',
    name: '盾甲流派',
    subtitle: '血厚防高 · 承伤反震',
    accentColor: '#d98a43',
    baseHp: 90,
    baseAtk: 7,
    baseDef: 3,
    baseMaxMp: 7,
    passiveName: '铁壁反震',
    passiveDesc: '拥有护盾时受到怪物攻击，反弹（4 + 护甲 + 专精×2）点伤害。',
    skills: [
      {
        id: 'raise_shield',
        name: '举盾坚守',
        cost: 2,
        targetType: 'none',
        endsTurn: false,
        icon: 'shield',
        description: '瞬发（不耗回合）：立刻获得（12 + 护甲×2 + 专精×3）点护盾，本轮受伤害减半。',
      },
      {
        id: 'shield_bash',
        name: '盾牌猛击',
        cost: 3,
        targetType: 'monster',
        endsTurn: true,
        icon: 'bash',
        description: '选定 1 只怪物，造成（攻击 + 护盾×0.8 + 专精×2）伤害，并使其攻击倒计时 +1。',
      },
    ],
  },
  warrior_fury: {
    id: 'warrior_fury',
    roleId: 'warrior',
    roleName: '战士',
    name: '猛攻流派',
    subtitle: '伤害高 · 血量少 · 斩杀连动',
    accentColor: '#e04f4f',
    baseHp: 62,
    baseAtk: 11,
    baseDef: 1,
    baseMaxMp: 7,
    passiveName: '斩杀连动',
    passiveDesc: '击杀怪物时本次行动不触发怪物回合，并顺带震碎该怪周围 1 块未翻石板！',
    skills: [
      {
        id: 'heavy_cleave',
        name: '裂地重斩',
        cost: 2,
        targetType: 'monster',
        endsTurn: true,
        icon: 'axe',
        description: '选定 1 只怪物，造成（攻击×1.9 + 专精×3）爆发伤害，并附加 2 轮破甲（受伤 +35%）。',
      },
      {
        id: 'blood_fury',
        name: '浴血狂袭',
        cost: 2,
        targetType: 'none',
        endsTurn: false,
        icon: 'fury',
        description: '瞬发（不耗回合）：消耗 5 点生命，3 轮内攻击 +（5 + 专精×2），并回复 2 点魔力。',
      },
    ],
  },
  mage_ice: {
    id: 'mage_ice',
    roleId: 'mage',
    roleName: '法师',
    name: '冰系流派',
    subtitle: '低伤强控 · 冻结解封',
    accentColor: '#5bc0eb',
    baseHp: 70,
    baseAtk: 7,
    baseDef: 1,
    baseMaxMp: 9,
    passiveName: '霜冻解封',
    passiveDesc: '被冰冻的怪物暂停攻击，且解除对周围石板的封锁，可安全探路或先手集火！',
    skills: [
      {
        id: 'frostbolt',
        name: '寒冰箭',
        cost: 2,
        targetType: 'monster',
        endsTurn: true,
        icon: 'frost',
        description: '选定 1 只怪物，造成（攻击 + 4 + 专精×2）伤害，并冰冻 2 回合（暂停攻击并解封周围石板）。',
      },
      {
        id: 'frost_nova',
        name: '霜环新星',
        cost: 4,
        targetType: 'none',
        endsTurn: true,
        icon: 'nova',
        description: '冻结全场所有已显露怪物 1 回合，并造成（6 + 专精×2）点范围冰伤。',
      },
    ],
  },
  mage_fire: {
    id: 'mage_fire',
    roleId: 'mage',
    roleName: '法师',
    name: '火系流派',
    subtitle: '高伤爆发 · 轰炸清板',
    accentColor: '#f26a2e',
    baseHp: 64,
    baseAtk: 10,
    baseDef: 1,
    baseMaxMp: 9,
    passiveName: '余烬灼烧',
    passiveDesc: '火系技能附加灼烧（每轮结束掉血）；击杀灼烧中的怪物立刻回复 1 点魔力。',
    skills: [
      {
        id: 'fireball',
        name: '爆裂火球',
        cost: 3,
        targetType: 'any_tile',
        endsTurn: true,
        icon: 'flame',
        description: '选定任意石板：对十字 5 格内怪物造成（攻击×1.5 + 4 + 专精×3）伤害并挂灼烧，同时炸开范围内石板！',
      },
      {
        id: 'flame_storm',
        name: '烈焰风暴',
        cost: 4,
        targetType: 'none',
        endsTurn: true,
        icon: 'meteor',
        description: '对全场所有已显露怪物造成（攻击×1.25 + 4 + 专精×2）伤害，并叠加 2 层灼烧。',
      },
    ],
  },
  cleric_heal: {
    id: 'cleric_heal',
    roleId: 'cleric',
    roleName: '牧师',
    name: '医疗流派',
    subtitle: '护盾治疗 · 圣光惩戒',
    accentColor: '#e9c46a',
    baseHp: 76,
    baseAtk: 7,
    baseDef: 2,
    baseMaxMp: 8,
    passiveName: '圣光护佑',
    passiveDesc: '每次释放医疗/护盾技能时，对随机 1 只已显露怪物降下（5 + 专精×2）点圣光惩戒。',
    skills: [
      {
        id: 'holy_heal',
        name: '圣光治愈',
        cost: 2,
        targetType: 'none',
        endsTurn: false,
        icon: 'heal',
        description: '瞬发（不耗回合）：回复（18 + 专精×4）点生命，并获得（10 + 专精×2）点护盾。',
      },
      {
        id: 'divine_aegis',
        name: '神圣庇护',
        cost: 3,
        targetType: 'none',
        endsTurn: true,
        icon: 'aegis',
        description: '获得（18 + 专精×3）点护盾，对全场怪物造成（8 + 专精×2）圣光伤害，且本轮怪物伤害减半。',
      },
    ],
  },
  cleric_poison: {
    id: 'cleric_poison',
    roleId: 'cleric',
    roleName: '牧师',
    name: '毒系流派',
    subtitle: '翻板叠毒 · 虚弱控场',
    accentColor: '#72b053',
    baseHp: 68,
    baseAtk: 7,
    baseDef: 1,
    baseMaxMp: 8,
    passiveName: '蚀骨翻板',
    passiveDesc: '每当你翻开一块新石板，全场所有中毒怪物立刻结算一次毒伤！',
    skills: [
      {
        id: 'venom_curse',
        name: '毒藤诅咒',
        cost: 2,
        targetType: 'monster',
        endsTurn: true,
        icon: 'venom',
        description: '选定 1 只怪物：施加（4 + 专精）层中毒，并使其虚弱 2 轮（攻击 -35%）且倒计时 +1。',
      },
      {
        id: 'plague_spread',
        name: '瘟疫扩散',
        cost: 3,
        targetType: 'none',
        endsTurn: true,
        icon: 'plague',
        description: '给全场所有已显露怪物施加（3 + 专精）层中毒，并立刻触发一次全场毒伤结算！',
      },
    ],
  },
};

export function getRoleMeta(roleId: RoleId): RoleMeta {
  return ROLES.find((r) => r.id === roleId) ?? ROLES[0];
}

export function getSpecDef(specId: SpecId): SpecDef {
  const base = BASE_SPECS[specId];
  const override = getActiveBalanceConfig().specStats?.[specId];
  if (!override) return base;
  return {
    ...base,
    baseHp: override.baseHp,
    baseAtk: override.baseAtk,
    baseDef: override.baseDef,
    baseMaxMp: override.baseMaxMp,
  };
}
