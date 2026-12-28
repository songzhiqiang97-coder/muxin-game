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
  const defMult = isBoss ? config.bossDefMult : config.monsterDefMult;

  const hp = Math.max(5, Math.round((tpl.baseHp + (floor - 1) * tpl.hpPerFloor) * hpMult));
  const atk = Math.max(1, Math.round((tpl.baseAtk + (floor - 1) * tpl.atkPerFloor) * atkMult));
  const def = Math.max(0, Math.round((tpl.baseDef + (floor - 1) * tpl.defPerFloor) * defMult));
  const interval = Math.max(
    1,
    Math.round(isBoss ? config.bossAttackInterval : config.monsterAttackInterval)
  );
  const epReward = Math.max(
    5,
    Math.round((tpl.epReward + (floor - 1) * 2.5) * config.epRewardMult)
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
    def,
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
 * Generates a guaranteed-solvable 7x7 (solo) / 9x9 (coop) floor:
 * - Entrance in interior so all 4 starting neighbors exist
 * - 1 Boss per floor at radius >= bossMinDistance (3), defeating Boss unlocks Exit Door + drops 1 Key
 * - Exact key-to-chest matching: chestsPerFloor chests == 1 Boss Key + (chestsPerFloor - 1) floor keys!
 * - Regular monsters with HP, ATK, DEF & attack interval (default 1 = attacks every turn)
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

  // 1. Entrance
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

  // 1b. Place Impassable Pit Obstacles (`pit`) while strictly guaranteeing 100% BFS connectivity
  // from Entrance to EVERY non-pit tile on the board (and keeping all 4 immediate entrance neighbors open)!
  const isBoardConnected = (pitSet: Set<string>): boolean => {
    const visited = new Set<string>([`${entranceRow},${entranceCol}`]);
    const queue: Array<{ r: number; c: number }> = [{ r: entranceRow, c: entranceCol }];
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    while (queue.length > 0) {
      const { r, c } = queue.shift()!;
      for (const [dr, dc] of dirs) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const k = `${nr},${nc}`;
        if (pitSet.has(k) || visited.has(k)) continue;
        visited.add(k);
        queue.push({ r: nr, c: nc });
      }
    }
    return visited.size === rows * cols - pitSet.size;
  };

  const targetPits = Math.max(0, Math.min(Math.floor(rows * cols * 0.16), Math.round(config.pitsPerFloor ?? 4)));
  const pitSet = new Set<string>();
  const pitCandidates = allFreeCoords(1.5); // Keep entrance's 4 immediate neighbors open!
  for (const pos of pitCandidates) {
    if (pitSet.size >= targetPits) break;
    const k = `${pos.row},${pos.col}`;
    pitSet.add(k);
    if (isBoardConnected(pitSet)) {
      const t = claim(pos);
      t.content = 'pit';
      t.revealed = false;
      t.collected = true;
    } else {
      pitSet.delete(k);
    }
  }

  // 2. Boss at radius >= bossMinDistance, drops 1 Key & unlocks Exit
  const bossRadius = Math.max(2, config.bossMinDistance);
  let bossCandidates = allFreeCoords(bossRadius);
  if (bossCandidates.length === 0) {
    bossCandidates = allFreeCoords(0).sort(
      (a, b) => distToEntrance(b.row, b.col) - distToEntrance(a.row, a.col)
    );
  }
  const bossTile = claim(bossCandidates[0]);
  const bossTpl = pickBossTemplate(theme, floor, rng);
  bossTile.content = 'monster';
  bossTile.monster = instantiateMonster(bossTpl, floor, mode, true, 0, config, true);

  // 3. Exit Portal
  const exitCandidates = allFreeCoords(2);
  const exitTile = claim(exitCandidates[0] ?? allFreeCoords(0)[0]);
  exitTile.content = 'exit';

  // Helper pool
  const pool = allFreeCoords(1.4);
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

  // 4. Exact Chest & Key matching: chestsPerFloor chests == 1 Boss Key + (chestsPerFloor - 1) floor keys
  const chestCount = Math.max(1, Math.round(config.chestsPerFloor));
  const floorKeyCount = Math.max(0, chestCount - 1);

  for (let i = 0; i < floorKeyCount; i++) {
    const pos = nextFree();
    if (!pos) break;
    const t = claim(pos);
    t.content = 'key';
  }

  for (let i = 0; i < chestCount; i++) {
    const pos = nextFree();
    if (!pos) break;
    const t = claim(pos);
    t.content = 'chest';
  }

  // 5. Regular Monsters (higher density & floor scaling!)
  const eligibleMonsters = theme.monsters.filter((m) => m.minFloor <= floor);
  const monsterPool = eligibleMonsters.length > 0 ? eligibleMonsters : theme.monsters;
  const rawMonsterCount = Math.round(
    config.baseMonstersPerFloor + (floor - 1) * config.monstersPerFloorStep
  );
  const modeExtra = mode === 'coop' ? 6 : 0;
  const monsterCount = Math.max(3, Math.min(Math.floor(rows * cols * 0.36), rawMonsterCount + modeExtra));

  const regularMonsterTiles: Tile[] = [];
  for (let i = 0; i < monsterCount; i++) {
    const pos = nextFree();
    if (!pos) break;
    const tpl = rng.pick(monsterPool);
    const t = claim(pos);
    t.content = 'monster';
    t.monster = instantiateMonster(tpl, floor, mode, false, i + 1, config, false);
    regularMonsterTiles.push(t);
  }

  // 5b. Pre-reveal monsters on every floor (Floor 1 = 1, Floor 2 = 2, ..., Floor 10 = 10!)
  // Forces melee players to push out and clear them, while ranged mages can snipe them!
  const targetPreReveal = Math.min(
    regularMonsterTiles.length,
    Math.max(1, Math.round(floor * (config.preRevealedPerFloor ?? 1)))
  );
  const preCandidates = rng.shuffle([...regularMonsterTiles]);
  for (let i = 0; i < targetPreReveal; i++) {
    const mt = preCandidates[i];
    mt.revealed = true;
    if (mt.monster) {
      // Distant pre-revealed monsters charge up over 2~4 turns before firing across the room;
      // once you engage them in melee range, they attack every 1 turn!
      const mDist = Math.abs(mt.row - entranceRow) + Math.abs(mt.col - entranceCol);
      mt.monster.countdown = Math.max(2, Math.min(4, Math.ceil(mDist / 2) + 1));
    }
  }

  // 6. Healing Springs
  const springCount = mode === 'coop' ? 3 : 2;
  for (let i = 0; i < springCount; i++) {
    const pos = nextFree();
    if (!pos) break;
    const t = claim(pos);
    t.content = 'spring';
    t.healAmount = 14 + Math.round(floor * 2.4);
  }

  // 7. Exploration XP Monuments
  const monumentCount = rng.int(2, 3);
  for (let i = 0; i < monumentCount; i++) {
    const pos = nextFree();
    if (!pos) break;
    const t = claim(pos);
    t.content = 'monument';
    t.epAmount = Math.round((12 + floor * 2.2) * config.epRewardMult);
  }

  // 8. Remaining empty tiles: one-time clue roll
  const clueChance = Math.max(0, Math.min(1, config.emptyClueChance));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const t = grid[r][c];
      if (t.content === 'empty') {
        t.hasClue = rng.next() < clueChance;
        t.epAmount = rng.next() < 0.35 ? Math.round((3 + Math.floor(floor / 3)) * config.epRewardMult) : 0;
      }
    }
  }

  return { rows, cols, entranceRow, entranceCol, grid };
}
