import { soundEngine } from '../audio/soundEngine';
import { getGame2Config, isGame2TunerConnected, startGame2TunerBridge } from '../core/config';
import {
  applyGame2LiveCheat,
  canRepairDoor,
  claimCraftOutput,
  confirmSkipNightHold,
  createNewGame2State,
  drainPendingSounds,
  formatCycleClock,
  getPlayerEffectiveAtk,
  getPlayerEffectiveDef,
  isNightTime,
  isPlayerNearBed,
  isPlayerNearChest,
  isPlayerNearDoor,
  moveOrSwapSlots,
  quickTransferSlot,
  repairSafeHouseDoor,
  returnCraftGridToInventory,
  selectHotbarSlot,
  startSleepingOnBed,
  stepGame2,
  swapMainAndOffHand,
  triggerPlayerAttack,
  useConsumableAtSlot,
  wakeUpFromBed,
  type InputState,
  type SlotAddress,
} from '../core/engine';
import { evaluateCraftGrid, getActiveMainHandItem, ITEM_META } from '../core/items';
import type { Game2State, ItemStack } from '../core/types';
import {
  AUTO_SAVE_INTERVAL_SEC,
  formatKeyCodeLabel,
  game2SaveStore,
  type Game2Keybindings,
  type Game2SaveSlotEntry,
  type Game2Settings,
} from '../save/SaveStore';
import { computeCamera, renderGame2Canvas } from './canvasRenderer';
import { ITEM_SVG, renderSurvivorPaperDollSvg } from './sprites';

type ScreenMode = 'menu' | 'playing';
type SubModal = 'none' | 'settings' | 'guide' | 'confirm_reset' | 'load_slots' | 'save_slots';
type RebindTarget =
  | { kind: 'action'; field: Exclude<keyof Game2Keybindings, 'hotbar'>; label: string }
  | { kind: 'hotbar'; index: number; label: string };

const HOLD_SKIP_NIGHT_SEC = 2.0;

function parseSlotDataset(el: HTMLElement): SlotAddress | null {
  const loc = el.dataset.slotLoc;
  if (loc === 'hotbar') return { loc: 'hotbar', index: Number(el.dataset.slotIdx) };
  if (loc === 'backpack') return { loc: 'backpack', index: Number(el.dataset.slotIdx) };
  if (loc === 'craft') return { loc: 'craft', index: Number(el.dataset.slotIdx) };
  if (loc === 'chest') return { loc: 'chest', index: Number(el.dataset.slotIdx) };
  if (loc === 'offHand') return { loc: 'offHand' };
  if (loc === 'chestArmor') return { loc: 'chestArmor' };
  return null;
}

function slotKey(addr: SlotAddress): string {
  return 'index' in addr ? `${addr.loc}:${addr.index}` : addr.loc;
}

export class DoomsdayApp {
  private root: HTMLElement;
  private state: Game2State;
  private settings: Game2Settings;
  private input: InputState = { up: false, down: false, left: false, right: false };
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private mouseClientX = 0;
  private mouseClientY = 0;
  private lastFrameMs = performance.now();
  private lastHudSyncMs = 0;
  private lastSaveMs = 0;
  private autoSaveAccumSec = 0;
  private pendingOverwriteSlot: number | null = null;

  private screenMode: ScreenMode = 'menu';
  private paused = false;
  private bagOpen = false;
  private chestOpen = false;
  private subModal: SubModal = 'none';
  private rebinding: RebindTarget | null = null;

  private dragSource: SlotAddress | null = null;
  private lastWorldOverlayKey = '';
  private toastText = '';
  private toastTimer: number | null = null;

  // Hold-F (2.0s) state for skipping night while sleeping
  private interactHeld = false;
  private interactHoldSec = 0;
  private interactHoldTriggered = false;

  constructor(root: HTMLElement) {
    this.root = root;
    this.settings = game2SaveStore.loadSettings();
    soundEngine.setVolumes(
      this.settings.sfxVolume,
      this.settings.bgmVolume,
      this.settings.sfxMuted,
      this.settings.bgmMuted
    );

    const saved = game2SaveStore.loadSolo();
    this.state = saved.activeRun ?? createNewGame2State();

    this.mountViewport();
    this.bindInputs();
    this.syncAllUi();

    startGame2TunerBridge(
      (cfg) => {
        this.state.player.maxHp = cfg.player.maxHp;
        this.state.player.maxSanity = cfg.player.maxSanity;
        this.state.player.maxFood = cfg.player.maxFood;
        this.state.player.maxWater = cfg.player.maxWater;
        this.state.player.baseAtk = cfg.player.baseAtk;
        this.state.player.baseDef = cfg.player.baseDef;
        this.state.player.agility = cfg.player.agility;
        this.state.safeHouse.maxDurability = cfg.player.safeHouseMaxDurability;
        this.showToast('🔧 已从修改器同步最新数值');
        this.syncHud();
      },
      (cmd) => {
        applyGame2LiveCheat(this.state, cmd);
        this.persist();
        this.showToast(`🔧 修改器指令：${cmd.action}`);
        this.syncHud();
      },
      () => this.syncHud()
    );

    requestAnimationFrame((ts) => this.loop(ts));
  }

  private unlockAudio(): void {
    soundEngine.unlock();
  }

  private showToast(text: string): void {
    this.toastText = text;
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastText = '';
      this.syncHud();
    }, 2600);
    this.syncHud();
  }

  private persist(): void {
    const prev = game2SaveStore.loadSolo();
    game2SaveStore.saveSolo({
      bestDay: Math.max(prev.bestDay, this.state.day),
      bestKills: Math.max(prev.bestKills, this.state.kills),
      updatedAt: new Date().toLocaleString(),
      activeRun: this.state.status === 'playing' ? this.state : null,
    });
  }

  private isGameplayActive(): boolean {
    return (
      this.screenMode === 'playing' &&
      !this.paused &&
      !this.bagOpen &&
      !this.chestOpen &&
      this.subModal === 'none' &&
      this.state.status === 'playing'
    );
  }

  private clearMovementInput(): void {
    this.input = { up: false, down: false, left: false, right: false };
    this.interactHeld = false;
    this.interactHoldSec = 0;
    this.interactHoldTriggered = false;
  }

  private startFreshGame(): void {
    this.unlockAudio();
    game2SaveStore.clearSoloRun();
    this.state = createNewGame2State();
    this.screenMode = 'playing';
    this.paused = false;
    this.bagOpen = false;
    this.chestOpen = false;
    this.subModal = 'none';
    this.rebinding = null;
    this.pendingOverwriteSlot = null;
    this.autoSaveAccumSec = 0;
    this.clearMovementInput();
    this.persist();
    this.syncAllUi();
  }

  private loadFromSlot(kind: 'auto' | 'manual', slotIndex: number): void {
    const loaded = game2SaveStore.loadSlotState(kind, slotIndex);
    if (!loaded) {
      this.showToast('⚠️ 该存档槽为空或已损坏');
      return;
    }
    this.unlockAudio();
    this.state = loaded;
    this.screenMode = 'playing';
    this.paused = false;
    this.bagOpen = false;
    this.chestOpen = false;
    this.subModal = 'none';
    this.rebinding = null;
    this.pendingOverwriteSlot = null;
    this.autoSaveAccumSec = 0;
    this.clearMovementInput();
    this.persist();
    const label = kind === 'auto' ? `自动存档 ${slotIndex + 1}` : `手动存档 ${slotIndex + 1}`;
    this.showToast(`📂 已读取「${label}」（第 ${loaded.day} 天）`);
    this.syncAllUi();
  }

  private continueGame(): void {
    this.unlockAudio();
    const saved = game2SaveStore.loadSolo();
    if (saved.activeRun) {
      this.state = saved.activeRun;
    }
    this.screenMode = 'playing';
    this.paused = false;
    this.bagOpen = false;
    this.chestOpen = false;
    this.subModal = 'none';
    this.rebinding = null;
    this.pendingOverwriteSlot = null;
    this.clearMovementInput();
    this.syncAllUi();
  }

  private requestReset(origin: 'menu' | 'ingame'): void {
    this.unlockAudio();
    const hasSave = game2SaveStore.loadSolo().activeRun !== null;
    if (origin === 'menu' && !hasSave) {
      this.startFreshGame();
      return;
    }
    this.subModal = 'confirm_reset';
    this.clearMovementInput();
    this.syncModal();
  }

  private togglePause(): void {
    if (this.screenMode !== 'playing' || this.state.status !== 'playing') return;
    this.paused = !this.paused;
    if (this.paused) {
      this.clearMovementInput();
    } else {
      this.subModal = 'none';
      this.rebinding = null;
    }
    this.syncAllUi();
  }

  private toggleChest(): void {
    if (this.screenMode !== 'playing' || this.paused || this.subModal !== 'none' || this.state.status !== 'playing') {
      return;
    }
    this.unlockAudio();
    this.chestOpen = !this.chestOpen;
    if (this.chestOpen) {
      this.bagOpen = false;
      soundEngine.play('chest_open');
      this.clearMovementInput();
    } else {
      soundEngine.play('chest_close');
      this.dragSource = null;
    }
    this.syncModal();
    this.syncHud();
  }

  private toggleBackpack(): void {
    if (this.screenMode !== 'playing' || this.paused || this.subModal !== 'none' || this.state.status !== 'playing') {
      return;
    }
    this.unlockAudio();
    if (this.chestOpen) {
      this.toggleChest();
      return;
    }
    this.bagOpen = !this.bagOpen;
    if (this.bagOpen) {
      soundEngine.play('bag_open');
      this.clearMovementInput();
    } else {
      soundEngine.play('bag_close');
      returnCraftGridToInventory(this.state);
      this.dragSource = null;
    }
    this.syncModal();
    this.syncHud();
  }

  private mountViewport(): void {
    this.root.innerHTML = `
      <div class="g2-viewport">
        <canvas id="game2Canvas"></canvas>
        <div class="g2-topbar" id="g2Topbar" style="display:none">
          <div class="g2-top-group" id="g2TopChips"></div>
          <div class="g2-top-group" id="g2TopActions">
            <button id="g2BagBtn" class="g2-btn" type="button">🎒 背包 (E)</button>
            <button id="g2PauseBtn" class="g2-btn" type="button">⏸️ 暂停 (Esc)</button>
            <button id="g2SaveBtn" class="g2-btn" type="button">💾 存档</button>
            <button id="g2ResetBtn" class="g2-btn" type="button">🔄 重开</button>
          </div>
        </div>
        <div id="g2ToastSlot"></div>
        <div class="g2-world-overlay" id="g2WorldOverlay"></div>
        <div class="g2-bottom-hud" id="g2BottomHud"></div>
        <div id="g2ModalSlot"></div>
      </div>
    `;

    this.root.querySelector('#g2BagBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleBackpack();
    });
    this.root.querySelector('#g2PauseBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.togglePause();
    });
    this.root.querySelector('#g2SaveBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.screenMode !== 'playing' || this.state.status !== 'playing') return;
      this.clearMovementInput();
      this.bagOpen = false;
      this.chestOpen = false;
      this.pendingOverwriteSlot = null;
      this.subModal = 'save_slots';
      this.syncModal();
    });
    this.root.querySelector('#g2ResetBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.requestReset('ingame');
    });

    this.canvas = this.root.querySelector<HTMLCanvasElement>('#game2Canvas');
    this.ctx = this.canvas?.getContext('2d') ?? null;

    this.root.addEventListener('pointerdown', () => this.unlockAudio(), { passive: true });

    this.canvas?.addEventListener('mousemove', (e) => {
      this.mouseClientX = e.clientX;
      this.mouseClientY = e.clientY;
      this.updateFacingFromMouse();
    });

    this.canvas?.addEventListener('mousedown', (e) => {
      this.unlockAudio();
      if (!this.isGameplayActive()) return;
      if (e.button === 0) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        triggerPlayerAttack(this.state, w.x, w.y);
        this.flushPendingSounds();
        this.syncHud();
      } else if (e.button === 2) {
        const res = useConsumableAtSlot(this.state, {
          loc: 'hotbar',
          index: this.state.player.selectedHotbarIndex,
        });
        if (res.ok) {
          this.persist();
          this.syncHud();
        }
      }
    });

    this.canvas?.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas?.addEventListener(
      'wheel',
      (e) => {
        if (!this.isGameplayActive()) return;
        const delta = e.deltaY > 0 ? 1 : -1;
        const next = (this.state.player.selectedHotbarIndex + delta + 9) % 9;
        selectHotbarSlot(this.state, next);
        this.syncHud();
      },
      { passive: true }
    );
  }

  private screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    if (!this.canvas) return { x: this.state.player.x, y: this.state.player.y };
    const rect = this.canvas.getBoundingClientRect();
    const { camX, camY } = computeCamera(rect.width, rect.height, this.state);
    return { x: camX + (clientX - rect.left), y: camY + (clientY - rect.top) };
  }

  private updateFacingFromMouse(): void {
    if (!this.canvas || !this.isGameplayActive() || this.state.player.isSleeping) return;
    const w = this.screenToWorld(this.mouseClientX, this.mouseClientY);
    this.state.player.facingAngle = Math.atan2(w.y - this.state.player.y, w.x - this.state.player.x);
  }

  private handleInteractKeyDown(): void {
    if (!this.isGameplayActive()) return;
    const s = this.state;
    const p = s.player;

    if (p.isSleeping) {
      // Begin tracking hold-to-skip-night (2.0s); short release wakes up!
      if (!this.interactHeld) {
        this.interactHeld = true;
        this.interactHoldSec = 0;
        this.interactHoldTriggered = false;
      }
      return;
    }

    // Priority 1: Near Bed -> immediately sleep
    if (isPlayerNearBed(s) && s.safeHouse.durability > 0) {
      const res = startSleepingOnBed(s);
      if (res.message) this.showToast(res.message);
      this.flushPendingSounds();
      this.syncHud();
      return;
    }

    // Priority 2: Near Safe House Chest -> open 10x5 storage chest!
    if (isPlayerNearChest(s)) {
      this.toggleChest();
      return;
    }

    // Priority 3: Near Damaged Door -> repair (requires holding Hammer + 10 Wood + 10 Stone)
    if (isPlayerNearDoor(s) && s.safeHouse.durability < s.safeHouse.maxDurability) {
      const res = repairSafeHouseDoor(s);
      if (res.message) this.showToast(res.message);
      this.flushPendingSounds();
      if (res.ok) this.persist();
      this.syncHud();
    }
  }

  private handleInteractKeyUp(): void {
    if (!this.interactHeld) return;
    const wasTriggered = this.interactHoldTriggered;
    this.interactHeld = false;
    this.interactHoldSec = 0;
    this.interactHoldTriggered = false;

    if (!wasTriggered && this.isGameplayActive() && this.state.player.isSleeping) {
      wakeUpFromBed(this.state);
      this.syncHud();
    }
  }

  private applyRebindCode(code: string): void {
    if (!this.rebinding) return;
    if (code === 'Unidentified' || !code) return;
    const target = this.rebinding;
    this.rebinding = null;

    if (target.kind === 'action') {
      this.settings.keys[target.field] = code;
    } else {
      this.settings.keys.hotbar[target.index] = code;
    }
    game2SaveStore.saveSettings(this.settings);
    this.showToast(`⌨️ 已将「${target.label}」设为 ${formatKeyCodeLabel(code)}`);
    this.syncAllUi();
  }

  private bindInputs(): void {
    window.addEventListener('keydown', (e) => {
      this.unlockAudio();

      // Rebinding mode captures the very next physical key press!
      if (this.rebinding) {
        e.preventDefault();
        e.stopPropagation();
        this.applyRebindCode(e.code);
        return;
      }

      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const code = e.code;
      const keys = this.settings.keys;

      // Sub-modal Escape shortcut
      if (this.subModal !== 'none') {
        if (code === 'Escape' || code === keys.pause) {
          e.preventDefault();
          this.subModal = 'none';
          this.syncModal();
        }
        return;
      }

      if (this.screenMode !== 'playing') return;

      // Pause key (default Escape)
      if (code === keys.pause || code === 'Escape') {
        e.preventDefault();
        if (this.chestOpen) {
          this.toggleChest();
        } else if (this.bagOpen) {
          this.toggleBackpack();
        } else {
          this.togglePause();
        }
        return;
      }

      if (this.paused || this.state.status !== 'playing') return;

      // Backpack toggle (default KeyE) — also closes chest if open
      if (code === keys.openBag) {
        e.preventDefault();
        this.toggleBackpack();
        return;
      }

      // Close chest on pressing Interact (F) again
      if (this.chestOpen && code === keys.interact) {
        e.preventDefault();
        this.toggleChest();
        return;
      }

      // Swap Main-Hand & Off-Hand (default KeyR)
      if (code === keys.swapHand) {
        e.preventDefault();
        swapMainAndOffHand(this.state);
        this.persist();
        this.syncHud();
        if (this.bagOpen || this.chestOpen) this.syncModal();
        return;
      }

      // Hotbar keys 1..9
      const hbIdx = keys.hotbar.indexOf(code);
      if (hbIdx >= 0) {
        selectHotbarSlot(this.state, hbIdx);
        this.syncHud();
        if (this.bagOpen || this.chestOpen) this.syncModal();
        return;
      }

      if (this.bagOpen || this.chestOpen) return;

      // Interact key (default KeyF): sleep / wake / hold 2s skip night / door repair
      if (code === keys.interact) {
        e.preventDefault();
        if (!e.repeat) {
          this.handleInteractKeyDown();
        }
        return;
      }

      // Movement (custom keys + arrow key convenience)
      if (code === keys.moveUp || code === 'ArrowUp') this.input.up = true;
      if (code === keys.moveDown || code === 'ArrowDown') this.input.down = true;
      if (code === keys.moveLeft || code === 'ArrowLeft') this.input.left = true;
      if (code === keys.moveRight || code === 'ArrowRight') this.input.right = true;
    });

    window.addEventListener('keyup', (e) => {
      const code = e.code;
      const keys = this.settings.keys;
      if (code === keys.interact) {
        this.handleInteractKeyUp();
      }
      if (code === keys.moveUp || code === 'ArrowUp') this.input.up = false;
      if (code === keys.moveDown || code === 'ArrowDown') this.input.down = false;
      if (code === keys.moveLeft || code === 'ArrowLeft') this.input.left = false;
      if (code === keys.moveRight || code === 'ArrowRight') this.input.right = false;
    });

    window.addEventListener('blur', () => {
      this.clearMovementInput();
    });

    // Page close / refresh saves ONLY to "继续游戏" (never triggers the 10-min Auto-Save slots!)
    window.addEventListener('beforeunload', () => {
      if (this.screenMode === 'playing' && this.state.status === 'playing') {
        this.persist();
      }
    });
  }

  private flushPendingSounds(): void {
    const events = drainPendingSounds(this.state);
    for (const ev of events) {
      soundEngine.play(ev);
    }
  }

  private loop(nowMs: number): void {
    const dt = Math.min(0.1, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    soundEngine.setNightMode(isNightTime(this.state));

    if (this.screenMode === 'playing' && !this.paused && this.subModal === 'none') {
      stepGame2(
        this.state,
        dt,
        this.bagOpen || this.chestOpen ? { up: false, down: false, left: false, right: false } : this.input
      );
      this.flushPendingSounds();

      // 10-minute rolling Auto-Save (only while actively playing; never on menu exit or tab close!)
      if (this.state.status === 'playing') {
        this.autoSaveAccumSec += dt;
        if (this.autoSaveAccumSec >= AUTO_SAVE_INTERVAL_SEC) {
          this.autoSaveAccumSec -= AUTO_SAVE_INTERVAL_SEC;
          game2SaveStore.pushAutoSave(this.state, formatCycleClock(this.state).phase);
          this.showToast('🕒 已自动存档（每 10 分钟保留最近 2 次）');
        }
      }

      // Update Hold-F (2.0s) skip night timer while sleeping
      if (this.interactHeld && this.state.player.isSleeping && !this.interactHoldTriggered) {
        this.interactHoldSec += dt;
        if (this.interactHoldSec >= HOLD_SKIP_NIGHT_SEC) {
          this.interactHoldTriggered = true;
          const res = confirmSkipNightHold(this.state);
          if (res.message) this.showToast(res.message);
          this.flushPendingSounds();
          this.persist();
          this.syncHud();
        }
      } else if (!this.state.player.isSleeping && this.interactHeld) {
        this.interactHeld = false;
        this.interactHoldSec = 0;
        this.interactHoldTriggered = false;
      }
    }

    let camX = 0;
    let camY = 0;
    if (this.canvas && this.ctx) {
      const rect = this.canvas.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      const cam = renderGame2Canvas(this.ctx, w, h, this.state);
      camX = cam.camX;
      camY = cam.camY;
    }

    this.syncWorldInteractOverlay(camX, camY);

    if (nowMs - this.lastHudSyncMs >= 140) {
      this.lastHudSyncMs = nowMs;
      if (this.screenMode === 'playing') {
        this.syncHud();
        if (this.state.status === 'dead') this.syncModal();
      }
    }

    if (this.screenMode === 'playing' && !this.paused && nowMs - this.lastSaveMs >= 3000) {
      this.lastSaveMs = nowMs;
      this.persist();
    }

    requestAnimationFrame((ts) => this.loop(ts));
  }

  /**
   * Minimalist world-space interaction prompt:
   * - Near Bed (or Sleeping): shows ONLY the dynamic Interact keycap badge ("F") + 2s hold progress bar while holding!
   * - Near Damaged Door: shows Interact keycap badge ("F") + repair material cost (clickable or press F).
   */
  private syncWorldInteractOverlay(camX: number, camY: number): void {
    const overlay = this.root.querySelector<HTMLElement>('#g2WorldOverlay');
    if (!overlay) return;
    if (!this.isGameplayActive()) {
      if (this.lastWorldOverlayKey !== 'hidden') {
        overlay.innerHTML = '';
        this.lastWorldOverlayKey = 'hidden';
      }
      return;
    }

    const s = this.state;
    const sh = s.safeHouse;
    const cfg = getGame2Config();
    const interactLabel = formatKeyCodeLabel(this.settings.keys.interact);
    const nearBed = isPlayerNearBed(s);
    const nearChest = !s.player.isSleeping && isPlayerNearChest(s);
    const sleeping = s.player.isSleeping;
    const showBed = sleeping || (nearBed && sh.durability > 0);
    const showDoor = !sleeping && isPlayerNearDoor(s) && sh.durability < sh.maxDurability;
    const repairCheck = showDoor ? canRepairDoor(s) : { ok: false, hasHammer: false, hasMaterials: false };
    const waitingCoop = sleeping && s.player.skipNightConfirmed && s.coopPartySize > 1;
    const holdPct =
      sleeping && this.interactHeld && !this.interactHoldTriggered
        ? Math.min(100, Math.round((this.interactHoldSec / HOLD_SKIP_NIGHT_SEC) * 100))
        : 0;

    const bedScreenX = Math.round(sh.bedX - camX);
    const bedScreenY = Math.round(sh.bedY - camY);
    const chestScreenX = Math.round(sh.chestX - camX);
    const chestScreenY = Math.round(sh.chestY - camY);
    const doorScreenX = Math.round(sh.doorX - camX);
    const doorScreenY = Math.round(sh.doorY - camY + 6);

    const structKey = `${showBed}|${nearChest}|${sleeping}|${waitingCoop}|${s.coopSkipReadyCount}/${s.coopPartySize}|${showDoor}|${repairCheck.ok}|${repairCheck.hasHammer}|${repairCheck.hasMaterials}|${interactLabel}`;
    if (structKey !== this.lastWorldOverlayKey) {
      this.lastWorldOverlayKey = structKey;
      let html = '';
      if (showBed) {
        html += `
          <div class="g2-world-anchor g2-bed-prompt" id="g2BedAnchor" style="left:${bedScreenX}px;top:${bedScreenY}px">
            <div class="g2-keycap-badge ${sleeping ? 'sleeping' : ''}" id="g2BedKeyBadge">
              <span>${interactLabel}</span>
            </div>
            <div class="g2-hold-track" id="g2HoldTrack" style="display:${holdPct > 0 ? 'block' : 'none'}">
              <div class="g2-hold-fill" id="g2HoldFill" style="width:${holdPct}%"></div>
            </div>
            ${waitingCoop ? `<div class="g2-coop-wait">⏳ ${s.coopSkipReadyCount}/${s.coopPartySize}</div>` : ''}
          </div>
        `;
      }
      if (nearChest) {
        html += `
          <div class="g2-world-anchor" id="g2ChestAnchor" style="left:${chestScreenX}px;top:${chestScreenY}px">
            <div class="g2-keycap-badge"><span>${interactLabel}</span></div>
          </div>
        `;
      }
      if (showDoor) {
        const doorText = !repairCheck.hasHammer
          ? `[${interactLabel}] 🔨 需手持锤子`
          : `[${interactLabel}] 🔨 ${cfg.material.repairDoorWoodCost}木 ${cfg.material.repairDoorStoneCost}石 (-${cfg.weapon.hammerRepairDurCost}耐)`;
        html += `
          <div class="g2-world-anchor" id="g2DoorAnchor" style="left:${doorScreenX}px;top:${doorScreenY}px">
            <button id="g2RepairWorldBtn" class="g2-world-btn ${repairCheck.ok ? '' : 'dimmed'}">
              ${doorText}
            </button>
          </div>
        `;
      }
      overlay.innerHTML = html;

      overlay.querySelector('#g2RepairWorldBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const res = repairSafeHouseDoor(this.state);
        if (res.message) this.showToast(res.message);
        this.flushPendingSounds();
        if (res.ok) this.persist();
        this.syncHud();
      });
    } else {
      const bedAnchor = overlay.querySelector<HTMLElement>('#g2BedAnchor');
      if (bedAnchor) {
        bedAnchor.style.left = `${bedScreenX}px`;
        bedAnchor.style.top = `${bedScreenY}px`;
      }
      const chestAnchor = overlay.querySelector<HTMLElement>('#g2ChestAnchor');
      if (chestAnchor) {
        chestAnchor.style.left = `${chestScreenX}px`;
        chestAnchor.style.top = `${chestScreenY}px`;
      }
      const holdTrack = overlay.querySelector<HTMLElement>('#g2HoldTrack');
      const holdFill = overlay.querySelector<HTMLElement>('#g2HoldFill');
      if (holdTrack && holdFill) {
        holdTrack.style.display = holdPct > 0 ? 'block' : 'none';
        holdFill.style.width = `${holdPct}%`;
      }
      const doorAnchor = overlay.querySelector<HTMLElement>('#g2DoorAnchor');
      if (doorAnchor) {
        doorAnchor.style.left = `${doorScreenX}px`;
        doorAnchor.style.top = `${doorScreenY}px`;
      }
    }
  }

  private renderSlotHtml(
    addr: SlotAddress,
    stack: ItemStack | null,
    opts?: { keyLabel?: string; selected?: boolean; draggable?: boolean }
  ): string {
    const dataLoc = addr.loc;
    const dataIdx = 'index' in addr ? `data-slot-idx="${addr.index}"` : '';
    const dragAttr = opts?.draggable && stack ? 'draggable="true"' : '';
    const title = stack
      ? `${ITEM_META[stack.itemId].name}${stack.durability !== undefined ? ` (${stack.durability}/${stack.maxDurability})` : ` ×${stack.count}`} — ${ITEM_META[stack.itemId].description()}`
      : opts?.keyLabel ?? '';

    let inner = '';
    if (stack) {
      inner += `<div class="mc-slot-svg">${ITEM_SVG[stack.itemId]}</div>`;
      if (stack.durability !== undefined && stack.maxDurability) {
        const pct = Math.max(0, Math.min(100, (stack.durability / stack.maxDurability) * 100));
        const cls = pct <= 25 ? 'low' : pct <= 55 ? 'mid' : '';
        inner += `<div class="mc-dur-bar"><div class="mc-dur-fill ${cls}" style="width:${pct}%"></div></div>`;
      } else if (stack.count > 1) {
        inner += `<span class="mc-slot-count">${stack.count}</span>`;
      }
    }

    return `
      <button class="mc-slot ${opts?.selected ? 'selected' : ''}"
        data-slot-loc="${dataLoc}" ${dataIdx} ${dragAttr} title="${title}">
        ${opts?.keyLabel ? `<span class="mc-slot-key">${opts.keyLabel}</span>` : ''}
        ${inner}
      </button>
    `;
  }

  private syncAllUi(): void {
    this.syncHud();
    this.syncModal();
  }

  private syncHud(): void {
    const topbar = this.root.querySelector<HTMLElement>('#g2Topbar');
    const bottomHud = this.root.querySelector<HTMLElement>('#g2BottomHud');
    const toastSlot = this.root.querySelector<HTMLElement>('#g2ToastSlot');

    if (toastSlot) {
      toastSlot.innerHTML = this.toastText ? `<div class="g2-toast">${this.toastText}</div>` : '';
    }

    if (this.screenMode !== 'playing') {
      if (topbar) topbar.style.display = 'none';
      if (bottomHud) bottomHud.innerHTML = '';
      return;
    }

    const s = this.state;
    const p = s.player;
    const clk = formatCycleClock(s);
    const night = isNightTime(s);
    const effAtk = getPlayerEffectiveAtk(s);
    const effDef = getPlayerEffectiveDef(s);
    const pct = (v: number, m: number) => Math.max(0, Math.min(100, (v / Math.max(1, m)) * 100));
    const bagKeyLbl = formatKeyCodeLabel(this.settings.keys.openBag);
    const pauseKeyLbl = formatKeyCodeLabel(this.settings.keys.pause);
    const swapKeyLbl = formatKeyCodeLabel(this.settings.keys.swapHand);

    // 1. Floating Topbar (DOM-stable action buttons; only update left status chips & hotkey labels!)
    if (topbar) {
      topbar.style.display = 'flex';
      const topChips = topbar.querySelector<HTMLElement>('#g2TopChips');
      if (topChips) {
        topChips.innerHTML = `
          <span class="g2-chip ${night ? 'night' : 'day'}">${night ? '🌙' : '☀️'} 第 ${s.day} 天 · ${clk.phase} ${clk.remainingText}</span>
          <span class="g2-chip ${p.inSafeZone && s.safeHouse.durability > 0 ? 'safe' : 'danger'}">
            ${p.inSafeZone && s.safeHouse.durability > 0 ? `🏠 安全屋 · 房门 ${s.safeHouse.durability}/${s.safeHouse.maxDurability}` : s.safeHouse.durability <= 0 ? '🚨 房门已破损' : '⚠️ 村落危险区'}
          </span>
          <span class="g2-chip">🧟 丧尸 ${s.zombies.length} · 击杀 ${s.kills}</span>
          ${p.poison ? `<span class="g2-chip poison">☠️ 中毒 ${Math.ceil(p.poison.remainingSec)}s</span>` : ''}
          ${isGame2TunerConnected() ? `<span class="g2-chip tuner">🔧 修改器已连</span>` : ''}
        `;
      }
      const bagBtn = topbar.querySelector<HTMLButtonElement>('#g2BagBtn');
      const pauseBtn = topbar.querySelector<HTMLButtonElement>('#g2PauseBtn');
      const expectedBag = `🎒 背包 (${bagKeyLbl})`;
      const expectedPause = `⏸️ 暂停 (${pauseKeyLbl})`;
      if (bagBtn && bagBtn.textContent !== expectedBag) bagBtn.textContent = expectedBag;
      if (pauseBtn && pauseBtn.textContent !== expectedPause) pauseBtn.textContent = expectedPause;
    }

    // 2. Immersive Bottom HUD (1-9 hotbar + R off-hand = 10 quick slots!)
    if (bottomHud) {
      const mainItem = getActiveMainHandItem(p);
      const offItem = p.equipment.offHand;
      const armorItem = p.equipment.chestArmor;
      const fmtDur = (st: ItemStack | null) =>
        st && st.durability !== undefined ? `${st.durability}/${st.maxDurability}` : '--';

      const hotbarHtml = p.hotbar
        .map((st, idx) =>
          this.renderSlotHtml({ loc: 'hotbar', index: idx }, st, {
            keyLabel: formatKeyCodeLabel(this.settings.keys.hotbar[idx]),
            selected: idx === p.selectedHotbarIndex,
          })
        )
        .join('');

      bottomHud.innerHTML = `
        <div class="g2-side-stats">
          <div class="g2-mini-stat"><span>攻击</span><strong>${effAtk}</strong></div>
          <div class="g2-mini-stat"><span>防御</span><strong>${effDef}</strong></div>
          <div class="g2-mini-stat"><span>敏捷</span><strong>${p.agility}</strong></div>
        </div>

        <div class="g2-center-hud">
          <div class="g2-bars-grid">
            <div class="g2-bar-col">
              <div class="g2-hud-bar" title="生命">
                <div class="g2-hud-bar-fill fill-hp" style="width:${pct(p.hp, p.maxHp)}%"></div>
                <span class="g2-hud-bar-text">${Math.ceil(p.hp)}/${p.maxHp}</span>
              </div>
              <div class="g2-hud-bar" title="精神">
                <div class="g2-hud-bar-fill fill-sanity" style="width:${pct(p.sanity, p.maxSanity)}%"></div>
                <span class="g2-hud-bar-text">${Math.ceil(p.sanity)}/${p.maxSanity}</span>
              </div>
            </div>
            <div class="g2-bar-col">
              <div class="g2-hud-bar" title="水分">
                <div class="g2-hud-bar-fill fill-water" style="width:${pct(p.water, p.maxWater)}%"></div>
                <span class="g2-hud-bar-text">${Math.ceil(p.water)}/${p.maxWater}</span>
              </div>
              <div class="g2-hud-bar" title="食物">
                <div class="g2-hud-bar-fill fill-food" style="width:${pct(p.food, p.maxFood)}%"></div>
                <span class="g2-hud-bar-text">${Math.ceil(p.food)}/${p.maxFood}</span>
              </div>
            </div>
          </div>

          <div class="g2-hotbar-row">
            <div class="g2-offhand-wrap" title="副手槽（按 ${swapKeyLbl} 与当前主手快速切换）">
              ${this.renderSlotHtml({ loc: 'offHand' }, offItem, { keyLabel: swapKeyLbl })}
            </div>
            <div class="g2-hotbar-strip">${hotbarHtml}</div>
          </div>
        </div>

        <div class="g2-side-dur">
          <div class="g2-mini-stat"><span>主手</span><strong class="${mainItem && (mainItem.durability ?? 99) <= 4 ? 'low' : ''}">${fmtDur(mainItem)}</strong></div>
          <div class="g2-mini-stat"><span>副手</span><strong class="${offItem && (offItem.durability ?? 99) <= 4 ? 'low' : ''}">${fmtDur(offItem)}</strong></div>
          <div class="g2-mini-stat"><span>胸甲</span><strong class="${!armorItem || (armorItem.durability ?? 0) <= 3 ? 'low' : ''}">${fmtDur(armorItem)}</strong></div>
        </div>
      `;

      bottomHud.querySelectorAll<HTMLButtonElement>('[data-slot-loc="hotbar"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectHotbarSlot(this.state, Number(btn.dataset.slotIdx));
          this.syncHud();
        });
        btn.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          const res = useConsumableAtSlot(this.state, { loc: 'hotbar', index: Number(btn.dataset.slotIdx) });
          if (res.ok) {
            this.persist();
            this.syncHud();
          }
        });
      });

      bottomHud.querySelector('[data-slot-loc="offHand"]')?.addEventListener('click', () => {
        swapMainAndOffHand(this.state);
        this.persist();
        this.syncHud();
      });
    }
  }

  private renderSettingsModalHtml(): string {
    const s = this.settings;
    const actionRows: Array<{ field: Exclude<keyof Game2Keybindings, 'hotbar'>; label: string }> = [
      { field: 'moveUp', label: '向上移动' },
      { field: 'moveDown', label: '向下移动' },
      { field: 'moveLeft', label: '向左移动' },
      { field: 'moveRight', label: '向右移动' },
      { field: 'interact', label: '互动 / 睡觉 / 修门' },
      { field: 'swapHand', label: '切换主副手' },
      { field: 'openBag', label: '打开背包' },
      { field: 'pause', label: '暂停游戏' },
    ];

    const actionHtml = actionRows
      .map((row) => {
        const active = this.rebinding?.kind === 'action' && this.rebinding.field === row.field;
        return `
          <div class="g2-key-row">
            <span>${row.label}</span>
            <button class="g2-key-btn ${active ? 'listening' : ''}" data-rebind-action="${row.field}" data-rebind-label="${row.label}">
              ${active ? '请按键...' : formatKeyCodeLabel(s.keys[row.field])}
            </button>
          </div>
        `;
      })
      .join('');

    const hotbarHtml = s.keys.hotbar
      .map((code, idx) => {
        const active = this.rebinding?.kind === 'hotbar' && this.rebinding.index === idx;
        return `
          <div class="g2-key-row compact">
            <span>快捷栏 ${idx + 1}</span>
            <button class="g2-key-btn ${active ? 'listening' : ''}" data-rebind-hotbar="${idx}" data-rebind-label="快捷栏 ${idx + 1}">
              ${active ? '请按键...' : formatKeyCodeLabel(code)}
            </button>
          </div>
        `;
      })
      .join('');

    return `
      <div class="mc-backdrop" id="g2SettingsBackdrop">
        <div class="g2-panel-modal">
          <div class="mc-win-head">
            <div>
              <div class="mc-win-title">⚙️ 游戏设置</div>
              <div class="mc-win-sub">音量范围 1–100（默认 20） · 点击任意按键框即可自定义快捷键</div>
            </div>
            <button id="g2CloseSubModal" class="g2-btn">返回</button>
          </div>

          <div class="g2-settings-section">
            <div class="g2-sec-title">🔊 音频设置</div>
            <div class="g2-vol-row">
              <label for="g2SfxSlider">游戏音效 (SFX)</label>
              <input id="g2SfxSlider" type="range" min="1" max="100" value="${s.sfxVolume}" />
              <span class="g2-vol-val" id="g2SfxVal">${s.sfxMuted ? '静音' : `${s.sfxVolume}`}</span>
              <button id="g2SfxMuteBtn" class="g2-btn">${s.sfxMuted ? '🔇' : '🔊'}</button>
              <button id="g2SfxTestBtn" class="g2-btn">试听</button>
            </div>
            <div class="g2-vol-row">
              <label for="g2BgmSlider">背景音乐 (BGM)</label>
              <input id="g2BgmSlider" type="range" min="1" max="100" value="${s.bgmVolume}" />
              <span class="g2-vol-val" id="g2BgmVal">${s.bgmMuted ? '静音' : `${s.bgmVolume}`}</span>
              <button id="g2BgmMuteBtn" class="g2-btn">${s.bgmMuted ? '🔇' : '🎵'}</button>
            </div>
          </div>

          <div class="g2-settings-section">
            <div class="g2-sec-title">⌨️ 操作快捷键</div>
            <div class="g2-key-grid">${actionHtml}</div>
            <div class="g2-sec-title" style="margin-top:10px">🎒 快捷物品栏（1–9）</div>
            <div class="g2-key-grid hotbar">${hotbarHtml}</div>
          </div>

          <div class="g2-modal-actions">
            <button id="g2ResetSettingsBtn" class="g2-btn">↺ 恢复默认设置</button>
            <button id="g2DoneSettingsBtn" class="g2-btn primary">完成</button>
          </div>
        </div>
      </div>
    `;
  }

  private renderGuideModalHtml(): string {
    const k = this.settings.keys;
    const moveTxt = `${formatKeyCodeLabel(k.moveUp)}/${formatKeyCodeLabel(k.moveLeft)}/${formatKeyCodeLabel(k.moveDown)}/${formatKeyCodeLabel(k.moveRight)}`;
    const fKey = formatKeyCodeLabel(k.interact);
    const rKey = formatKeyCodeLabel(k.swapHand);
    const eKey = formatKeyCodeLabel(k.openBag);
    const pKey = formatKeyCodeLabel(k.pause);

    return `
      <div class="mc-backdrop" id="g2GuideBackdrop">
        <div class="g2-panel-modal">
          <div class="mc-win-head">
            <div>
              <div class="mc-win-title">📖 游戏说明 · 末日孤村生存指南</div>
              <div class="mc-win-sub">昼夜交替 · 搜刮物资 · 守护安全屋</div>
            </div>
            <button id="g2CloseSubModal" class="g2-btn">关闭</button>
          </div>

          <div class="g2-guide-body">
            <div class="g2-guide-card">
              <h4>1. 生存核心指标</h4>
              <p>随时关注底部的 <strong>生命、精神、水分、食物</strong> 四项状态：任意一项归零即生存失败。每昼夜各 10 分钟；白昼出门搜刮，入夜后丧尸刷新与索敌翻倍。</p>
            </div>
            <div class="g2-guide-card">
              <h4>2. 安全屋、储物箱与修门</h4>
              <p>回到安全屋后<strong>丧尸会立刻去仇恨并游荡</strong>，屋内持续回血但房门每分钟掉 1 点耐久。靠近床按 <strong>${fKey}</strong> 睡觉/起床，夜晚<strong>长按 ${fKey} 2 秒</strong>跳过黑夜。靠近右上角木箱按 <strong>${fKey}</strong> 打开 <strong>10×5（50格）储物箱</strong>。修理房门必须<strong>手持锤子</strong>并消耗 10 木材 + 10 石头 + 2 锤子耐久。</p>
            </div>
            <div class="g2-guide-card">
              <h4>3. 破损民房搜刮、采集与合成</h4>
              <p>村落分布有双开口无门的多房间破损民房（二室/三室/四室），玩家与丧尸均可自由进出；<strong>厨房每天有概率刷新食物或水，卧室有概率刷新护甲、武器、木斧、木镐及 1% 概率刷新锤子</strong>（次日清空重刷）。手持<strong>木斧</strong>砍树 3 下掉 10 木材，手持<strong>木镐</strong>挖石头 5 下掉 10 石头。按 <strong>${eKey}</strong> 打开 10×2 背包与 2×2 合成台（2~4 件同款武器/胸甲合成耐久 ×1.25）。</p>
            </div>
            <div class="g2-guide-card">
              <h4>4. 基础操作（可在「游戏设置」自定义）</h4>
              <p>移动：<strong>${moveTxt}</strong> ｜ 攻击：<strong>鼠标左键</strong> ｜ 吃喝/穿戴：<strong>鼠标右键</strong> ｜ 快捷栏：<strong>1~9</strong> ｜ 主副手切换：<strong>${rKey}</strong> ｜ 互动/睡觉/修门：<strong>${fKey}</strong> ｜ 背包：<strong>${eKey}</strong> ｜ 暂停：<strong>${pKey}</strong></p>
            </div>
          </div>

          <div class="g2-modal-actions">
            <button id="g2CloseGuideBtn" class="g2-btn primary">明白了</button>
          </div>
        </div>
      </div>
    `;
  }

  private renderConfirmResetModalHtml(): string {
    return `
      <div class="mc-backdrop" id="g2ConfirmResetBackdrop">
        <div class="g2-modal-card confirm-card">
          <h2>⚠️ 确认重新开始</h2>
          <p>重开将丢失当前进度，建议先进行存档，是否确认重开</p>
          <div class="g2-confirm-actions">
            <button id="g2CancelResetBtn" class="g2-btn">取消</button>
            <button id="g2ConfirmResetBtn" class="g2-btn danger-btn">确认重开</button>
          </div>
        </div>
      </div>
    `;
  }

  private renderSlotRowHtml(
    entry: Game2SaveSlotEntry | null,
    kind: 'auto' | 'manual',
    index: number,
    mode: 'load' | 'save'
  ): string {
    const label = kind === 'auto' ? `自动存档 ${index + 1}` : `手动存档 ${index + 1}`;
    const badge =
      kind === 'auto'
        ? index === 0 && entry
          ? '<span class="g2-slot-tag auto">最新</span>'
          : '<span class="g2-slot-tag auto">自动</span>'
        : '<span class="g2-slot-tag manual">手动</span>';

    if (!entry) {
      return `
        <div class="g2-save-slot empty">
          <div class="g2-save-slot-info">
            <div class="g2-save-slot-title">${label} ${badge}</div>
            <div class="g2-save-slot-meta">空存档槽</div>
          </div>
          <div class="g2-save-slot-actions">
            ${
              mode === 'save'
                ? `<button class="g2-btn primary" data-save-slot="${index}">💾 存入此槽</button>`
                : `<button class="g2-btn" disabled>空</button>`
            }
          </div>
        </div>
      `;
    }

    const confirmingOverwrite = mode === 'save' && this.pendingOverwriteSlot === index;
    return `
      <div class="g2-save-slot">
        <div class="g2-save-slot-info">
          <div class="g2-save-slot-title">${label} ${badge}</div>
          <div class="g2-save-slot-meta">
            第 <strong>${entry.day}</strong> 天 · ${entry.phase} ｜ 击杀 <strong>${entry.kills}</strong> ｜ 生命 ${entry.hp}/${entry.maxHp} ｜ 房门 ${entry.doorDurability}/${entry.doorMaxDurability}
          </div>
          <div class="g2-save-slot-time">存档时间：${entry.savedAt}</div>
        </div>
        <div class="g2-save-slot-actions">
          ${
            mode === 'load'
              ? `<button class="g2-btn primary" data-load-kind="${kind}" data-load-idx="${index}">▶️ 读取</button>
                 ${kind === 'manual' ? `<button class="g2-btn" data-del-slot="${index}" title="删除该手动存档">🗑️</button>` : ''}`
              : confirmingOverwrite
              ? `<button class="g2-btn danger-btn" data-confirm-overwrite="${index}">确认覆盖</button>
                 <button class="g2-btn" data-cancel-overwrite="1">取消</button>`
              : `<button class="g2-btn" data-overwrite-slot="${index}">📝 覆盖存档</button>`
          }
        </div>
      </div>
    `;
  }

  private renderLoadSlotsModalHtml(): string {
    const autoSlots = game2SaveStore.listAutoSlots();
    const manualSlots = game2SaveStore.listManualSlots();
    return `
      <div class="mc-backdrop" id="g2LoadSlotsBackdrop">
        <div class="g2-panel-modal">
          <div class="mc-win-head">
            <div>
              <div class="mc-win-title">📂 读取存档（共 7 个栏位）</div>
              <div class="mc-win-sub">2 个 10 分钟滚动自动存档位 + 5 个手动存档位</div>
            </div>
            <button id="g2CloseSubModal" class="g2-btn">返回</button>
          </div>

          <div class="g2-settings-section">
            <div class="g2-sec-title">🕒 自动存档位（每 10 分钟自动保存，保留最近 2 次）</div>
            <div class="g2-save-list">
              ${autoSlots.map((e, idx) => this.renderSlotRowHtml(e, 'auto', idx, 'load')).join('')}
            </div>
          </div>

          <div class="g2-settings-section">
            <div class="g2-sec-title">💾 手动存档位（5 格）</div>
            <div class="g2-save-list">
              ${manualSlots.map((e, idx) => this.renderSlotRowHtml(e, 'manual', idx, 'load')).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderSaveSlotsModalHtml(): string {
    const manualSlots = game2SaveStore.listManualSlots();
    const clk = formatCycleClock(this.state);
    return `
      <div class="mc-backdrop" id="g2SaveSlotsBackdrop">
        <div class="g2-panel-modal">
          <div class="mc-win-head">
            <div>
              <div class="mc-win-title">💾 手动存档（5 个栏位）</div>
              <div class="mc-win-sub">当前进度：第 ${this.state.day} 天 · ${clk.phase} · 击杀 ${this.state.kills} · 生命 ${Math.ceil(this.state.player.hp)}/${this.state.player.maxHp}</div>
            </div>
            <button id="g2CloseSubModal" class="g2-btn">返回游戏</button>
          </div>

          <div class="g2-settings-section">
            <div class="g2-sec-title">选择空存档槽存入，或覆盖已有手动存档</div>
            <div class="g2-save-list">
              ${manualSlots.map((e, idx) => this.renderSlotRowHtml(e, 'manual', idx, 'save')).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderMainMenuHtml(): string {
    const saved = game2SaveStore.loadSolo();
    const hasSave = saved.activeRun !== null;
    const subInfo = hasSave
      ? `上次未结束对局：第 ${saved.activeRun!.day} 天 · 击杀 ${saved.activeRun!.kills} 只丧尸`
      : '暂无进行中对局 · 点击「开始游戏」踏入末日新手村';

    return `
      <div class="g2-menu-backdrop">
        <div class="g2-menu-card">
          <div class="g2-menu-badge">POST-APOCALYPTIC SURVIVAL</div>
          <h1 class="g2-menu-title">末日孤村</h1>
          <div class="g2-menu-sub">Doomsday Village · 单人孤村生存</div>
          <div class="g2-menu-save-hint">${subInfo}</div>

          <div class="g2-menu-btns">
            <button id="g2MenuContinueBtn" class="g2-menu-btn primary" ${hasSave ? '' : 'disabled'}>▶️ 继续游戏</button>
            <button id="g2MenuStartBtn" class="g2-menu-btn">🎮 开始游戏</button>
            <button id="g2MenuLoadBtn" class="g2-menu-btn">📂 读取存档</button>
            <button id="g2MenuSettingsBtn" class="g2-menu-btn">⚙️ 游戏设置</button>
            <button id="g2MenuGuideBtn" class="g2-menu-btn">📖 游戏说明</button>
          </div>
        </div>
      </div>
    `;
  }

  private renderPauseMenuHtml(): string {
    return `
      <div class="mc-backdrop" id="g2PauseBackdrop">
        <div class="g2-menu-card pause-card">
          <h2 class="g2-pause-title">⏸️ 游戏已暂停</h2>
          <div class="g2-menu-sub">第 ${this.state.day} 天 · 击杀 ${this.state.kills} 只丧尸</div>
          <div class="g2-menu-btns">
            <button id="g2PauseResumeBtn" class="g2-menu-btn primary">▶️ 继续游戏</button>
            <button id="g2PauseSaveBtn" class="g2-menu-btn">💾 手动存档</button>
            <button id="g2PauseLoadBtn" class="g2-menu-btn">📂 读取存档</button>
            <button id="g2PauseSettingsBtn" class="g2-menu-btn">⚙️ 游戏设置</button>
            <button id="g2PauseGuideBtn" class="g2-menu-btn">📖 游戏说明</button>
            <button id="g2PauseMainMenuBtn" class="g2-menu-btn">🏠 返回主菜单</button>
          </div>
        </div>
      </div>
    `;
  }

  private syncModal(): void {
    const modalSlot = this.root.querySelector<HTMLElement>('#g2ModalSlot');
    if (!modalSlot) return;

    // Highest priority: Sub-modals (Settings / Guide / Confirm Reset)
    if (this.subModal === 'settings') {
      modalSlot.innerHTML = this.renderSettingsModalHtml();
      this.bindSettingsModalEvents(modalSlot);
      return;
    }
    if (this.subModal === 'guide') {
      modalSlot.innerHTML = this.renderGuideModalHtml();
      modalSlot.querySelector('#g2CloseSubModal')?.addEventListener('click', () => {
        this.subModal = 'none';
        this.syncModal();
      });
      modalSlot.querySelector('#g2CloseGuideBtn')?.addEventListener('click', () => {
        this.subModal = 'none';
        this.syncModal();
      });
      modalSlot.querySelector('#g2GuideBackdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) {
          this.subModal = 'none';
          this.syncModal();
        }
      });
      return;
    }
    if (this.subModal === 'confirm_reset') {
      modalSlot.innerHTML = this.renderConfirmResetModalHtml();
      modalSlot.querySelector('#g2CancelResetBtn')?.addEventListener('click', () => {
        this.subModal = 'none';
        this.syncModal();
      });
      modalSlot.querySelector('#g2ConfirmResetBtn')?.addEventListener('click', () => {
        this.startFreshGame();
      });
      modalSlot.querySelector('#g2ConfirmResetBackdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) {
          this.subModal = 'none';
          this.syncModal();
        }
      });
      return;
    }

    if (this.subModal === 'load_slots') {
      modalSlot.innerHTML = this.renderLoadSlotsModalHtml();
      const close = () => {
        this.subModal = 'none';
        this.syncModal();
      };
      modalSlot.querySelector('#g2CloseSubModal')?.addEventListener('click', close);
      modalSlot.querySelector('#g2LoadSlotsBackdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) close();
      });
      modalSlot.querySelectorAll<HTMLButtonElement>('[data-load-kind]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.dataset.loadKind as 'auto' | 'manual';
          const idx = Number(btn.dataset.loadIdx);
          this.loadFromSlot(kind, idx);
        });
      });
      modalSlot.querySelectorAll<HTMLButtonElement>('[data-del-slot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.delSlot);
          game2SaveStore.deleteManualSlot(idx);
          this.showToast(`🗑️ 已清空手动存档 ${idx + 1}`);
          this.syncModal();
        });
      });
      return;
    }

    if (this.subModal === 'save_slots') {
      modalSlot.innerHTML = this.renderSaveSlotsModalHtml();
      const close = () => {
        this.pendingOverwriteSlot = null;
        this.subModal = 'none';
        this.syncModal();
      };
      modalSlot.querySelector('#g2CloseSubModal')?.addEventListener('click', close);
      modalSlot.querySelector('#g2SaveSlotsBackdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) close();
      });
      modalSlot.querySelectorAll<HTMLButtonElement>('[data-save-slot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.saveSlot);
          game2SaveStore.saveManualSlot(idx, this.state, formatCycleClock(this.state).phase);
          this.persist();
          this.pendingOverwriteSlot = null;
          this.showToast(`💾 已存入手动存档 ${idx + 1}`);
          this.syncModal();
        });
      });
      modalSlot.querySelectorAll<HTMLButtonElement>('[data-overwrite-slot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.pendingOverwriteSlot = Number(btn.dataset.overwriteSlot);
          this.syncModal();
        });
      });
      modalSlot.querySelectorAll<HTMLButtonElement>('[data-confirm-overwrite]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.confirmOverwrite);
          game2SaveStore.saveManualSlot(idx, this.state, formatCycleClock(this.state).phase);
          this.persist();
          this.pendingOverwriteSlot = null;
          this.showToast(`💾 已覆盖手动存档 ${idx + 1}`);
          this.syncModal();
        });
      });
      modalSlot.querySelector('[data-cancel-overwrite]')?.addEventListener('click', () => {
        this.pendingOverwriteSlot = null;
        this.syncModal();
      });
      return;
    }

    // Main Menu
    if (this.screenMode === 'menu') {
      modalSlot.innerHTML = this.renderMainMenuHtml();
      modalSlot.querySelector('#g2MenuContinueBtn')?.addEventListener('click', () => this.continueGame());
      modalSlot.querySelector('#g2MenuStartBtn')?.addEventListener('click', () => this.requestReset('menu'));
      modalSlot.querySelector('#g2MenuLoadBtn')?.addEventListener('click', () => {
        this.subModal = 'load_slots';
        this.syncModal();
      });
      modalSlot.querySelector('#g2MenuSettingsBtn')?.addEventListener('click', () => {
        this.subModal = 'settings';
        this.syncModal();
      });
      modalSlot.querySelector('#g2MenuGuideBtn')?.addEventListener('click', () => {
        this.subModal = 'guide';
        this.syncModal();
      });
      return;
    }

    // Death screen
    if (this.state.status === 'dead') {
      modalSlot.innerHTML = `
        <div class="mc-backdrop">
          <div class="g2-modal-card">
            <h2>💀 你在末日孤村倒下了</h2>
            <p>
              死因：<strong>${this.state.deathReason}</strong><br/>
              存活天数：第 <strong>${this.state.day}</strong> 天 ｜ 击杀丧尸：<strong>${this.state.kills}</strong> 只
            </p>
            <div class="g2-confirm-actions" style="margin-top:14px">
              <button id="g2DeathMenuBtn" class="g2-btn">🏠 返回主菜单</button>
              <button id="g2RespawnBtn" class="g2-btn primary">🔄 重新开始生存</button>
            </div>
          </div>
        </div>
      `;
      modalSlot.querySelector('#g2RespawnBtn')?.addEventListener('click', () => this.startFreshGame());
      modalSlot.querySelector('#g2DeathMenuBtn')?.addEventListener('click', () => {
        game2SaveStore.clearSoloRun();
        this.screenMode = 'menu';
        this.paused = false;
        this.bagOpen = false;
        this.syncAllUi();
      });
      return;
    }

    // Pause Menu
    if (this.paused) {
      modalSlot.innerHTML = this.renderPauseMenuHtml();
      modalSlot.querySelector('#g2PauseResumeBtn')?.addEventListener('click', () => this.togglePause());
      modalSlot.querySelector('#g2PauseSaveBtn')?.addEventListener('click', () => {
        this.pendingOverwriteSlot = null;
        this.subModal = 'save_slots';
        this.syncModal();
      });
      modalSlot.querySelector('#g2PauseLoadBtn')?.addEventListener('click', () => {
        this.subModal = 'load_slots';
        this.syncModal();
      });
      modalSlot.querySelector('#g2PauseSettingsBtn')?.addEventListener('click', () => {
        this.subModal = 'settings';
        this.syncModal();
      });
      modalSlot.querySelector('#g2PauseGuideBtn')?.addEventListener('click', () => {
        this.subModal = 'guide';
        this.syncModal();
      });
      modalSlot.querySelector('#g2PauseMainMenuBtn')?.addEventListener('click', () => {
        // Returning to Main Menu saves ONLY to "继续游戏", NEVER triggers Auto-Save!
        this.persist();
        this.paused = false;
        this.bagOpen = false;
        this.chestOpen = false;
        this.screenMode = 'menu';
        this.syncAllUi();
      });
      return;
    }

    // Safe House Storage Chest Modal (10x5 = 50 slots + Player 10x2 Backpack + 10 Quick Slots)
    if (this.chestOpen) {
      const p = this.state.player;
      const swapKeyLbl = formatKeyCodeLabel(this.settings.keys.swapHand);
      const interactLbl = formatKeyCodeLabel(this.settings.keys.interact);

      const chestHtml = this.state.safeHouse.chest
        .map((st, idx) => this.renderSlotHtml({ loc: 'chest', index: idx }, st, { draggable: true }))
        .join('');

      const backpackHtml = p.backpack
        .map((st, idx) => this.renderSlotHtml({ loc: 'backpack', index: idx }, st, { draggable: true }))
        .join('');

      const hotbarHtml = p.hotbar
        .map((st, idx) =>
          this.renderSlotHtml({ loc: 'hotbar', index: idx }, st, {
            keyLabel: formatKeyCodeLabel(this.settings.keys.hotbar[idx]),
            selected: idx === p.selectedHotbarIndex,
            draggable: true,
          })
        )
        .join('');

      modalSlot.innerHTML = `
        <div class="mc-backdrop" id="mcChestBackdrop">
          <div class="mc-window chest-window">
            <div class="mc-win-head">
              <div>
                <div class="mc-win-title">📦 安全屋储物箱（10×5 = 50 格）</div>
                <div class="mc-win-sub">拖拽存取/合并 · Shift+左键或双击一键存入/取出 · ${interactLbl}/Esc 关闭</div>
              </div>
              <button id="mcChestCloseBtn" class="g2-btn">关闭 (${interactLbl})</button>
            </div>

            <div class="mc-section-lbl"><span>储物箱（10×5）</span><span>安全存储，不随天数刷新清空</span></div>
            <div class="mc-chest-grid">${chestHtml}</div>

            <div class="mc-section-lbl"><span>主背包（10×2 = 20 格）</span></div>
            <div class="mc-backpack-grid">${backpackHtml}</div>

            <div class="mc-section-lbl"><span>快捷物品栏（副手 ${swapKeyLbl} + 1~9 共 10 格）</span></div>
            <div class="mc-hotbar-modal-grid">
              ${this.renderSlotHtml({ loc: 'offHand' }, p.equipment.offHand, { keyLabel: swapKeyLbl, draggable: true })}
              ${hotbarHtml}
            </div>
          </div>
        </div>
      `;

      modalSlot.querySelector('#mcChestCloseBtn')?.addEventListener('click', () => this.toggleChest());
      modalSlot.querySelector('#mcChestBackdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) this.toggleChest();
      });

      this.bindInventorySlots(modalSlot, true);
      return;
    }

    // Backpack Modal (10x2 main bag + 10-slot quickbar [R + 1..9])
    if (!this.bagOpen) {
      modalSlot.innerHTML = '';
      return;
    }

    const p = this.state.player;
    const mainItem = getActiveMainHandItem(p);
    const hasArmor = p.equipment.chestArmor !== null && (p.equipment.chestArmor.durability ?? 0) > 0;
    const hasKnife = mainItem !== null && mainItem.itemId === 'white_knife' && (mainItem.durability ?? 0) > 0;
    const craftPreview = evaluateCraftGrid(p.craftGrid);
    const swapKeyLbl = formatKeyCodeLabel(this.settings.keys.swapHand);
    const bagKeyLbl = formatKeyCodeLabel(this.settings.keys.openBag);

    const craftGridHtml = p.craftGrid
      .map((st, idx) => this.renderSlotHtml({ loc: 'craft', index: idx }, st, { draggable: true }))
      .join('');

    const backpackHtml = p.backpack
      .map((st, idx) => this.renderSlotHtml({ loc: 'backpack', index: idx }, st, { draggable: true }))
      .join('');

    const hotbarHtml = p.hotbar
      .map((st, idx) =>
        this.renderSlotHtml({ loc: 'hotbar', index: idx }, st, {
          keyLabel: formatKeyCodeLabel(this.settings.keys.hotbar[idx]),
          selected: idx === p.selectedHotbarIndex,
          draggable: true,
        })
      )
      .join('');

    modalSlot.innerHTML = `
      <div class="mc-backdrop" id="mcBackdrop">
        <div class="mc-window">
          <div class="mc-win-head">
            <div>
              <div class="mc-win-title">🎒 幸存者背包与 2×2 合成</div>
              <div class="mc-win-sub">拖拽交换/合并 · Shift+左键或双击快捷切换 · 右键吃喝/穿戴 · ${bagKeyLbl}/Esc 关闭</div>
            </div>
            <button id="mcCloseBtn" class="g2-btn">关闭 (${bagKeyLbl})</button>
          </div>

          <div class="mc-top-area">
            <div class="mc-equip-area">
              <div class="mc-equip-col">
                <span class="mc-win-sub">胸甲</span>
                ${this.renderSlotHtml({ loc: 'chestArmor' }, p.equipment.chestArmor, { keyLabel: '甲', draggable: true })}
              </div>
              <div class="mc-doll-box">
                ${renderSurvivorPaperDollSvg(hasArmor, hasKnife)}
              </div>
              <div class="mc-equip-col">
                <span class="mc-win-sub">副手 (${swapKeyLbl})</span>
                ${this.renderSlotHtml({ loc: 'offHand' }, p.equipment.offHand, { keyLabel: swapKeyLbl, draggable: true })}
              </div>
            </div>

            <div class="mc-craft-area">
              <span class="mc-win-sub">2×2 同款装备/武器合成（2~4件总耐久 ×1.25）</span>
              <div class="mc-craft-row">
                <div class="mc-craft-grid">${craftGridHtml}</div>
                <span class="mc-craft-arrow">➔</span>
                <button id="mcCraftOutputBtn" class="mc-slot mc-craft-output" title="${craftPreview ? `点击合成：${ITEM_META[craftPreview.itemId].name}（耐久 ${craftPreview.durability}/${craftPreview.maxDurability}）` : '放入 2~4 件同款武器或胸甲'}">
                  ${
                    craftPreview
                      ? `<div class="mc-slot-svg">${ITEM_SVG[craftPreview.itemId]}</div>
                         <span class="mc-slot-count" style="color:#fef08a">${craftPreview.durability}</span>`
                      : `<span class="mc-win-sub">成品</span>`
                  }
                </button>
              </div>
            </div>
          </div>

          <div class="mc-section-lbl"><span>主背包（10×2 = 20 格）</span><span>同款堆叠上限 20 · 武器/胸甲单格 1 件</span></div>
          <div class="mc-backpack-grid">${backpackHtml}</div>

          <div class="mc-section-lbl"><span>快捷物品栏（副手 ${swapKeyLbl} + 1~9 共 10 格）</span></div>
          <div class="mc-hotbar-modal-grid">
            ${this.renderSlotHtml({ loc: 'offHand' }, p.equipment.offHand, { keyLabel: swapKeyLbl, draggable: true })}
            ${hotbarHtml}
          </div>
        </div>
      </div>
    `;

    modalSlot.querySelector('#mcCloseBtn')?.addEventListener('click', () => this.toggleBackpack());
    modalSlot.querySelector('#mcBackdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.toggleBackpack();
    });

    modalSlot.querySelector('#mcCraftOutputBtn')?.addEventListener('click', () => {
      const res = claimCraftOutput(this.state);
      if (res.message) this.showToast(res.message);
      this.persist();
      this.syncModal();
      this.syncHud();
    });

    this.bindInventorySlots(modalSlot, false);
  }

  private bindInventorySlots(modalSlot: HTMLElement, preferChest: boolean): void {
    modalSlot.querySelectorAll<HTMLButtonElement>('.mc-slot[data-slot-loc]').forEach((btn) => {
      const addr = parseSlotDataset(btn);
      if (!addr) return;

      btn.addEventListener('dragstart', (e) => {
        this.dragSource = addr;
        e.dataTransfer?.setData('text/plain', slotKey(addr));
      });

      btn.addEventListener('dragover', (e) => {
        e.preventDefault();
        btn.classList.add('drag-over');
      });

      btn.addEventListener('dragleave', () => {
        btn.classList.remove('drag-over');
      });

      btn.addEventListener('drop', (e) => {
        e.preventDefault();
        btn.classList.remove('drag-over');
        if (!this.dragSource) return;
        const res = moveOrSwapSlots(this.state, this.dragSource, addr);
        this.dragSource = null;
        if (res.message) this.showToast(res.message);
        this.persist();
        this.syncModal();
        this.syncHud();
      });

      btn.addEventListener('click', (e) => {
        if (e.shiftKey) {
          const res = quickTransferSlot(this.state, addr, preferChest);
          if (res.message) this.showToast(res.message);
          this.persist();
          this.syncModal();
          this.syncHud();
        }
      });

      btn.addEventListener('dblclick', () => {
        const res = quickTransferSlot(this.state, addr, preferChest);
        if (res.message) this.showToast(res.message);
        this.persist();
        this.syncModal();
        this.syncHud();
      });

      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const res = useConsumableAtSlot(this.state, addr);
        if (res.ok) {
          this.persist();
          this.syncModal();
          this.syncHud();
        }
      });
    });
  }

  private bindSettingsModalEvents(modalSlot: HTMLElement): void {
    const closeSettings = () => {
      this.rebinding = null;
      this.subModal = 'none';
      this.syncAllUi();
    };
    modalSlot.querySelector('#g2CloseSubModal')?.addEventListener('click', closeSettings);
    modalSlot.querySelector('#g2DoneSettingsBtn')?.addEventListener('click', closeSettings);
    modalSlot.querySelector('#g2SettingsBackdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeSettings();
    });

    const sfxSlider = modalSlot.querySelector<HTMLInputElement>('#g2SfxSlider');
    const bgmSlider = modalSlot.querySelector<HTMLInputElement>('#g2BgmSlider');
    const sfxVal = modalSlot.querySelector<HTMLElement>('#g2SfxVal');
    const bgmVal = modalSlot.querySelector<HTMLElement>('#g2BgmVal');

    sfxSlider?.addEventListener('input', () => {
      this.settings.sfxVolume = Number(sfxSlider.value);
      this.settings.sfxMuted = false;
      soundEngine.setVolumes(
        this.settings.sfxVolume,
        this.settings.bgmVolume,
        this.settings.sfxMuted,
        this.settings.bgmMuted
      );
      game2SaveStore.saveSettings(this.settings);
      if (sfxVal) sfxVal.textContent = String(this.settings.sfxVolume);
    });

    bgmSlider?.addEventListener('input', () => {
      this.settings.bgmVolume = Number(bgmSlider.value);
      this.settings.bgmMuted = false;
      soundEngine.setVolumes(
        this.settings.sfxVolume,
        this.settings.bgmVolume,
        this.settings.sfxMuted,
        this.settings.bgmMuted
      );
      game2SaveStore.saveSettings(this.settings);
      if (bgmVal) bgmVal.textContent = String(this.settings.bgmVolume);
    });

    modalSlot.querySelector('#g2SfxMuteBtn')?.addEventListener('click', () => {
      this.settings.sfxMuted = !this.settings.sfxMuted;
      soundEngine.setVolumes(
        this.settings.sfxVolume,
        this.settings.bgmVolume,
        this.settings.sfxMuted,
        this.settings.bgmMuted
      );
      game2SaveStore.saveSettings(this.settings);
      this.syncModal();
    });

    modalSlot.querySelector('#g2BgmMuteBtn')?.addEventListener('click', () => {
      this.settings.bgmMuted = !this.settings.bgmMuted;
      soundEngine.setVolumes(
        this.settings.sfxVolume,
        this.settings.bgmVolume,
        this.settings.sfxMuted,
        this.settings.bgmMuted
      );
      game2SaveStore.saveSettings(this.settings);
      this.syncModal();
    });

    modalSlot.querySelector('#g2SfxTestBtn')?.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.play('knife_swing');
      window.setTimeout(() => soundEngine.play('hit_impact'), 120);
    });

    modalSlot.querySelector('#g2ResetSettingsBtn')?.addEventListener('click', () => {
      this.rebinding = null;
      this.settings = game2SaveStore.resetSettings();
      soundEngine.setVolumes(
        this.settings.sfxVolume,
        this.settings.bgmVolume,
        this.settings.sfxMuted,
        this.settings.bgmMuted
      );
      this.showToast('↺ 已恢复默认快捷键与音量 (20)');
      this.syncAllUi();
    });

    modalSlot.querySelectorAll<HTMLButtonElement>('[data-rebind-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const field = btn.dataset.rebindAction as Exclude<keyof Game2Keybindings, 'hotbar'>;
        const label = btn.dataset.rebindLabel ?? field;
        this.rebinding = { kind: 'action', field, label };
        this.syncModal();
      });
    });

    modalSlot.querySelectorAll<HTMLButtonElement>('[data-rebind-hotbar]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const index = Number(btn.dataset.rebindHotbar);
        const label = btn.dataset.rebindLabel ?? `快捷栏 ${index + 1}`;
        this.rebinding = { kind: 'hotbar', index, label };
        this.syncModal();
      });
    });
  }
}
