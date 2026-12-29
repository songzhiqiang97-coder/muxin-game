import { countItemInInventory } from './items';
import type { Game2State, ItemId, MainQuestProgress } from './types';

export interface MainQuestStageDef {
  stageNumber: number;
  title: string;
  hint: string;
  isSatisfied: (state: Game2State) => boolean;
}

export const MAIN_QUEST_TITLE = '加固大门';
export const BOIL_WATER_QUEST_TITLE = '烧开水';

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

export const BOIL_WATER_STAGES: MainQuestStageDef[] = [
  {
    stageNumber: 1,
    title: '制作篝火',
    hint: '收集 9 份木材在木质及以上工作台合成篝火',
    isSatisfied: (s) => hasAnyItem(s, ['campfire']) || (s.campfires?.length ?? 0) > 0,
  },
  {
    stageNumber: 2,
    title: '制作石锅',
    hint: '收集 7 份石头在石质及以上工作台摆成 U 型合成石锅',
    isSatisfied: (s) =>
      hasAnyItem(s, ['stone_pot']) || (s.campfires?.some((c) => c.hasPot) ?? false),
  },
  {
    stageNumber: 3,
    title: '烧开水',
    hint: '将石锅架在篝火上，放入饮用水和木材烧出开水',
    isSatisfied: (s) =>
      hasAnyItem(s, ['boiled_water']) ||
      (s.campfires?.some((c) => c.outputs.some((o) => o?.itemId === 'boiled_water')) ?? false),
  },
];

export function createInitialMainQuest(): MainQuestProgress {
  return {
    questId: 'reinforce_gate',
    stageIndex: 0,
    completed: false,
  };
}

export function createInitialBoilWaterQuest(): MainQuestProgress {
  return {
    questId: 'boil_water',
    stageIndex: 0,
    completed: false,
  };
}

export function getCurrentQuestStage(
  quest: MainQuestProgress,
  stages: MainQuestStageDef[]
): MainQuestStageDef | null {
  if (quest.completed || quest.stageIndex >= stages.length) return null;
  return stages[Math.max(0, quest.stageIndex)] ?? null;
}

export function getCurrentMainQuestStage(quest: MainQuestProgress): MainQuestStageDef | null {
  return getCurrentQuestStage(quest, REINFORCE_GATE_STAGES);
}

export function getCurrentBoilWaterStage(quest: MainQuestProgress): MainQuestStageDef | null {
  return getCurrentQuestStage(quest, BOIL_WATER_STAGES);
}

export interface QuestAdvanceResult {
  advanced: boolean;
  completedStageTitles: string[];
  questJustCompleted: boolean;
  completedQuestNames: string[];
}

function advanceOneQuest(
  state: Game2State,
  quest: MainQuestProgress,
  stages: MainQuestStageDef[],
  questPrefix: '主线' | '支线',
  questName: string,
  out: QuestAdvanceResult
): void {
  while (!quest.completed && quest.stageIndex < stages.length) {
    const stage = stages[quest.stageIndex];
    if (!stage || !stage.isSatisfied(state)) break;
    out.advanced = true;
    out.completedStageTitles.push(`${questPrefix}「${questName}」·${stage.title}`);
    quest.stageIndex += 1;
    if (quest.stageIndex >= stages.length) {
      quest.stageIndex = stages.length;
      quest.completed = true;
      out.questJustCompleted = true;
      out.completedQuestNames.push(`${questPrefix}「${questName}」`);
    }
  }
}

/**
 * Monotonically advances Main Quest ("加固大门") and Side Quest ("烧开水").
 * Never reverts completed stages even if items are later placed, consumed, broken, or dropped!
 */
export function evaluateMainQuestProgress(state: Game2State): QuestAdvanceResult {
  if (!state.mainQuest) state.mainQuest = createInitialMainQuest();
  if (!state.boilWaterQuest) state.boilWaterQuest = createInitialBoilWaterQuest();

  const out: QuestAdvanceResult = {
    advanced: false,
    completedStageTitles: [],
    questJustCompleted: false,
    completedQuestNames: [],
  };

  advanceOneQuest(state, state.mainQuest, REINFORCE_GATE_STAGES, '主线', MAIN_QUEST_TITLE, out);
  advanceOneQuest(state, state.boilWaterQuest, BOIL_WATER_STAGES, '支线', BOIL_WATER_QUEST_TITLE, out);

  return out;
}

/**
 * Monotonically merges shared Co-op quest progress from Host or teammates.
 */
export function mergeSharedMainQuestStage(
  state: Game2State,
  incomingReinforceStage: number,
  incomingBoilStage?: number
): boolean {
  if (!state.mainQuest) state.mainQuest = createInitialMainQuest();
  if (!state.boilWaterQuest) state.boilWaterQuest = createInitialBoilWaterQuest();

  let changed = false;
  const clampedR = Math.max(0, Math.min(REINFORCE_GATE_STAGES.length, Math.floor(incomingReinforceStage)));
  if (clampedR > state.mainQuest.stageIndex) {
    state.mainQuest.stageIndex = clampedR;
    state.mainQuest.completed = clampedR >= REINFORCE_GATE_STAGES.length;
    changed = true;
  }
  if (typeof incomingBoilStage === 'number') {
    const clampedB = Math.max(0, Math.min(BOIL_WATER_STAGES.length, Math.floor(incomingBoilStage)));
    if (clampedB > state.boilWaterQuest.stageIndex) {
      state.boilWaterQuest.stageIndex = clampedB;
      state.boilWaterQuest.completed = clampedB >= BOIL_WATER_STAGES.length;
      changed = true;
    }
  }
  return changed;
}
