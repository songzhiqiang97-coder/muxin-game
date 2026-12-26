import type { BalanceConfig, DifficultyId, LiveCheatCommand, SpecId, SpecStatOverride } from './types';

export interface DifficultyPresetMeta {
  id: DifficultyId;
  name: string;
  badge: string;
  description: string;
  color: string;
}

export const DIFFICULTY_META: DifficultyPresetMeta[] = [
  {
    id: 'easy',
    name: '轻松探索',
    badge: '新手推荐',
    description: '怪物偏少且伤害温和，开局附赠 1 把钥匙，空白地板提示概率高（65%）。',
    color: '#67c288',
  },
  {
    id: 'normal',
    name: '标准试炼',
    badge: '默认平衡',
    description: '10 层 7×7 标准 20 分钟节奏，小怪每回合攻击，空白格 50% 概率显示最近怪距离。',
    color: '#f5c973',
  },
  {
    id: 'hard',
    name: '遗迹挑战',
    badge: '进阶策略',
    description: '怪物数量与攻击明显上升，极度考验优先清怪、钥匙分配与道具时机。',
    color: '#e87a48',
  },
  {
    id: 'nightmare',
    name: '古神噩梦',
    badge: '硬核测试',
    description: '高血高攻强压，钥匙稀缺，空白格线索缩减至 35%，步步惊心。',
    color: '#e04f5f',
  },
];

export const DEFAULT_SPEC_STATS: Record<SpecId, SpecStatOverride> = {
  warrior_shield: { baseHp: 90, baseAtk: 7, baseDef: 3, baseMaxMp: 7 },
  warrior_fury: { baseHp: 62, baseAtk: 11, baseDef: 1, baseMaxMp: 7 },
  mage_ice: { baseHp: 70, baseAtk: 7, baseDef: 1, baseMaxMp: 9 },
  mage_fire: { baseHp: 64, baseAtk: 10, baseDef: 1, baseMaxMp: 9 },
  cleric_heal: { baseHp: 76, baseAtk: 7, baseDef: 2, baseMaxMp: 8 },
  cleric_poison: { baseHp: 68, baseAtk: 7, baseDef: 1, baseMaxMp: 8 },
};

function cloneSpecStats(src: Record<SpecId, SpecStatOverride>): Record<SpecId, SpecStatOverride> {
  return {
    warrior_shield: { ...src.warrior_shield },
    warrior_fury: { ...src.warrior_fury },
    mage_ice: { ...src.mage_ice },
    mage_fire: { ...src.mage_fire },
    cleric_heal: { ...src.cleric_heal },
    cleric_poison: { ...src.cleric_poison },
  };
}

export function getDifficultyPreset(difficulty: DifficultyId): BalanceConfig {
  const base: BalanceConfig = {
    version: 2,
    difficulty: 'normal',
    maxFloors: 10,
    soloBoardSize: 7,
    coopBoardSize: 9,
    bossMinDistance: 3,
    emptyClueChance: 0.5,
    baseMonstersPerFloor: 7,
    monstersPerFloorStep: 0.55,
    chestsPerFloor: 2,
    extraKeysPerFloor: 1,
    startingKeys: 0,
    monsterAttackInterval: 1,
    bossAttackInterval: 2,
    monsterHpMult: 1.0,
    monsterAtkMult: 1.0,
    bossHpMult: 1.0,
    bossAtkMult: 1.0,
    epRewardMult: 1.0,
    specStats: cloneSpecStats(DEFAULT_SPEC_STATS),
  };

  if (difficulty === 'easy') {
    return {
      ...base,
      difficulty: 'easy',
      emptyClueChance: 0.65,
      baseMonstersPerFloor: 6,
      monstersPerFloorStep: 0.4,
      chestsPerFloor: 3,
      extraKeysPerFloor: 2,
      startingKeys: 1,
      monsterHpMult: 0.8,
      monsterAtkMult: 0.78,
      bossHpMult: 0.82,
      bossAtkMult: 0.8,
      epRewardMult: 1.25,
    };
  }

  if (difficulty === 'hard') {
    return {
      ...base,
      difficulty: 'hard',
      emptyClueChance: 0.45,
      baseMonstersPerFloor: 8,
      monstersPerFloorStep: 0.65,
      chestsPerFloor: 2,
      extraKeysPerFloor: 1,
      startingKeys: 0,
      monsterHpMult: 1.25,
      monsterAtkMult: 1.22,
      bossHpMult: 1.3,
      bossAtkMult: 1.25,
      epRewardMult: 1.0,
    };
  }

  if (difficulty === 'nightmare') {
    return {
      ...base,
      difficulty: 'nightmare',
      emptyClueChance: 0.35,
      baseMonstersPerFloor: 9,
      monstersPerFloorStep: 0.75,
      chestsPerFloor: 2,
      extraKeysPerFloor: 1,
      startingKeys: 0,
      monsterHpMult: 1.5,
      monsterAtkMult: 1.45,
      bossHpMult: 1.6,
      bossAtkMult: 1.5,
      epRewardMult: 0.9,
    };
  }

  return base;
}

let activeConfig: BalanceConfig = getDifficultyPreset('normal');
let tunerConnected = false;
let lastTunerRevision = -1;
let lastHandledCheatId = 0;

export function getActiveBalanceConfig(): BalanceConfig {
  return activeConfig;
}

export function setActiveBalanceConfig(cfg: BalanceConfig): void {
  activeConfig = {
    ...getDifficultyPreset(cfg.difficulty ?? 'normal'),
    ...cfg,
    specStats: {
      ...cloneSpecStats(DEFAULT_SPEC_STATS),
      ...(cfg.specStats ?? {}),
    },
  };
}

export function isTunerConnected(): boolean {
  return tunerConnected;
}

export async function loadStaticBalanceConfig(): Promise<void> {
  try {
    const res = await fetch('./balance-config.json', { cache: 'no-store' });
    if (!res.ok) return;
    const data = (await res.json()) as Partial<BalanceConfig>;
    if (data && typeof data.maxFloors === 'number') {
      setActiveBalanceConfig(data as BalanceConfig);
    }
  } catch {
    // Fallback to built-in presets silently
  }
}

export interface TunerSyncPayload {
  revision: number;
  config: BalanceConfig;
  cheat?: LiveCheatCommand | null;
}

const TUNER_URL = 'http://127.0.0.1:5174/sync';

/**
 * Starts silent background polling to the standalone Windows .exe tuner (if running).
 */
export function startTunerBridge(
  onConfigUpdate: (cfg: BalanceConfig) => void,
  onCheatCommand: (cmd: LiveCheatCommand) => void,
  onConnectionChange: (connected: boolean) => void
): void {
  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.protocol === 'file:');

  let failCount = 0;

  const poll = async () => {
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 500);
      const res = await fetch(TUNER_URL, {
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      if (!res.ok) throw new Error('tuner status');
      const payload = (await res.json()) as TunerSyncPayload;
      failCount = 0;

      if (!tunerConnected) {
        tunerConnected = true;
        onConnectionChange(true);
      }

      if (payload.config && payload.revision !== lastTunerRevision) {
        lastTunerRevision = payload.revision;
        setActiveBalanceConfig(payload.config);
        onConfigUpdate(activeConfig);
      }

      if (payload.cheat && payload.cheat.id > lastHandledCheatId) {
        lastHandledCheatId = payload.cheat.id;
        onCheatCommand(payload.cheat);
      }
    } catch {
      failCount++;
      if (tunerConnected) {
        tunerConnected = false;
        onConnectionChange(false);
      }
    }
  };

  if (!isLocalHost) {
    // On public web URL, check once silently; user can still test locally with the .exe
    void poll();
    return;
  }

  void poll();
  window.setInterval(() => {
    // Slow down polling gently when tuner is closed, fast 1.2s sync when connected
    if (!tunerConnected && failCount > 3 && failCount % 3 !== 0) {
      failCount++;
      return;
    }
    void poll();
  }, 1200);
}
