import {
  createInitialBoilWaterQuest,
  createInitialMainQuest,
  evaluateMainQuestProgress,
} from '../core/quests';
import type { Game2State } from '../core/types';

export const AUTO_SAVE_SLOT_COUNT = 2;
export const MANUAL_SAVE_SLOT_COUNT = 5;
export const AUTO_SAVE_INTERVAL_SEC = 600; // 10 minutes

export interface Game2Keybindings {
  moveUp: string;
  moveDown: string;
  moveLeft: string;
  moveRight: string;
  interact: string; // F: bed sleep/wake/hold-2s skip night, chest, door repair
  swapHand: string; // R: swap main-hand & off-hand
  openBag: string;  // E: backpack & 2x2 craft
  pause: string;    // Escape: pause menu
  hotbar: [string, string, string, string, string, string, string, string, string]; // 1..9
}

export interface Game2Settings {
  sfxVolume: number; // 1..100 (default 20)
  bgmVolume: number; // 1..100 (default 20)
  sfxMuted: boolean;
  bgmMuted: boolean;
  keys: Game2Keybindings;
}

export interface Game2SaveSlotEntry {
  slotId: string;
  kind: 'auto' | 'manual';
  slotIndex: number; // 0..1 for auto, 0..4 for manual
  label: string;
  savedAt: string;
  day: number;
  phase: '白天' | '夜晚';
  kills: number;
  hp: number;
  maxHp: number;
  doorDurability: number;
  doorMaxDurability: number;
  state: Game2State;
}

export interface Game2SoloSave {
  bestDay: number;
  bestKills: number;
  updatedAt: string;
  activeRun: Game2State | null; // Used exclusively for "继续游戏" (saved on pause / return to menu / page close)
}

export interface Game2CoopSave {
  slotId: string;
  slotName: string;
  bestDay: number;
  updatedAt: string;
  activeRun: Game2State | null;
}

export interface Game2SaveStore {
  // Quick-resume session ("继续游戏")
  loadSolo(): Game2SoloSave;
  saveSolo(save: Game2SoloSave): void;
  clearSoloRun(): void;

  // 7-slot Solo Save System (2 rolling 10-min Auto Slots + 5 Manual Slots)
  listAutoSlots(): Array<Game2SaveSlotEntry | null>;
  listManualSlots(): Array<Game2SaveSlotEntry | null>;
  pushAutoSave(state: Game2State, phase: '白天' | '夜晚'): void;
  saveManualSlot(slotIndex: number, state: Game2State, phase: '白天' | '夜晚'): void;
  deleteManualSlot(slotIndex: number): void;
  loadSlotState(kind: 'auto' | 'manual', slotIndex: number): Game2State | null;

  // Isolated Co-op Save Namespace (saved on Host, including 10-min rolling auto-save!)
  listCoopSaves(): Game2CoopSave[];
  saveCoop(save: Game2CoopSave): void;
  deleteCoop(slotId: string): void;
  listCoopAutoSlots(): Array<Game2SaveSlotEntry | null>;
  pushCoopAutoSave(state: Game2State, phase: '白天' | '夜晚'): void;

  // Settings & Keybindings
  loadSettings(): Game2Settings;
  saveSettings(settings: Game2Settings): void;
  resetSettings(): Game2Settings;
}

export function createDefaultGame2Keybindings(): Game2Keybindings {
  return {
    moveUp: 'KeyW',
    moveDown: 'KeyS',
    moveLeft: 'KeyA',
    moveRight: 'KeyD',
    interact: 'KeyF',
    swapHand: 'KeyR',
    openBag: 'KeyE',
    pause: 'Escape',
    hotbar: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'],
  };
}

export function createDefaultGame2Settings(): Game2Settings {
  return {
    sfxVolume: 20,
    bgmVolume: 20,
    sfxMuted: false,
    bgmMuted: false,
    keys: createDefaultGame2Keybindings(),
  };
}

export function formatKeyCodeLabel(code: string): string {
  if (!code) return '?';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num${code.slice(6)}`;
  if (code === 'Escape') return 'Esc';
  if (code === 'Space') return 'Space';
  if (code === 'Tab') return 'Tab';
  if (code === 'ArrowUp') return '↑';
  if (code === 'ArrowDown') return '↓';
  if (code === 'ArrowLeft') return '←';
  if (code === 'ArrowRight') return '→';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
  if (code === 'AltLeft' || code === 'AltRight') return 'Alt';
  if (code === 'Backquote') return '~';
  return code;
}

const SOLO_CONTINUE_KEY = 'muxin_game2::v6::solo::continue';
const SOLO_AUTO_SLOTS_KEY = 'muxin_game2::v6::solo::slots::auto';
const SOLO_MANUAL_SLOTS_KEY = 'muxin_game2::v6::solo::slots::manual';
const COOP_KEY = 'muxin_game2::v6::coop::slots';
const COOP_AUTO_SLOTS_KEY = 'muxin_game2::v6::coop::slots::auto';
const SETTINGS_KEY = 'muxin_game2::settings::v1';

function validateAndSanitizeV6Run(run: Game2State | null | undefined): Game2State | null {
  if (!run) return null;
  const ok =
    run.version === 6 &&
    run.player &&
    Array.isArray(run.player.hotbar) &&
    run.player.hotbar.length === 9 &&
    Array.isArray(run.player.backpack) &&
    run.player.backpack.length === 20 &&
    Array.isArray(run.player.craftGrid) &&
    run.player.craftGrid.length === 4 &&
    run.player.equipment !== undefined &&
    run.safeHouse &&
    Array.isArray(run.safeHouse.chest) &&
    run.safeHouse.chest.length === 50 &&
    Array.isArray(run.houses);
  if (!ok) return null;
  if (!Array.isArray(run.pendingSounds)) run.pendingSounds = [];
  if (!Array.isArray(run.workbenches)) run.workbenches = [];
  if (!Array.isArray(run.campfires)) run.campfires = [];
  if (!Array.isArray(run.remotePlayers)) run.remotePlayers = [];
  if (!Array.isArray(run.safeHouse.beds) || run.safeHouse.beds.length === 0) {
    run.safeHouse.beds = [
      { id: 'bed_0', x: run.safeHouse.bedX, y: run.safeHouse.bedY, w: run.safeHouse.bedW, h: run.safeHouse.bedH },
    ];
  }
  if (typeof run.safeHouse.reinforced !== 'boolean') run.safeHouse.reinforced = false;
  if (!run.mainQuest || typeof run.mainQuest.stageIndex !== 'number') {
    run.mainQuest = createInitialMainQuest();
  }
  if (!run.boilWaterQuest || typeof run.boilWaterQuest.stageIndex !== 'number') {
    run.boilWaterQuest = createInitialBoilWaterQuest();
  }
  evaluateMainQuestProgress(run);
  if (typeof run.coopSkipReadyCount !== 'number') run.coopSkipReadyCount = 0;
  if (typeof run.growlCooldownSec !== 'number') run.growlCooldownSec = 4;
  if (typeof run.player.skipNightConfirmed !== 'boolean') run.player.skipNightConfirmed = false;
  if (typeof run.player.walkAngle !== 'number') run.player.walkAngle = run.player.facingAngle;
  if (typeof run.player.lastStepCycle !== 'number') run.player.lastStepCycle = 0;
  if (typeof run.lastHouseLootDay !== 'number') run.lastHouseLootDay = run.day;
  return run;
}

function cloneCleanState(state: Game2State): Game2State {
  return JSON.parse(JSON.stringify({ ...state, floats: [], pendingSounds: [] })) as Game2State;
}

function makeSlotEntry(
  kind: 'auto' | 'manual',
  slotIndex: number,
  state: Game2State,
  phase: '白天' | '夜晚'
): Game2SaveSlotEntry {
  const clean = cloneCleanState(state);
  return {
    slotId: `${kind}_${slotIndex}`,
    kind,
    slotIndex,
    label: kind === 'auto' ? `自动存档 ${slotIndex + 1}` : `手动存档 ${slotIndex + 1}`,
    savedAt: new Date().toLocaleString(),
    day: clean.day,
    phase,
    kills: clean.kills,
    hp: Math.ceil(clean.player.hp),
    maxHp: clean.player.maxHp,
    doorDurability: clean.safeHouse.durability,
    doorMaxDurability: clean.safeHouse.maxDurability,
    state: clean,
  };
}

function readSlotArray(storageKey: string, expectedLen: number, kind: 'auto' | 'manual'): Array<Game2SaveSlotEntry | null> {
  const empty = Array.from({ length: expectedLen }, () => null as Game2SaveSlotEntry | null);
  try {
    if (typeof window === 'undefined') return empty;
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return empty;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return empty;
    for (let i = 0; i < expectedLen; i++) {
      const entry = arr[i] as Game2SaveSlotEntry | null;
      if (entry && validateAndSanitizeV6Run(entry.state)) {
        empty[i] = {
          ...entry,
          kind,
          slotIndex: i,
          slotId: `${kind}_${i}`,
          label: kind === 'auto' ? `自动存档 ${i + 1}` : `手动存档 ${i + 1}`,
        };
      }
    }
    return empty;
  } catch {
    return empty;
  }
}

function writeSlotArray(storageKey: string, slots: Array<Game2SaveSlotEntry | null>): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(storageKey, JSON.stringify(slots));
  } catch {
    // ignore storage quota errors
  }
}

export class LocalGame2SaveStore implements Game2SaveStore {
  loadSolo(): Game2SoloSave {
    try {
      if (typeof window === 'undefined') return { bestDay: 1, bestKills: 0, updatedAt: '', activeRun: null };
      const raw = window.localStorage.getItem(SOLO_CONTINUE_KEY);
      if (!raw) return { bestDay: 1, bestKills: 0, updatedAt: '', activeRun: null };
      const parsed = JSON.parse(raw) as Game2SoloSave;
      return {
        bestDay: typeof parsed.bestDay === 'number' ? parsed.bestDay : 1,
        bestKills: typeof parsed.bestKills === 'number' ? parsed.bestKills : 0,
        updatedAt: parsed.updatedAt ?? '',
        activeRun: validateAndSanitizeV6Run(parsed.activeRun),
      };
    } catch {
      return { bestDay: 1, bestKills: 0, updatedAt: '', activeRun: null };
    }
  }

  saveSolo(save: Game2SoloSave): void {
    try {
      if (typeof window === 'undefined') return;
      const clean: Game2SoloSave = {
        ...save,
        activeRun: save.activeRun ? cloneCleanState(save.activeRun) : null,
      };
      window.localStorage.setItem(SOLO_CONTINUE_KEY, JSON.stringify(clean));
    } catch {
      // ignore storage quota errors
    }
  }

  clearSoloRun(): void {
    const cur = this.loadSolo();
    this.saveSolo({ ...cur, activeRun: null });
  }

  listAutoSlots(): Array<Game2SaveSlotEntry | null> {
    return readSlotArray(SOLO_AUTO_SLOTS_KEY, AUTO_SAVE_SLOT_COUNT, 'auto');
  }

  listManualSlots(): Array<Game2SaveSlotEntry | null> {
    return readSlotArray(SOLO_MANUAL_SLOTS_KEY, MANUAL_SAVE_SLOT_COUNT, 'manual');
  }

  /**
   * Rolling 2-slot auto-save triggered ONLY every 10 minutes of active gameplay.
   * Shifts previous auto slot #1 into slot #2, and stores newest snapshot in slot #1.
   */
  pushAutoSave(state: Game2State, phase: '白天' | '夜晚'): void {
    const current = this.listAutoSlots();
    const newest = makeSlotEntry('auto', 0, state, phase);
    const shifted: Array<Game2SaveSlotEntry | null> = [newest, null];
    if (current[0]) {
      shifted[1] = {
        ...current[0],
        slotIndex: 1,
        slotId: 'auto_1',
        label: '自动存档 2',
      };
    }
    writeSlotArray(SOLO_AUTO_SLOTS_KEY, shifted);
  }

  saveManualSlot(slotIndex: number, state: Game2State, phase: '白天' | '夜晚'): void {
    if (slotIndex < 0 || slotIndex >= MANUAL_SAVE_SLOT_COUNT) return;
    const slots = this.listManualSlots();
    slots[slotIndex] = makeSlotEntry('manual', slotIndex, state, phase);
    writeSlotArray(SOLO_MANUAL_SLOTS_KEY, slots);
  }

  deleteManualSlot(slotIndex: number): void {
    if (slotIndex < 0 || slotIndex >= MANUAL_SAVE_SLOT_COUNT) return;
    const slots = this.listManualSlots();
    slots[slotIndex] = null;
    writeSlotArray(SOLO_MANUAL_SLOTS_KEY, slots);
  }

  loadSlotState(kind: 'auto' | 'manual', slotIndex: number): Game2State | null {
    const slots = kind === 'auto' ? this.listAutoSlots() : this.listManualSlots();
    const entry = slots[slotIndex];
    if (!entry) return null;
    const cloned = cloneCleanState(entry.state);
    return validateAndSanitizeV6Run(cloned);
  }

  listCoopAutoSlots(): Array<Game2SaveSlotEntry | null> {
    return readSlotArray(COOP_AUTO_SLOTS_KEY, AUTO_SAVE_SLOT_COUNT, 'auto');
  }

  pushCoopAutoSave(state: Game2State, phase: '白天' | '夜晚'): void {
    const current = this.listCoopAutoSlots();
    const newest = makeSlotEntry('auto', 0, state, phase);
    const shifted: Array<Game2SaveSlotEntry | null> = [newest, null];
    if (current[0]) {
      shifted[1] = {
        ...current[0],
        slotIndex: 1,
        slotId: 'auto_1',
        label: '自动存档 2',
      };
    }
    writeSlotArray(COOP_AUTO_SLOTS_KEY, shifted);
  }

  listCoopSaves(): Game2CoopSave[] {
    try {
      if (typeof window === 'undefined') return [];
      const raw = window.localStorage.getItem(COOP_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return (arr as Game2CoopSave[]).filter((c) => c && validateAndSanitizeV6Run(c.activeRun) !== null);
    } catch {
      return [];
    }
  }

  saveCoop(save: Game2CoopSave): void {
    try {
      if (typeof window === 'undefined') return;
      const clean: Game2CoopSave = {
        ...save,
        activeRun: save.activeRun ? cloneCleanState(save.activeRun) : null,
      };
      const list = this.listCoopSaves().filter((s) => s.slotId !== save.slotId);
      list.unshift(clean);
      window.localStorage.setItem(COOP_KEY, JSON.stringify(list.slice(0, 6)));
    } catch {
      // ignore
    }
  }

  deleteCoop(slotId: string): void {
    try {
      if (typeof window === 'undefined') return;
      const list = this.listCoopSaves().filter((s) => s.slotId !== slotId);
      window.localStorage.setItem(COOP_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  }

  loadSettings(): Game2Settings {
    const def = createDefaultGame2Settings();
    try {
      if (typeof window === 'undefined') return def;
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw) as Partial<Game2Settings>;
      const pk = parsed.keys;
      const hotbarArr =
        pk && Array.isArray(pk.hotbar) && pk.hotbar.length === 9
          ? (pk.hotbar.map((k, i) => (typeof k === 'string' && k ? k : def.keys.hotbar[i])) as Game2Keybindings['hotbar'])
          : def.keys.hotbar;
      return {
        sfxVolume:
          typeof parsed.sfxVolume === 'number' ? Math.max(1, Math.min(100, Math.round(parsed.sfxVolume))) : def.sfxVolume,
        bgmVolume:
          typeof parsed.bgmVolume === 'number' ? Math.max(1, Math.min(100, Math.round(parsed.bgmVolume))) : def.bgmVolume,
        sfxMuted: Boolean(parsed.sfxMuted),
        bgmMuted: Boolean(parsed.bgmMuted),
        keys: {
          moveUp: typeof pk?.moveUp === 'string' && pk.moveUp ? pk.moveUp : def.keys.moveUp,
          moveDown: typeof pk?.moveDown === 'string' && pk.moveDown ? pk.moveDown : def.keys.moveDown,
          moveLeft: typeof pk?.moveLeft === 'string' && pk.moveLeft ? pk.moveLeft : def.keys.moveLeft,
          moveRight: typeof pk?.moveRight === 'string' && pk.moveRight ? pk.moveRight : def.keys.moveRight,
          interact: typeof pk?.interact === 'string' && pk.interact ? pk.interact : def.keys.interact,
          swapHand: typeof pk?.swapHand === 'string' && pk.swapHand ? pk.swapHand : def.keys.swapHand,
          openBag: typeof pk?.openBag === 'string' && pk.openBag ? pk.openBag : def.keys.openBag,
          pause: typeof pk?.pause === 'string' && pk.pause ? pk.pause : def.keys.pause,
          hotbar: hotbarArr,
        },
      };
    } catch {
      return def;
    }
  }

  saveSettings(settings: Game2Settings): void {
    try {
      if (typeof window === 'undefined') return;
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }

  resetSettings(): Game2Settings {
    const def = createDefaultGame2Settings();
    this.saveSettings(def);
    return def;
  }
}

export const game2SaveStore: Game2SaveStore = new LocalGame2SaveStore();
