import { getGame2Config } from './config';
import type { GearRarity, ItemCategory, ItemId, ItemStack, PlayerEntity } from './types';

export const HOTBAR_SIZE = 9;  // 1-9 + 1 offHand = 10 quick slots total
export const BACKPACK_SIZE = 20; // 10 x 2
export const CRAFT_GRID_SIZE = 4; // 2 x 2
export const CHEST_SIZE = 50; // 10 x 5 safe-house storage chest

export const RARITY_META: Record<GearRarity, { name: string; color: string; bg: string }> = {
  white: { name: '白色', color: '#e5e7eb', bg: 'rgba(229,231,235,0.12)' },
  green: { name: '绿色', color: '#4ade80', bg: 'rgba(74,222,128,0.14)' },
  blue: { name: '蓝色', color: '#60a5fa', bg: 'rgba(96,165,250,0.15)' },
  purple: { name: '紫色', color: '#c084fc', bg: 'rgba(192,132,252,0.16)' },
  yellow: { name: '黄色', color: '#facc15', bg: 'rgba(250,204,21,0.18)' },
};

export interface ItemMeta {
  id: ItemId;
  name: string;
  category: ItemCategory;
  rarity: GearRarity;
  stackable: boolean;
  description(): string;
}

export const ITEM_META: Record<ItemId, ItemMeta> = {
  rice: {
    id: 'rice',
    name: '生米',
    category: 'food',
    rarity: 'white',
    stackable: true,
    description: () => `基础口粮：食用回复 +${getGame2Config().food.riceRestore} 点食物（后续可烹饪升级）。`,
  },
  flour: {
    id: 'flour',
    name: '面粉',
    category: 'food',
    rarity: 'white',
    stackable: true,
    description: () => `基础干粮：食用回复 +${getGame2Config().food.flourRestore} 点食物（后续可制作面食）。`,
  },
  water_bottle: {
    id: 'water_bottle',
    name: '饮用水',
    category: 'water',
    rarity: 'white',
    stackable: true,
    description: () => `瓶装净水：饮用回复 +${getGame2Config().water.waterRestore} 点水分。`,
  },
  wood: {
    id: 'wood',
    name: '木材',
    category: 'material',
    rarity: 'white',
    stackable: true,
    description: () =>
      `基础建材：${getGame2Config().material.repairDoorWoodCost} 木材 + ${getGame2Config().material.repairDoorStoneCost} 石头可修复安全屋房门 +${getGame2Config().player.repairDoorDurability} 耐久。`,
  },
  stone: {
    id: 'stone',
    name: '石头',
    category: 'material',
    rarity: 'white',
    stackable: true,
    description: () =>
      `加固石料：${getGame2Config().material.repairDoorWoodCost} 木材 + ${getGame2Config().material.repairDoorStoneCost} 石头可修复安全屋房门 +${getGame2Config().player.repairDoorDurability} 耐久。`,
  },
  bandage: {
    id: 'bandage',
    name: '急救绷带',
    category: 'medicine',
    rarity: 'white',
    stackable: true,
    description: () => `医疗用品：使用回复 +${getGame2Config().medicine.bandageHealHp} 点生命值。`,
  },
  antidote: {
    id: 'antidote',
    name: '解毒血清',
    category: 'medicine',
    rarity: 'green',
    stackable: true,
    description: () =>
      `特效药剂：清除中毒，回复 +${getGame2Config().medicine.antidoteHealHp} 生命与 +${getGame2Config().medicine.antidoteRestoreSanity} 精神。`,
  },
  white_armor: {
    id: 'white_armor',
    name: '白色胸甲',
    category: 'armor',
    rarity: 'white',
    stackable: false,
    description: () => {
      const a = getGame2Config().armor;
      return `白色基础胸甲：防御 +${a.whiteDef}，满耐久 ${a.whiteMaxDurability}；每次受击耐久 -1，归 0 损坏（无胸甲被咬会中毒）。`;
    },
  },
  white_knife: {
    id: 'white_knife',
    name: '求生小刀',
    category: 'weapon',
    rarity: 'white',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `白色近战武器：攻击 +${w.knifeAtk}，满耐久 ${w.knifeMaxDurability}；不可用于采集树木或矿石；可 2~4 件同款合成（总耐久 ×${w.synthBonusMult}）。`;
    },
  },
  wood_axe: {
    id: 'wood_axe',
    name: '木斧',
    category: 'weapon',
    rarity: 'white',
    stackable: false,
    description: () => {
      const c = getGame2Config();
      return `伐木工具武器：攻击 +${c.weapon.axeAtk}，满耐久 ${c.weapon.axeMaxDurability}；砍树 ${c.material.treeChopHits} 下掉落 ${c.material.treeWoodYield} 木材（每次 -1 耐久），仅民房低概率刷新。`;
    },
  },
  wood_pickaxe: {
    id: 'wood_pickaxe',
    name: '木镐',
    category: 'weapon',
    rarity: 'white',
    stackable: false,
    description: () => {
      const c = getGame2Config();
      return `采石工具武器：攻击 +${c.weapon.pickaxeAtk}，满耐久 ${c.weapon.pickaxeMaxDurability}；挖石头 ${c.material.rockMineHits} 下掉落 ${c.material.rockStoneYield} 石头（每次 -1 耐久），仅民房低概率刷新。`;
    },
  },
  hammer: {
    id: 'hammer',
    name: '锤子',
    category: 'weapon',
    rarity: 'white',
    stackable: false,
    description: () => {
      const c = getGame2Config();
      return `修缮工具武器：攻击 +${c.weapon.hammerAtk}，满耐久 ${c.weapon.hammerMaxDurability}；修复安全屋房门必备（每次消耗 ${c.weapon.hammerRepairDurCost} 耐久），仅民房卧室 1% 概率刷新。`;
    },
  },
};

export function getWeaponAtkBonus(item: ItemStack | null): number {
  if (!item || item.category !== 'weapon' || (item.durability ?? 0) <= 0) return 0;
  const w = getGame2Config().weapon;
  if (item.itemId === 'white_knife') return w.knifeAtk;
  if (item.itemId === 'wood_axe') return w.axeAtk;
  if (item.itemId === 'wood_pickaxe') return w.pickaxeAtk;
  if (item.itemId === 'hammer') return w.hammerAtk;
  return 0;
}

export function getMaxStackForItem(itemId: ItemId): number {
  const cfg = getGame2Config();
  const meta = ITEM_META[itemId];
  if (!meta.stackable) return 1;
  if (meta.category === 'food') return cfg.food.maxStack;
  if (meta.category === 'water') return cfg.water.maxStack;
  if (meta.category === 'material') return cfg.material.maxStack;
  if (meta.category === 'medicine') return cfg.medicine.maxStack;
  return 20;
}

export function createItemStack(
  uid: string,
  itemId: ItemId,
  count = 1,
  customDurability?: number
): ItemStack {
  const cfg = getGame2Config();
  const meta = ITEM_META[itemId];
  if (itemId === 'white_armor') {
    const maxDur = Math.max(1, cfg.armor.whiteMaxDurability);
    const dur =
      customDurability !== undefined ? Math.max(1, Math.min(maxDur, Math.round(customDurability))) : maxDur;
    return {
      uid,
      itemId,
      category: 'armor',
      rarity: meta.rarity,
      count: 1,
      durability: dur,
      maxDurability: maxDur,
    };
  }
  if (
    itemId === 'white_knife' ||
    itemId === 'wood_axe' ||
    itemId === 'wood_pickaxe' ||
    itemId === 'hammer'
  ) {
    const maxDur =
      itemId === 'white_knife'
        ? Math.max(1, cfg.weapon.knifeMaxDurability)
        : itemId === 'wood_axe'
        ? Math.max(1, cfg.weapon.axeMaxDurability)
        : itemId === 'wood_pickaxe'
        ? Math.max(1, cfg.weapon.pickaxeMaxDurability)
        : Math.max(1, cfg.weapon.hammerMaxDurability);
    const dur =
      customDurability !== undefined ? Math.max(1, Math.min(maxDur, Math.round(customDurability))) : maxDur;
    return {
      uid,
      itemId,
      category: 'weapon',
      rarity: meta.rarity,
      count: 1,
      durability: dur,
      maxDurability: maxDur,
    };
  }
  return {
    uid,
    itemId,
    category: meta.category,
    rarity: meta.rarity,
    count: Math.max(1, Math.min(getMaxStackForItem(itemId), count)),
  };
}

export function getActiveMainHandItem(player: PlayerEntity): ItemStack | null {
  return player.hotbar[player.selectedHotbarIndex] ?? null;
}

/**
 * Adds an item into the player's fixed 10-slot hotbar + 20-slot backpack (MC style!).
 * Order: stack into existing hotbar -> stack into existing backpack -> empty hotbar -> empty backpack.
 */
export function addItemToInventory(player: PlayerEntity, stack: ItemStack): boolean {
  const meta = ITEM_META[stack.itemId];
  const maxStack = getMaxStackForItem(stack.itemId);

  if (meta.stackable) {
    let remaining = stack.count;
    for (const container of [player.hotbar, player.backpack]) {
      for (let i = 0; i < container.length && remaining > 0; i++) {
        const slot = container[i];
        if (slot && slot.itemId === stack.itemId && slot.count < maxStack) {
          const take = Math.min(remaining, maxStack - slot.count);
          slot.count += take;
          remaining -= take;
        }
      }
    }
    for (const container of [player.hotbar, player.backpack]) {
      for (let i = 0; i < container.length && remaining > 0; i++) {
        if (container[i] === null) {
          const take = Math.min(remaining, maxStack);
          container[i] = { ...stack, uid: `${stack.uid}_${i}`, count: take };
          remaining -= take;
        }
      }
    }
    stack.count = remaining;
    return remaining === 0;
  }

  for (const container of [player.hotbar, player.backpack]) {
    const emptyIdx = container.findIndex((s) => s === null);
    if (emptyIdx >= 0) {
      container[emptyIdx] = stack;
      return true;
    }
  }
  return false;
}

export function countItemInInventory(player: PlayerEntity, itemId: ItemId): number {
  let total = 0;
  for (const container of [player.hotbar, player.backpack]) {
    for (const s of container) {
      if (s && s.itemId === itemId) total += s.count;
    }
  }
  if (player.equipment.offHand?.itemId === itemId) total += player.equipment.offHand.count;
  return total;
}

export function consumeItemFromInventory(player: PlayerEntity, itemId: ItemId, amount: number): boolean {
  if (countItemInInventory(player, itemId) < amount) return false;
  let left = amount;
  for (const container of [player.backpack, player.hotbar]) {
    for (let i = 0; i < container.length && left > 0; i++) {
      const s = container[i];
      if (!s || s.itemId !== itemId) continue;
      const take = Math.min(left, s.count);
      s.count -= take;
      left -= take;
      if (s.count <= 0) container[i] = null;
    }
  }
  if (left > 0 && player.equipment.offHand?.itemId === itemId) {
    const take = Math.min(left, player.equipment.offHand.count);
    player.equipment.offHand.count -= take;
    left -= take;
    if (player.equipment.offHand.count <= 0) player.equipment.offHand = null;
  }
  return left === 0;
}

/**
 * Evaluates the 2x2 crafting grid:
 * Supports 2, 3, or 4 identical weapons or chest armors -> combined durability = round(sum * 1.25) capped at maxDurability!
 */
export function evaluateCraftGrid(
  craftGrid: Array<ItemStack | null>,
  previewUid = 'craft_preview'
): ItemStack | null {
  const present = craftGrid.filter((x): x is ItemStack => x !== null);
  if (present.length < 2) return null;

  const first = present[0];
  if (first.category !== 'weapon' && first.category !== 'armor') return null;
  if (!present.every((x) => x.itemId === first.itemId && x.rarity === first.rarity)) return null;

  const cfg = getGame2Config();
  const mult = first.category === 'weapon' ? cfg.weapon.synthBonusMult : cfg.armor.synthBonusMult;
  const maxDur = first.maxDurability ?? 10;
  const sumDur = present.reduce((s, item) => s + (item.durability ?? 1), 0);
  const finalDur = Math.max(1, Math.min(maxDur, Math.round(sumDur * mult)));

  return {
    uid: previewUid,
    itemId: first.itemId,
    category: first.category,
    rarity: first.rarity,
    count: 1,
    durability: finalDur,
    maxDurability: maxDur,
  };
}
