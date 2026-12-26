import type { GameMode, MonsterEntity, Tile } from '../core/types';
import type { MapMonsterTemplate, MapTheme } from '../maps/types';
import { SeededRNG } from './prng';

function instantiateMonster(
  tpl: MapMonsterTemplate,
  floor: number,
  mode: GameMode,
  isBoss: boolean,
  idx: number,
  dropsKey = false
): MonsterEntity {
  const modeMult = mode === 'coop' ? 1.85 : 1;
  const hp = Math.round((tpl.baseHp + (floor - 1) * tpl.hpPerFloor) * modeMult);
  const atk = Math.max(
    2,
    Math.round((tpl.baseAtk + (floor - 1) * tpl.atkPerFloor) * (mode === 'coop' ? 1.25 : 1))
  );
  return {
    id: `m_${floor}_${idx}`,
    templateId: tpl.templateId,
    name: isBoss ? `【首领】${tpl.name}` : tpl.name,
    icon: tpl.icon,
    isBoss,
    hp,
    maxHp: hp,
    atk,
    countdown: tpl.countdown,
    maxCountdown: tpl.countdown,
    epReward: Math.round(tpl.epReward + (floor - 1) * 2.5),
    dropsKey,
    status: {
      frozen: 0,
      burn: 0,
      poison: 0,
      armorBreak: 0,
      weakened: 0,
    },
  };
}

/**
 * Generates a guaranteed-solvable tile-flipping floor deterministically from (seed, floor).
 * Guarantees:
 * - Exactly 1 revealed Entrance tile (safe starting anchor)
 * - Exactly 1 Exit Portal tile
 * - Exactly 1 Key (either directly under a tile, or dropped by the Boss on every 10th floor)
 * - Balanced monsters, chests, springs, monuments scaled to board size and mode
 */
export function generateFloorGrid(
  theme: MapTheme,
  mode: GameMode,
  floor: number,
  seed: string
): { rows: number; cols: number; grid: Tile[][] } {
  const rng = new SeededRNG(`${seed}::${theme.id}::${mode}::F${floor}`);
  const { rows, cols } = theme.getBoardSize(mode, floor);
  const total = rows * cols;
  const isBossFloor = floor % 10 === 0;

  const grid: Tile[][] = [];
  const allCoords: Array<{ row: number; col: number }> = [];

  for (let r = 0; r < rows; r++) {
    const rowArr: Tile[] = [];
    for (let c = 0; c < cols; c++) {
      rowArr.push({
        row: r,
        col: c,
        revealed: false,
        collected: false,
        content: 'empty',
        runeVariant: rng.int(0, 5),
      });
      allCoords.push({ row: r, col: c });
    }
    grid.push(rowArr);
  }

  rng.shuffle(allCoords);
  let cursor = 0;
  const nextCoord = () => allCoords[cursor++];

  // 1. Safe revealed Entrance tile
  const entrancePos = nextCoord();
  const entranceTile = grid[entrancePos.row][entrancePos.col];
  entranceTile.content = 'entrance';
  entranceTile.revealed = true;
  entranceTile.collected = true;

  // 2. Exit Portal (hidden under a stone slab)
  const exitPos = nextCoord();
  grid[exitPos.row][exitPos.col].content = 'exit';

  // 3. Key OR Boss guarding the Key
  const eligibleMonsters = theme.monsters.filter((m) => m.minFloor <= floor);
  const monsterPool = eligibleMonsters.length > 0 ? eligibleMonsters : theme.monsters;

  let monsterIdx = 0;
  if (isBossFloor) {
    const bossPos = nextCoord();
    const bossTile = grid[bossPos.row][bossPos.col];
    bossTile.content = 'monster';
    bossTile.monster = instantiateMonster(theme.bossTemplate, floor, mode, true, monsterIdx++, true);
  } else {
    const keyPos = nextCoord();
    grid[keyPos.row][keyPos.col].content = 'key';
  }

  // 4. Regular Monsters (~22%-28% of board, clamped for playability)
  const baseMonsterCount =
    mode === 'coop'
      ? Math.min(Math.floor(total * 0.28), 9 + Math.floor(floor / 6))
      : Math.min(Math.floor(total * 0.26), 4 + Math.floor(floor / 5));
  const monsterCount = Math.max(3, isBossFloor ? baseMonsterCount - 1 : baseMonsterCount);

  for (let i = 0; i < monsterCount && cursor < total; i++) {
    const pos = nextCoord();
    const tpl = rng.pick(monsterPool);
    const tile = grid[pos.row][pos.col];
    tile.content = 'monster';
    tile.monster = instantiateMonster(tpl, floor, mode, false, monsterIdx++);
  }

  // 5. Healing Springs (more generous in Solo so every spec has comfortable sustain)
  const springCount = mode === 'solo' ? (floor % 2 === 0 ? 2 : 1) : 2;
  for (let i = 0; i < springCount && cursor < total; i++) {
    const pos = nextCoord();
    const tile = grid[pos.row][pos.col];
    tile.content = 'spring';
    tile.healAmount = 16 + Math.floor(floor * 2.2);
  }

  // 6. Treasure Chests
  const chestCount = rng.int(1, 2);
  for (let i = 0; i < chestCount && cursor < total; i++) {
    const pos = nextCoord();
    const tile = grid[pos.row][pos.col];
    tile.content = 'chest';
    tile.epAmount = 18 + floor * 3;
  }

  // 7. Ancient Exploration Monuments
  const monumentCount = rng.int(2, 3);
  for (let i = 0; i < monumentCount && cursor < total; i++) {
    const pos = nextCoord();
    const tile = grid[pos.row][pos.col];
    tile.content = 'monument';
    tile.epAmount = 10 + floor * 2;
  }

  // Remaining tiles stay 'empty' with small EP bonus on flip
  for (let i = cursor; i < total; i++) {
    const pos = allCoords[i];
    grid[pos.row][pos.col].epAmount = rng.next() < 0.45 ? 3 + Math.floor(floor / 3) : 0;
  }

  return { rows, cols, grid };
}
