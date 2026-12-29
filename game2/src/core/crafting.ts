import { getGame2Config } from './config';
import {
  addItemToInventory,
  consumeItemFromInventory,
  countItemInInventory,
  createItemStack,
  getToolRepairMaterial,
} from './items';
import type { ItemId, ItemStack, PlayerEntity, WorkbenchTier } from './types';

export interface CraftRecipeDef {
  id: string;
  outputItemId: ItemId;
  minBenchTier: 0 | WorkbenchTier; // 0 = backpack 2x2; 1 = wood 3x3; 2 = stone 3x3; 3 = iron 5x5
  gridSize: 2 | 3 | 5;             // native pattern size
  material: 'wood' | 'stone' | 'iron';
  perCellCount: number;            // 10 for workbenches (4x10=40), 1 for tools
  /** 1-indexed cell positions in the recipe's native gridSize (left-to-right, top-to-bottom) */
  positions1Based: number[];
  allowMirror?: boolean;
}

/**
 * Exact Crafting Recipes:
 * - Workbenches (2x2 of 10 materials each = 40 total): Wood Bench, Stone Bench, Iron Bench
 * - Tier 1 Wood Tools (3x3, available on Tier 1/2/3): Axe 12458, Pickaxe 12358, Hammer 1234568
 * - Tier 2 Stone Tools (3x3, available on Tier 2/3): Axe 12458, Pickaxe 12358, Hammer 1234568
 * - Tier 3 Iron Tools (5x5, exact user diagrams 图1/图2/图3, available on Tier 3):
 *   - Iron Axe (图1, 10 iron): 2, 3, 6, 7, 8, 9, 12, 13, 18, 23
 *   - Iron Pickaxe (图2, 9 iron): 2, 3, 4, 6, 8, 10, 13, 18, 23
 *   - Iron Hammer (图3, 13 iron): 3, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 18, 23
 */
export const CRAFT_RECIPES: CraftRecipeDef[] = [
  // Workbenches (40 materials arranged 10 per cell in 2x2)
  {
    id: 'wood_bench',
    outputItemId: 'wood_bench',
    minBenchTier: 0,
    gridSize: 2,
    material: 'wood',
    perCellCount: 10,
    positions1Based: [1, 2, 3, 4],
  },
  {
    id: 'stone_bench',
    outputItemId: 'stone_bench',
    minBenchTier: 0,
    gridSize: 2,
    material: 'stone',
    perCellCount: 10,
    positions1Based: [1, 2, 3, 4],
  },
  {
    id: 'iron_bench',
    outputItemId: 'iron_bench',
    minBenchTier: 0,
    gridSize: 2,
    material: 'iron',
    perCellCount: 10,
    positions1Based: [1, 2, 3, 4],
  },

  // Tier 1 Wood Tools (3x3)
  {
    id: 'wood_axe',
    outputItemId: 'wood_axe',
    minBenchTier: 1,
    gridSize: 3,
    material: 'wood',
    perCellCount: 1,
    positions1Based: [1, 2, 4, 5, 8],
    allowMirror: true,
  },
  {
    id: 'wood_pickaxe',
    outputItemId: 'wood_pickaxe',
    minBenchTier: 1,
    gridSize: 3,
    material: 'wood',
    perCellCount: 1,
    positions1Based: [1, 2, 3, 5, 8],
  },
  {
    id: 'wood_hammer',
    outputItemId: 'wood_hammer',
    minBenchTier: 1,
    gridSize: 3,
    material: 'wood',
    perCellCount: 1,
    positions1Based: [1, 2, 3, 4, 5, 6, 8],
  },
  {
    id: 'campfire',
    outputItemId: 'campfire',
    minBenchTier: 1,
    gridSize: 3,
    material: 'wood',
    perCellCount: 1,
    positions1Based: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  },

  // Tier 2 Stone Tools (3x3)
  {
    id: 'stone_axe',
    outputItemId: 'stone_axe',
    minBenchTier: 2,
    gridSize: 3,
    material: 'stone',
    perCellCount: 1,
    positions1Based: [1, 2, 4, 5, 8],
    allowMirror: true,
  },
  {
    id: 'stone_pickaxe',
    outputItemId: 'stone_pickaxe',
    minBenchTier: 2,
    gridSize: 3,
    material: 'stone',
    perCellCount: 1,
    positions1Based: [1, 2, 3, 5, 8],
  },
  {
    id: 'stone_hammer',
    outputItemId: 'stone_hammer',
    minBenchTier: 2,
    gridSize: 3,
    material: 'stone',
    perCellCount: 1,
    positions1Based: [1, 2, 3, 4, 5, 6, 8],
  },
  {
    id: 'stone_pot',
    outputItemId: 'stone_pot',
    minBenchTier: 2,
    gridSize: 3,
    material: 'stone',
    perCellCount: 1,
    positions1Based: [1, 3, 4, 6, 7, 8, 9],
  },

  // Tier 3 Iron Tools (5x5 — exact user diagrams 图1 / 图2 / 图3)
  {
    id: 'iron_axe',
    outputItemId: 'iron_axe',
    minBenchTier: 3,
    gridSize: 5,
    material: 'iron',
    perCellCount: 1,
    positions1Based: [2, 3, 6, 7, 8, 9, 12, 13, 18, 23],
    allowMirror: true,
  },
  {
    id: 'iron_pickaxe',
    outputItemId: 'iron_pickaxe',
    minBenchTier: 3,
    gridSize: 5,
    material: 'iron',
    perCellCount: 1,
    positions1Based: [2, 3, 4, 6, 8, 10, 13, 18, 23],
  },
  {
    id: 'iron_hammer',
    outputItemId: 'iron_hammer',
    minBenchTier: 3,
    gridSize: 5,
    material: 'iron',
    perCellCount: 1,
    positions1Based: [3, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 18, 23],
  },
];

export function getRecipeTotalMaterialCost(recipe: CraftRecipeDef): number {
  return recipe.positions1Based.length * recipe.perCellCount;
}

export function canAffordRecipe(
  player: PlayerEntity,
  grid: Array<ItemStack | null>,
  recipe: CraftRecipeDef
): boolean {
  let inGrid = 0;
  for (const st of grid) {
    if (st && st.itemId === recipe.material) inGrid += st.count;
  }
  return countItemInInventory(player, recipe.material) + inGrid >= getRecipeTotalMaterialCost(recipe);
}

export function getRecipesForBenchTier(benchTier: WorkbenchTier): CraftRecipeDef[] {
  // Show tier-appropriate recipes in the Workbench Recipe Book (tools unlocked up to benchTier + higher benches)
  return CRAFT_RECIPES.filter((r) => {
    if (r.minBenchTier >= 1 && r.minBenchTier <= benchTier) return true;
    // Also show Stone Bench on Wood Bench, Iron Bench on Stone Bench!
    if (benchTier === 1 && r.outputItemId === 'stone_bench') return true;
    if (benchTier === 2 && r.outputItemId === 'iron_bench') return true;
    return false;
  });
}

function normalizeCoords(coords: Array<[number, number]>): string {
  if (coords.length === 0) return '';
  let minR = Infinity;
  let minC = Infinity;
  for (const [r, c] of coords) {
    if (r < minR) minR = r;
    if (c < minC) minC = c;
  }
  return coords
    .map(([r, c]) => `${r - minR},${c - minC}`)
    .sort()
    .join('|');
}

function recipeCoords(recipe: CraftRecipeDef, mirror = false): Array<[number, number]> {
  const n = recipe.gridSize;
  return recipe.positions1Based.map((pos1) => {
    const idx = pos1 - 1;
    const r = Math.floor(idx / n);
    const c = idx % n;
    return [r, mirror ? n - 1 - c : c];
  });
}

export interface CraftEvaluation {
  output: ItemStack;
  kind: 'recipe' | 'repair' | 'merge';
  /** Per-cell count to deduct from the grid when claiming the output */
  consumePerCell: Map<number, number>;
}

/**
 * Evaluates ANY crafting grid (2x2 backpack, 3x3 wood/stone bench, 5x5 iron bench):
 * 1. Exact shaped recipes (supports translation & horizontal mirroring!)
 * 2. Tool material durability repair (1 tool + 1+ matching material -> +25% maxDurability per 1 material)
 * 3. Same-item gear/weapon merge (2~4 identical items -> sum * 1.25 durability)
 */
export function evaluateCraftingGrid(
  grid: Array<ItemStack | null>,
  gridDim: 2 | 3 | 5,
  benchTier: 0 | WorkbenchTier,
  previewUid = 'craft_preview'
): CraftEvaluation | null {
  const occupied: Array<{ idx: number; r: number; c: number; item: ItemStack }> = [];
  for (let i = 0; i < grid.length; i++) {
    const it = grid[i];
    if (it) occupied.push({ idx: i, r: Math.floor(i / gridDim), c: i % gridDim, item: it });
  }
  if (occupied.length === 0) return null;

  // 1. Check Shaped Recipes (respecting benchTier, translation & mirror!)
  const firstMat = occupied[0].item.itemId;
  if (occupied.every((o) => o.item.itemId === firstMat)) {
    const gridNorm = normalizeCoords(occupied.map((o) => [o.r, o.c]));
    for (const recipe of CRAFT_RECIPES) {
      if (recipe.minBenchTier > benchTier) continue;
      if (recipe.material !== firstMat) continue;
      if (recipe.positions1Based.length !== occupied.length) continue;
      if (!occupied.every((o) => o.item.count >= recipe.perCellCount)) continue;

      const patNormal = normalizeCoords(recipeCoords(recipe, false));
      const patMirror = recipe.allowMirror ? normalizeCoords(recipeCoords(recipe, true)) : '';
      if (gridNorm === patNormal || (recipe.allowMirror && gridNorm === patMirror)) {
        const consumePerCell = new Map<number, number>();
        for (const o of occupied) consumePerCell.set(o.idx, recipe.perCellCount);
        return {
          output: createItemStack(previewUid, recipe.outputItemId, 1),
          kind: 'recipe',
          consumePerCell,
        };
      }
    }
  }

  // 2. Check Tool Material Repair (1 damaged tool + 1+ matching wood/stone/iron -> +25% maxDur per 1 material)
  const tools = occupied.filter((o) => getToolRepairMaterial(o.item.itemId) !== null);
  if (tools.length === 1 && occupied.length >= 2) {
    const toolEntry = tools[0];
    const tool = toolEntry.item;
    const reqMat = getToolRepairMaterial(tool.itemId)!;
    const maxDur = tool.maxDurability ?? 20;
    const curDur = tool.durability ?? maxDur;
    const matEntries = occupied.filter((o) => o.idx !== toolEntry.idx);
    if (curDur < maxDur && matEntries.every((m) => m.item.itemId === reqMat)) {
      const repairPerUnit = Math.max(1, Math.round(maxDur * 0.25));
      const neededUnits = Math.ceil((maxDur - curDur) / repairPerUnit);
      let toConsume = neededUnits;
      let consumedUnits = 0;
      const consumePerCell = new Map<number, number>();
      consumePerCell.set(toolEntry.idx, 1);

      for (const m of matEntries) {
        if (toConsume <= 0) break;
        const take = Math.min(toConsume, m.item.count);
        consumePerCell.set(m.idx, take);
        toConsume -= take;
        consumedUnits += take;
      }

      if (consumedUnits > 0) {
        const newDur = Math.min(maxDur, curDur + consumedUnits * repairPerUnit);
        return {
          output: createItemStack(previewUid, tool.itemId, 1, newDur),
          kind: 'repair',
          consumePerCell,
        };
      }
    }
  }

  // 3. Same-Item Weapon/Armor Merge (2~4 identical weapons or armors -> sum * 1.25 durability)
  if (occupied.length >= 2 && occupied.length <= 4) {
    const first = occupied[0].item;
    if (
      (first.category === 'weapon' || first.category === 'armor') &&
      occupied.every((o) => o.item.itemId === first.itemId && o.item.rarity === first.rarity)
    ) {
      const cfg = getGame2Config();
      const mult = first.category === 'weapon' ? cfg.weapon.synthBonusMult : cfg.armor.synthBonusMult;
      const maxDur = first.maxDurability ?? 10;
      const sumDur = occupied.reduce((s, o) => s + (o.item.durability ?? 1), 0);
      const finalDur = Math.max(1, Math.min(maxDur, Math.round(sumDur * mult)));
      const consumePerCell = new Map<number, number>();
      for (const o of occupied) consumePerCell.set(o.idx, 1);
      return {
        output: {
          uid: previewUid,
          itemId: first.itemId,
          category: first.category,
          rarity: first.rarity,
          count: 1,
          durability: finalDur,
          maxDurability: maxDur,
        },
        kind: 'merge',
        consumePerCell,
      };
    }
  }

  return null;
}

/**
 * Convenience wrapper for the 2x2 backpack crafting grid.
 */
export function evaluateCraftGrid(
  craftGrid: Array<ItemStack | null>,
  previewUid = 'craft_preview'
): ItemStack | null {
  return evaluateCraftingGrid(craftGrid, 2, 0, previewUid)?.output ?? null;
}

/**
 * Auto-fills a workbench grid (3x3 or 5x5) from the player's inventory (backpack + hotbar)
 * when clicking an icon in the Recipe Book!
 */
export function autoFillWorkbenchRecipe(
  player: PlayerEntity,
  grid: Array<ItemStack | null>,
  gridDim: 2 | 3 | 5,
  recipe: CraftRecipeDef,
  nextUid: () => string
): { ok: boolean; message?: string } {
  // First return any existing items on the workbench back into inventory
  for (let i = 0; i < grid.length; i++) {
    const cur = grid[i];
    if (!cur) continue;
    if (addItemToInventory(player, cur)) {
      grid[i] = null;
    } else {
      return { ok: false, message: '背包已满，无法清空当前工作台材料' };
    }
  }

  const totalNeed = getRecipeTotalMaterialCost(recipe);
  if (countItemInInventory(player, recipe.material) < totalNeed) {
    return { ok: false, message: `材料不足，需要 ${totalNeed} 份${recipe.material === 'wood' ? '木材' : recipe.material === 'stone' ? '石头' : '铁'}` };
  }

  // Place each required cell cleanly inside the workbench grid (centered if recipe gridSize < gridDim)
  const offset = gridDim === 5 && recipe.gridSize === 3 ? 1 : gridDim === 5 && recipe.gridSize === 2 ? 1 : 0;
  consumeItemFromInventory(player, recipe.material, totalNeed);
  for (const pos1 of recipe.positions1Based) {
    const idx = pos1 - 1;
    const r = Math.floor(idx / recipe.gridSize) + offset;
    const c = (idx % recipe.gridSize) + offset;
    const targetIdx = r * gridDim + c;
    grid[targetIdx] = createItemStack(nextUid(), recipe.material, recipe.perCellCount);
  }
  return { ok: true };
}
