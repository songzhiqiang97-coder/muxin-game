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
    badge: '入门体验',
    description: '怪物血攻防温和、成长较快，适合熟悉三合一合成与翻板节奏。',
    color: '#67c288',
  },
  {
    id: 'normal',
    name: '标准试炼',
    badge: '策略运营',
    description: '前期紧迫重运营（白绿技能+堆基础属性），中后期靠流派成型与合成通关第 10 层。',
    color: '#f5c973',
  },
  {
    id: 'hard',
    name: '遗迹挑战',
    badge: '高压考验',
    description: '怪物数量、血量与护甲大幅提升，走位决策或构筑稍差便会止步中层。',
    color: '#e87a48',
  },
  {
    id: 'nightmare',
    name: '古神噩梦',
    badge: '极限硬核',
    description: '极致高压数值，必须精准运营属性并通过三合一合成出黄/红质变技能才能通关。',
    color: '#e04f5f',
  },
];

// Grounded starting stats (no longer overpowered early game!)
export const DEFAULT_ROLE_STATS: Record<RoleId, RoleStatOverride> = {
  warrior: { baseHp: 66, baseAtk: 6, baseDef: 2, baseMaxMp: 7 },
  mage: { baseHp: 56, baseAtk: 6, baseDef: 1, baseMaxMp: 8 },
  cleric: { baseHp: 58, baseAtk: 5, baseDef: 1, baseMaxMp: 8 },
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
    version: 4,
    difficulty: 'normal',
    maxFloors: 10,
    soloBoardSize: 7,
    coopBoardSize: 9,
    bossMinDistance: 3,
    emptyClueChance: 0.5,
    baseMonstersPerFloor: 10,
    monstersPerFloorStep: 0.55,
    preRevealedPerFloor: 1,
    pitsPerFloor: 4,
    chestsPerFloor: 2,
    monsterAttackInterval: 1,
    bossAttackInterval: 2,
    monsterHpMult: 0.76,
    monsterAtkMult: 0.76,
    monsterDefMult: 0.82,
    bossHpMult: 0.76,
    bossAtkMult: 0.76,
    bossDefMult: 0.82,
    epRewardMult: 1.0,
    baseXpToLevel: 33,
    xpStepPerLevel: 20,
    rarityLevelBonus: 0.72,
    rarityFloorBonus: 1.25,
    roleStats: cloneRoleStats(DEFAULT_ROLE_STATS),
  };

  if (difficulty === 'easy') {
    return {
      ...base,
      difficulty: 'easy',
      emptyClueChance: 0.65,
      baseMonstersPerFloor: 8,
      monstersPerFloorStep: 0.45,
      pitsPerFloor: 3,
      chestsPerFloor: 2,
      monsterHpMult: 0.64,
      monsterAtkMult: 0.64,
      monsterDefMult: 0.62,
      bossHpMult: 0.64,
      bossAtkMult: 0.64,
      bossDefMult: 0.62,
      epRewardMult: 1.2,
      baseXpToLevel: 28,
    };
  }

  if (difficulty === 'hard') {
    return {
      ...base,
      difficulty: 'hard',
      emptyClueChance: 0.45,
      baseMonstersPerFloor: 11,
      monstersPerFloorStep: 0.65,
      pitsPerFloor: 5,
      chestsPerFloor: 2,
      monsterHpMult: 0.92,
      monsterAtkMult: 0.92,
      monsterDefMult: 0.98,
      bossHpMult: 0.94,
      bossAtkMult: 0.92,
      bossDefMult: 0.98,
      epRewardMult: 1.0,
    };
  }

  if (difficulty === 'nightmare') {
    return {
      ...base,
      difficulty: 'nightmare',
      emptyClueChance: 0.35,
      baseMonstersPerFloor: 12,
      monstersPerFloorStep: 0.75,
      pitsPerFloor: 6,
      chestsPerFloor: 2,
      monsterHpMult: 1.12,
      monsterAtkMult: 1.1,
      monsterDefMult: 1.15,
      bossHpMult: 1.15,
      bossAtkMult: 1.12,
      bossDefMult: 1.15,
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
    if (data && data.version === 4 && typeof data.maxFloors === 'number') {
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

      if (payload.config && payload.config.version === 4 && payload.revision !== lastTunerRevision) {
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
