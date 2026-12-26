import type { BalanceConfig, GameMode, MonsterEntity, Tile } from '../core/types';
import type { MapMonsterTemplate, MapTheme } from '../maps/types';
import { SeededRNG } from './prng';

function pickBossTemplate(theme: MapTheme, floor: number, rng: SeededRNG): MapMonsterTemplate {
  const matched = theme.bossPool.filter(
    (b) => floor >= b.minFloor && (b.maxFloor === undefined || floor <= b.maxFloor)
  );
  if (matched.length > 0) return rng.pick(matched);
  return theme.bossPool[theme.bossPool.length - 1];
}

function instantiateMonster(
  tpl: MapMonsterTemplate,
  floor: number,
  mode: GameMode,
  isBoss: boolean,
  idx: number,
  config: BalanceConfig,
  dropsKey = false
): MonsterEntity {
  const modeHpMult = mode === 'coop' ? 1.8 : 1;
  const modeAtkMult = mode === 'coop' ? 1.25 : 1;
  const hpMult = (isBoss ? config.bossHpMult : config.monsterHpMult) * modeHpMult;
  const atkMult = (isBoss ? config.bossAtkMult : config.monsterAtkMult) * modeAtkMult;

  const hp = Math.max(4, Math.round((tpl.baseHp + (floor - 1) * tpl.hpPerFloor) * hpMult));
  const atk = Math.max(1, Math.round((tpl.baseAtk + (floor - 1) * tpl.atkPerFloor) * atkMult));
  const interval = Math.max(
    1,
    Math.round(isBoss ? config.bossAttackInterval : config.monsterAttackInterval)
  );
  const epReward = Math.max(
    5,
    Math.round((tpl.epReward + (floor - 1) * 3) * config.epRewardMult)
  );

  return {
    id: `m_${floor}_${idx}`,
    templateId: tpl.templateId,
    name: tpl.name,
    title: tpl.title,
    icon: tpl.icon,
    accentColor: tpl.accentColor,
    isBoss,
    hp,
    maxHp: hp,
    atk,
    countdown: interval,
    maxCountdown: interval,
    epReward,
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
 * Generates a guaranteed-solvable 7x7 (solo) / 9x9 (coop) tile-flipping floor:
 * - Entrance placed with 4 orthogonal neighbors available (progressive exploration starts from those 4!)
 * - Every floor spawns 1 themed Boss at Euclidean radius >= bossMinDistance (default 3) from Entrance, dropping 1 Key
 * - Exit Door spawned on the floor
 * - Locked Chests (each requires 1 Key to open, gives 1 Spell or Fruit item)
 * - Extra floor keys, healing springs, exploration monuments, and regular monsters (default countdown = 1)
 * - Empty floor tiles roll `hasClue` with `emptyClueChance` to reveal distance to nearest hidden monster
 */
export function generateFloorGrid(
  theme: MapTheme,
  mode: GameMode,
  floor: number,
  seed: string,
  config: BalanceConfig
): { rows: number; cols: number; entranceRow: number; entranceCol: number; grid: Tile[][] } {
  const rng = new SeededRNG(`${seed}::${theme.id}::${mode}::F${floor}`);
  const { rows, cols } = theme.getBoardSize(mode, config);

  const grid: Tile[][] = [];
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
    }
    grid.push(rowArr);
  }

  // 1. Entrance placed in interior region so all 4 adjacent tiles exist for clean exploration start
  const minInnerR = rows >= 5 ? 1 : 0;
  const maxInnerR = rows >= 5 ? rows - 2 : rows - 1;
  const minInnerC = cols >= 5 ? 1 : 0;
  const maxInnerC = cols >= 5 ? cols - 2 : cols - 1;
  const entranceRow = rng.int(minInnerR, maxInnerR);
  const entranceCol = rng.int(minInnerC, maxInnerC);

  const entranceTile = grid[entranceRow][entranceCol];
  entranceTile.content = 'entrance';
  entranceTile.revealed = true;
  entranceTile.collected = true;

  const used = new Set<string>([`${entranceRow},${entranceCol}`]);
  const distToEntrance = (r: number, c: number) => Math.hypot(r - entranceRow, c - entranceCol);

  const allFreeCoords = (minDist = 0): Array<{ row: number; col: number }> => {
    const list: Array<{ row: number; col: number }> = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!used.has(`${r},${c}`) && distToEntrance(r, c) >= minDist) {
          list.push({ row: r, col: c });
        }
      }
    }
    return rng.shuffle(list);
  };

  const claim = (pos: { row: number; col: number }) => {
    used.add(`${pos.row},${pos.col}`);
    return grid[pos.row][pos.col];
  };

  // 2. Boss MUST spawn at radius >= config.bossMinDistance (default 3) from Entrance & drops 1 Key!
  const bossRadius = Math.max(2, config.bossMinDistance);
  let bossCandidates = allFreeCoords(bossRadius);
  if (bossCandidates.length === 0) {
    // Fallback to farthest tiles if board was tuned tiny
    bossCandidates = allFreeCoords(0).sort(
      (a, b) => distToEntrance(b.row, b.col) - distToEntrance(a.row, a.col)
    );
  }
  const bossTile = claim(bossCandidates[0]);
  const bossTpl = pickBossTemplate(theme, floor, rng);
  bossTile.content = 'monster';
  bossTile.monster = instantiateMonster(bossTpl, floor, mode, true, 0, config, true);

  // 3. Exit Portal (prefer distance >= 2 from entrance)
  const exitCandidates = allFreeCoords(2);
  const exitTile = claim(exitCandidates[0] ?? allFreeCoords(0)[0]);
  exitTile.content = 'exit';

  // 4. Extra floor keys (so players can afford to open locked chests + door)
  const extraKeys = Math.max(0, Math.round(config.extraKeysPerFloor));
  const pool = allFreeCoords(1.4); // Keep immediate 4 entrance tiles varied
  const fallbackPool = allFreeCoords(0);
  const nextFree = () => {
    while (pool.length > 0) {
      const p = pool.pop()!;
      if (!used.has(`${p.row},${p.col}`)) return p;
    }
    while (fallbackPool.length > 0) {
      const p = fallbackPool.pop()!;
      if (!used.has(`${p.row},${p.col}`)) return p;
    }
    return null;
  };

  for (let i = 0; i < extraKeys; i++) {
    const pos = nextFree();
    if (!pos) break;
    const t = claim(pos);
    t.content = 'key';
  }

  // 5. Locked Chests (each requires 1 Key to open -> grants 1 Spell or Fruit Item)
  const chestCount = Math.max(1, Math.round(config.chestsPerFloor));
  for (let i = 0; i < chestCount; i++) {
    const pos = nextFree();
    if (!pos) break;
    const t = claim(pos);
    t.content = 'chest';
  }

  // 6. Regular Monsters (scaled by config & floor)
  const eligibleMonsters = theme.monsters.filter((m) => m.minFloor <= floor);
  const monsterPool = eligibleMonsters.length > 0 ? eligibleMonsters : theme.monsters;
  const rawMonsterCount = Math.round(
    config.baseMonstersPerFloor + (floor - 1) * config.monstersPerFloorStep
  );
  const modeExtra = mode === 'coop' ? 5 : 0;
  const monsterCount = Math.max(2, Math.min(Math.floor(rows * cols * 0.32), rawMonsterCount + modeExtra));

  for (let i = 0; i < monsterCount; i++) {
    const pos = nextFree();
    if (!pos) break;
    const tpl = rng.pick(monsterPool);
    const t = claim(pos);
    t.content = 'monster';
    t.monster = instantiateMonster(tpl, floor, mode, false, i + 1, config, false);
  }

  // 7. Healing Springs (2 per 7x7 floor so sustained combat feels tactical)
  const springCount = mode === 'coop' ? 3 : 2;
  for (let i = 0; i < springCount; i++) {
    const pos = nextFree();
    if (!pos) break;
    const t = claim(pos);
    t.content = 'spring';
    t.healAmount = 18 + Math.round(floor * 2.5);
  }

  // 8. Ancient Exploration Monuments (EP boosts)
  const monumentCount = rng.int(3, 4);
  for (let i = 0; i < monumentCount; i++) {
    const pos = nextFree();
    if (!pos) break;
    const t = claim(pos);
    t.content = 'monument';
    t.epAmount = Math.round((12 + floor * 2.5) * config.epRewardMult);
  }

  // 9. Remaining empty tiles: assign monster-distance clue rune with `emptyClueChance`
  const clueChance = Math.max(0, Math.min(1, config.emptyClueChance));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const t = grid[r][c];
      if (t.content === 'empty') {
        t.hasClue = rng.next() < clueChance;
        t.epAmount = rng.next() < 0.35 ? Math.round((3 + Math.floor(floor / 2)) * config.epRewardMult) : 0;
      }
    }
  }

  return { rows, cols, entranceRow, entranceCol, grid };
}
