import type { GameMode, GameState, MonsterEntity, Tile } from '../core/types';
import type { SeededRNG } from '../generator/prng';

export interface MapMonsterTemplate {
  templateId: string;
  name: string;
  icon: MonsterEntity['icon'];
  baseHp: number;
  hpPerFloor: number;
  baseAtk: number;
  atkPerFloor: number;
  countdown: number;
  epReward: number;
  minFloor: number;
}

/**
 * Pluggable MapTheme interface.
 * Map 1 (Base Temple) leaves hooks empty to keep core gameplay pure;
 * future maps (Traps / Fog / Poison / Frost / Lava) plug their mechanics here.
 */
export interface MapTheme {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  unlocked: boolean;
  featureTags: string[];
  maxFloors: number;
  monsters: MapMonsterTemplate[];
  bossTemplate: MapMonsterTemplate;
  getBoardSize(mode: GameMode, floor: number): { rows: number; cols: number };
  hooks?: {
    onFloorGenerated?: (state: GameState, rng: SeededRNG) => void;
    onTileFlip?: (state: GameState, tile: Tile) => void;
    onRoundEnd?: (state: GameState) => void;
  };
}
