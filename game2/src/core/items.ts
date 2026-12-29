import { getGame2Config } from './config';
import type { GearRarity, ItemCategory, ItemId, ItemStack, PlayerEntity, WorkbenchTier } from './types';

export const HOTBAR_SIZE = 9;    // 1-9 + 1 offHand = 10 quick slots total
export const BACKPACK_SIZE = 20; // 10 x 2
export const CRAFT_GRID_SIZE = 4; // 2 x 2
export const CHEST_SIZE = 50;    // 10 x 5 safe-house storage chest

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
    description: () => `基础口粮：食用回复 +${getGame2Config().food.riceRestore} 点食物。`,
  },
  flour: {
    id: 'flour',
    name: '面粉',
    category: 'food',
    rarity: 'white',
    stackable: true,
    description: () => `基础干粮：食用回复 +${getGame2Config().food.flourRestore} 点食物。`,
  },
  water_bottle: {
    id: 'water_bottle',
    name: '饮用水',
    category: 'water',
    rarity: 'white',
    stackable: true,
    description: () => `瓶装净水：饮用回复 +${getGame2Config().water.waterRestore} 点水分；放入篝火石锅可烧成开水(回复翻倍)。`,
  },
  cooked_rice: {
    id: 'cooked_rice',
    name: '熟米',
    category: 'food',
    rarity: 'green',
    stackable: true,
    description: () => `热腾腾的米饭：食用回复 +${getGame2Config().food.riceRestore * 2} 点食物（生米的 2 倍）。`,
  },
  steamed_bun: {
    id: 'steamed_bun',
    name: '馒头',
    category: 'food',
    rarity: 'green',
    stackable: true,
    description: () => `松软的热馒头：食用回复 +${getGame2Config().food.flourRestore * 2} 点食物（面粉的 2 倍）。`,
  },
  boiled_water: {
    id: 'boiled_water',
    name: '开水',
    category: 'water',
    rarity: 'green',
    stackable: true,
    description: () => `烧开的热水：饮用回复 +${getGame2Config().water.waterRestore * 2} 点水分（饮用水的 2 倍）。`,
  },
  wood: {
    id: 'wood',
    name: '木材',
    category: 'material',
    rarity: 'white',
    stackable: true,
    description: () => `基础木材：用于制作木质工具/工作台、修复木质工具(+25%耐久)与修理房门。`,
  },
  stone: {
    id: 'stone',
    name: '石头',
    category: 'material',
    rarity: 'white',
    stackable: true,
    description: () => `基础石料：用于制作石质工具/工作台、修复石质工具(+25%耐久)与修理房门。`,
  },
  iron: {
    id: 'iron',
    name: '铁',
    category: 'material',
    rarity: 'green',
    stackable: true,
    description: () => `精炼铁料：拆解废弃车辆掉落 3 份，丧尸 0.5% 掉落；用于制作/修复铁质工具与铁质工作台。`,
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
      return `白色基础胸甲：防御 +${a.whiteDef}，满耐久 ${a.whiteMaxDurability}；无胸甲被咬会中毒。`;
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
      return `白色近战武器：攻击 +${w.knifeAtk}，满耐久 ${w.knifeMaxDurability}；不可采集资源。`;
    },
  },
  wood_axe: {
    id: 'wood_axe',
    name: '木斧',
    category: 'weapon',
    rarity: 'white',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `一级伐木工具：攻击 +${w.axeAtk}，满耐久 ${w.axeMaxDurability}，效率 1×（砍树 3 下）；可用木材修复(+25%/份)。`;
    },
  },
  wood_pickaxe: {
    id: 'wood_pickaxe',
    name: '木镐',
    category: 'weapon',
    rarity: 'white',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `一级采石工具：攻击 +${w.pickaxeAtk}，满耐久 ${w.pickaxeMaxDurability}，效率 1×（挖石 5 下）；可用木材修复(+25%/份)。`;
    },
  },
  wood_hammer: {
    id: 'wood_hammer',
    name: '木锤',
    category: 'weapon',
    rarity: 'white',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `一级修缮工具：攻击 +${w.hammerAtk}，满耐久 ${w.hammerMaxDurability}，效率 1×（拆废车 8 下、修门消耗 ${w.hammerRepairDurCost} 耐久）；可用木材修复(+25%/份)。`;
    },
  },
  stone_axe: {
    id: 'stone_axe',
    name: '石斧',
    category: 'weapon',
    rarity: 'green',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `二级伐木工具：攻击 +${w.axeAtk * 2}，满耐久 ${w.axeMaxDurability * 2}，效率 2×；可用石头修复(+25%/份)。`;
    },
  },
  stone_pickaxe: {
    id: 'stone_pickaxe',
    name: '石镐',
    category: 'weapon',
    rarity: 'green',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `二级采石工具：攻击 +${w.pickaxeAtk * 2}，满耐久 ${w.pickaxeMaxDurability * 2}，效率 2×；可用石头修复(+25%/份)。`;
    },
  },
  stone_hammer: {
    id: 'stone_hammer',
    name: '石锤',
    category: 'weapon',
    rarity: 'green',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `二级修缮工具：攻击 +${w.hammerAtk * 2}，满耐久 ${w.hammerMaxDurability * 2}，效率 2×（拆废车 4 下、修门）；可用石头修复(+25%/份)。`;
    },
  },
  iron_axe: {
    id: 'iron_axe',
    name: '铁斧',
    category: 'weapon',
    rarity: 'blue',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `三级伐木工具：攻击 +${w.axeAtk * 3}，满耐久 ${w.axeMaxDurability * 3}，效率 3×（一斧倒树）；可用铁修复(+25%/份)。`;
    },
  },
  iron_pickaxe: {
    id: 'iron_pickaxe',
    name: '铁镐',
    category: 'weapon',
    rarity: 'blue',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `三级采石工具：攻击 +${w.pickaxeAtk * 3}，满耐久 ${w.pickaxeMaxDurability * 3}，效率 3×（2 下破石）；可用铁修复(+25%/份)。`;
    },
  },
  iron_hammer: {
    id: 'iron_hammer',
    name: '铁锤',
    category: 'weapon',
    rarity: 'blue',
    stackable: false,
    description: () => {
      const w = getGame2Config().weapon;
      return `三级修缮工具：攻击 +${w.hammerAtk * 3}，满耐久 ${w.hammerMaxDurability * 3}，效率 3×（3 下拆废车、修门）；可用铁修复(+25%/份)。`;
    },
  },
  wood_bench: {
    id: 'wood_bench',
    name: '木质工作台',
    category: 'bench',
    rarity: 'white',
    stackable: false,
    description: () => `一级工作台（3×3）：右键放置到地面后按 F 使用，可合成木质工具与修复工具。`,
  },
  stone_bench: {
    id: 'stone_bench',
    name: '石质工作台',
    category: 'bench',
    rarity: 'green',
    stackable: false,
    description: () => `二级工作台（3×3）：右键放置到地面后按 F 使用，可合成木质与石质工具。`,
  },
  iron_bench: {
    id: 'iron_bench',
    name: '铁质工作台',
    category: 'bench',
    rarity: 'blue',
    stackable: false,
    description: () => `三级工作台（5×5）：手持按 F 放置，可合成全等级（木/石/铁）工具。`,
  },
  campfire: {
    id: 'campfire',
    name: '篝火',
    category: 'bench',
    rarity: 'white',
    stackable: false,
    description: () => `野外灶台：手持按 F 放置到地面（放置后不可拿取），架上石锅后可烧开水与烹饪熟食。`,
  },
  stone_pot: {
    id: 'stone_pot',
    name: '石锅',
    category: 'bench',
    rarity: 'green',
    stackable: false,
    description: () => `烹饪石锅：手持靠近已放置的篝火按 F 架在篝火上，用于烹饪熟米、馒头与开水。`,
  },
};

export function getCookedItemForInput(itemId: ItemId): 'cooked_rice' | 'steamed_bun' | 'boiled_water' | null {
  if (itemId === 'rice') return 'cooked_rice';
  if (itemId === 'flour') return 'steamed_bun';
  if (itemId === 'water_bottle') return 'boiled_water';
  return null;
}

export function getWorkbenchTierForItem(itemId: ItemId): WorkbenchTier | null {
  if (itemId === 'wood_bench') return 1;
  if (itemId === 'stone_bench') return 2;
  if (itemId === 'iron_bench') return 3;
  return null;
}

export function getToolKind(itemId: ItemId): 'axe' | 'pickaxe' | 'hammer' | null {
  if (itemId === 'wood_axe' || itemId === 'stone_axe' || itemId === 'iron_axe') return 'axe';
  if (itemId === 'wood_pickaxe' || itemId === 'stone_pickaxe' || itemId === 'iron_pickaxe') return 'pickaxe';
  if (itemId === 'wood_hammer' || itemId === 'stone_hammer' || itemId === 'iron_hammer') return 'hammer';
  return null;
}

export function getToolTier(itemId: ItemId): 1 | 2 | 3 | null {
  if (itemId === 'wood_axe' || itemId === 'wood_pickaxe' || itemId === 'wood_hammer') return 1;
  if (itemId === 'stone_axe' || itemId === 'stone_pickaxe' || itemId === 'stone_hammer') return 2;
  if (itemId === 'iron_axe' || itemId === 'iron_pickaxe' || itemId === 'iron_hammer') return 3;
  return null;
}

export function getToolRepairMaterial(itemId: ItemId): 'wood' | 'stone' | 'iron' | null {
  const t = getToolTier(itemId);
  if (t === 1) return 'wood';
  if (t === 2) return 'stone';
  if (t === 3) return 'iron';
  return null;
}

export function getToolEfficiency(item: ItemStack | null): number {
  if (!item || (item.durability ?? 0) <= 0) return 0;
  return getToolTier(item.itemId) ?? 0;
}

export function getWeaponAtkBonus(item: ItemStack | null): number {
  if (!item || item.category !== 'weapon' || (item.durability ?? 0) <= 0) return 0;
  const w = getGame2Config().weapon;
  switch (item.itemId) {
    case 'white_knife': return w.knifeAtk;
    case 'wood_axe': return w.axeAtk;
    case 'stone_axe': return w.axeAtk * 2;
    case 'iron_axe': return w.axeAtk * 3;
    case 'wood_pickaxe': return w.pickaxeAtk;
    case 'stone_pickaxe': return w.pickaxeAtk * 2;
    case 'iron_pickaxe': return w.pickaxeAtk * 3;
    case 'wood_hammer': return w.hammerAtk;
    case 'stone_hammer': return w.hammerAtk * 2;
    case 'iron_hammer': return w.hammerAtk * 3;
    default: return 0;
  }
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

export function getMaxDurabilityForItem(itemId: ItemId): number | undefined {
  const cfg = getGame2Config();
  switch (itemId) {
    case 'white_armor': return Math.max(1, cfg.armor.whiteMaxDurability);
    case 'white_knife': return Math.max(1, cfg.weapon.knifeMaxDurability);
    case 'wood_axe': return Math.max(1, cfg.weapon.axeMaxDurability);
    case 'stone_axe': return Math.max(1, cfg.weapon.axeMaxDurability * 2);
    case 'iron_axe': return Math.max(1, cfg.weapon.axeMaxDurability * 3);
    case 'wood_pickaxe': return Math.max(1, cfg.weapon.pickaxeMaxDurability);
    case 'stone_pickaxe': return Math.max(1, cfg.weapon.pickaxeMaxDurability * 2);
    case 'iron_pickaxe': return Math.max(1, cfg.weapon.pickaxeMaxDurability * 3);
    case 'wood_hammer': return Math.max(1, cfg.weapon.hammerMaxDurability);
    case 'stone_hammer': return Math.max(1, cfg.weapon.hammerMaxDurability * 2);
    case 'iron_hammer': return Math.max(1, cfg.weapon.hammerMaxDurability * 3);
    default: return undefined;
  }
}

export function createItemStack(
  uid: string,
  itemId: ItemId,
  count = 1,
  customDurability?: number
): ItemStack {
  const meta = ITEM_META[itemId];
  const maxDur = getMaxDurabilityForItem(itemId);
  if (maxDur !== undefined) {
    const dur =
      customDurability !== undefined ? Math.max(1, Math.min(maxDur, Math.round(customDurability))) : maxDur;
    return {
      uid,
      itemId,
      category: meta.category,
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
