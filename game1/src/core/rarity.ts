import type { BalanceConfig, RarityId } from './types';
import type { SeededRNG } from '../generator/prng';

export interface RarityMeta {
  id: RarityId;
  rank: number; // 0..5
  name: string;
  shortName: string;
  color: string;
  bgTint: string;
  /** Flat base bonus tier (used strongly by White/Green) */
  flatBonus: number;
  /** Scaling multiplier tier (White/Green = 1.0 flat-focused; Blue/Purple = 1.35..1.65; Yellow/Red = 2.15..2.75!) */
  atkRatio: number;
  /** Passive/utility multiplier */
  utilityMult: number;
}

export const RARITY_ORDER: RarityId[] = ['white', 'green', 'blue', 'purple', 'yellow', 'red'];

export const RARITIES: Record<RarityId, RarityMeta> = {
  white: {
    id: 'white',
    rank: 0,
    name: '白色 · 普通',
    shortName: '白',
    color: '#d8d3c8',
    bgTint: 'rgba(216, 211, 200, 0.08)',
    flatBonus: 1.0,
    atkRatio: 1.0,
    utilityMult: 1.0,
  },
  green: {
    id: 'green',
    rank: 1,
    name: '绿色 · 精良',
    shortName: '绿',
    color: '#52d17a',
    bgTint: 'rgba(82, 209, 122, 0.11)',
    flatBonus: 1.5,
    atkRatio: 1.15,
    utilityMult: 1.35,
  },
  blue: {
    id: 'blue',
    rank: 2,
    name: '蓝色 · 稀有',
    shortName: '蓝',
    color: '#4ea8ff',
    bgTint: 'rgba(78, 168, 255, 0.13)',
    flatBonus: 2.0,
    atkRatio: 1.45,
    utilityMult: 1.7,
  },
  purple: {
    id: 'purple',
    rank: 3,
    name: '紫色 · 史诗',
    shortName: '紫',
    color: '#bc6ff1',
    bgTint: 'rgba(188, 111, 241, 0.16)',
    flatBonus: 2.6,
    atkRatio: 1.75,
    utilityMult: 2.1,
  },
  yellow: {
    id: 'yellow',
    rank: 4,
    name: '黄色 · 传说',
    shortName: '黄',
    color: '#ffd147',
    bgTint: 'rgba(255, 209, 71, 0.19)',
    flatBonus: 3.4,
    atkRatio: 2.25,
    utilityMult: 2.65,
  },
  red: {
    id: 'red',
    rank: 5,
    name: '红色 · 神话',
    shortName: '红',
    color: '#ff4757',
    bgTint: 'rgba(255, 71, 87, 0.24)',
    flatBonus: 4.5,
    atkRatio: 2.75,
    utilityMult: 3.3,
  },
};

export function getRarityMeta(id: RarityId): RarityMeta {
  return RARITIES[id] ?? RARITIES.white;
}

export function getNextRarity(id: RarityId): RarityId | null {
  const idx = RARITY_ORDER.indexOf(id);
  if (idx < 0 || idx >= RARITY_ORDER.length - 1) return null;
  return RARITY_ORDER[idx + 1];
}

/**
 * Strict staged rarity curve:
 * - Early game (Floors 1-3, low levels): Almost exclusively White & Green (tiny Blue chance, 0% Yellow/Red!)
 * - Mid game (Floors 4-6): Blue & Purple open up cleanly, setting build direction
 * - Late game (Floors 7-10): Yellow & Red become realistically obtainable game-changers!
 */
export function getRarityWeights(
  level: number,
  floor: number,
  config: BalanceConfig,
  extraStageBonus = 0
): Record<RarityId, number> {
  // Effective progression score: ~0 at F1/Lv1, ~6 at F4/Lv5, ~14 at F7/Lv9, ~22 at F10/Lv13
  const progress =
    Math.max(0, floor - 1) * config.rarityFloorBonus +
    Math.max(0, level - 1) * config.rarityLevelBonus +
    extraStageBonus;

  const white = Math.max(10, 74 - progress * 3.1);
  const green = Math.max(16, 25 + Math.min(12, progress * 1.1) - Math.max(0, progress - 11) * 1.3);
  const blue = progress < 1.8 ? 1 : Math.max(4, Math.min(34, (progress - 1.5) * 2.6));
  const purple = progress < 6.0 ? 0 : Math.min(26, (progress - 5.8) * 1.9);
  const yellow = progress < 11.5 ? 0 : Math.min(17, (progress - 11.2) * 1.45);
  const red = progress < 16.0 ? 0 : Math.min(8, (progress - 15.8) * 0.85);

  return { white, green, blue, purple, yellow, red };
}

export function rollRarity(
  rng: SeededRNG,
  level: number,
  floor: number,
  config: BalanceConfig,
  extraStageBonus = 0,
  minRarity: RarityId = 'white'
): RarityId {
  const weights = getRarityWeights(level, floor, config, extraStageBonus);
  const minRank = RARITIES[minRarity].rank;
  const eligible = RARITY_ORDER.filter((r) => RARITIES[r].rank >= minRank && weights[r] > 0);
  if (eligible.length === 0) return minRarity;
  const total = eligible.reduce((sum, r) => sum + weights[r], 0);
  let pick = rng.next() * total;
  for (const r of eligible) {
    pick -= weights[r];
    if (pick <= 0) return r;
  }
  return eligible[eligible.length - 1];
}
