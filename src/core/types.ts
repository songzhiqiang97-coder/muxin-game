export type RoleId = 'warrior' | 'mage' | 'cleric';

export type SpecId =
  | 'warrior_shield'
  | 'warrior_fury'
  | 'mage_ice'
  | 'mage_fire'
  | 'cleric_heal'
  | 'cleric_poison';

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

export interface MonsterStatus {
  frozen: number;   // Turns frozen: countdown paused & adjacent lock disabled
  burn: number;     // Burn stacks: deals damage at round end
  poison: number;   // Poison stacks: deals damage on every tile flip & round end
  armorBreak: number; // Turns taking +35% damage
  weakened: number;   // Turns dealing -35% damage
}

export interface MonsterEntity {
  id: string;
  templateId: string;
  name: string;
  icon: 'skeleton' | 'gargoyle' | 'scorpion' | 'sentinel' | 'boss_golem';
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

export interface Tile {
  row: number;
  col: number;
  revealed: boolean;
  collected: boolean;
  content: TileContentType;
  monster?: MonsterEntity;
  epAmount?: number;
  healAmount?: number;
  runeVariant: number; // Visual stone rune index 0..5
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
  // Temporary buffs
  guardTurns: number;       // 50% incoming damage reduction
  furyBuffTurns: number;    // +5 ATK temporary buff
  sanctuaryTurns: number;   // Monsters deal 50% less damage this round
  // Upgrade purchase counts for scaling costs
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
  mapId: string;
  seed: string;
  floor: number;
  turn: number;
  rows: number;
  cols: number;
  hasKey: boolean;
  status: 'playing' | 'gameover' | 'victory';
  player: PlayerState;
  grid: Tile[][];
  logs: CombatLogEntry[];
  nextLogId: number;
  monstersDefeated: number;
  tilesFlipped: number;
  // Transient UI feedback events (not required in save, safe to clear)
  recentEvents: FloatingEvent[];
}

export type UpgradeKey = 'atk' | 'hp' | 'def' | 'mastery';
