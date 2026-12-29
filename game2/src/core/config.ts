import type { Game2Config, Game2LiveCheat } from './types';

export const GAME2_CONFIG_VERSION = 1;
export const GAME2_DISPLAY_VERSION = '末日孤村v1.5';
const TUNER_URL = 'http://127.0.0.1:5176/sync';

export function createDefaultGame2Config(): Game2Config {
  return {
    version: GAME2_CONFIG_VERSION,
    player: {
      baseAtk: 10,
      baseDef: 0, // Plus White Armor (10) = 10 displayed DEF; drops to 0 when armor breaks!
      agility: 10,
      maxHp: 100,
      maxSanity: 100,
      maxFood: 100,
      maxWater: 100,
      sanityDrainPerMin: 5,
      foodDrainPerMin: 5, // 1 per 12s
      waterDrainPerMin: 5, // 1 per 12s
      safeHpRegenPerMin: 5,
      sleepSanityRegenPerMin: 15,
      sleepHpRegenMult: 2,
      unarmoredPoisonDps: 5,
      unarmoredPoisonSec: 5,
      safeHouseMaxDurability: 100,
      safeHouseDrainPerMin: 1,
      repairDoorDurability: 10,
    },
    zombie: {
      hp: 20,
      atk: 10,
      def: 5,
      agility: 5,
      attackIntervalSec: 1.15,
      viewRadiusTiles: 5,
      spawnMinDistTiles: 10, // Spawns strictly > 10 tiles away from player
      hearingRadiusTiles: 3, // Hearing radius 3 tiles ignoring walls/obstacles!
      dayAggroTiles: 10,
      nightAggroMult: 2,
      daySpawnIntervalSec: 3.75,
      nightSpawnRateMult: 2,
      maxAlive: 100,
      despawnDistTiles: 50,
      despawnDelaySec: 1.0,
      dayDurationSec: 600, // 10 minutes
      nightDurationSec: 600, // 10 minutes
      timeScale: 1.0,
    },
    armor: {
      whiteDef: 10,
      whiteMaxDurability: 10,
      dropChancePct: 2.5, // Adjusted from 3.0% -> 2.5% (+0.5% iron)
      dropMinDurPct: 20,
      dropMaxDurPct: 50,
      synthBonusMult: 1.25,
    },
    weapon: {
      knifeAtk: 2,
      knifeMaxDurability: 20,
      knifeRangeTiles: 1.55,
      knifeCooldownSec: 0.42,
      axeAtk: 1,
      axeMaxDurability: 20,
      pickaxeAtk: 1,
      pickaxeMaxDurability: 20,
      hammerAtk: 1,
      hammerMaxDurability: 20, // Wood Hammer default durability = 20 (Stone=40, Iron=60)
      hammerRepairDurCost: 2,
      ironHammerReinforceDurCost: 5,
      dropChancePct: 2,
      dropMinDurPct: 20,
      dropMaxDurPct: 50,
      synthBonusMult: 1.25,
    },
    material: {
      woodDropPct: 10,
      stoneDropPct: 10,
      ironDropPct: 0.5, // 0.5% zombie iron drop!
      maxStack: 20,
      repairDoorWoodCost: 10,
      repairDoorStoneCost: 10,
      reinforceDoorIronCost: 20,
      reinforcedRepairExtraIronCost: 5,
      treeChopHits: 3,
      treeWoodYield: 10,
      rockMineHits: 5,
      rockStoneYield: 10,
      carBreakHits: 8,
      carIronYield: 3,
      kitchenLootPct: 10,
      livingLootPct: 10,
      bedroomGearPct: 10,
      bedroomHammerPct: 1,
      extraFoodWaterRoomPct: 20,
    },
    food: {
      riceDropPct: 10,
      flourDropPct: 10,
      riceRestore: 2,
      flourRestore: 2,
      maxStack: 20,
    },
    water: {
      waterDropPct: 5,
      waterRestore: 5,
      maxStack: 20,
    },
    medicine: {
      bandageDropPct: 0, // Reserved in default drop table (50% nothing + 10+10+10+10+5+3+2 = 100%); tunable in Tuner!
      antidoteDropPct: 0,
      bandageHealHp: 25,
      antidoteHealHp: 10,
      antidoteRestoreSanity: 10,
      maxStack: 20,
    },
  };
}

let activeConfig: Game2Config = createDefaultGame2Config();
let tunerConnected = false;
let lastTunerRevision = -1;
let lastHandledCheatId = 0;

function mergeConfig(incoming: Partial<Game2Config>): Game2Config {
  const def = createDefaultGame2Config();
  return {
    version: GAME2_CONFIG_VERSION,
    player: { ...def.player, ...(incoming.player ?? {}) },
    zombie: { ...def.zombie, ...(incoming.zombie ?? {}) },
    armor: { ...def.armor, ...(incoming.armor ?? {}) },
    weapon: { ...def.weapon, ...(incoming.weapon ?? {}) },
    material: { ...def.material, ...(incoming.material ?? {}) },
    food: { ...def.food, ...(incoming.food ?? {}) },
    water: { ...def.water, ...(incoming.water ?? {}) },
    medicine: { ...def.medicine, ...(incoming.medicine ?? {}) },
  };
}

export function getGame2Config(): Game2Config {
  return activeConfig;
}

export function setGame2Config(cfg: Partial<Game2Config>): void {
  activeConfig = mergeConfig(cfg);
}

export function isGame2TunerConnected(): boolean {
  return tunerConnected;
}

export async function loadInitialGame2ConfigFile(): Promise<void> {
  try {
    const res = await fetch(`./game2-config.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const json = (await res.json()) as Partial<Game2Config>;
    if (json && json.version === GAME2_CONFIG_VERSION) {
      setGame2Config(json);
    }
  } catch {
    // fallback to defaults
  }
}

export function startGame2TunerBridge(
  onConfigUpdate: (cfg: Game2Config) => void,
  onCheat: (cmd: Game2LiveCheat) => void,
  onConnChange: (connected: boolean) => void
): void {
  const poll = async () => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 700);
      const res = await fetch(TUNER_URL, { signal: controller.signal, cache: 'no-store' });
      window.clearTimeout(timer);
      if (!res.ok) throw new Error('bad status');
      const data = (await res.json()) as {
        revision: number;
        config?: Partial<Game2Config>;
        cheat?: Game2LiveCheat | null;
      };
      if (!tunerConnected) {
        tunerConnected = true;
        onConnChange(true);
      }
      if (data.config && data.revision !== lastTunerRevision) {
        lastTunerRevision = data.revision;
        setGame2Config(data.config);
        onConfigUpdate(activeConfig);
      }
      if (data.cheat && data.cheat.id > lastHandledCheatId) {
        lastHandledCheatId = data.cheat.id;
        onCheat(data.cheat);
      }
    } catch {
      if (tunerConnected) {
        tunerConnected = false;
        onConnChange(false);
      }
    }
  };
  void poll();
  window.setInterval(poll, 1200);
}
