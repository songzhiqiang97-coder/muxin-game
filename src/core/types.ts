export type RoleId = 'warrior' | 'mage' | 'cleric';

export type SkillRoleId = RoleId | 'neutral';

export type DifficultyId = 'easy' | 'normal' | 'hard' | 'nightmare';

export type GameMode = 'solo' | 'coop';

export type RarityId = 'white' | 'green' | 'blue' | 'purple' | 'yellow' | 'red';

export type SkillKind = 'active' | 'passive';

export type SkillTargetType = 'none' | 'monster' | 'any_tile';

export type TileContentType =
  | 'empty'
  | 'entrance'
  | 'pit'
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
  def: number;
  countdown: number;
  maxCountdown: number;
  epReward: number;
  dropsKey?: boolean;
  ambushedThisTurn?: boolean; // Hit by a skill while hidden -> skips attacking on the reveal turn!
  actedThisTurn?: boolean; // Already traded blows simultaneously during player's basic attack this turn
  status: MonsterStatus;
}

export interface SkillTemplate {
  id: string;
  roleId: RoleId;
  kind: SkillKind;
  name: string;
  tag: string;
  icon: string;
  cost: number;
  targetType: SkillTargetType;
  endsTurn: boolean;
  isStarter?: boolean;
  /** Minimum rarity where this skill can naturally appear or be synthesized */
  minRarity?: RarityId;
  description(rarity: RarityId): string;
}

export interface SkillInstance {
  uid: string;
  skillId: string;
  rarity: RarityId;
  currentCd?: number; // Remaining cooldown turns (0 or undefined = ready)
}

export type StatBoostKind = 'atk' | 'maxHp' | 'def' | 'maxMp';

export interface LevelUpChoice {
  choiceId: string;
  kind: 'new_active' | 'new_passive' | 'stat_boost';
  rarity: RarityId;
  title: string;
  subtitle: string;
  description: string;
  icon: string;
  skillId?: string;
  statKind?: StatBoostKind;
  statAmount?: number;
}

export interface PendingChestSkill {
  skillId: string;
  rarity: RarityId;
  kind: SkillKind;
}

export interface PendingSynthesisChoices {
  targetRarity: RarityId;
  choices: Array<{
    choiceId: string;
    skillId: string;
    rarity: RarityId;
    kind: SkillKind;
  }>;
}

export interface PendingBagOverflow {
  source: 'levelup' | 'chest' | 'synthesis';
  skillId: string;
  rarity: RarityId;
  kind: SkillKind;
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
  /** Scouting marks on covered tiles from Neutral skills (Boss radar / 3-mob sight / Treasure radar / 2x2 scan) */
  scoutMark?: 'boss' | 'monster' | 'treasure' | 'scan_danger' | 'scan_safe';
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
  preRevealedPerFloor: number; // Default 1 (Floor 1 = 1 pre-revealed, Floor 2 = 2, ..., Floor 10 = 10)
  pitsPerFloor: number; // Impassable chasm/pit obstacle tiles (100% connectivity guaranteed)
  chestsPerFloor: number;
  monsterAttackInterval: number;
  bossAttackInterval: number;
  monsterHpMult: number;
  monsterAtkMult: number;
  monsterDefMult: number;
  bossHpMult: number;
  bossAtkMult: number;
  bossDefMult: number;
  epRewardMult: number;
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
  activeSkills: SkillInstance[];  // Max 4 (Q / W / E / R)
  passiveSkills: SkillInstance[]; // Max 4
  skillBag: SkillInstance[];      // Max 10 (duplicates & spares for swapping / 3-in-1 synthesis!)
  guardTurns: number;
  furyBuffTurns: number;
  furyAtkBonus: number;
  sanctuaryTurns: number;
  iceBarrierTurns: number;
  nextSpellBonus: number;
  immortalShieldReady: boolean;
  swiftKillCounter?: number; // Tracks cumulative kills for Neutral passive "迅捷" (white: every 3, green: every 2)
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
  pendingLevelUps: number;
  pendingLevelChoices: LevelUpChoice[] | null;
  pendingLevelIsMilestone: boolean;
  pendingChestSkill: PendingChestSkill | null;
  pendingSynthesis: PendingSynthesisChoices | null;
  pendingBagOverflow: PendingBagOverflow | null;
  logs: CombatLogEntry[];
  nextLogId: number;
  monstersDefeated: number;
  tilesFlipped: number;
  chestsOpened: number;
  synthesesDone: number;
  recentEvents: FloatingEvent[];
}
