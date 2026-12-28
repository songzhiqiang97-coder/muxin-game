export type GearRarity = 'white' | 'green' | 'blue' | 'purple' | 'yellow';

export type ItemCategory = 'food' | 'water' | 'medicine' | 'material' | 'armor' | 'weapon';

export type ItemId =
  | 'rice'
  | 'flour'
  | 'water_bottle'
  | 'wood'
  | 'stone'
  | 'bandage'
  | 'antidote'
  | 'white_armor'
  | 'white_knife';

export interface ItemStack {
  uid: string;
  itemId: ItemId;
  category: ItemCategory;
  rarity: GearRarity;
  count: number;
  durability?: number;
  maxDurability?: number;
}

export interface PlayerEquipment {
  mainHand: ItemStack | null;  // 1 slot: weapon (starter: white_knife)
  offHand: ItemStack | null;   // 1 slot: future shield/flashlight
  bodyArmor: ItemStack | null; // 1 slot: armor (starter: white_armor -> +8 bag slots)
}

export interface PoisonState {
  remainingSec: number;
  tickAccumSec: number;
  dps: number;
}

export interface PlayerEntity {
  x: number;
  y: number;
  facingAngle: number;
  hp: number;
  maxHp: number;
  sanity: number;
  maxSanity: number;
  food: number;
  maxFood: number;
  water: number;
  maxWater: number;
  baseAtk: number;
  baseDef: number;
  agility: number;
  attackCooldownSec: number;
  slashAnimSec: number;
  slashAngle: number;
  hitFlashSec: number;
  poison: PoisonState | null;
  isSleeping: boolean;
  inSafeZone: boolean;
  equipment: PlayerEquipment;
  bag: Array<ItemStack | null>; // Dynamic size driven by armor slots (8 for white armor)
}

export interface ZombieEntity {
  id: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  agility: number;
  attackCooldownSec: number;
  hitFlashSec: number;
  aggroed: boolean;
  wanderAngle: number;
  wanderTimerSec: number;
  knockVx: number;
  knockVy: number;
}

export interface GroundDrop {
  id: string;
  x: number;
  y: number;
  item: ItemStack;
  ageSec: number;
}

export interface WorldObstacle {
  id: string;
  kind: 'wall' | 'hut' | 'tree' | 'rock' | 'fence';
  x: number; // world px
  y: number;
  w: number;
  h: number;
}

export interface SafeHouseState {
  x: number; // interior bounds in world px
  y: number;
  w: number;
  h: number;
  doorX: number; // center of front door
  doorY: number;
  doorW: number;
  durability: number;
  maxDurability: number;
  drainAccumSec: number;
}

export interface FloatingText {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  ageSec: number;
  maxAgeSec: number;
}

export interface SurvivalLogEntry {
  id: number;
  day: number;
  timeText: string;
  text: string;
  tone: 'info' | 'combat' | 'loot' | 'warn' | 'system';
}

export interface Game2Config {
  version: number;
  // 1. 玩家属性
  player: {
    baseAtk: number;
    baseDef: number;
    agility: number;
    maxHp: number;
    maxSanity: number;
    maxFood: number;
    maxWater: number;
    sanityDrainPerMin: number;
    foodDrainPerMin: number;
    waterDrainPerMin: number;
    safeHpRegenPerMin: number;
    sleepSanityRegenPerMin: number;
    sleepHpRegenMult: number;
    unarmoredPoisonDps: number;
    unarmoredPoisonSec: number;
    safeHouseMaxDurability: number;
    safeHouseDrainPerMin: number;
    repairDoorDurability: number;
  };
  // 2. 丧尸属性 & 昼夜刷新
  zombie: {
    hp: number;
    atk: number;
    def: number;
    agility: number;
    attackIntervalSec: number;
    viewRadiusTiles: number;
    dayAggroTiles: number;
    nightAggroMult: number;
    daySpawnIntervalSec: number;
    nightSpawnRateMult: number;
    maxAlive: number;
    dayDurationSec: number;
    nightDurationSec: number;
    timeScale: number; // 1.0 = real time (10m day / 10m night); tunable for fast testing
  };
  // 3. 装备属性
  armor: {
    whiteDef: number;
    whiteMaxDurability: number;
    whiteBagSlots: number;
    dropChancePct: number;
    dropMinDurPct: number;
    dropMaxDurPct: number;
    synthBonusMult: number; // 1.25 -> (4 + 4) * 1.25 = 10
  };
  // 4. 武器属性
  weapon: {
    knifeAtk: number;
    knifeMaxDurability: number;
    knifeRangeTiles: number;
    knifeCooldownSec: number;
    dropChancePct: number;
    dropMinDurPct: number;
    dropMaxDurPct: number;
    synthBonusMult: number;
  };
  // 5. 材料
  material: {
    woodDropPct: number;
    stoneDropPct: number;
    maxStack: number;
    repairDoorWoodCost: number;
    repairDoorStoneCost: number;
  };
  // 6. 食物
  food: {
    riceDropPct: number;
    flourDropPct: number;
    riceRestore: number;
    flourRestore: number;
    maxStack: number;
  };
  // 7. 水
  water: {
    waterDropPct: number;
    waterRestore: number;
    maxStack: number;
  };
  // 8. 药品
  medicine: {
    bandageDropPct: number;
    antidoteDropPct: number;
    bandageHealHp: number;
    antidoteHealHp: number;
    antidoteRestoreSanity: number;
    maxStack: number;
  };
}

export interface Game2LiveCheat {
  id: number;
  action:
    | 'full_restore'
    | 'give_materials'
    | 'give_food_water'
    | 'give_knife_pair'
    | 'give_armor_pair'
    | 'give_medicine'
    | 'toggle_day_night'
    | 'spawn_zombies'
    | 'clear_zombies'
    | 'repair_house_full';
  value?: number;
}

export interface Game2State {
  version: number;
  mode: 'solo' | 'coop';
  seed: string;
  tileSize: number;
  mapTilesW: number;
  mapTilesH: number;
  day: number;
  timeInCycleSec: number; // 0 .. (dayDuration + nightDuration)
  totalElapsedSec: number;
  status: 'playing' | 'dead';
  deathReason: string;
  kills: number;
  player: PlayerEntity;
  safeHouse: SafeHouseState;
  obstacles: WorldObstacle[];
  zombies: ZombieEntity[];
  drops: GroundDrop[];
  floats: FloatingText[];
  logs: SurvivalLogEntry[];
  nextId: number;
  spawnAccumSec: number;
  /** Multiplayer sleep readiness hook (solo always [true]; coop skips night only when all ready) */
  coopSleepingCount: number;
  coopPartySize: number;
}
