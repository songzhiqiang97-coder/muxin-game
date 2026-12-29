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

interface BuiltBlueprint {
  layout: HouseLayoutType;
  layoutName: string;
  rooms: RoomDef[];
  doors: DoorEdgeDef[];
}

/**
 * Generates one of the 3 architectural multi-room village house floorplans:
 * - Every house has at least 1 Master Bedroom, 1 Public Bathroom, 1 Kitchen, 1 Living Room.
 * - ALL rooms connect directly to the Living Room, AND BOTH front & back exterior doors connect directly to the Living Room!
 * - In 2-bathroom houses (3-bed & 4-bed): Public Bathroom connects to Living Room; the smaller Ensuite Bathroom connects ONLY to Master Bedroom!
 * - Master Bedroom is strictly larger than all other bedrooms and has a size-scaled probability of an attached Balcony (50% / 75% / 95%).
 * - 3+ bedroom houses have a probability of generating a Study Room (50% / 70%) connected to the Living Room.
 */
function createBlueprint(layout: HouseLayoutType, rng: () => number): BuiltBlueprint {
  if (layout === '2b1l1k1b') {
    const hasBalcony = rng() < 0.5;
    const rooms: RoomDef[] = [
      { id: 'mb', kind: 'master_bedroom', label: '主卧', tx: 0, ty: 1, tw: 4, th: 4 }, // 16 tiles
      { id: 'l1', kind: 'living', label: '客厅', tx: 4, ty: 2, tw: 4, th: 5 },        // 20 tiles (central hub)
      { id: 'k1', kind: 'kitchen', label: '厨房', tx: 1, ty: 5, tw: 3, th: 2 },       // 6 tiles
      { id: 'b2', kind: 'bedroom', label: '次卧', tx: 8, ty: 2, tw: 3, th: 3 },       // 9 tiles (< 16)
      { id: 'pb', kind: 'public_bathroom', label: '公共卫生间', tx: 8, ty: 5, tw: 2, th: 2 }, // 4 tiles
    ];
    const doors: DoorEdgeDef[] = [
      // Front & Back exterior entrances -> both connect directly to Living Room!
      { orient: 'h', tx: 5, ty: 2, isExterior: true }, // North/Back exit
      { orient: 'h', tx: 5, ty: 7, isExterior: true }, // South/Front exit
      // All rooms connect directly to Living Room
      { orient: 'v', tx: 4, ty: 3 }, // Living <-> Master Bedroom
      { orient: 'v', tx: 4, ty: 5 }, // Living <-> Kitchen
      { orient: 'v', tx: 8, ty: 3 }, // Living <-> Secondary Bedroom
      { orient: 'v', tx: 8, ty: 5 }, // Living <-> Public Bathroom
    ];
    if (hasBalcony) {
      rooms.push({ id: 'bal', kind: 'balcony', label: '阳台', tx: 0, ty: 0, tw: 4, th: 1 });
      doors.push({ orient: 'h', tx: 1, ty: 1 }); // Master Bedroom <-> Balcony
    }
    return { layout, layoutName: '二室一厅一厨一卫', rooms, doors };
  }

  if (layout === '3b1l1k2b') {
    const hasBalcony = rng() < 0.75;
    const hasStudy = rng() < 0.55;
    const rooms: RoomDef[] = [
      { id: 'mb', kind: 'master_bedroom', label: '主卧', tx: 0, ty: 1, tw: 4, th: 4 },         // 16 tiles (largest)
      { id: 'eb', kind: 'ensuite_bathroom', label: '主卫', tx: 0, ty: 5, tw: 2, th: 2 },       // 4 tiles (smaller, ONLY connects to Master!)
      { id: 'k1', kind: 'kitchen', label: '厨房', tx: 2, ty: 5, tw: 2, th: 3 },                // 6 tiles
      { id: 'pb', kind: 'public_bathroom', label: '公共卫生间', tx: 4, ty: 0, tw: 3, th: 2 },  // 6 tiles (> 4, connects to Living!)
      { id: 'l1', kind: 'living', label: '客厅', tx: 4, ty: 2, tw: 5, th: 6 },                 // 30 tiles (central hub)
      { id: 'b2', kind: 'bedroom', label: '次卧', tx: 9, ty: 2, tw: 3, th: 3 },                // 9 tiles (< 16)
      { id: 'b3', kind: 'bedroom', label: '次卧', tx: 9, ty: 5, tw: 3, th: 3 },                // 9 tiles (< 16)
    ];
    const doors: DoorEdgeDef[] = [
      // Front & Back exterior entrances -> both connect directly to Living Room!
      { orient: 'h', tx: 7, ty: 2, isExterior: true }, // North/Back exit
      { orient: 'h', tx: 7, ty: 8, isExterior: true }, // South/Front exit
      // Living Room <-> every public room
      { orient: 'v', tx: 4, ty: 3 }, // Living <-> Master Bedroom
      { orient: 'v', tx: 4, ty: 6 }, // Living <-> Kitchen
      { orient: 'h', tx: 5, ty: 2 }, // Living <-> Public Bathroom
      { orient: 'v', tx: 9, ty: 3 }, // Living <-> Bedroom 2
      { orient: 'v', tx: 9, ty: 6 }, // Living <-> Bedroom 3
      // Ensuite Bathroom connects ONLY to Master Bedroom!
      { orient: 'h', tx: 1, ty: 5 },
    ];
    if (hasBalcony) {
      rooms.push({ id: 'bal', kind: 'balcony', label: '阳台', tx: 0, ty: 0, tw: 4, th: 1 });
      doors.push({ orient: 'h', tx: 1, ty: 1 }); // Master Bedroom <-> Balcony
    }
    if (hasStudy) {
      rooms.push({ id: 'st', kind: 'study', label: '书房', tx: 4, ty: 8, tw: 3, th: 2 });
      doors.push({ orient: 'h', tx: 5, ty: 8 }); // Living <-> Study
    }
    return { layout, layoutName: '三室一厅一厨二卫', rooms, doors };
  }

  // 4b2l1k2b: 四室两厅一厨两卫 (largest -> 95% balcony, 75% study)
  const hasBalcony = rng() < 0.95;
  const hasStudy = rng() < 0.75;
  const rooms: RoomDef[] = [
    { id: 'mb', kind: 'master_bedroom', label: '主卧', tx: 0, ty: 1, tw: 4, th: 4 },         // 16 tiles (largest)
    { id: 'eb', kind: 'ensuite_bathroom', label: '主卫', tx: 0, ty: 5, tw: 2, th: 2 },       // 4 tiles (smaller, ONLY connects to Master!)
    { id: 'k1', kind: 'kitchen', label: '厨房', tx: 2, ty: 5, tw: 2, th: 3 },                // 6 tiles
    { id: 'b2', kind: 'bedroom', label: '次卧', tx: 1, ty: 8, tw: 3, th: 2 },                // 6 tiles (< 16)
    { id: 'pb', kind: 'public_bathroom', label: '公共卫生间', tx: 4, ty: 0, tw: 3, th: 2 },  // 6 tiles (> 4, connects to Living!)
    { id: 'l1', kind: 'living', label: '主客厅', tx: 4, ty: 2, tw: 5, th: 5 },               // 25 tiles
    { id: 'l2', kind: 'living', label: '副厅', tx: 4, ty: 7, tw: 5, th: 3 },                 // 15 tiles (open archway to 主客厅)
    { id: 'b3', kind: 'bedroom', label: '次卧', tx: 9, ty: 2, tw: 3, th: 3 },                // 9 tiles (< 16)
    { id: 'b4', kind: 'bedroom', label: '次卧', tx: 9, ty: 5, tw: 3, th: 3 },                // 9 tiles (< 16)
  ];
  const doors: DoorEdgeDef[] = [
    // Front & Back exterior entrances -> both connect directly to Living Hall!
    { orient: 'h', tx: 7, ty: 2, isExterior: true },  // North/Back exit from Main Living
    { orient: 'h', tx: 7, ty: 10, isExterior: true }, // South/Front exit from Second Living
    // Wide 2-tile archway connecting Main Living & Second Living
    { orient: 'h', tx: 6, ty: 7 },
    { orient: 'h', tx: 7, ty: 7 },
    // Living Hall <-> every public room
    { orient: 'v', tx: 4, ty: 3 }, // Main Living <-> Master Bedroom
    { orient: 'v', tx: 4, ty: 6 }, // Main Living <-> Kitchen
    { orient: 'v', tx: 4, ty: 8 }, // Second Living <-> Bedroom 2
    { orient: 'h', tx: 5, ty: 2 }, // Main Living <-> Public Bathroom
    { orient: 'v', tx: 9, ty: 3 }, // Main Living <-> Bedroom 3
    { orient: 'v', tx: 9, ty: 6 }, // Main Living <-> Bedroom 4
    // Ensuite Bathroom connects ONLY to Master Bedroom!
    { orient: 'h', tx: 1, ty: 5 },
  ];
  if (hasBalcony) {
    rooms.push({ id: 'bal', kind: 'balcony', label: '阳台', tx: 0, ty: 0, tw: 4, th: 1 });
    doors.push({ orient: 'h', tx: 1, ty: 1 }); // Master Bedroom <-> Balcony
  }
  if (hasStudy) {
    rooms.push({ id: 'st', kind: 'study', label: '书房', tx: 9, ty: 8, tw: 3, th: 2 });
    doors.push({ orient: 'v', tx: 9, ty: 8 }); // Second Living <-> Study
  }
  return { layout, layoutName: '四室两厅一厨两卫', rooms, doors };
}

const WALL_THICK = 10;

export function buildVillageHouse(
  id: string,
  layout: HouseLayoutType,
  originTileX: number,
  originTileY: number,
  tileSize: number,
  rng: () => number
): { house: VillageHouse; wallObstacles: WorldObstacle[] } {
  const bp = createBlueprint(layout, rng);
  const ox = originTileX * tileSize;
  const oy = originTileY * tileSize;

  let maxTx = 0;
  let maxTy = 0;
  const cellRoom = new Map<string, RoomDef>();
  for (const r of bp.rooms) {
    maxTx = Math.max(maxTx, r.tx + r.tw);
    maxTy = Math.max(maxTy, r.ty + r.th);
    for (let y = r.ty; y < r.ty + r.th; y++) {
      for (let x = r.tx; x < r.tx + r.tw; x++) {
        cellRoom.set(`${x},${y}`, r);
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

  const edgeObstacleKind = (a: RoomDef | undefined, b: RoomDef | undefined): 'wall' | 'fence' | null => {
    if (a?.id === b?.id) return null;
    // Balcony outer edges use a low railing ('fence') so movement is bounded while vision passes over the railing!
    if ((a?.kind === 'balcony' && !b) || (b?.kind === 'balcony' && !a)) return 'fence';
    return 'wall';
  };

  // Horizontal edges along row y in [0..maxTy]
  for (let y = 0; y <= maxTy; y++) {
    let runStart: number | null = null;
    let runKind: 'wall' | 'fence' | null = null;
    for (let x = 0; x <= maxTx; x++) {
      const above = cellRoom.get(`${x},${y - 1}`);
      const below = cellRoom.get(`${x},${y}`);
      const kind = x < maxTx && !doorSet.has(`h:${x},${y}`) ? edgeObstacleKind(above, below) : null;
      if (kind !== runKind) {
        if (runStart !== null && runKind !== null) {
          wallObstacles.push({
            id: `${id}_wh_${wallIdx++}`,
            kind: runKind,
            x: ox + runStart * tileSize - WALL_THICK / 2,
            y: oy + y * tileSize - WALL_THICK / 2,
            w: (x - runStart) * tileSize + WALL_THICK,
            h: WALL_THICK,
          });
        }
        runStart = kind !== null ? x : null;
        runKind = kind;
      }
    }
  }

  // Vertical edges along col x in [0..maxTx]
  for (let x = 0; x <= maxTx; x++) {
    let runStart: number | null = null;
    let runKind: 'wall' | 'fence' | null = null;
    for (let y = 0; y <= maxTy; y++) {
      const left = cellRoom.get(`${x - 1},${y}`);
      const right = cellRoom.get(`${x},${y}`);
      const kind = y < maxTy && !doorSet.has(`v:${x},${y}`) ? edgeObstacleKind(left, right) : null;
      if (kind !== runKind) {
        if (runStart !== null && runKind !== null) {
          wallObstacles.push({
            id: `${id}_wv_${wallIdx++}`,
            kind: runKind,
            x: ox + x * tileSize - WALL_THICK / 2,
            y: oy + runStart * tileSize - WALL_THICK / 2,
            w: WALL_THICK,
            h: (y - runStart) * tileSize + WALL_THICK,
          });
        }
        runStart = kind !== null ? y : null;
        runKind = kind;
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
 * Daily loot refresh across all multi-room ruined houses (SINGLE roll per room, NO balcony drops!):
 * - Clears all uncollected house-spawned items from the previous day!
 * - Balcony: 0% (excluded).
 * - Kitchen (30% total = 10% base + 20% extra food/water): `rice` / `flour` / `water_bottle`.
 * - Living Room / Second Living (30% total = 10% base supplies + 20% extra food/water).
 * - Master Bedroom & Secondary Bedrooms (30% total = 1% `wood_hammer` + 9% gear/tools + 20% extra food/water).
 * - Bathrooms & Study (20% total = 0% base + 20% extra food/water).
 */
export function refreshDailyHouseLoot(state: Game2State): number {
  const cfg = getGame2Config();
  state.drops = state.drops.filter((d) => d.source !== 'house');
  state.lastHouseLootDay = state.day;

  const kitchenPct = Math.max(0, Math.min(100, cfg.material.kitchenLootPct ?? 10));
  const livingPct = Math.max(0, Math.min(100, cfg.material.livingLootPct ?? 10));
  const bedroomBasePct = Math.max(0, Math.min(100, cfg.material.bedroomGearPct ?? 10));
  const bedroomHammerPct = Math.max(0, Math.min(bedroomBasePct, cfg.material.bedroomHammerPct ?? 1));
  const extraFoodWaterPct = Math.max(0, Math.min(100, cfg.material.extraFoodWaterRoomPct ?? 20));

  const foodWaterPool: ItemId[] = ['rice', 'flour', 'water_bottle'];
  const pickFoodWater = (): ItemId => foodWaterPool[Math.floor(Math.random() * foodWaterPool.length)];

  let spawned = 0;

  for (const house of state.houses) {
    for (const room of house.rooms) {
      if (room.kind === 'balcony') continue; // Balcony excluded!

      let itemId: ItemId | null = null;
      const roll = Math.random() * 100;

      if (room.kind === 'kitchen') {
        if (roll < Math.min(100, kitchenPct + extraFoodWaterPct)) {
          itemId = pickFoodWater();
        }
      } else if (room.kind === 'living') {
        if (roll < livingPct) {
          const pool: ItemId[] = ['rice', 'flour', 'water_bottle', 'wood', 'stone'];
          itemId = pool[Math.floor(Math.random() * pool.length)];
        } else if (roll < Math.min(100, livingPct + extraFoodWaterPct)) {
          itemId = pickFoodWater();
        }
      } else if (room.kind === 'master_bedroom' || room.kind === 'bedroom') {
        if (roll < bedroomHammerPct) {
          itemId = 'wood_hammer';
        } else if (roll < bedroomBasePct) {
          const gearPool: ItemId[] = ['white_armor', 'white_knife', 'wood_axe', 'wood_pickaxe'];
          itemId = gearPool[Math.floor(Math.random() * gearPool.length)];
        } else if (roll < Math.min(100, bedroomBasePct + extraFoodWaterPct)) {
          itemId = pickFoodWater();
        }
      } else {
        // public_bathroom, ensuite_bathroom, study -> 20% extra food/water!
        if (roll < extraFoodWaterPct) {
          itemId = pickFoodWater();
        }
      }

      if (itemId) {
        const pad = 26;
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
