import { countItemInInventory } from './items';
import type { Game2State, ItemId, MainQuestProgress } from './types';

export interface MainQuestStageDef {
  stageNumber: number; // 1..6
  title: string;
  hint: string;
  isSatisfied: (state: Game2State) => boolean;
}

export const MAIN_QUEST_TITLE = '加固大门';

function hasAnyItem(state: Game2State, ids: ItemId[]): boolean {
  for (const id of ids) {
    if (countItemInInventory(state.player, id) > 0) return true;
  }
  return false;
}

export const REINFORCE_GATE_STAGES: MainQuestStageDef[] = [
  {
    stageNumber: 1,
    title: '获得工作台',
    hint: '收集材料合成工作台',
    isSatisfied: (s) =>
      hasAnyItem(s, ['wood_bench', 'stone_bench', 'iron_bench']) || s.workbenches.length > 0,
  },
  {
    stageNumber: 2,
    title: '获得锤子',
    hint: '收集材料在工作台合成锤子',
    isSatisfied: (s) => hasAnyItem(s, ['wood_hammer', 'stone_hammer', 'iron_hammer']),
  },
  {
    stageNumber: 3,
    title: '获得铁',
    hint: '使用锤子拆解汽车获得材料铁',
    isSatisfied: (s) => hasAnyItem(s, ['iron']),
  },
  {
    stageNumber: 4,
    title: '获得铁质工作台',
    hint: '收集大量铁制作铁工作台',
    isSatisfied: (s) =>
      hasAnyItem(s, ['iron_bench']) || s.workbenches.some((wb) => wb.tier === 3),
  },
  {
    stageNumber: 5,
    title: '获得铁锤',
    hint: '收集材料在铁工作台里合成铁锤',
    isSatisfied: (s) => hasAnyItem(s, ['iron_hammer']),
  },
  {
    stageNumber: 6,
    title: '加固大门',
    hint: '使用铁锤加固安全区大门',
    isSatisfied: (s) => s.safeHouse.reinforced === true,
  },
];

export function createInitialMainQuest(): MainQuestProgress {
  return {
    questId: 'reinforce_gate',
    stageIndex: 0,
    completed: false,
  };
}

export function getCurrentMainQuestStage(quest: MainQuestProgress): MainQuestStageDef | null {
  if (quest.completed || quest.stageIndex >= REINFORCE_GATE_STAGES.length) return null;
  return REINFORCE_GATE_STAGES[Math.max(0, quest.stageIndex)] ?? null;
}

export interface QuestAdvanceResult {
  advanced: boolean;
  completedStageTitles: string[];
  questJustCompleted: boolean;
}

/**
 * Monotonically advances the Main Quest ("加固大门") whenever the current stage condition is met.
 * Never reverts completed stages even if items are later placed, consumed, broken, or dropped on death!
 */
export function evaluateMainQuestProgress(state: Game2State): QuestAdvanceResult {
  if (!state.mainQuest) {
    state.mainQuest = createInitialMainQuest();
  }
  const q = state.mainQuest;
  const completedStageTitles: string[] = [];
  let questJustCompleted = false;

  while (!q.completed && q.stageIndex < REINFORCE_GATE_STAGES.length) {
    const stage = REINFORCE_GATE_STAGES[q.stageIndex];
    if (!stage || !stage.isSatisfied(state)) break;
    completedStageTitles.push(stage.title);
    q.stageIndex += 1;
    if (q.stageIndex >= REINFORCE_GATE_STAGES.length) {
      q.stageIndex = REINFORCE_GATE_STAGES.length;
      q.completed = true;
      questJustCompleted = true;
    }
  }

  return {
    advanced: completedStageTitles.length > 0,
    completedStageTitles,
    questJustCompleted,
  };
}

/**
 * Monotonically merges shared Co-op quest progress from Host or teammates.
 */
export function mergeSharedMainQuestStage(state: Game2State, incomingStageIndex: number): boolean {
  if (!state.mainQuest) state.mainQuest = createInitialMainQuest();
  const clamped = Math.max(0, Math.min(REINFORCE_GATE_STAGES.length, Math.floor(incomingStageIndex)));
  if (clamped > state.mainQuest.stageIndex) {
    state.mainQuest.stageIndex = clamped;
    state.mainQuest.completed = clamped >= REINFORCE_GATE_STAGES.length;
    return true;
  }
  return false;
}
