import type { Game2State } from '../core/types';

export interface Game2Keybindings {
  moveUp: string;
  moveDown: string;
  moveLeft: string;
  moveRight: string;
  interact: string; // F: bed sleep/wake/hold-2s skip night, door repair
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

export interface Game2SoloSave {
  bestDay: number;
  bestKills: number;
  updatedAt: string;
  activeRun: Game2State | null;
}

export interface Game2CoopSave {
  slotId: string;
  slotName: string;
  bestDay: number;
  updatedAt: string;
  activeRun: Game2State | null;
}

export interface Game2SaveStore {
  loadSolo(): Game2SoloSave;
  saveSolo(save: Game2SoloSave): void;
  clearSoloRun(): void;

  listCoopSaves(): Game2CoopSave[];
  saveCoop(save: Game2CoopSave): void;
  deleteCoop(slotId: string): void;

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

const SOLO_KEY = 'muxin_game2::v4::solo::default';
const COOP_KEY = 'muxin_game2::v4::coop::slots';
const SETTINGS_KEY = 'muxin_game2::settings::v1';

export class LocalGame2SaveStore implements Game2SaveStore {
  loadSolo(): Game2SoloSave {
    try {
      const raw = window.localStorage.getItem(SOLO_KEY);
      if (!raw) return { bestDay: 1, bestKills: 0, updatedAt: '', activeRun: null };
      const parsed = JSON.parse(raw) as Game2SoloSave;
      const run = parsed.activeRun;
      const validV4 =
        run &&
        run.version === 4 &&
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
      if (validV4 && run) {
        if (!Array.isArray(run.pendingSounds)) run.pendingSounds = [];
        if (typeof run.coopSkipReadyCount !== 'number') run.coopSkipReadyCount = 0;
        if (typeof run.growlCooldownSec !== 'number') run.growlCooldownSec = 4;
        if (typeof run.player.skipNightConfirmed !== 'boolean') run.player.skipNightConfirmed = false;
        if (typeof run.player.lastStepCycle !== 'number') run.player.lastStepCycle = 0;
        if (typeof run.lastHouseLootDay !== 'number') run.lastHouseLootDay = run.day;
      }
      return {
        bestDay: typeof parsed.bestDay === 'number' ? parsed.bestDay : 1,
        bestKills: typeof parsed.bestKills === 'number' ? parsed.bestKills : 0,
        updatedAt: parsed.updatedAt ?? '',
        activeRun: validV4 ? run : null,
      };
    } catch {
      return { bestDay: 1, bestKills: 0, updatedAt: '', activeRun: null };
    }
  }

  saveSolo(save: Game2SoloSave): void {
    try {
      const clean: Game2SoloSave = {
        ...save,
        activeRun: save.activeRun ? { ...save.activeRun, floats: [], pendingSounds: [] } : null,
      };
      window.localStorage.setItem(SOLO_KEY, JSON.stringify(clean));
    } catch {
      // ignore storage quota errors
    }
  }

  clearSoloRun(): void {
    const cur = this.loadSolo();
    this.saveSolo({ ...cur, activeRun: null });
  }

  listCoopSaves(): Game2CoopSave[] {
    try {
      const raw = window.localStorage.getItem(COOP_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? (arr as Game2CoopSave[]) : [];
    } catch {
      return [];
    }
  }

  saveCoop(save: Game2CoopSave): void {
    try {
      const list = this.listCoopSaves().filter((s) => s.slotId !== save.slotId);
      list.unshift(save);
      window.localStorage.setItem(COOP_KEY, JSON.stringify(list.slice(0, 6)));
    } catch {
      // ignore
    }
  }

  deleteCoop(slotId: string): void {
    try {
      const list = this.listCoopSaves().filter((s) => s.slotId !== slotId);
      window.localStorage.setItem(COOP_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  }

  loadSettings(): Game2Settings {
    const def = createDefaultGame2Settings();
    try {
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
