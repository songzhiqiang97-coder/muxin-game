import type {
  CombatLogEntry,
  DifficultyId,
  LevelUpChoice,
  PendingBagOverflow,
  PendingChestSkill,
  PendingSynthesisChoices,
  PlayerState,
  RoleId,
  SkillKind,
  Tile,
} from '../core/types';

export const COOP_STATE_VERSION = 1;

export interface CoopHeroState extends PlayerState {
  playerId: string; // 'p1' | 'p2' | 'p3'
  name: string;
  badgeColor: string;
  downed: boolean;
  tauntTurns: number; // Warrior taunt pulls round-end monster attacks onto this hero
  pendingLevelUps: number;
  pendingLevelChoices: LevelUpChoice[] | null;
  pendingLevelIsMilestone: boolean;
  pendingChestSkill: PendingChestSkill | null;
  pendingSynthesis: PendingSynthesisChoices | null;
  pendingBagOverflow: PendingBagOverflow | null;
}

export interface CoopGameState {
  version: number;
  slotId: string;
  seed: string;
  mapId: string;
  difficulty: DifficultyId;
  floor: number;
  maxFloors: number;
  rows: number;
  cols: number;
  entranceRow: number;
  entranceCol: number;
  round: number;
  activePlayerIndex: number;
  actedPlayerIdsThisRound: string[];
  justCastSkillUidsThisRound: string[];
  keys: number;
  exitUnlocked: boolean;
  status: 'playing' | 'victory' | 'gameover';
  players: CoopHeroState[];
  grid: Tile[][];
  logs: CombatLogEntry[];
  nextLogId: number;
  monstersDefeated: number;
  tilesFlipped: number;
  chestsOpened: number;
  synthesesDone: number;
  recentEvents: Array<{ row: number; col: number; text: string; color: string }>;
}

export interface CoopLobbyMember {
  playerId: string; // 'p1' | 'p2' | 'p3'
  peerId?: string;
  name: string;
  roleId: RoleId;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
}

export interface CoopRoomState {
  roomCode: string;
  mapId: string;
  difficulty: DifficultyId;
  customSeed: string;
  members: CoopLobbyMember[];
  inGame: boolean;
}

export type CoopAction =
  | { type: 'click_tile'; row: number; col: number }
  | { type: 'cast_skill'; slotIndex: number; targetRow?: number; targetCol?: number }
  | { type: 'pass_turn' }
  | { type: 'select_levelup'; choiceId: string }
  | { type: 'select_synthesis'; choiceId: string }
  | { type: 'resolve_chest'; decision: 'accept' | 'discard' }
  | { type: 'resolve_overflow'; replaceUid: string | null }
  | { type: 'equip_bag'; bagUid: string; replaceSlotIndex?: number }
  | { type: 'unequip_bag'; kind: SkillKind; slotIndex: number }
  | { type: 'discard_bag'; bagUid: string }
  | { type: 'start_synth'; bagUids: string[] }
  | { type: 'chat'; text: string };

export type CoopNetPacket =
  | { kind: 'hello'; name: string; roleId: RoleId; preferredPlayerId?: string }
  | { kind: 'welcome'; assignedPlayerId: string; room: CoopRoomState; game: CoopGameState | null }
  | { kind: 'reject'; reason: string }
  | { kind: 'lobby_update'; name?: string; roleId?: RoleId; ready?: boolean }
  | { kind: 'room_sync'; room: CoopRoomState }
  | { kind: 'game_sync'; game: CoopGameState; sound?: string; toast?: string }
  | { kind: 'action'; action: CoopAction }
  | { kind: 'return_lobby' };
