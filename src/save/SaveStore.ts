import type { GameState, RoleId, SpecId } from '../core/types';

export interface SoloRoleProgress {
  roleId: RoleId;
  bestFloor: number;
  totalRuns: number;
  lastSpecId?: SpecId;
  activeRun: GameState | null;
}

export interface CoopSlotProgress {
  slotId: string;
  slotName: string;
  mapId: string;
  bestFloor: number;
  updatedAt: string;
  activeRun: GameState | null;
}

export interface SaveStore {
  loadSoloProgress(roleId: RoleId, mapId: string): SoloRoleProgress;
  saveSoloProgress(roleId: RoleId, mapId: string, progress: SoloRoleProgress): void;
  clearSoloActiveRun(roleId: RoleId, mapId: string): void;

  // Strictly isolated namespace for 3-player co-op saves (reserved for M3)
  listCoopSlots(): CoopSlotProgress[];
  saveCoopSlot(slot: CoopSlotProgress): void;
  deleteCoopSlot(slotId: string): void;
}

const SOLO_PREFIX = 'muxin_game::v1::solo::';
const COOP_PREFIX = 'muxin_game::v1::coop::slots';

/**
 * Web LocalStorage implementation of SaveStore.
 * Later when packaging into .exe (Tauri), swap only this class for a local FileSystemSaveStore.
 */
export class LocalStorageSaveStore implements SaveStore {
  private soloKey(roleId: RoleId, mapId: string): string {
    return `${SOLO_PREFIX}${roleId}::${mapId}`;
  }

  loadSoloProgress(roleId: RoleId, mapId: string): SoloRoleProgress {
    try {
      const raw = window.localStorage.getItem(this.soloKey(roleId, mapId));
      if (!raw) {
        return { roleId, bestFloor: 0, totalRuns: 0, activeRun: null };
      }
      const parsed = JSON.parse(raw) as SoloRoleProgress;
      return {
        roleId,
        bestFloor: typeof parsed.bestFloor === 'number' ? parsed.bestFloor : 0,
        totalRuns: typeof parsed.totalRuns === 'number' ? parsed.totalRuns : 0,
        lastSpecId: parsed.lastSpecId,
        activeRun: parsed.activeRun ?? null,
      };
    } catch {
      return { roleId, bestFloor: 0, totalRuns: 0, activeRun: null };
    }
  }

  saveSoloProgress(roleId: RoleId, mapId: string, progress: SoloRoleProgress): void {
    try {
      const sanitized: SoloRoleProgress = {
        ...progress,
        activeRun: progress.activeRun
          ? { ...progress.activeRun, recentEvents: [] }
          : null,
      };
      window.localStorage.setItem(this.soloKey(roleId, mapId), JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota errors in restricted environments
    }
  }

  clearSoloActiveRun(roleId: RoleId, mapId: string): void {
    const current = this.loadSoloProgress(roleId, mapId);
    this.saveSoloProgress(roleId, mapId, { ...current, activeRun: null });
  }

  listCoopSlots(): CoopSlotProgress[] {
    try {
      const raw = window.localStorage.getItem(COOP_PREFIX);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as CoopSlotProgress[]) : [];
    } catch {
      return [];
    }
  }

  saveCoopSlot(slot: CoopSlotProgress): void {
    try {
      const slots = this.listCoopSlots().filter((s) => s.slotId !== slot.slotId);
      slots.unshift(slot);
      window.localStorage.setItem(COOP_PREFIX, JSON.stringify(slots));
    } catch {
      // Ignore storage quota errors
    }
  }

  deleteCoopSlot(slotId: string): void {
    try {
      const slots = this.listCoopSlots().filter((s) => s.slotId !== slotId);
      window.localStorage.setItem(COOP_PREFIX, JSON.stringify(slots));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export const saveStore: SaveStore = new LocalStorageSaveStore();
