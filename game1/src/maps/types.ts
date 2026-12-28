import type { BalanceConfig, GameMode, GameState, MonsterVisualId, Tile } from '../core/types';
import type { SeededRNG } from '../generator/prng';

export interface MapMonsterTemplate {
  templateId: string;
  name: string;
  title: string;
  icon: MonsterVisualId;
  accentColor: string;
  baseHp: number;
  hpPerFloor: number;
  baseAtk: number;
  atkPerFloor: number;
  baseDef: number;
  defPerFloor: number;
  epReward: number;
  minFloor: number;
  maxFloor?: number;
}

export interface MapTheme {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  unlocked: boolean;
  featureTags: string[];
  monsters: MapMonsterTemplate[];
  bossPool: MapMonsterTemplate[];
  getBoardSize(mode: GameMode, config: BalanceConfig): { rows: number; cols: number };
  hooks?: {
    onFloorGenerated?: (state: GameState, rng: SeededRNG) => void;
    onTileFlip?: (state: GameState, tile: Tile) => void;
    onRoundEnd?: (state: GameState) => void;
  };
}
