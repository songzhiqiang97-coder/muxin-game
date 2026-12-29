import type { SoundEvent } from '../audio/soundEngine';

export type GearRarity = 'white' | 'green' | 'blue' | 'purple' | 'yellow';

export type ItemCategory = 'food' | 'water' | 'medicine' | 'material' | 'armor' | 'weapon' | 'bench';

export type ItemId =
  | 'rice'
  | 'flour'
  | 'water_bottle'
  | 'cooked_rice'
  | 'steamed_bun'
  | 'boiled_water'
  | 'wood'
  | 'stone'
  | 'iron'
  | 'bandage'
  | 'antidote'
  | 'white_armor'
  | 'white_knife'
  | 'wood_axe'
  | 'wood_pickaxe'
  | 'wood_hammer'
  | 'stone_axe'
  | 'stone_pickaxe'
  | 'stone_hammer'
  | 'iron_axe'
  | 'iron_pickaxe'
  | 'iron_hammer'
  | 'wood_bench'
  | 'stone_bench'
  | 'iron_bench'
  | 'campfire'
  | 'stone_pot';

export type WorkbenchTier = 1 | 2 | 3;

export interface PlacedWorkbench {
  id: string;
  tier: WorkbenchTier;
  itemId: 'wood_bench' | 'stone_bench' | 'iron_bench';
  x: number;
  y: number;
}

export interface PlacedCampfire {
  id: string;
  x: number;
  y: number;
  hasPot: boolean;
  /** Top 3 input slots (raw rice / flour / water_bottle) */
  inputs: [ItemStack | null, ItemStack | null, ItemStack | null];
  /** Bottom 1 fuel slot (wood; 1 wood burns 60 seconds) */
  fuel: ItemStack | null;
  /** Right 4 output slots (cooked_rice / steamed_bun / boiled_water) */
  outputs: [ItemStack | null, ItemStack | null, ItemStack | null, ItemStack | null];
  /** Remaining burn time (seconds) from the currently burning piece of wood */
  burnRemainingSec: number;
  /** Independent cooking progress (0..20s per item = 3 items/min per slot!) */
  cookProgressSec: [number, number, number];
}

export interface SafeHouseBed {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RemotePlayerState {
  id: string;
  name: string;
  x: number;
  y: number;
  facingAngle: number;
  walkPhase: number;
  isMoving: boolean;
  hp: number;
  maxHp: number;
  isSleeping: boolean;
  skipNightConfirmed: boolean;
  inSafeZone: boolean;
  alive: boolean;
  hasArmor: boolean;
  heldItemId: ItemId | null;
  slashAnimSec: number;
  slashAngle: number;
}

export type RoomKind =
  | 'living'
  | 'master_bedroom'
  | 'bedroom'
  | 'kitchen'
  | 'public_bathroom'
  | 'ensuite_bathroom'
  | 'study'
  | 'balcony';
export type HouseLayoutType = '2b1l1k1b' | '3b1l1k2b' | '4b2l1k2b';

export interface HouseRoom {
  kind: RoomKind;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VillageHouse {
  id: string;
  layout: HouseLayoutType;
  layoutName: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rooms: HouseRoom[];
  entrances: Array<{ x: number; y: number; w: number; h: number }>;
}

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
  offHand: ItemStack | null;    // 1 slot (swap with active hotbar slot via F!)
  chestArmor: ItemStack | null; // 1 slot (currently White Chest Armor only)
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
  walkAngle: number;
  walkPhase: number;
  isMoving: boolean;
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
  skipNightConfirmed: boolean;
  inSafeZone: boolean;
  lastStepCycle: number;
  equipment: PlayerEquipment;
  hotbar: Array<ItemStack | null>;    // Fixed 9 slots (keys 1-9) + 1 offHand = 10 quick slots!
  selectedHotbarIndex: number;        // 0..8 (active Main Hand item!)
  backpack: Array<ItemStack | null>;  // Fixed 20 slots (10x2 grid, opened with E)
  craftGrid: Array<ItemStack | null>; // 2x2 crafting grid (4 slots inside E menu)
}

export interface ZombieEntity {
  id: string;
  x: number;
  y: number;
  facingAngle: number;
  walkPhase: number;
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  agility: number;
  attackCooldownSec: number;
  hitFlashSec: number;
  lungeAnimSec: number;
  aggroed: boolean;
  wanderAngle: number;
  wanderTimerSec: number;
  knockVx: number;
  knockVy: number;
  threatTargetId?: string | null;
  threatTimerSec?: number;
  path?: Array<{ x: number; y: number }>;
  repathCooldownSec?: number;
  despawnAccumSec?: number;
}

export interface GroundDrop {
  id: string;
  x: number;
  y: number;
  item: ItemStack;
  ageSec: number;
  source?: 'zombie' | 'house' | 'harvest';
}

export interface WorldObstacle {
  id: string;
  kind: 'wall' | 'hut' | 'tree' | 'rock' | 'fence' | 'car';
  x: number;
  y: number;
  w: number;
  h: number;
  hp?: number;
  maxHp?: number;
}

export interface SafeHouseState {
  x: number;
  y: number;
  w: number;
  h: number;
  bedX: number; // primary bed world center
  bedY: number;
  bedW: number;
  bedH: number;
  beds: SafeHouseBed[]; // 1 bed in solo, 3 beds in multiplayer!
  chestX: number; // world center of 10x5 storage chest
  chestY: number;
  chestW: number;
  chestH: number;
  chest: Array<ItemStack | null>; // 50 slots (10x5)
  doorX: number; // world center of front door
  doorY: number;
  doorW: number;
  durability: number;
  maxDurability: number;
  drainAccumSec: number;
  reinforced: boolean;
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
  zombie: {
    hp: number;
    atk: number;
    def: number;
    agility: number;
    attackIntervalSec: number;
    viewRadiusTiles: number;
    spawnMinDistTiles: number;
    hearingRadiusTiles: number;
    dayAggroTiles: number;
    nightAggroMult: number;
    daySpawnIntervalSec: number;
    nightSpawnRateMult: number;
    maxAlive: number;
    despawnDistTiles: number;
    despawnDelaySec: number;
    dayDurationSec: number;
    nightDurationSec: number;
    timeScale: number;
  };
  armor: {
    whiteDef: number;
    whiteMaxDurability: number;
    dropChancePct: number;
    dropMinDurPct: number;
    dropMaxDurPct: number;
    synthBonusMult: number;
  };
  weapon: {
    knifeAtk: number;
    knifeMaxDurability: number;
    knifeRangeTiles: number;
    knifeCooldownSec: number;
    axeAtk: number;
    axeMaxDurability: number;
    pickaxeAtk: number;
    pickaxeMaxDurability: number;
    hammerAtk: number;
    hammerMaxDurability: number;
    hammerRepairDurCost: number;
    ironHammerReinforceDurCost: number;
    dropChancePct: number;
    dropMinDurPct: number;
    dropMaxDurPct: number;
    synthBonusMult: number;
  };
  material: {
    woodDropPct: number;
    stoneDropPct: number;
    ironDropPct: number;
    maxStack: number;
    repairDoorWoodCost: number;
    repairDoorStoneCost: number;
    reinforceDoorIronCost: number;
    reinforcedRepairExtraIronCost: number;
    treeChopHits: number;
    treeWoodYield: number;
    rockMineHits: number;
    rockStoneYield: number;
    carBreakHits: number;
    carIronYield: number;
    kitchenLootPct: number;
    livingLootPct: number;
    bedroomGearPct: number;
    bedroomHammerPct: number;
    extraFoodWaterRoomPct: number;
  };
  food: {
    riceDropPct: number;
    flourDropPct: number;
    riceRestore: number;
    flourRestore: number;
    maxStack: number;
  };
  water: {
    waterDropPct: number;
    waterRestore: number;
    maxStack: number;
  };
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
    | 'give_tools'
    | 'toggle_day_night'
    | 'spawn_zombies'
    | 'clear_zombies'
    | 'repair_house_full';
  value?: number;
}

export interface MainQuestProgress {
  questId: 'reinforce_gate' | 'boil_water';
  stageIndex: number;
  completed: boolean;
}

export interface Game2State {
  version: number;
  mode: 'solo' | 'coop';
  seed: string;
  tileSize: number;
  mapTilesW: number;
  mapTilesH: number;
  day: number;
  timeInCycleSec: number;
  totalElapsedSec: number;
  status: 'playing' | 'dead' | 'gameover';
  deathReason: string;
  kills: number;
  player: PlayerEntity;
  safeHouse: SafeHouseState;
  houses: VillageHouse[];
  workbenches: PlacedWorkbench[];
  campfires: PlacedCampfire[];
  remotePlayers: RemotePlayerState[];
  mainQuest: MainQuestProgress;
  boilWaterQuest: MainQuestProgress;
  lastHouseLootDay: number;
  obstacles: WorldObstacle[];
  zombies: ZombieEntity[];
  drops: GroundDrop[];
  floats: FloatingText[];
  logs: SurvivalLogEntry[];
  nextId: number;
  spawnAccumSec: number;
  growlCooldownSec: number;
  coopSleepingCount: number;
  coopSkipReadyCount: number;
  coopPartySize: number;
  pendingSounds: SoundEvent[];
}
