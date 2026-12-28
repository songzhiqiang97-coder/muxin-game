import { getGame2Config } from './config';
import { createItemStack } from './items';
import type {
  Game2State,
  HouseLayoutType,
  HouseRoom,
  ItemId,
  RoomKind,
  VillageHouse,
  WorldObstacle,
} from './types';

interface RoomDef {
  id: string;
  kind: RoomKind;
  label: string;
  tx: number;
  ty: number;
  tw: number;
  th: number;
}

interface DoorEdgeDef {
  /** 'h' = horizontal wall along row `ty` spanning `[tx, tx+1]`; 'v' = vertical wall along col `tx` spanning `[ty, ty+1]` */
  orient: 'h' | 'v';
  tx: number;
  ty: number;
  isExterior?: boolean;
}

interface HouseBlueprint {
  layout: HouseLayoutType;
  layoutName: string;
  rooms: RoomDef[];
  doors: DoorEdgeDef[];
}

/**
 * 3 distinct non-rectangular multi-room ruined house layouts.
 * Every house has EXACTLY 2 open exterior entrances (no doors) so both players & zombies can enter/exit freely,
 * plus open interior doorways connecting every room.
 */
const BLUEPRINTS: Record<HouseLayoutType, HouseBlueprint> = {
  // 1. 二室一厅一厨一卫 (L-shaped compound, 8x6 bounding box, cutout patio on SE)
  '2b1l1k1b': {
    layout: '2b1l1k1b',
    layoutName: '二室一厅一厨一卫',
    rooms: [
      { id: 'b1', kind: 'bedroom', label: '卧室', tx: 0, ty: 0, tw: 3, th: 3 },
      { id: 'ba1', kind: 'bathroom', label: '卫生间', tx: 3, ty: 0, tw: 2, th: 3 },
      { id: 'b2', kind: 'bedroom', label: '卧室', tx: 5, ty: 0, tw: 3, th: 3 },
      { id: 'l1', kind: 'living', label: '客厅', tx: 0, ty: 3, tw: 5, th: 3 },
      { id: 'k1', kind: 'kitchen', label: '厨房', tx: 5, ty: 3, tw: 2, th: 3 },
    ],
    doors: [
      // 2 Exterior open entrances (no doors)
      { orient: 'h', tx: 2, ty: 6, isExterior: true }, // South entrance into Living Room
      { orient: 'v', tx: 7, ty: 4, isExterior: true }, // East entrance into Kitchen
      // Interior doorways
      { orient: 'h', tx: 1, ty: 3 }, // Living <-> Bedroom 1
      { orient: 'h', tx: 3, ty: 3 }, // Living <-> Bathroom
      { orient: 'v', tx: 5, ty: 4 }, // Living <-> Kitchen
      { orient: 'h', tx: 6, ty: 3 }, // Kitchen <-> Bedroom 2
    ],
  },

  // 2. 三室一厅一厨二卫 (Stepped T-wing compound, 10x7 bounding box, cutouts on NE & SW)
  '3b1l1k2b': {
    layout: '3b1l1k2b',
    layoutName: '三室一厅一厨二卫',
    rooms: [
      { id: 'b1', kind: 'bedroom', label: '主卧', tx: 0, ty: 0, tw: 3, th: 3 },
      { id: 'ba1', kind: 'bathroom', label: '卫生间', tx: 3, ty: 0, tw: 2, th: 3 },
      { id: 'b2', kind: 'bedroom', label: '次卧', tx: 5, ty: 0, tw: 3, th: 3 },
      { id: 'l1', kind: 'living', label: '客厅', tx: 1, ty: 3, tw: 5, th: 4 },
      { id: 'k1', kind: 'kitchen', label: '厨房', tx: 6, ty: 3, tw: 2, th: 2 },
      { id: 'ba2', kind: 'bathroom', label: '卫生间', tx: 6, ty: 5, tw: 2, th: 2 },
      { id: 'b3', kind: 'bedroom', label: '次卧', tx: 8, ty: 3, tw: 2, th: 4 },
    ],
    doors: [
      // 2 Exterior open entrances (no doors)
      { orient: 'h', tx: 3, ty: 7, isExterior: true }, // South entrance into Living Room
      { orient: 'v', tx: 1, ty: 4, isExterior: true }, // West porch entrance into Living Room
      // Interior doorways
      { orient: 'h', tx: 1, ty: 3 }, // Living <-> Master Bedroom
      { orient: 'h', tx: 3, ty: 3 }, // Living <-> Bath 1
      { orient: 'h', tx: 5, ty: 3 }, // Living <-> Bedroom 2
      { orient: 'v', tx: 6, ty: 3 }, // Living <-> Kitchen
      { orient: 'v', tx: 6, ty: 5 }, // Living <-> Bath 2
      { orient: 'v', tx: 8, ty: 4 }, // Kitchen <-> Bedroom 3
    ],
  },

  // 3. 四室两厅一厨两卫 (Grand H/courtyard compound, 11x8 bounding box, cutouts on W & SE)
  '4b2l1k2b': {
    layout: '4b2l1k2b',
    layoutName: '四室两厅一厨两卫',
    rooms: [
      { id: 'b1', kind: 'bedroom', label: '卧室', tx: 0, ty: 0, tw: 3, th: 3 },
      { id: 'ba1', kind: 'bathroom', label: '卫生间', tx: 3, ty: 0, tw: 2, th: 3 },
      { id: 'l2', kind: 'living', label: '副厅', tx: 5, ty: 0, tw: 3, th: 3 },
      { id: 'k1', kind: 'kitchen', label: '厨房', tx: 8, ty: 0, tw: 3, th: 3 },
      { id: 'l1', kind: 'living', label: '主客厅', tx: 2, ty: 3, tw: 6, th: 3 },
      { id: 'b2', kind: 'bedroom', label: '卧室', tx: 0, ty: 6, tw: 3, th: 2 },
      { id: 'ba2', kind: 'bathroom', label: '卫生间', tx: 3, ty: 6, tw: 2, th: 2 },
      { id: 'b3', kind: 'bedroom', label: '卧室', tx: 5, ty: 6, tw: 3, th: 2 },
      { id: 'b4', kind: 'bedroom', label: '卧室', tx: 8, ty: 3, tw: 3, th: 4 },
    ],
    doors: [
      // 2 Exterior open entrances (no doors)
      { orient: 'h', tx: 6, ty: 0, isExterior: true }, // North entrance into Side Hall
      { orient: 'v', tx: 2, ty: 4, isExterior: true }, // West courtyard entrance into Main Living
      // Interior doorways
      { orient: 'h', tx: 2, ty: 3 }, // Main Living <-> Bedroom 1
      { orient: 'h', tx: 3, ty: 3 }, // Main Living <-> Bath 1
      { orient: 'h', tx: 6, ty: 3 }, // Main Living <-> Side Hall
      { orient: 'v', tx: 8, ty: 1 }, // Side Hall <-> Kitchen
      { orient: 'v', tx: 8, ty: 4 }, // Main Living <-> Bedroom 4
      { orient: 'h', tx: 2, ty: 6 }, // Main Living <-> Bedroom 2
      { orient: 'h', tx: 3, ty: 6 }, // Main Living <-> Bath 2
      { orient: 'h', tx: 6, ty: 6 }, // Main Living <-> Bedroom 3
    ],
  },
};

const WALL_THICK = 10;

export function buildVillageHouse(
  id: string,
  layout: HouseLayoutType,
  originTileX: number,
  originTileY: number,
  tileSize: number
): { house: VillageHouse; wallObstacles: WorldObstacle[] } {
  const bp = BLUEPRINTS[layout];
  const ox = originTileX * tileSize;
  const oy = originTileY * tileSize;

  // Compute grid bounds & tile-to-room occupancy map
  let maxTx = 0;
  let maxTy = 0;
  const cellRoom = new Map<string, string>();
  for (const r of bp.rooms) {
    maxTx = Math.max(maxTx, r.tx + r.tw);
    maxTy = Math.max(maxTy, r.ty + r.th);
    for (let y = r.ty; y < r.ty + r.th; y++) {
      for (let x = r.tx; x < r.tx + r.tw; x++) {
        cellRoom.set(`${x},${y}`, r.id);
      }
    }
  }

  const doorSet = new Set<string>();
  const entrances: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (const d of bp.doors) {
    doorSet.add(`${d.orient}:${d.tx},${d.ty}`);
    if (d.isExterior) {
      if (d.orient === 'h') {
        entrances.push({
          x: ox + d.tx * tileSize,
          y: oy + d.ty * tileSize - WALL_THICK / 2,
          w: tileSize,
          h: WALL_THICK,
        });
      } else {
        entrances.push({
          x: ox + d.tx * tileSize - WALL_THICK / 2,
          y: oy + d.ty * tileSize,
          w: WALL_THICK,
          h: tileSize,
        });
      }
    }
  }

  const wallObstacles: WorldObstacle[] = [];
  let wallIdx = 0;

  // Horizontal edges along row y in [0..maxTy]
  for (let y = 0; y <= maxTy; y++) {
    let runStart: number | null = null;
    for (let x = 0; x <= maxTx; x++) {
      const above = cellRoom.get(`${x},${y - 1}`);
      const below = cellRoom.get(`${x},${y}`);
      const needsWall = x < maxTx && above !== below && !doorSet.has(`h:${x},${y}`);
      if (needsWall) {
        if (runStart === null) runStart = x;
      } else if (runStart !== null) {
        wallObstacles.push({
          id: `${id}_wh_${wallIdx++}`,
          kind: 'wall',
          x: ox + runStart * tileSize - WALL_THICK / 2,
          y: oy + y * tileSize - WALL_THICK / 2,
          w: (x - runStart) * tileSize + WALL_THICK,
          h: WALL_THICK,
        });
        runStart = null;
      }
    }
  }

  // Vertical edges along col x in [0..maxTx]
  for (let x = 0; x <= maxTx; x++) {
    let runStart: number | null = null;
    for (let y = 0; y <= maxTy; y++) {
      const left = cellRoom.get(`${x - 1},${y}`);
      const right = cellRoom.get(`${x},${y}`);
      const needsWall = y < maxTy && left !== right && !doorSet.has(`v:${x},${y}`);
      if (needsWall) {
        if (runStart === null) runStart = y;
      } else if (runStart !== null) {
        wallObstacles.push({
          id: `${id}_wv_${wallIdx++}`,
          kind: 'wall',
          x: ox + x * tileSize - WALL_THICK / 2,
          y: oy + runStart * tileSize - WALL_THICK / 2,
          w: WALL_THICK,
          h: (y - runStart) * tileSize + WALL_THICK,
        });
        runStart = null;
      }
    }
  }

  const rooms: HouseRoom[] = bp.rooms.map((r) => ({
    kind: r.kind,
    label: r.label,
    x: ox + r.tx * tileSize,
    y: oy + r.ty * tileSize,
    w: r.tw * tileSize,
    h: r.th * tileSize,
  }));

  return {
    house: {
      id,
      layout: bp.layout,
      layoutName: bp.layoutName,
      x: ox,
      y: oy,
      w: maxTx * tileSize,
      h: maxTy * tileSize,
      rooms,
      entrances,
    },
    wallObstacles,
  };
}

/**
 * Daily loot refresh across all multi-room ruined houses:
 * - Clears all uncollected house-spawned items from the previous day!
 * - Kitchen: ~10% chance to spawn 1 food or water item (rice / flour / water_bottle).
 * - Bedroom: 1% chance to spawn Hammer; ~10% chance to spawn 1 weapon/equipment
 *   (white_armor, white_knife, wood_axe, wood_pickaxe).
 */
export function refreshDailyHouseLoot(state: Game2State): number {
  const cfg = getGame2Config();
  // Remove previous day's uncollected house loot
  state.drops = state.drops.filter((d) => d.source !== 'house');
  state.lastHouseLootDay = state.day;

  const kitchenPct = Math.max(0, Math.min(100, cfg.material.kitchenLootPct ?? 10));
  const bedroomGearPct = Math.max(0, Math.min(100, cfg.material.bedroomGearPct ?? 10));
  const bedroomHammerPct = Math.max(0, Math.min(100, cfg.material.bedroomHammerPct ?? 1));

  let spawned = 0;

  for (const house of state.houses) {
    for (const room of house.rooms) {
      let itemId: ItemId | null = null;

      if (room.kind === 'kitchen') {
        if (Math.random() * 100 < kitchenPct) {
          const pool: ItemId[] = ['rice', 'flour', 'water_bottle'];
          itemId = pool[Math.floor(Math.random() * pool.length)];
        }
      } else if (room.kind === 'bedroom') {
        const roll = Math.random() * 100;
        if (roll < bedroomHammerPct) {
          itemId = 'hammer';
        } else if (roll < bedroomHammerPct + bedroomGearPct) {
          // Equipment & weapons pool (tools only spawn in houses, never dropped by zombies!)
          const gearPool: ItemId[] = ['white_armor', 'white_knife', 'wood_axe', 'wood_pickaxe'];
          itemId = gearPool[Math.floor(Math.random() * gearPool.length)];
        }
      }

      if (itemId) {
        const pad = 22;
        const dx = room.x + pad + Math.random() * Math.max(4, room.w - pad * 2);
        const dy = room.y + pad + Math.random() * Math.max(4, room.h - pad * 2);
        state.drops.push({
          id: `hloot_${state.day}_${state.nextId++}`,
          x: dx,
          y: dy,
          item: createItemStack(`hitem_${state.nextId++}`, itemId, 1),
          ageSec: 0,
          source: 'house',
        });
        spawned++;
      }
    }
  }

  return spawned;
}
