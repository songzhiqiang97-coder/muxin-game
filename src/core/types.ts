export type RoleId = 'warrior' | 'mage' | 'cleric';

export type SpecId =
  | 'warrior_shield'
  | 'warrior_fury'
  | 'mage_ice'
  | 'mage_fire'
  | 'cleric_heal'
  | 'cleric_poison';

export type DifficultyId = 'easy' | 'normal' | 'hard' | 'nightmare';

export type GameMode = 'solo' | 'coop';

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

export type ItemCategory = 'spell' | 'fruit';

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  icon: string;
  mpCost: number;
  targetType: 'none' | 'monster' | 'any_tile';
  description: string;
  accentColor: string;
}

export interface InventoryItem {
  uid: string;
  itemId: string;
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
  hasClue?: boolean; // Empty tile has monster-distance clue rune
  runeVariant: number;
}

export type SkillTargetType = 'none' | 'monster' | 'any_tile';

export interface SkillDef {
  id: string;
  name: string;
  cost: number;
  targetType: SkillTargetType;
  endsTurn: boolean;
  description: string;
  icon: string;
}

export interface SpecDef {
  id: SpecId;
  roleId: RoleId;
  roleName: string;
  name: string;
  subtitle: string;
  accentColor: string;
  baseHp: number;
  baseAtk: number;
  baseDef: number;
  baseMaxMp: number;
  passiveName: string;
  passiveDesc: string;
  skills: [SkillDef, SkillDef];
}

export interface SpecStatOverride {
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
  emptyClueChance: number; // 0..1
  baseMonstersPerFloor: number;
  monstersPerFloorStep: number;
  chestsPerFloor: number;
  extraKeysPerFloor: number;
  startingKeys: number;
  monsterAttackInterval: number; // Default 1 (attacks every turn!)
  bossAttackInterval: number;    // Default 2
  monsterHpMult: number;
  monsterAtkMult: number;
  bossHpMult: number;
  bossAtkMult: number;
  epRewardMult: number;
  specStats: Record<SpecId, SpecStatOverride>;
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
    | 'grant_random_items';
  value?: number;
}

export interface PlayerState {
  roleId: RoleId;
  specId: SpecId;
  hp: number;
  maxHp: number;
  shield: number;
  atk: number;
  def: number;
  mp: number;
  maxMp: number;
  ep: number;
  mastery: number;
  inventory: InventoryItem[];
  guardTurns: number;
  furyBuffTurns: number;
  sanctuaryTurns: number;
  upgrades: {
    atk: number;
    hp: number;
    def: number;
    mastery: number;
  };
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
  logs: CombatLogEntry[];
  nextLogId: number;
  monstersDefeated: number;
  tilesFlipped: number;
  chestsOpened: number;
  recentEvents: FloatingEvent[];
}

export type UpgradeKey = 'atk' | 'hp' | 'def' | 'mastery';
