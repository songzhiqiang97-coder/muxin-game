import type { BalanceConfig, DifficultyId, LiveCheatCommand, RoleId, RoleStatOverride } from './types';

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
    description: '怪少血低、开局送 1 把钥匙，升级快且空白格 65% 显示怪距线索。',
    color: '#67c288',
  },
  {
    id: 'normal',
    name: '标准试炼',
    badge: '默认平衡',
    description: '10 层 7×7 标准 20 分钟节奏，小怪每回合攻击，空白格 50% 显示怪距线索。',
    color: '#f5c973',
  },
  {
    id: 'hard',
    name: '遗迹挑战',
    badge: '进阶策略',
    description: '怪物数量与攻击明显上升，极度考验技能构筑搭配、优先清怪与钥匙分配。',
    color: '#e87a48',
  },
  {
    id: 'nightmare',
    name: '古神噩梦',
    badge: '硬核测试',
    description: '高血高攻强压，空白格线索缩减至 35%，需要极品红/黄技能构筑通关。',
    color: '#e04f5f',
  },
];

export const DEFAULT_ROLE_STATS: Record<RoleId, RoleStatOverride> = {
  warrior: { baseHp: 82, baseAtk: 8, baseDef: 2, baseMaxMp: 7 },
  mage: { baseHp: 68, baseAtk: 7, baseDef: 1, baseMaxMp: 9 },
  cleric: { baseHp: 74, baseAtk: 7, baseDef: 2, baseMaxMp: 8 },
};

function cloneRoleStats(src: Record<RoleId, RoleStatOverride>): Record<RoleId, RoleStatOverride> {
  return {
    warrior: { ...src.warrior },
    mage: { ...src.mage },
    cleric: { ...src.cleric },
  };
}

export function getDifficultyPreset(difficulty: DifficultyId): BalanceConfig {
  const base: BalanceConfig = {
    version: 3,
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
    baseXpToLevel: 30,
    xpStepPerLevel: 16,
    rarityLevelBonus: 1.15,
    rarityFloorBonus: 1.65,
    roleStats: cloneRoleStats(DEFAULT_ROLE_STATS),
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
      baseXpToLevel: 26,
      rarityFloorBonus: 1.9,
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
      epRewardMult: 0.95,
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
    roleStats: {
      ...cloneRoleStats(DEFAULT_ROLE_STATS),
      ...(cfg.roleStats ?? {}),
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
    if (data && data.version === 3 && typeof data.maxFloors === 'number') {
      setActiveBalanceConfig(data as BalanceConfig);
    }
  } catch {
    // Fallback silently
  }
}

export interface TunerSyncPayload {
  revision: number;
  config: BalanceConfig;
  cheat?: LiveCheatCommand | null;
}

const TUNER_URL = 'http://127.0.0.1:5174/sync';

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

      if (payload.config && payload.config.version === 3 && payload.revision !== lastTunerRevision) {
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
    void poll();
    return;
  }

  void poll();
  window.setInterval(() => {
    if (!tunerConnected && failCount > 3 && failCount % 3 !== 0) {
      failCount++;
      return;
    }
    void poll();
  }, 1200);
}
