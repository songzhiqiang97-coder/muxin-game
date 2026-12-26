import type { MapTheme } from './types';

/**
 * 第 1 张地图：初心外殿（无特殊环境特色的基础遗迹图）
 * 专注于验证翻地板、怪物封锁与倒计时、钥匙开门与战法牧六流派手感。
 */
export const BASE_TEMPLE_MAP: MapTheme = {
  id: 'base_temple',
  name: '初心外殿',
  subtitle: '第 1 张基础遗迹 · 无环境特色',
  description:
    '风化的古代神庙外殿，不含额外环境负面机制。最适合熟悉翻石板节奏、怪物封锁规则与战法牧六大流派的手感。',
  unlocked: true,
  featureTags: ['纯基础翻地板', '每10层守关Boss', '1~100层随机种子'],
  maxFloors: 100,
  getBoardSize(mode, floor) {
    if (mode === 'coop') {
      if (floor % 10 === 0) return { rows: 8, cols: 8 };
      return floor >= 11 ? { rows: 7, cols: 8 } : { rows: 6, cols: 7 };
    }
    // Single-player: compact board (5x5 early, 5x6 from floor 11+)
    return floor >= 11 ? { rows: 5, cols: 6 } : { rows: 5, cols: 5 };
  },
  monsters: [
    {
      templateId: 'ruin_skeleton',
      name: '遗迹骷髅',
      icon: 'skeleton',
      baseHp: 14,
      hpPerFloor: 3.2,
      baseAtk: 4,
      atkPerFloor: 0.75,
      countdown: 3,
      epReward: 14,
      minFloor: 1,
    },
    {
      templateId: 'temple_scorpion',
      name: '古墓巨蝎',
      icon: 'scorpion',
      baseHp: 11,
      hpPerFloor: 2.6,
      baseAtk: 5,
      atkPerFloor: 0.9,
      countdown: 2,
      epReward: 16,
      minFloor: 1,
    },
    {
      templateId: 'stone_gargoyle',
      name: '石雕魔像',
      icon: 'gargoyle',
      baseHp: 21,
      hpPerFloor: 4.1,
      baseAtk: 5,
      atkPerFloor: 0.85,
      countdown: 3,
      epReward: 20,
      minFloor: 2,
    },
    {
      templateId: 'shadow_sentinel',
      name: '暗影卫士',
      icon: 'sentinel',
      baseHp: 24,
      hpPerFloor: 4.5,
      baseAtk: 7,
      atkPerFloor: 1.05,
      countdown: 3,
      epReward: 25,
      minFloor: 4,
    },
  ],
  bossTemplate: {
    templateId: 'ancient_guardian',
    name: '神庙守护巨像',
    icon: 'boss_golem',
    baseHp: 58,
    hpPerFloor: 7.5,
    baseAtk: 9,
    atkPerFloor: 1.35,
    countdown: 3,
    epReward: 80,
    minFloor: 10,
  },
  // No environmental modifiers for Map 1 by design
  hooks: {},
};
