import type { ItemDef } from './types';

export const ITEM_POOL: Record<string, ItemDef> = {
  // ===== 法术道具（消耗魔力值释放，消耗 1 回合）=====
  spell_thunder: {
    id: 'spell_thunder',
    name: '雷霆法印',
    category: 'spell',
    icon: '⚡',
    mpCost: 2,
    targetType: 'monster',
    accentColor: '#66d9ef',
    description: '法术（耗2⚡·1回合）：选定怪物造成高额雷伤（18+层数×3），并使倒计时 +1。',
  },
  spell_meteor: {
    id: 'spell_meteor',
    name: '陨石符石',
    category: 'spell',
    icon: '☄️',
    mpCost: 3,
    targetType: 'any_tile',
    accentColor: '#ff7b47',
    description: '法术（耗3⚡·1回合）：轰击十字5格造成（14+层数×2）范围伤害并炸开石板。',
  },
  spell_frost_crystal: {
    id: 'spell_frost_crystal',
    name: '极寒水晶',
    category: 'spell',
    icon: '❄️',
    mpCost: 2,
    targetType: 'none',
    accentColor: '#72efdd',
    description: '法术（耗2⚡·1回合）：冻结全场已显露怪物 2 回合，立刻解除全部石板封锁。',
  },
  spell_soul_siphon: {
    id: 'spell_soul_siphon',
    name: '汲魂圣杯',
    category: 'spell',
    icon: '🩸',
    mpCost: 2,
    targetType: 'monster',
    accentColor: '#e05780',
    description: '法术（耗2⚡·1回合）：对选定怪物造成（12+层数×2）伤害并吸取等量生命。',
  },
  spell_aegis_scroll: {
    id: 'spell_aegis_scroll',
    name: '圣盾卷轴',
    category: 'spell',
    icon: '🛡️',
    mpCost: 1,
    targetType: 'none',
    accentColor: '#f5c973',
    description: '法术（耗1⚡·1回合）：立刻获得（20+层数×3）点护盾。',
  },

  // ===== 果实道具（永久增加属性，消耗 1 回合）=====
  fruit_power: {
    id: 'fruit_power',
    name: '绯红力果',
    category: 'fruit',
    icon: '🍎',
    mpCost: 0,
    targetType: 'none',
    accentColor: '#ef5350',
    description: '果实（耗1回合）：吃下后永久 攻击 +2。',
  },
  fruit_iron: {
    id: 'fruit_iron',
    name: '铁岩坚果',
    category: 'fruit',
    icon: '🌰',
    mpCost: 0,
    targetType: 'none',
    accentColor: '#c79a63',
    description: '果实（耗1回合）：吃下后永久 护甲 +1，并获得 6 点护盾。',
  },
  fruit_vitality: {
    id: 'fruit_vitality',
    name: '生命圣果',
    category: 'fruit',
    icon: '🍑',
    mpCost: 0,
    targetType: 'none',
    accentColor: '#ff9ebb',
    description: '果实（耗1回合）：吃下后永久 生命上限 +15，并回复 15 点生命。',
  },
  fruit_mana: {
    id: 'fruit_mana',
    name: '奥术蓝果',
    category: 'fruit',
    icon: '🫐',
    mpCost: 0,
    targetType: 'none',
    accentColor: '#8e82f5',
    description: '果实（耗1回合）：吃下后永久 魔力上限 +2，并回复 3 点魔力。',
  },
  fruit_golden: {
    id: 'fruit_golden',
    name: '秘纹金果',
    category: 'fruit',
    icon: '🍋',
    mpCost: 0,
    targetType: 'none',
    accentColor: '#ffd166',
    description: '稀有果实（耗1回合）：吃下后永久 攻击 +1、护甲 +1、生命上限 +10。',
  },
};

export const ALL_ITEM_IDS = Object.keys(ITEM_POOL);

export function getItemDef(itemId: string): ItemDef {
  return ITEM_POOL[itemId] ?? ITEM_POOL.fruit_power;
}
