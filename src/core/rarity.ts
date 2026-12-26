import type { BalanceConfig, RarityId } from './types';
import type { SeededRNG } from '../generator/prng';

export interface RarityMeta {
  id: RarityId;
  rank: number; // 0..5
  name: string;
  color: string;
  bgTint: string;
  powerMult: number;
  upgradeLevels: number;
}

export const RARITY_ORDER: RarityId[] = ['white', 'green', 'blue', 'purple', 'yellow', 'red'];

export const RARITIES: Record<RarityId, RarityMeta> = {
  white: {
    id: 'white',
    rank: 0,
    name: '白色 · 普通',
    color: '#d8d3c8',
    bgTint: 'rgba(216, 211, 200, 0.08)',
    powerMult: 1.0,
    upgradeLevels: 1,
  },
  green: {
    id: 'green',
    rank: 1,
    name: '绿色 · 精良',
    color: '#52d17a',
    bgTint: 'rgba(82, 209, 122, 0.11)',
    powerMult: 1.25,
    upgradeLevels: 1,
  },
  blue: {
    id: 'blue',
    rank: 2,
    name: '蓝色 · 稀有',
    color: '#4ea8ff',
    bgTint: 'rgba(78, 168, 255, 0.13)',
    powerMult: 1.55,
    upgradeLevels: 1,
  },
  purple: {
    id: 'purple',
    rank: 3,
    name: '紫色 · 史诗',
    color: '#bc6ff1',
    bgTint: 'rgba(188, 111, 241, 0.16)',
    powerMult: 1.9,
    upgradeLevels: 2,
  },
  yellow: {
    id: 'yellow',
    rank: 4,
    name: '黄色 · 传说',
    color: '#ffd147',
    bgTint: 'rgba(255, 209, 71, 0.18)',
    powerMult: 2.35,
    upgradeLevels: 2,
  },
  red: {
    id: 'red',
    rank: 5,
    name: '红色 · 神话',
    color: '#ff4757',
    bgTint: 'rgba(255, 71, 87, 0.22)',
    powerMult: 2.9,
    upgradeLevels: 3,
  },
};

export function getRarityMeta(id: RarityId): RarityMeta {
  return RARITIES[id] ?? RARITIES.white;
}

export function isHigherRarity(a: RarityId, b: RarityId): boolean {
  return RARITIES[a].rank > RARITIES[b].rank;
}

/**
 * Computes dynamic 6-tier rarity probability weights based on player level, current floor, and optional chest bonus.
 * Higher level + deeper floor continuously shift probabilities toward Blue / Purple / Yellow / Red!
 */
export function getRarityWeights(
  level: number,
  floor: number,
  config: BalanceConfig,
  extraLuck = 0
): Record<RarityId, number> {
  const luck =
    Math.max(0, level - 1) * config.rarityLevelBonus +
    Math.max(0, floor - 1) * config.rarityFloorBonus +
    extraLuck;

  // Base weights at Lv.1 Floor 1 (luck = 0):
  // white: 54, green: 28, blue: 12, purple: 4.5, yellow: 1.2, red: 0.3
  // As luck climbs (e.g. Floor 10 Lv.12 -> luck ~ 18+):
  // white shrinks sharply, purple/yellow/red climb dramatically!
  return {
    white: Math.max(6, 54 - luck * 2.6),
    green: Math.max(12, 28 - luck * 0.65),
    blue: 12 + luck * 1.15,
    purple: 4.5 + luck * 1.1,
    yellow: 1.2 + Math.pow(luck, 1.15) * 0.55,
    red: 0.3 + Math.pow(luck, 1.25) * 0.24,
  };
}

export function rollRarity(
  rng: SeededRNG,
  level: number,
  floor: number,
  config: BalanceConfig,
  extraLuck = 0,
  minRarity: RarityId = 'white'
): RarityId {
  const weights = getRarityWeights(level, floor, config, extraLuck);
  const minRank = RARITIES[minRarity].rank;
  const eligible = RARITY_ORDER.filter((r) => RARITIES[r].rank >= minRank);
  const total = eligible.reduce((sum, r) => sum + weights[r], 0);
  let pick = rng.next() * total;
  for (const r of eligible) {
    pick -= weights[r];
    if (pick <= 0) return r;
  }
  return eligible[eligible.length - 1];
}
