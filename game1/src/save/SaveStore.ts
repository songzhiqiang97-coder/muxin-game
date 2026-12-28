import { COOP_STATE_VERSION, type CoopGameState } from '../coop/coopTypes';
import { STATE_VERSION } from '../core/engine';
import type { GameState, RoleId } from '../core/types';

export interface SoloRoleProgress {
  roleId: RoleId;
  bestFloor: number;
  bestLevel: number;
  totalRuns: number;
  activeRun: GameState | null;
}

export interface CoopSlotProgress {
  slotId: string;
  slotName: string;
  mapId: string;
  playerCount: number;
  partySummary: string;
  bestFloor: number;
  updatedAt: string;
  activeRun: CoopGameState | null;
}

export interface SaveStore {
  loadSoloProgress(roleId: RoleId, mapId: string): SoloRoleProgress;
  saveSoloProgress(roleId: RoleId, mapId: string, progress: SoloRoleProgress): void;
  clearSoloActiveRun(roleId: RoleId, mapId: string): void;

  listCoopSlots(): CoopSlotProgress[];
  saveCoopSlot(slot: CoopSlotProgress): void;
  deleteCoopSlot(slotId: string): void;
}

const SOLO_PREFIX = 'muxin_game::v4::solo::';
const COOP_PREFIX = 'muxin_game::v4::coop::slots';

export class LocalStorageSaveStore implements SaveStore {
  private soloKey(roleId: RoleId, mapId: string): string {
    return `${SOLO_PREFIX}${roleId}::${mapId}`;
  }

  loadSoloProgress(roleId: RoleId, mapId: string): SoloRoleProgress {
    try {
      const raw = window.localStorage.getItem(this.soloKey(roleId, mapId));
      if (!raw) {
        return { roleId, bestFloor: 0, bestLevel: 1, totalRuns: 0, activeRun: null };
      }
      const parsed = JSON.parse(raw) as SoloRoleProgress;
      const validRun =
        parsed.activeRun && parsed.activeRun.version === STATE_VERSION
          ? parsed.activeRun
          : null;
      return {
        roleId,
        bestFloor: typeof parsed.bestFloor === 'number' ? parsed.bestFloor : 0,
        bestLevel: typeof parsed.bestLevel === 'number' ? parsed.bestLevel : 1,
        totalRuns: typeof parsed.totalRuns === 'number' ? parsed.totalRuns : 0,
        activeRun: validRun,
      };
    } catch {
      return { roleId, bestFloor: 0, bestLevel: 1, totalRuns: 0, activeRun: null };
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
      // Ignore storage errors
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
      if (!Array.isArray(parsed)) return [];
      return (parsed as CoopSlotProgress[]).map((s) => ({
        ...s,
        activeRun:
          s.activeRun && s.activeRun.version === COOP_STATE_VERSION ? s.activeRun : null,
      }));
    } catch {
      return [];
    }
  }

  saveCoopSlot(slot: CoopSlotProgress): void {
    try {
      const sanitized: CoopSlotProgress = {
        ...slot,
        activeRun: slot.activeRun ? { ...slot.activeRun, recentEvents: [] } : null,
      };
      const slots = this.listCoopSlots().filter((s) => s.slotId !== sanitized.slotId);
      slots.unshift(sanitized);
      window.localStorage.setItem(COOP_PREFIX, JSON.stringify(slots.slice(0, 8)));
    } catch {
      // Ignore storage errors
    }
  }

  deleteCoopSlot(slotId: string): void {
    try {
      const slots = this.listCoopSlots().filter((s) => s.slotId !== slotId);
      window.localStorage.setItem(COOP_PREFIX, JSON.stringify(slots));
    } catch {
      // Ignore storage errors
    }
  }
}

export const saveStore: SaveStore = new LocalStorageSaveStore();
