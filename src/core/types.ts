export type RoleId = 'warrior' | 'mage' | 'cleric';

export type DifficultyId = 'easy' | 'normal' | 'hard' | 'nightmare';

export type GameMode = 'solo' | 'coop';

export type RarityId = 'white' | 'green' | 'blue' | 'purple' | 'yellow' | 'red';

export type SkillKind = 'active' | 'passive';

export type SkillTargetType = 'none' | 'monster' | 'any_tile';

export type TileContentType =
  | 'empty'
  | 'entrance'
  | 'monster'
  | 'key'
  | 'exit'
  | 'chest'
  | 'spring'
  | 'monument';

export type MonsterVisualId =
  | 'skeleton_knight'
  | 'crimson_scorpion'
  | 'obsidian_gargoyle'
  | 'rune_beetle'
  | 'shadow_priest'
  | 'bronze_automaton'
  | 'boss_anu'
  | 'boss_set'
  | 'boss_horus'
  | 'boss_osiris';

export interface MonsterStatus {
  frozen: number;
  burn: number;
  poison: number;
  armorBreak: number;
  weakened: number;
}

export interface MonsterEntity {
  id: string;
  templateId: string;
  name: string;
  title: string;
  icon: MonsterVisualId;
  accentColor: string;
  isBoss: boolean;
  hp: number;
  maxHp: number;
  atk: number;
  countdown: number;
  maxCountdown: number;
  epReward: number;
  dropsKey?: boolean;
  status: MonsterStatus;
}

export interface SkillTemplate {
  id: string;
  roleId: RoleId;
  kind: SkillKind;
  name: string;
  tag: string; // e.g., 剑术 / 盾甲 / 猛攻 / 冰系 / 火系 / 医疗 / 毒系
  icon: string;
  cost: number; // MP cost for active skills; 0 for passive
  targetType: SkillTargetType;
  endsTurn: boolean;
  isStarter?: boolean;
  minRarity?: RarityId;
  description(level: number, rarity: RarityId): string;
}

export interface EquippedSkill {
  skillId: string;
  rarity: RarityId;
  level: number;
}

export type StatBoostKind = 'atk' | 'maxHp' | 'def' | 'maxMp' | 'hybrid';

export interface LevelUpChoice {
  choiceId: string;
  kind: 'new_active' | 'new_passive' | 'upgrade_skill' | 'stat_boost';
  rarity: RarityId;
  title: string;
  subtitle: string;
  description: string;
  icon: string;
  // Payload fields
  skillId?: string;
  upgradeSlotKind?: SkillKind;
  upgradeSlotIndex?: number;
  levelGain?: number;
  statKind?: StatBoostKind;
  statAmount?: number;
}

export interface PendingChestSkill {
  skillId: string;
  rarity: RarityId;
  existingSlotIndex: number | null; // If player already owns this skill, allow fusing/upgrading it!
  kind: SkillKind;
}

export interface PendingSkillReplace {
  source: 'levelup' | 'chest';
  kind: SkillKind;
  skillId: string;
  rarity: RarityId;
}

export interface Tile {
  row: number;
  col: number;
  revealed: boolean;
  collected: boolean;
  content: TileContentType;
  monster?: MonsterEntity;
  epAmount?: number;
  healAmount?: number;
  hasClue?: boolean;
  clueDistance?: number;
  clueTargets?: Array<{ row: number; col: number }>;
  runeVariant: number;
}

export interface RoleStatOverride {
  baseHp: number;
  baseAtk: number;
  baseDef: number;
  baseMaxMp: number;
}

export interface BalanceConfig {
  version: number;
  difficulty: DifficultyId;
  maxFloors: number;
  soloBoardSize: number;
  coopBoardSize: number;
  bossMinDistance: number;
  emptyClueChance: number;
  baseMonstersPerFloor: number;
  monstersPerFloorStep: number;
  chestsPerFloor: number;
  extraKeysPerFloor: number;
  startingKeys: number;
  monsterAttackInterval: number;
  bossAttackInterval: number;
  monsterHpMult: number;
  monsterAtkMult: number;
  bossHpMult: number;
  bossAtkMult: number;
  epRewardMult: number;
  // V3 Leveling & Rarity Luck parameters
  baseXpToLevel: number;
  xpStepPerLevel: number;
  rarityLevelBonus: number;
  rarityFloorBonus: number;
  roleStats: Record<RoleId, RoleStatOverride>;
}

export interface LiveCheatCommand {
  id: number;
  action:
    | 'full_restore'
    | 'add_keys'
    | 'add_ep'
    | 'add_atk'
    | 'add_def'
    | 'kill_all_monsters'
    | 'reveal_all'
    | 'jump_floor'
    | 'force_level_up'
    | 'grant_skill_chest';
  value?: number;
}

export interface PlayerState {
  roleId: RoleId;
  level: number;
  xp: number;
  xpToNext: number;
  hp: number;
  maxHp: number;
  shield: number;
  atk: number;
  def: number;
  mp: number;
  maxMp: number;
  activeSkills: EquippedSkill[];  // Max 4 (Q / W / E / R)
  passiveSkills: EquippedSkill[]; // Max 4
  // Temporary combat buffs
  guardTurns: number;
  furyBuffTurns: number;
  furyAtkBonus: number;
  sanctuaryTurns: number;
  iceBarrierTurns: number;
  nextSpellBonus: number;
  immortalShieldReady: boolean;
}

export interface CombatLogEntry {
  id: number;
  turn: number;
  text: string;
  tone: 'info' | 'player' | 'enemy' | 'skill' | 'loot' | 'system';
}

export interface FloatingEvent {
  id: number;
  row: number;
  col: number;
  text: string;
  color: string;
}

export interface GameState {
  version: number;
  mode: GameMode;
  difficulty: DifficultyId;
  mapId: string;
  seed: string;
  floor: number;
  maxFloors: number;
  turn: number;
  rows: number;
  cols: number;
  entranceRow: number;
  entranceCol: number;
  keys: number;
  exitUnlocked: boolean;
  status: 'playing' | 'gameover' | 'victory';
  player: PlayerState;
  grid: Tile[][];
  // Pending interactive modals
  pendingLevelUps: number;
  pendingLevelChoices: LevelUpChoice[] | null;
  pendingLevelIsMilestone: boolean; // true on every 5th level (Lv.5, 10, 15...)
  pendingChestSkill: PendingChestSkill | null;
  pendingSkillReplace: PendingSkillReplace | null;
  logs: CombatLogEntry[];
  nextLogId: number;
  monstersDefeated: number;
  tilesFlipped: number;
  chestsOpened: number;
  recentEvents: FloatingEvent[];
}
