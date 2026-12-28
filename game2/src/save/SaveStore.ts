import type { Game2State } from '../core/types';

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
}

const SOLO_KEY = 'muxin_game2::v2::solo::default';
const COOP_KEY = 'muxin_game2::v2::coop::slots';

export class LocalGame2SaveStore implements Game2SaveStore {
  loadSolo(): Game2SoloSave {
    try {
      const raw = window.localStorage.getItem(SOLO_KEY);
      if (!raw) return { bestDay: 1, bestKills: 0, updatedAt: '', activeRun: null };
      const parsed = JSON.parse(raw) as Game2SoloSave;
      const run = parsed.activeRun;
      const validV2 =
        run &&
        run.version === 2 &&
        run.player &&
        Array.isArray(run.player.hotbar) &&
        run.player.hotbar.length === 10 &&
        Array.isArray(run.player.backpack) &&
        run.player.backpack.length === 20 &&
        Array.isArray(run.player.craftGrid) &&
        run.player.craftGrid.length === 4 &&
        run.player.equipment !== undefined;
      return {
        bestDay: typeof parsed.bestDay === 'number' ? parsed.bestDay : 1,
        bestKills: typeof parsed.bestKills === 'number' ? parsed.bestKills : 0,
        updatedAt: parsed.updatedAt ?? '',
        activeRun: validV2 ? run : null,
      };
    } catch {
      return { bestDay: 1, bestKills: 0, updatedAt: '', activeRun: null };
    }
  }

  saveSolo(save: Game2SoloSave): void {
    try {
      const clean: Game2SoloSave = {
        ...save,
        activeRun: save.activeRun ? { ...save.activeRun, floats: [] } : null,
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
}

export const game2SaveStore: Game2SaveStore = new LocalGame2SaveStore();
