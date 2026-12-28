import { getGame2Config } from './config';
import type { GearRarity, ItemCategory, ItemId, ItemStack, PlayerEntity } from './types';

export const RARITY_META: Record<GearRarity, { name: string; color: string; bg: string }> = {
  white: { name: '白装', color: '#e5e7eb', bg: 'rgba(229,231,235,0.12)' },
  green: { name: '绿装', color: '#4ade80', bg: 'rgba(74,222,128,0.14)' },
  blue: { name: '蓝装', color: '#60a5fa', bg: 'rgba(96,165,250,0.15)' },
  purple: { name: '紫装', color: '#c084fc', bg: 'rgba(192,132,252,0.16)' },
  yellow: { name: '黄装', color: '#facc15', bg: 'rgba(250,204,21,0.18)' },
};

export interface ItemMeta {
  id: ItemId;
  name: string;
  icon: string;
  category: ItemCategory;
  rarity: GearRarity;
  stackable: boolean;
  description(): string;
}

export const ITEM_META: Record<ItemId, ItemMeta> = {
  rice: {
    id: 'rice',
    name: '生米',
    icon: '🍚',
    category: 'food',
    rarity: 'white',
    stackable: true,
    description: () => `基础口粮：食用回复 +${getGame2Config().food.riceRestore} 点食物（后续可烹饪升级）。`,
  },
  flour: {
    id: 'flour',
    name: '面粉',
    icon: '🌾',
    category: 'food',
    rarity: 'white',
    stackable: true,
    description: () => `基础干粮：食用回复 +${getGame2Config().food.flourRestore} 点食物（后续可制作面食）。`,
  },
  water_bottle: {
    id: 'water_bottle',
    name: '饮用水',
    icon: '💧',
    category: 'water',
    rarity: 'white',
    stackable: true,
    description: () => `纯净瓶装水：饮用回复 +${getGame2Config().water.waterRestore} 点水分。`,
  },
  wood: {
    id: 'wood',
    name: '木材',
    icon: '🪵',
    category: 'material',
    rarity: 'white',
    stackable: true,
    description: () =>
      `基础建材：${getGame2Config().material.repairDoorWoodCost} 木材 + ${getGame2Config().material.repairDoorStoneCost} 石头可修复安全屋房门 +${getGame2Config().player.repairDoorDurability} 耐久。`,
  },
  stone: {
    id: 'stone',
    name: '石头',
    icon: '🪨',
    category: 'material',
    rarity: 'white',
    stackable: true,
    description: () =>
      `加固石料：${getGame2Config().material.repairDoorWoodCost} 木材 + ${getGame2Config().material.repairDoorStoneCost} 石头可修复安全屋房门 +${getGame2Config().player.repairDoorDurability} 耐久。`,
  },
  bandage: {
    id: 'bandage',
    name: '急救绷带',
    icon: '🩹',
    category: 'medicine',
    rarity: 'white',
    stackable: true,
    description: () => `医疗用品：使用回复 +${getGame2Config().medicine.bandageHealHp} 点生命值。`,
  },
  antidote: {
    id: 'antidote',
    name: '解毒血清',
    icon: '🧪',
    category: 'medicine',
    rarity: 'green',
    stackable: true,
    description: () =>
      `特效药剂：立即清除中毒，回复 +${getGame2Config().medicine.antidoteHealHp} 生命与 +${getGame2Config().medicine.antidoteRestoreSanity} 精神。`,
  },
  white_armor: {
    id: 'white_armor',
    name: '基础布甲',
    icon: '🦺',
    category: 'armor',
    rarity: 'white',
    stackable: false,
    description: () => {
      const a = getGame2Config().armor;
      return `白色基础防具：防御 +${a.whiteDef}，提供 ${a.whiteBagSlots} 格物品栏；每次受击耐久 -1，归 0 损坏（无防具被咬会中毒）。`;
    },
  },
  white_knife: {
    id: 'white_knife',
    name: '求生小刀',
    icon: '🔪',
    category: 'weapon',
    rarity: 'white',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `白色近战武器：攻击 +${w.knifeAtk}，满耐久 ${w.knifeMaxDurability}；同款两把可合成为 1 把（总耐久 ×${w.synthBonusMult}）。`;
    },
  },
};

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
    const dur = customDurability !== undefined ? Math.max(1, Math.min(maxDur, Math.round(customDurability))) : maxDur;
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
  if (itemId === 'white_knife') {
    const maxDur = Math.max(1, cfg.weapon.knifeMaxDurability);
    const dur = customDurability !== undefined ? Math.max(1, Math.min(maxDur, Math.round(customDurability))) : maxDur;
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

export function getPlayerBagCapacity(player: PlayerEntity): number {
  const cfg = getGame2Config();
  if (player.equipment.bodyArmor && (player.equipment.bodyArmor.durability ?? 0) > 0) {
    return Math.max(1, cfg.armor.whiteBagSlots);
  }
  // Even if armor breaks, keep existing slots visible until cleared (or 2 emergency pocket slots)
  return Math.max(2, player.bag.filter(Boolean).length);
}

export function syncPlayerBagSize(player: PlayerEntity): void {
  const cap = getPlayerBagCapacity(player);
  while (player.bag.length < cap) player.bag.push(null);
  while (player.bag.length > cap && player.bag[player.bag.length - 1] === null) {
    player.bag.pop();
  }
}

export function addItemToPlayerBag(player: PlayerEntity, stack: ItemStack): boolean {
  syncPlayerBagSize(player);
  const meta = ITEM_META[stack.itemId];
  const maxStack = getMaxStackForItem(stack.itemId);

  if (meta.stackable) {
    let remaining = stack.count;
    // 1. Fill existing stacks first
    for (let i = 0; i < player.bag.length && remaining > 0; i++) {
      const slot = player.bag[i];
      if (slot && slot.itemId === stack.itemId && slot.count < maxStack) {
        const take = Math.min(remaining, maxStack - slot.count);
        slot.count += take;
        remaining -= take;
      }
    }
    // 2. Fill empty slots
    for (let i = 0; i < player.bag.length && remaining > 0; i++) {
      if (player.bag[i] === null) {
        const take = Math.min(remaining, maxStack);
        player.bag[i] = { ...stack, count: take };
        remaining -= take;
      }
    }
    stack.count = remaining;
    return remaining === 0;
  }

  // Non-stackable weapon or armor: 1 per slot!
  const emptyIdx = player.bag.findIndex((s) => s === null);
  if (emptyIdx < 0) return false;
  player.bag[emptyIdx] = stack;
  return true;
}

export function countItemInBag(player: PlayerEntity, itemId: ItemId): number {
  let total = 0;
  for (const s of player.bag) {
    if (s && s.itemId === itemId) total += s.count;
  }
  return total;
}

export function consumeItemFromBag(player: PlayerEntity, itemId: ItemId, amount: number): boolean {
  if (countItemInBag(player, itemId) < amount) return false;
  let left = amount;
  for (let i = 0; i < player.bag.length && left > 0; i++) {
    const s = player.bag[i];
    if (!s || s.itemId !== itemId) continue;
    const take = Math.min(left, s.count);
    s.count -= take;
    left -= take;
    if (s.count <= 0) player.bag[i] = null;
  }
  return true;
}

export function canSynthesizeItems(a: ItemStack | null, b: ItemStack | null): boolean {
  if (!a || !b || a.uid === b.uid) return false;
  if (a.category !== 'weapon' && a.category !== 'armor') return false;
  return a.itemId === b.itemId && a.rarity === b.rarity;
}

/**
 * Synthesizes two matching weapons or armors into one with +25% bonus durability:
 * e.g. 4-dur knife + 4-dur knife => (4 + 4) * 1.25 = 10-dur knife!
 */
export function computeSynthesizedDurability(a: ItemStack, b: ItemStack): number {
  const cfg = getGame2Config();
  const mult = a.category === 'weapon' ? cfg.weapon.synthBonusMult : cfg.armor.synthBonusMult;
  const maxDur = Math.max(a.maxDurability ?? 10, b.maxDurability ?? 10);
  const sum = (a.durability ?? 1) + (b.durability ?? 1);
  return Math.max(1, Math.min(maxDur, Math.round(sum * mult)));
}
