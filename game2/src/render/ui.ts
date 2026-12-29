import { soundEngine } from '../audio/soundEngine';
import {
  Game2CoopSession,
  Game2LobbyBrowser,
  generateRandom5DigitCode,
  MAX_COOP_PLAYERS,
  type CompactWorldTick,
  type LobbyRoomEntry,
} from '../coop/net';
import {
  GAME2_DISPLAY_VERSION,
  isGame2TunerConnected,
  startGame2TunerBridge,
} from '../core/config';
import {
  autoFillWorkbenchRecipe,
  canAffordRecipe,
  CRAFT_RECIPES,
  evaluateCraftGrid,
  evaluateCraftingGrid,
  getRecipesForBenchTier,
  getRecipeTotalMaterialCost,
  type CraftRecipeDef,
} from '../core/crafting';
import {
  applyDirectZombieBiteToLocalPlayer,
  applyGame2LiveCheat,
  applyRemotePlayerAttack,
  CAMPFIRE_COOK_ITEM_SEC,
  canReinforceDoor,
  canRepairDoor,
  claimCraftingGridOutput,
  claimCraftOutput,
  confirmSkipNightHold,
  createNewGame2State,
  drainPendingSounds,
  findNearbyBed,
  findNearbyCampfire,
  findNearbyWorkbench,
  formatCycleClock,
  getPlayerEffectiveAtk,
  getPlayerEffectiveDef,
  hasActiveHammer,
  isNightTime,
  isPlayerNearChest,
  isPlayerNearDoor,
  mountStonePotOnCampfire,
  moveOrSwapSlots,
  pickupWorkbench,
  placeActiveCampfire,
  placeActiveWorkbench,
  quickTransferSlot,
  reinforceSafeHouseDoor,
  repairSafeHouseDoor,
  respawnPlayerInSafeHouse,
  returnCraftGridToInventory,
  selectHotbarSlot,
  splitSlotStack,
  startSleepingOnBed,
  stepGame2,
  swapMainAndOffHand,
  triggerPlayerAttack,
  useConsumableAtSlot,
  wakeUpFromBed,
  type InputState,
  type SlotAddress,
} from '../core/engine';
import {
  addItemToInventory,
  createItemStack,
  getActiveMainHandItem,
  getCookedItemForInput,
  getMaxStackForItem,
  getToolEfficiency,
  getToolKind,
  getWorkbenchTierForItem,
  ITEM_META,
} from '../core/items';
import {
  BOIL_WATER_QUEST_TITLE,
  BOIL_WATER_STAGES,
  getCurrentBoilWaterStage,
  getCurrentMainQuestStage,
  MAIN_QUEST_TITLE,
  mergeSharedMainQuestStage,
  REINFORCE_GATE_STAGES,
} from '../core/quests';
import type { Game2State, ItemStack, PlacedCampfire, PlacedWorkbench, RemotePlayerState } from '../core/types';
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
type SubModal = 'none' | 'settings' | 'guide' | 'confirm_reset' | 'load_slots' | 'save_slots' | 'coop_lobby';
type RebindTarget =
  | { kind: 'action'; field: Exclude<keyof Game2Keybindings, 'hotbar'>; label: string }
  | { kind: 'hotbar'; index: number; label: string };

type ExtendedSlotAddress =
  | SlotAddress
  | { loc: 'bench'; index: number }
  | { loc: 'cfInput'; index: number }
  | { loc: 'cfFuel' }
  | { loc: 'cfOutput'; index: number };

const HOLD_SKIP_NIGHT_SEC = 2.0;
const HOLD_PICKUP_BENCH_SEC = 1.2;
const HOLD_REINFORCE_DOOR_SEC = 1.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * 19; // r=19 => ~119.38

const NICKNAME_STORAGE_KEY = 'muxin_game2::player_nickname';

function parseSlotDataset(el: HTMLElement): ExtendedSlotAddress | null {
  const loc = el.dataset.slotLoc;
  if (loc === 'hotbar') return { loc: 'hotbar', index: Number(el.dataset.slotIdx) };
  if (loc === 'backpack') return { loc: 'backpack', index: Number(el.dataset.slotIdx) };
  if (loc === 'craft') return { loc: 'craft', index: Number(el.dataset.slotIdx) };
  if (loc === 'chest') return { loc: 'chest', index: Number(el.dataset.slotIdx) };
  if (loc === 'bench') return { loc: 'bench', index: Number(el.dataset.slotIdx) };
  if (loc === 'cfInput') return { loc: 'cfInput', index: Number(el.dataset.slotIdx) };
  if (loc === 'cfFuel') return { loc: 'cfFuel' };
  if (loc === 'cfOutput') return { loc: 'cfOutput', index: Number(el.dataset.slotIdx) };
  if (loc === 'offHand') return { loc: 'offHand' };
  if (loc === 'chestArmor') return { loc: 'chestArmor' };
  return null;
}

function slotKey(addr: ExtendedSlotAddress): string {
  return 'index' in addr ? `${addr.loc}:${addr.index}` : addr.loc;
}

function makeCircularRingSvg(progress01: number, sleeping: boolean): string {
  const clamped = Math.max(0, Math.min(1, progress01));
  const offset = RING_CIRCUMFERENCE * (1 - clamped);
  return `
    <svg class="g2-hold-ring-svg" viewBox="0 0 46 46" style="display:${clamped > 0.01 ? 'block' : 'none'}">
      <circle class="g2-hold-ring-bg" cx="23" cy="23" r="19" />
      <circle class="g2-hold-ring-fg ${sleeping ? 'sleeping' : ''}" cx="23" cy="23" r="19"
        stroke-dasharray="${RING_CIRCUMFERENCE.toFixed(2)}"
        stroke-dashoffset="${offset.toFixed(2)}" />
    </svg>
  `;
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
  private activeBenchId: string | null = null;
  private activeCampfireId: string | null = null;
  private lastCampfireItemsKey = '';
  private benchGrid: Array<ItemStack | null> = [];
  private subModal: SubModal = 'none';
  private rebinding: RebindTarget | null = null;

  private dragSource: ExtendedSlotAddress | null = null;
  private lastWorldOverlayKey = '';
  private questCollapsed = false;
  private lastQuestUiKey = '';
  private lastSyncedGuestQuestStage = 0;
  private lastSyncedGuestBoilStage = 0;
  private toastText = '';
  private toastTimer: number | null = null;

  // Hold-F state (Bed 2.0s skip-night / Workbench 1.2s pickup / Safe House Door 1.5s reinforce!)
  private interactHoldMode: 'none' | 'sleep' | 'bench' | 'door' = 'none';
  private interactHoldTargetId = '';
  private interactHoldSec = 0;
  private interactHoldRawSec = 0;
  private interactHoldTriggered = false;

  // Multiplayer Co-op state
  private coopSession: Game2CoopSession | null = null;
  private lobbyBrowser: Game2LobbyBrowser | null = null;
  private lobbyRooms: LobbyRoomEntry[] = [];
  private lobbyBusyMsg = '';
  private playerNickname = '幸存者';
  private createRoomCode = generateRandom5DigitCode();
  private joinRoomCodeInput = '';

  constructor(root: HTMLElement) {
    this.root = root;
    this.settings = game2SaveStore.loadSettings();
    try {
      const savedName = window.localStorage.getItem(NICKNAME_STORAGE_KEY);
      if (savedName) this.playerNickname = savedName;
    } catch {
      // ignore
    }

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
    }, 2800);
    this.syncHud();
  }

  private isCoopHost(): boolean {
    return this.coopSession?.role === 'host';
  }

  private isCoopGuest(): boolean {
    return this.coopSession?.role === 'guest';
  }

  private persist(): void {
    if (this.coopSession) {
      // Co-op saves live strictly in Host's isolated Co-op namespace!
      if (this.isCoopHost()) {
        const slotId = `room_${this.coopSession.roomCode}`;
        game2SaveStore.saveCoop({
          slotId,
          slotName: `联机房间 ${this.coopSession.roomCode}（${this.playerNickname}）`,
          bestDay: this.state.day,
          updatedAt: new Date().toLocaleString(),
          activeRun: this.state.status !== 'gameover' ? this.state : null,
        });
      }
      return;
    }

    const prev = game2SaveStore.loadSolo();
    game2SaveStore.saveSolo({
      bestDay: Math.max(prev.bestDay, this.state.day),
      bestKills: Math.max(prev.bestKills, this.state.kills),
      updatedAt: new Date().toLocaleString(),
      activeRun: this.state.status !== 'gameover' ? this.state : null,
    });
  }

  private isGameplayActive(): boolean {
    return (
      this.screenMode === 'playing' &&
      !this.paused &&
      !this.bagOpen &&
      !this.chestOpen &&
      this.activeBenchId === null &&
      this.activeCampfireId === null &&
      this.subModal === 'none' &&
      this.state.status === 'playing'
    );
  }

  private clearMovementInput(): void {
    this.input = { up: false, down: false, left: false, right: false };
    this.interactHoldMode = 'none';
    this.interactHoldTargetId = '';
    this.interactHoldSec = 0;
    this.interactHoldRawSec = 0;
    this.interactHoldTriggered = false;
  }

  private closeAllOverlays(): void {
    if (this.bagOpen) {
      returnCraftGridToInventory(this.state);
      this.bagOpen = false;
    }
    if (this.activeBenchId !== null) {
      this.returnBenchGridToInventory();
      this.activeBenchId = null;
    }
    this.activeCampfireId = null;
    this.chestOpen = false;
    this.dragSource = null;
  }

  private stopCoopSession(saveHostFirst: boolean): void {
    if (!this.coopSession) return;
    if (saveHostFirst && this.isCoopHost()) {
      this.persist();
    }
    this.coopSession.stop();
    this.coopSession = null;
  }

  private stopLobbyBrowser(): void {
    this.lobbyBrowser?.stop();
    this.lobbyBrowser = null;
    this.lobbyBusyMsg = '';
  }

  private startFreshGame(): void {
    this.unlockAudio();
    this.stopCoopSession(false);
    this.stopLobbyBrowser();
    this.closeAllOverlays();
    game2SaveStore.clearSoloRun();
    this.state = createNewGame2State(undefined, 'solo');
    this.screenMode = 'playing';
    this.paused = false;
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
    this.stopCoopSession(false);
    this.stopLobbyBrowser();
    this.closeAllOverlays();
    this.state = loaded;
    this.screenMode = 'playing';
    this.paused = false;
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
    this.stopCoopSession(false);
    this.stopLobbyBrowser();
    this.closeAllOverlays();
    const saved = game2SaveStore.loadSolo();
    if (saved.activeRun) {
      this.state = saved.activeRun;
    }
    this.screenMode = 'playing';
    this.paused = false;
    this.subModal = 'none';
    this.rebinding = null;
    this.pendingOverwriteSlot = null;
    this.clearMovementInput();
    this.syncAllUi();
  }

  private requestReset(origin: 'menu' | 'ingame'): void {
    this.unlockAudio();
    if (this.coopSession) {
      this.showToast('🌐 联机模式中请通过「暂停 → 返回主菜单」退出并保存房间');
      return;
    }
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
    if (this.screenMode !== 'playing' || this.state.status === 'gameover') return;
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
      if (this.bagOpen) {
        returnCraftGridToInventory(this.state);
        this.bagOpen = false;
      }
      if (this.activeBenchId !== null) {
        this.returnBenchGridToInventory();
        this.activeBenchId = null;
      }
      soundEngine.play('chest_open');
      this.clearMovementInput();
    } else {
      soundEngine.play('chest_close');
      this.dragSource = null;
      if (this.coopSession) {
        this.coopSession.sendChestSync(this.state.safeHouse.chest);
      }
    }
    this.syncModal();
    this.syncHud();
  }

  private openWorkbenchModal(wb: PlacedWorkbench): void {
    if (this.screenMode !== 'playing' || this.paused || this.subModal !== 'none' || this.state.status !== 'playing') {
      return;
    }
    this.unlockAudio();
    if (this.bagOpen) {
      returnCraftGridToInventory(this.state);
      this.bagOpen = false;
    }
    this.chestOpen = false;
    const dim = wb.tier === 3 ? 5 : 3;
    this.activeBenchId = wb.id;
    this.benchGrid = Array.from({ length: dim * dim }, () => null);
    this.dragSource = null;
    this.clearMovementInput();
    soundEngine.play('bag_open');
    this.syncModal();
    this.syncHud();
  }

  private closeWorkbenchModal(): void {
    if (this.activeBenchId === null) return;
    this.returnBenchGridToInventory();
    this.activeBenchId = null;
    this.benchGrid = [];
    this.dragSource = null;
    soundEngine.play('bag_close');
    this.persist();
    this.syncModal();
    this.syncHud();
  }

  private returnBenchGridToInventory(): void {
    const p = this.state.player;
    for (let i = 0; i < this.benchGrid.length; i++) {
      const st = this.benchGrid[i];
      if (!st) continue;
      if (!addItemToInventory(p, st)) {
        this.state.drops.push({
          id: `wb_ret_${this.state.nextId++}`,
          x: p.x,
          y: p.y,
          item: st,
          ageSec: 0,
          source: 'harvest',
        });
      }
      this.benchGrid[i] = null;
    }
  }

  private openCampfireModal(cf: PlacedCampfire): void {
    if (this.screenMode !== 'playing' || this.paused || this.subModal !== 'none' || this.state.status !== 'playing') {
      return;
    }
    this.unlockAudio();
    if (this.bagOpen) {
      returnCraftGridToInventory(this.state);
      this.bagOpen = false;
    }
    if (this.activeBenchId !== null) {
      this.returnBenchGridToInventory();
      this.activeBenchId = null;
    }
    this.chestOpen = false;
    this.activeCampfireId = cf.id;
    this.lastCampfireItemsKey = '';
    this.dragSource = null;
    this.clearMovementInput();
    soundEngine.play('bag_open');
    this.syncModal();
    this.syncHud();
  }

  private closeCampfireModal(): void {
    if (this.activeCampfireId === null) return;
    const cf = this.state.campfires.find((c) => c.id === this.activeCampfireId);
    if (cf && this.coopSession) this.coopSession.sendCampfireSync(cf);
    this.activeCampfireId = null;
    this.lastCampfireItemsKey = '';
    this.dragSource = null;
    soundEngine.play('bag_close');
    this.persist();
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
    if (this.activeBenchId !== null) {
      this.closeWorkbenchModal();
      return;
    }
    if (this.activeCampfireId !== null) {
      this.closeCampfireModal();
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

  // ==================== MULTIPLAYER CO-OP LOBBY & SYNC ====================

  private openCoopLobby(): void {
    this.unlockAudio();
    this.subModal = 'coop_lobby';
    this.lobbyBusyMsg = '';
    if (!this.createRoomCode) this.createRoomCode = generateRandom5DigitCode();
    this.stopLobbyBrowser();
    this.lobbyBrowser = new Game2LobbyBrowser((rooms) => {
      this.lobbyRooms = rooms;
      if (this.subModal === 'coop_lobby') {
        this.refreshLobbyRoomListDom();
      }
    });
    void this.lobbyBrowser.start();
    this.syncModal();
  }

  private buildLocalRemotePose(): RemotePlayerState {
    const p = this.state.player;
    const main = getActiveMainHandItem(p);
    return {
      id: this.coopSession?.localId ?? 'local',
      name: this.playerNickname,
      x: Math.round(p.x),
      y: Math.round(p.y),
      facingAngle: Number(p.facingAngle.toFixed(2)),
      isMoving: p.isMoving,
      walkPhase: Number(p.walkPhase.toFixed(2)),
      isSleeping: p.isSleeping,
      skipNightConfirmed: p.skipNightConfirmed,
      inSafeZone: p.inSafeZone,
      alive: this.state.status === 'playing',
      hp: Math.ceil(p.hp),
      maxHp: p.maxHp,
      hasArmor: p.equipment.chestArmor !== null && (p.equipment.chestArmor.durability ?? 0) > 0,
      heldItemId: main ? main.itemId : null,
      slashAnimSec: Number(p.slashAnimSec.toFixed(2)),
      slashAngle: Number(p.slashAngle.toFixed(2)),
    };
  }

  private makeCoopHandlers(role: 'host' | 'guest') {
    return {
      getState: () => this.state,
      getLocalPose: () => this.buildLocalRemotePose(),
      getPhaseLabel: () => formatCycleClock(this.state).phase,
      onGuestSnapshot: (snapshot: Game2State, hostId: string) => {
        const sh = snapshot.safeHouse;
        const fresh = createNewGame2State(snapshot.seed, 'coop');
        snapshot.player = fresh.player;
        snapshot.player.x = sh.x + sh.w / 2 + 24;
        snapshot.player.y = sh.y + sh.h / 2 + 20;
        snapshot.player.inSafeZone = true;
        snapshot.status = sh.durability <= 0 ? 'gameover' : 'playing';
        snapshot.remotePlayers = (snapshot.remotePlayers ?? []).filter(
          (rp) => rp.id !== this.coopSession?.localId
        );
        if (!snapshot.remotePlayers.some((rp) => rp.id === hostId)) {
          snapshot.remotePlayers.push({
            id: hostId,
            name: '房主',
            x: sh.x + sh.w / 2,
            y: sh.y + sh.h / 2,
            facingAngle: 0,
            isMoving: false,
            walkPhase: 0,
            isSleeping: false,
            skipNightConfirmed: false,
            inSafeZone: true,
            alive: true,
            hp: 100,
            maxHp: 100,
            hasArmor: true,
            heldItemId: 'white_knife',
            slashAnimSec: 0,
            slashAngle: 0,
          });
        }
        this.state = snapshot;
      },
      onGuestWorldTick: (tick: CompactWorldTick) => {
        if (role !== 'guest') return;
        const s = this.state;
        s.day = tick.day;
        s.timeInCycleSec = tick.timeInCycleSec;
        s.kills = tick.kills;
        s.coopPartySize = tick.coopPartySize;
        s.coopSkipReadyCount = tick.coopSkipReadyCount;
        s.safeHouse.durability = tick.doorDurability;
        s.safeHouse.maxDurability = tick.doorMaxDurability;
        s.safeHouse.reinforced = tick.doorReinforced;
        if (typeof tick.mainQuestStage === 'number') {
          mergeSharedMainQuestStage(s, tick.mainQuestStage, tick.boilWaterQuestStage);
        }
        if (!this.chestOpen) {
          s.safeHouse.chest = tick.chest;
        }
        s.workbenches = tick.workbenches;
        if (Array.isArray(tick.campfires)) {
          s.campfires = tick.campfires;
        }
        s.drops = tick.drops;
        s.zombies = tick.zombies.map((tz) => ({
          ...tz,
          atk: 10,
          def: 5,
          agility: 5,
          attackCooldownSec: 0,
          wanderAngle: tz.facingAngle,
          wanderTimerSec: 1,
          knockVx: 0,
          knockVy: 0,
        }));
        const aliveObsSet = new Set(tick.obstacleIds);
        s.obstacles = s.obstacles.filter(
          (o) => (o.kind !== 'tree' && o.kind !== 'rock' && o.kind !== 'car') || aliveObsSet.has(o.id)
        );
        s.remotePlayers = tick.players.filter((rp) => rp.id !== this.coopSession?.localId);
        if (tick.status === 'gameover' || tick.doorDurability <= 0) {
          s.status = 'gameover';
          s.deathReason = tick.deathReason || '安全区大门已被破坏，丧尸涌入安全区，游戏结束！';
          this.syncModal();
        }
      },
      onGuestBitten: (atk: number) => {
        applyDirectZombieBiteToLocalPlayer(this.state, atk);
        this.flushPendingSounds();
        this.syncHud();
        if (this.state.status === 'dead') this.syncModal();
      },
      onGuestAttackReceived: (payload: {
        senderId: string;
        x: number;
        y: number;
        targetX: number;
        targetY: number;
        atk: number;
        hasWeapon: boolean;
        toolKind: 'axe' | 'pickaxe' | 'hammer' | null;
        toolEff: number;
      }) => {
        if (role !== 'host') return;
        applyRemotePlayerAttack(
          this.state,
          payload.senderId,
          payload.x,
          payload.y,
          payload.targetX,
          payload.targetY,
          payload.atk,
          payload.hasWeapon,
          payload.toolKind,
          payload.toolEff
        );
      },
      onGuestDropPickup: (dropId: string) => {
        if (role !== 'host') return;
        this.state.drops = this.state.drops.filter((d) => d.id !== dropId);
      },
      onGuestBenchPlace: (wb: PlacedWorkbench) => {
        if (role !== 'host') return;
        if (!this.state.workbenches.some((w) => w.id === wb.id)) {
          this.state.workbenches.push(wb);
        }
      },
      onGuestBenchPickup: (benchId: string) => {
        if (role !== 'host') return;
        this.state.workbenches = this.state.workbenches.filter((w) => w.id !== benchId);
      },
      onGuestCampfirePlace: (cf: PlacedCampfire) => {
        if (role !== 'host') return;
        if (!this.state.campfires.some((c) => c.id === cf.id)) {
          this.state.campfires.push(cf);
        }
      },
      onGuestCampfireSync: (cf: PlacedCampfire) => {
        if (role !== 'host') return;
        const idx = this.state.campfires.findIndex((c) => c.id === cf.id);
        if (idx >= 0) this.state.campfires[idx] = cf;
        else this.state.campfires.push(cf);
      },
      onGuestDoorRepair: (delta: number) => {
        if (role !== 'host') return;
        this.state.safeHouse.durability = Math.min(
          this.state.safeHouse.maxDurability,
          this.state.safeHouse.durability + delta
        );
      },
      onGuestDoorReinforce: () => {
        if (role !== 'host') return;
        this.state.safeHouse.reinforced = true;
        this.state.safeHouse.drainAccumSec = 0;
      },
      onGuestQuestStage: (reinforceStage: number, boilStage: number) => {
        if (role !== 'host') return;
        mergeSharedMainQuestStage(this.state, reinforceStage, boilStage);
      },
      onGuestChestSync: (chest: Array<ItemStack | null>) => {
        if (role !== 'host') return;
        this.state.safeHouse.chest = chest;
      },
      onPeerNotice: (msg: string) => {
        this.showToast(msg);
      },
      onHostClosed: () => {
        this.stopCoopSession(false);
        this.closeAllOverlays();
        this.paused = false;
        this.screenMode = 'menu';
        this.showToast('🏠 房主已关闭房间并保存联机进度');
        this.syncAllUi();
      },
    };
  }

  private async hostCoopRoom(roomCodeRaw: string, resumeState?: Game2State): Promise<void> {
    const code = roomCodeRaw.trim().replace(/\s+/g, '') || generateRandom5DigitCode();
    this.lobbyBusyMsg = `正在创建联机房间 ${code}...`;
    this.syncModal();

    this.stopCoopSession(false);
    this.stopLobbyBrowser();
    this.closeAllOverlays();

    if (resumeState) {
      this.state = resumeState;
      this.state.mode = 'coop';
      this.state.remotePlayers = [];
      this.state.coopPartySize = 1;
      this.state.coopSkipReadyCount = 0;
    } else {
      this.state = createNewGame2State(undefined, 'coop');
    }

    const session = new Game2CoopSession('host', code, this.playerNickname, this.makeCoopHandlers('host'));
    try {
      await session.connect();
      this.coopSession = session;
      this.screenMode = 'playing';
      this.paused = false;
      this.subModal = 'none';
      this.autoSaveAccumSec = 0;
      this.clearMovementInput();
      this.persist();
      this.showToast(`🌐 已创建联机房间 ${code}（上限 ${MAX_COOP_PLAYERS} 人，支持随时加入）`);
      this.syncAllUi();
    } catch (err) {
      session.stop();
      this.lobbyBusyMsg = `❌ 创建失败：${err instanceof Error ? err.message : String(err)}`;
      this.openCoopLobby();
      this.lobbyBusyMsg = `❌ 创建失败：${err instanceof Error ? err.message : String(err)}`;
      this.syncModal();
    }
  }

  private async joinCoopRoom(roomCodeRaw: string): Promise<void> {
    const code = roomCodeRaw.trim().replace(/\s+/g, '');
    if (!code) {
      this.showToast('⚠️ 请输入有效的房间号');
      return;
    }
    this.lobbyBusyMsg = `正在加入房间 ${code}...`;
    this.syncModal();

    this.stopCoopSession(false);
    this.stopLobbyBrowser();
    this.closeAllOverlays();

    const session = new Game2CoopSession('guest', code, this.playerNickname, this.makeCoopHandlers('guest'));
    this.coopSession = session;
    try {
      await session.connect();
      this.screenMode = 'playing';
      this.paused = false;
      this.subModal = 'none';
      this.autoSaveAccumSec = 0;
      this.clearMovementInput();
      this.showToast(`🤝 已加入房间 ${code}！`);
      this.syncAllUi();
    } catch (err) {
      session.stop();
      this.coopSession = null;
      this.openCoopLobby();
      this.lobbyBusyMsg = `❌ ${err instanceof Error ? err.message : String(err)}`;
      this.syncModal();
    }
  }

  // ==================== VIEWPORT & INPUTS ====================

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
        <div class="g2-quest-box" id="g2QuestBox" style="display:none"></div>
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
      if (this.screenMode !== 'playing' || this.state.status === 'gameover') return;
      if (this.isCoopGuest()) {
        this.showToast('🌐 联机存档由房主统一保存');
        return;
      }
      if (this.isCoopHost()) {
        this.persist();
        this.showToast(`💾 联机房间 ${this.coopSession!.roomCode} 进度已保存至房主本地`);
        return;
      }
      this.clearMovementInput();
      this.closeAllOverlays();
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
        const mainItem = getActiveMainHandItem(this.state.player);
        const hasWeapon = mainItem !== null && mainItem.category === 'weapon' && (mainItem.durability ?? 0) > 0;
        const atk = getPlayerEffectiveAtk(this.state);
        const toolKind = mainItem ? getToolKind(mainItem.itemId) : null;
        const toolEff = getToolEfficiency(mainItem);

        const attacked = triggerPlayerAttack(this.state, w.x, w.y, this.coopSession?.localId ?? 'local');
        if (attacked && this.isCoopGuest()) {
          this.coopSession!.sendGuestAttack({
            x: this.state.player.x,
            y: this.state.player.y,
            targetX: w.x,
            targetY: w.y,
            atk,
            hasWeapon,
            toolKind,
            toolEff,
          });
        }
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

    // 1. Sleeping on Bed -> hold F (2.0s) skips night; short release wakes up!
    if (p.isSleeping) {
      if (this.interactHoldMode === 'none') {
        this.interactHoldMode = 'sleep';
        this.interactHoldTargetId = 'bed';
        this.interactHoldSec = 0;
        this.interactHoldTriggered = false;
      }
      return;
    }

    // 2. Near Placed Campfire:
    //    - If hasPot === true -> press F opens Campfire Cooking Modal!
    //    - If hasPot === false && holding stone_pot -> press F mounts Stone Pot!
    const main = getActiveMainHandItem(p);
    const nearCf = findNearbyCampfire(s);
    if (nearCf) {
      if (nearCf.hasPot) {
        this.openCampfireModal(nearCf);
        return;
      }
      if (main && main.itemId === 'stone_pot') {
        const res = mountStonePotOnCampfire(s, nearCf.id);
        this.flushPendingSounds();
        if (res.ok) {
          if (this.isCoopGuest()) this.coopSession!.sendCampfireSync(nearCf);
          this.persist();
          this.syncHud();
        }
        return;
      }
    }

    // 2b. Near Placed Workbench -> short release opens workbench; hold F (1.2s) picks it up!
    const nearWb = findNearbyWorkbench(s);
    if (nearWb) {
      if (this.interactHoldMode === 'none') {
        this.interactHoldMode = 'bench';
        this.interactHoldTargetId = nearWb.id;
        this.interactHoldSec = 0;
        this.interactHoldTriggered = false;
      }
      return;
    }

    // 3. Holding a Campfire or Workbench in active main hand -> press F places it on open floor!
    if (main && main.itemId === 'campfire') {
      const res = placeActiveCampfire(s);
      if (res.message) this.showToast(res.message);
      this.flushPendingSounds();
      if (res.ok) {
        if (this.isCoopGuest() && res.campfire) {
          this.coopSession!.sendGuestCampfirePlace(res.campfire);
        }
        this.persist();
      }
      this.syncHud();
      return;
    }

    if (main && getWorkbenchTierForItem(main.itemId) !== null) {
      const beforeCount = s.workbenches.length;
      const res = placeActiveWorkbench(s);
      if (res.message) this.showToast(res.message);
      this.flushPendingSounds();
      if (res.ok) {
        if (this.isCoopGuest() && s.workbenches.length > beforeCount) {
          this.coopSession!.sendGuestBenchPlace(s.workbenches[s.workbenches.length - 1]);
        }
        this.persist();
      }
      this.syncHud();
      return;
    }

    // 4. Near Bed -> immediately sleep
    if (findNearbyBed(s) && s.safeHouse.durability > 0) {
      const res = startSleepingOnBed(s);
      if (res.message) this.showToast(res.message);
      this.flushPendingSounds();
      this.syncHud();
      return;
    }

    // 5. Near Safe House Chest -> open 10x5 storage chest!
    if (isPlayerNearChest(s)) {
      this.toggleChest();
      return;
    }

    // 6. Near Safe House Door:
    //    - ONLY responds when holding a hammer (wood/stone/iron hammer)!
    //    - Short press F -> repair (ONLY if damaged & has materials; silent no-op otherwise!)
    //    - Hold F until circle fills (1.5s) -> reinforce (ONLY if holding iron_hammer & >= 20 iron & >= 5 dur; silent no-op otherwise!)
    if (isPlayerNearDoor(s)) {
      if (!hasActiveHammer(s)) return;
      if (s.safeHouse.durability >= s.safeHouse.maxDurability && s.safeHouse.reinforced) return;
      if (this.interactHoldMode === 'none') {
        this.interactHoldMode = 'door';
        this.interactHoldTargetId = 'door';
        this.interactHoldSec = 0;
        this.interactHoldRawSec = 0;
        this.interactHoldTriggered = false;
      }
    }
  }

  private handleInteractKeyUp(): void {
    if (this.interactHoldMode === 'none') return;
    const mode = this.interactHoldMode;
    const targetId = this.interactHoldTargetId;
    const wasTriggered = this.interactHoldTriggered;
    const rawHeld = this.interactHoldRawSec;

    this.interactHoldMode = 'none';
    this.interactHoldTargetId = '';
    this.interactHoldSec = 0;
    this.interactHoldRawSec = 0;
    this.interactHoldTriggered = false;

    if (wasTriggered || !this.isGameplayActive()) return;

    if (mode === 'sleep' && this.state.player.isSleeping) {
      wakeUpFromBed(this.state);
      this.syncHud();
    } else if (mode === 'bench') {
      const wb = this.state.workbenches.find((w) => w.id === targetId);
      if (wb) this.openWorkbenchModal(wb);
    } else if (mode === 'door') {
      // Short press F repairs ONLY when holding hammer, door is damaged, and materials are sufficient!
      if (
        rawHeld < 0.42 &&
        isPlayerNearDoor(this.state) &&
        hasActiveHammer(this.state) &&
        this.state.safeHouse.durability < this.state.safeHouse.maxDurability &&
        canRepairDoor(this.state).ok
      ) {
        const prevDur = this.state.safeHouse.durability;
        const res = repairSafeHouseDoor(this.state);
        this.flushPendingSounds();
        if (res.ok) {
          if (this.isCoopGuest()) {
            this.coopSession!.sendGuestDoorRepair(this.state.safeHouse.durability - prevDur);
          }
          this.persist();
          this.syncHud();
        }
      }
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

      if (this.rebinding) {
        e.preventDefault();
        e.stopPropagation();
        this.applyRebindCode(e.code);
        return;
      }

      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const code = e.code;
      const keys = this.settings.keys;

      if (this.subModal !== 'none') {
        if (code === 'Escape' || code === keys.pause) {
          e.preventDefault();
          if (this.subModal === 'coop_lobby') this.stopLobbyBrowser();
          this.subModal = 'none';
          this.syncModal();
        }
        return;
      }

      if (this.screenMode !== 'playing') return;

      if (code === keys.pause || code === 'Escape') {
        e.preventDefault();
        if (this.chestOpen) {
          this.toggleChest();
        } else if (this.activeCampfireId !== null) {
          this.closeCampfireModal();
        } else if (this.activeBenchId !== null) {
          this.closeWorkbenchModal();
        } else if (this.bagOpen) {
          this.toggleBackpack();
        } else {
          this.togglePause();
        }
        return;
      }

      if (this.paused || this.state.status !== 'playing') return;

      if (code === keys.openBag) {
        e.preventDefault();
        this.toggleBackpack();
        return;
      }

      if (this.chestOpen && code === keys.interact) {
        e.preventDefault();
        this.toggleChest();
        return;
      }

      if (this.activeCampfireId !== null && code === keys.interact) {
        e.preventDefault();
        this.closeCampfireModal();
        return;
      }

      if (this.activeBenchId !== null && code === keys.interact) {
        e.preventDefault();
        this.closeWorkbenchModal();
        return;
      }

      if (code === keys.swapHand) {
        e.preventDefault();
        swapMainAndOffHand(this.state);
        this.persist();
        this.syncHud();
        if (this.bagOpen || this.chestOpen || this.activeBenchId !== null || this.activeCampfireId !== null) {
          this.syncModal();
        }
        return;
      }

      const hbIdx = keys.hotbar.indexOf(code);
      if (hbIdx >= 0) {
        selectHotbarSlot(this.state, hbIdx);
        this.syncHud();
        if (this.bagOpen || this.chestOpen || this.activeBenchId !== null || this.activeCampfireId !== null) {
          this.syncModal();
        }
        return;
      }

      if (this.bagOpen || this.chestOpen || this.activeBenchId !== null || this.activeCampfireId !== null) return;

      if (code === keys.interact) {
        e.preventDefault();
        if (!e.repeat) {
          this.handleInteractKeyDown();
        }
        return;
      }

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

    // Save on page close: Solo -> "继续游戏"; Co-op Host -> saves Co-op world & closes room!
    window.addEventListener('beforeunload', () => {
      if (this.screenMode === 'playing' && this.state.status !== 'gameover') {
        this.persist();
        if (this.coopSession) {
          this.coopSession.stop();
        }
      }
    });
  }

  private flushPendingSounds(): void {
    const events = drainPendingSounds(this.state);
    for (const ev of events) {
      soundEngine.play(ev);
    }
  }

  // ==================== MAIN GAME LOOP ====================

  private loop(nowMs: number): void {
    const dt = Math.min(0.1, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    soundEngine.setNightMode(isNightTime(this.state));

    if (this.screenMode === 'playing' && !this.paused && this.subModal === 'none') {
      const prevDrops = this.isCoopGuest() ? new Set(this.state.drops.map((d) => d.id)) : null;

      stepGame2(
        this.state,
        dt,
        this.bagOpen || this.chestOpen || this.activeBenchId !== null || this.activeCampfireId !== null
          ? { up: false, down: false, left: false, right: false }
          : this.input,
        {
          localPlayerId: this.coopSession?.localId ?? 'local',
          isCoopGuest: this.isCoopGuest(),
          onRemoteBite: (remoteId, atk) => {
            this.coopSession?.sendRemoteBiteToGuest(remoteId, atk);
          },
        }
      );

      if (prevDrops && this.isCoopGuest()) {
        const nowDrops = new Set(this.state.drops.map((d) => d.id));
        for (const id of prevDrops) {
          if (!nowDrops.has(id)) {
            this.coopSession!.sendGuestDropPickup(id);
          }
        }
      }

      if (this.isCoopGuest()) {
        const rStage = this.state.mainQuest?.stageIndex ?? 0;
        const bStage = this.state.boilWaterQuest?.stageIndex ?? 0;
        if (rStage > this.lastSyncedGuestQuestStage || bStage > this.lastSyncedGuestBoilStage) {
          this.lastSyncedGuestQuestStage = Math.max(this.lastSyncedGuestQuestStage, rStage);
          this.lastSyncedGuestBoilStage = Math.max(this.lastSyncedGuestBoilStage, bStage);
          this.coopSession!.sendGuestQuestStage(this.lastSyncedGuestQuestStage, this.lastSyncedGuestBoilStage);
        }
      }

      this.flushPendingSounds();

      // 10-minute rolling Auto-Save (BOTH Solo AND Co-op Host!)
      if (this.state.status !== 'gameover' && !this.isCoopGuest()) {
        this.autoSaveAccumSec += dt;
        if (this.autoSaveAccumSec >= AUTO_SAVE_INTERVAL_SEC) {
          this.autoSaveAccumSec -= AUTO_SAVE_INTERVAL_SEC;
          const phase = formatCycleClock(this.state).phase;
          if (this.isCoopHost()) {
            game2SaveStore.pushCoopAutoSave(this.state, phase);
            this.persist();
            this.showToast('🕒 联机自动存档完成（房主每 10 分钟保留最近 2 次）');
          } else {
            game2SaveStore.pushAutoSave(this.state, phase);
            this.showToast('🕒 已自动存档（每 10 分钟保留最近 2 次）');
          }
        }
      }

      // Hold-F timers (Bed 2.0s skip night / Workbench 1.2s pickup / Door 1.5s reinforce!)
      if (this.interactHoldMode !== 'none') {
        this.interactHoldRawSec += dt;
      }
      if (this.interactHoldMode === 'sleep' && this.state.player.isSleeping && !this.interactHoldTriggered) {
        this.interactHoldSec += dt;
        if (this.interactHoldSec >= HOLD_SKIP_NIGHT_SEC) {
          this.interactHoldTriggered = true;
          const res = confirmSkipNightHold(this.state);
          if (res.message) this.showToast(res.message);
          this.flushPendingSounds();
          this.persist();
          this.syncHud();
        }
      } else if (this.interactHoldMode === 'bench' && !this.interactHoldTriggered) {
        const wb = this.state.workbenches.find((w) => w.id === this.interactHoldTargetId);
        if (!wb || Math.hypot(this.state.player.x - wb.x, this.state.player.y - wb.y) > 90) {
          this.interactHoldMode = 'none';
          this.interactHoldSec = 0;
          this.interactHoldRawSec = 0;
        } else {
          this.interactHoldSec += dt;
          if (this.interactHoldSec >= HOLD_PICKUP_BENCH_SEC) {
            this.interactHoldTriggered = true;
            const res = pickupWorkbench(this.state, wb.id);
            if (res.ok && this.isCoopGuest()) {
              this.coopSession!.sendGuestBenchPickup(wb.id);
            }
            if (res.message) this.showToast(res.message);
            soundEngine.play('bag_open');
            this.persist();
            this.syncHud();
          }
        }
      } else if (this.interactHoldMode === 'door' && !this.interactHoldTriggered) {
        if (!isPlayerNearDoor(this.state) || !hasActiveHammer(this.state)) {
          this.interactHoldMode = 'none';
          this.interactHoldSec = 0;
          this.interactHoldRawSec = 0;
        } else if (canReinforceDoor(this.state).ok) {
          // ONLY advance circular ring when holding iron_hammer (>= 5 dur) AND iron >= 20 AND not yet reinforced!
          this.interactHoldSec += dt;
          if (this.interactHoldSec >= HOLD_REINFORCE_DOOR_SEC) {
            this.interactHoldTriggered = true;
            const res = reinforceSafeHouseDoor(this.state);
            this.flushPendingSounds();
            if (res.ok) {
              if (this.isCoopGuest()) {
                this.coopSession!.sendGuestDoorReinforce();
              }
              this.persist();
              this.syncHud();
            }
          }
        } else {
          this.interactHoldSec = 0;
        }
      } else if (this.interactHoldMode === 'sleep' && !this.state.player.isSleeping) {
        this.interactHoldMode = 'none';
        this.interactHoldSec = 0;
        this.interactHoldRawSec = 0;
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
        if (this.activeCampfireId !== null) {
          this.syncOpenCampfireLive();
        }
        if (this.state.status === 'dead' || this.state.status === 'gameover') {
          this.syncModal();
        }
      }
    }

    if (this.screenMode === 'playing' && !this.paused && !this.isCoopGuest() && nowMs - this.lastSaveMs >= 3000) {
      this.lastSaveMs = nowMs;
      this.persist();
    }

    requestAnimationFrame((ts) => this.loop(ts));
  }

  // ==================== WORLD-SPACE INTERACT PROMPTS (CIRCULAR HOLD-F RING!) ====================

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
    const interactLabel = formatKeyCodeLabel(this.settings.keys.interact);
    const nearBed = findNearbyBed(s);
    const nearChest = !s.player.isSleeping && isPlayerNearChest(s);
    const nearCf = !s.player.isSleeping ? findNearbyCampfire(s) : null;
    const nearWb = !s.player.isSleeping ? findNearbyWorkbench(s) : null;
    const sleeping = s.player.isSleeping;
    const showBed = sleeping || (nearBed !== null && sh.durability > 0);
    const nearDoor = !sleeping && isPlayerNearDoor(s);
    const holdingHammer = hasActiveHammer(s);
    const doorNeedsWork = sh.durability < sh.maxDurability || (!sh.reinforced && sh.durability > 0);
    const showDoor = nearDoor && holdingHammer && doorNeedsWork;

    const mainItem = getActiveMainHandItem(s.player);
    const showCampfirePrompt =
      nearCf !== null && (nearCf.hasPot || (mainItem !== null && mainItem.itemId === 'stone_pot'));
    const holdingCampfire = !sleeping && !showCampfirePrompt && !nearWb && mainItem !== null && mainItem.itemId === 'campfire';
    const holdingBench =
      !sleeping && !showCampfirePrompt && !nearWb && mainItem !== null && getWorkbenchTierForItem(mainItem.itemId) !== null;

    const repairOk = showDoor && sh.durability < sh.maxDurability && canRepairDoor(s).ok;
    const reinforceOk = showDoor && canReinforceDoor(s).ok;
    const doorActionable = repairOk || reinforceOk;
    const waitingCoop = sleeping && s.player.skipNightConfirmed && s.coopPartySize > 1;

    const bedHoldProg =
      sleeping && this.interactHoldMode === 'sleep' && !this.interactHoldTriggered
        ? Math.min(1, this.interactHoldSec / HOLD_SKIP_NIGHT_SEC)
        : 0;

    const wbHoldProg =
      nearWb && this.interactHoldMode === 'bench' && this.interactHoldTargetId === nearWb.id && !this.interactHoldTriggered
        ? Math.min(1, this.interactHoldSec / HOLD_PICKUP_BENCH_SEC)
        : 0;

    const doorHoldProg =
      showDoor && reinforceOk && this.interactHoldMode === 'door' && !this.interactHoldTriggered
        ? Math.min(1, this.interactHoldSec / HOLD_REINFORCE_DOOR_SEC)
        : 0;

    const bedX = nearBed ? nearBed.x : sh.bedX;
    const bedY = nearBed ? nearBed.y : sh.bedY;
    const bedScreenX = Math.round(bedX - camX);
    const bedScreenY = Math.round(bedY - camY);
    const chestScreenX = Math.round(sh.chestX - camX);
    const chestScreenY = Math.round(sh.chestY - camY);
    const doorScreenX = Math.round(sh.doorX - camX);
    const doorScreenY = Math.round(sh.doorY - camY + 6);
    const wbScreenX = nearWb ? Math.round(nearWb.x - camX) : 0;
    const wbScreenY = nearWb ? Math.round(nearWb.y - camY - 22) : 0;
    const cfScreenX = nearCf ? Math.round(nearCf.x - camX) : 0;
    const cfScreenY = nearCf ? Math.round(nearCf.y - camY - 22) : 0;
    const playerScreenX = Math.round(s.player.x - camX);
    const playerScreenY = Math.round(s.player.y - camY - 40);

    const structKey = [
      showBed,
      nearChest,
      nearWb?.id ?? '',
      showCampfirePrompt ? `${nearCf!.id}:${nearCf!.hasPot}` : '',
      holdingCampfire,
      holdingBench,
      sleeping,
      waitingCoop,
      `${s.coopSkipReadyCount}/${s.coopPartySize}`,
      showDoor,
      doorActionable,
      reinforceOk,
      interactLabel,
    ].join('|');

    if (structKey !== this.lastWorldOverlayKey) {
      this.lastWorldOverlayKey = structKey;
      let html = '';

      if (showBed) {
        html += `
          <div class="g2-world-anchor g2-bed-prompt" id="g2BedAnchor" style="left:${bedScreenX}px;top:${bedScreenY}px">
            <div class="g2-hold-ring-wrap">
              ${makeCircularRingSvg(bedHoldProg, true)}
              <div class="g2-keycap-badge ${sleeping ? 'sleeping' : ''}"><span>${interactLabel}</span></div>
            </div>
            ${waitingCoop ? `<div class="g2-coop-wait">⏳ ${s.coopSkipReadyCount}/${s.coopPartySize}</div>` : ''}
          </div>
        `;
      }

      if (showCampfirePrompt && nearCf) {
        html += `
          <div class="g2-world-anchor" id="g2CfAnchor" style="left:${cfScreenX}px;top:${cfScreenY}px">
            <div class="g2-keycap-badge"><span>${interactLabel}</span></div>
          </div>
        `;
      } else if (nearWb) {
        html += `
          <div class="g2-world-anchor" id="g2WbAnchor" style="left:${wbScreenX}px;top:${wbScreenY}px">
            <div class="g2-hold-ring-wrap">
              ${makeCircularRingSvg(wbHoldProg, false)}
              <div class="g2-keycap-badge"><span>${interactLabel}</span></div>
            </div>
            <div class="g2-world-subhint">短按使用 · 长按收回</div>
          </div>
        `;
      } else if (holdingCampfire) {
        html += `
          <div class="g2-world-anchor" id="g2PlaceBenchAnchor" style="left:${playerScreenX}px;top:${playerScreenY}px">
            <div class="g2-world-subhint">[${interactLabel}] 放置篝火（放置后不可收回）</div>
          </div>
        `;
      } else if (holdingBench) {
        html += `
          <div class="g2-world-anchor" id="g2PlaceBenchAnchor" style="left:${playerScreenX}px;top:${playerScreenY}px">
            <div class="g2-world-subhint">[${interactLabel}] 放置${ITEM_META[mainItem!.itemId].name}</div>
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
        html += `
          <div class="g2-world-anchor" id="g2DoorAnchor" style="left:${doorScreenX}px;top:${doorScreenY}px">
            <div class="g2-hold-ring-wrap">
              ${makeCircularRingSvg(doorHoldProg, true)}
              <div class="g2-keycap-badge ${doorActionable ? '' : 'dimmed'}"><span>${interactLabel}</span></div>
            </div>
          </div>
        `;
      }

      overlay.innerHTML = html;
    } else {
      const moveEl = (sel: string, x: number, y: number) => {
        const el = overlay.querySelector<HTMLElement>(sel);
        if (el) {
          el.style.left = `${x}px`;
          el.style.top = `${y}px`;
        }
      };
      moveEl('#g2BedAnchor', bedScreenX, bedScreenY);
      moveEl('#g2ChestAnchor', chestScreenX, chestScreenY);
      moveEl('#g2DoorAnchor', doorScreenX, doorScreenY);
      moveEl('#g2CfAnchor', cfScreenX, cfScreenY);
      moveEl('#g2WbAnchor', wbScreenX, wbScreenY);
      moveEl('#g2PlaceBenchAnchor', playerScreenX, playerScreenY);

      const updateRing = (anchorSel: string, prog: number) => {
        const svg = overlay.querySelector<SVGSVGElement>(`${anchorSel} .g2-hold-ring-svg`);
        const fg = overlay.querySelector<SVGCircleElement>(`${anchorSel} .g2-hold-ring-fg`);
        if (!svg || !fg) return;
        svg.style.display = prog > 0.01 ? 'block' : 'none';
        fg.setAttribute('stroke-dashoffset', (RING_CIRCUMFERENCE * (1 - prog)).toFixed(2));
      };
      updateRing('#g2BedAnchor', bedHoldProg);
      updateRing('#g2WbAnchor', wbHoldProg);
      updateRing('#g2DoorAnchor', doorHoldProg);
    }
  }

  // ==================== SLOTS & HUD ====================

  private renderSlotHtml(
    addr: ExtendedSlotAddress,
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
    const questBox = this.root.querySelector<HTMLElement>('#g2QuestBox');
    const bottomHud = this.root.querySelector<HTMLElement>('#g2BottomHud');
    const toastSlot = this.root.querySelector<HTMLElement>('#g2ToastSlot');

    if (toastSlot) {
      toastSlot.innerHTML = this.toastText ? `<div class="g2-toast">${this.toastText}</div>` : '';
    }

    if (this.screenMode !== 'playing') {
      if (topbar) topbar.style.display = 'none';
      if (questBox) questBox.style.display = 'none';
      if (bottomHud) bottomHud.innerHTML = '';
      this.lastQuestUiKey = '';
      return;
    }

    if (questBox) {
      const q1 = this.state.mainQuest;
      const q2 = this.state.boilWaterQuest;
      const total1 = REINFORCE_GATE_STAGES.length;
      const total2 = BOIL_WATER_STAGES.length;
      const idx1 = q1?.stageIndex ?? 0;
      const done1 = Boolean(q1?.completed);
      const idx2 = q2?.stageIndex ?? 0;
      const done2 = Boolean(q2?.completed);
      const allDone = done1 && done2;
      const qKey = `${idx1}|${done1}|${idx2}|${done2}|${this.questCollapsed}`;
      questBox.style.display = 'block';
      questBox.classList.toggle('completed', allDone);

      if (qKey !== this.lastQuestUiKey) {
        this.lastQuestUiKey = qKey;
        const cur1 = q1 ? getCurrentMainQuestStage(q1) : REINFORCE_GATE_STAGES[0];
        const cur2 = q2 ? getCurrentBoilWaterStage(q2) : BOIL_WATER_STAGES[0];

        const dots1 = REINFORCE_GATE_STAGES.map((_, idx) => {
          const cls = idx < idx1 ? 'done' : idx === idx1 && !done1 ? 'active' : '';
          return `<span class="g2-quest-dot ${cls}"></span>`;
        }).join('');

        const dots2 = BOIL_WATER_STAGES.map((_, idx) => {
          const cls = idx < idx2 ? 'done' : idx === idx2 && !done2 ? 'active' : '';
          return `<span class="g2-quest-dot ${cls}"></span>`;
        }).join('');

        const step1 = done1 ? `${total1}/${total1}` : `${Math.min(total1, idx1 + 1)}/${total1}`;
        const step2 = done2 ? `${total2}/${total2}` : `${Math.min(total2, idx2 + 1)}/${total2}`;

        const q1Block = done1
          ? `<div class="g2-quest-subhead done"><span><em class="g2-qtag main">主线</em> ${MAIN_QUEST_TITLE}</span><span>✅ ${step1}</span></div>
             <div class="g2-quest-hint">安全区大门已钢铁加固</div>
             <div class="g2-quest-dots">${dots1}</div>`
          : `<div class="g2-quest-subhead"><span><em class="g2-qtag main">主线</em> ${MAIN_QUEST_TITLE}</span><span>${step1}</span></div>
             <div class="g2-quest-stage">阶段 ${cur1!.stageNumber}：${cur1!.title}</div>
             <div class="g2-quest-hint">提示：${cur1!.hint}</div>
             <div class="g2-quest-dots">${dots1}</div>`;

        const q2Block = done2
          ? `<div class="g2-quest-subhead done"><span><em class="g2-qtag side">支线</em> ${BOIL_WATER_QUEST_TITLE}</span><span>✅ ${step2}</span></div>
             <div class="g2-quest-hint">已掌握篝火石锅烧水与烹饪</div>
             <div class="g2-quest-dots dots-3">${dots2}</div>`
          : `<div class="g2-quest-subhead side"><span><em class="g2-qtag side">支线</em> ${BOIL_WATER_QUEST_TITLE}</span><span>${step2}</span></div>
             <div class="g2-quest-stage">阶段 ${cur2!.stageNumber}：${cur2!.title}</div>
             <div class="g2-quest-hint">提示：${cur2!.hint}</div>
             <div class="g2-quest-dots dots-3">${dots2}</div>`;

        const bodyHtml = this.questCollapsed
          ? ''
          : `<div class="g2-quest-body">${q1Block}<div class="g2-quest-divider"></div>${q2Block}</div>`;

        questBox.innerHTML = `
          <div class="g2-quest-head" id="g2QuestToggle" title="点击收起或展开任务列表">
            <span class="g2-quest-title">${allDone ? '✅' : '📜'} 任务列表</span>
            <span class="g2-quest-step-badge">${(done1 ? 1 : 0) + (done2 ? 1 : 0)}/2 ${this.questCollapsed ? '▸' : '▾'}</span>
          </div>
          ${bodyHtml}
        `;
        questBox.querySelector('#g2QuestToggle')?.addEventListener('click', (e) => {
          e.stopPropagation();
          this.questCollapsed = !this.questCollapsed;
          this.syncHud();
        });
      }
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

    if (topbar) {
      topbar.style.display = 'flex';
      const topChips = topbar.querySelector<HTMLElement>('#g2TopChips');
      if (topChips) {
        const doorStatusChip =
          s.safeHouse.durability <= 0
            ? `<span class="g2-chip danger">🚨 房门已破损</span>`
            : s.safeHouse.reinforced
            ? `<span class="g2-chip reinforced">${p.inSafeZone ? '🏠 安全屋 · ' : ''}🛡️ 已加固 ${s.safeHouse.durability}/${s.safeHouse.maxDurability}</span>`
            : p.inSafeZone
            ? `<span class="g2-chip safe">🏠 安全屋 · 房门 ${s.safeHouse.durability}/${s.safeHouse.maxDurability}</span>`
            : `<span class="g2-chip danger">⚠️ 村落危险区 · 房门 ${s.safeHouse.durability}/${s.safeHouse.maxDurability}</span>`;

        const coopChip = this.coopSession
          ? `<span class="g2-chip coop">🌐 房间 ${this.coopSession.roomCode} (${s.coopPartySize}/${MAX_COOP_PLAYERS} · ${this.isCoopHost() ? '房主' : '队友'})</span>`
          : '';

        topChips.innerHTML = `
          <div class="g2-time-stack">
            <span class="g2-chip ${night ? 'night' : 'day'}">${night ? '🌙' : '☀️'} 第 ${s.day} 天 · ${clk.phase} ${clk.remainingText}</span>
            <span class="g2-version-tag" id="g2VersionTag">${GAME2_DISPLAY_VERSION}</span>
          </div>
          ${doorStatusChip}
          <span class="g2-chip">🧟 丧尸 ${s.zombies.length} · 击杀 ${s.kills}</span>
          ${coopChip}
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

  // ==================== MODAL RENDERERS ====================

  private renderSettingsModalHtml(): string {
    const s = this.settings;
    const actionRows: Array<{ field: Exclude<keyof Game2Keybindings, 'hotbar'>; label: string }> = [
      { field: 'moveUp', label: '向上移动' },
      { field: 'moveDown', label: '向下移动' },
      { field: 'moveLeft', label: '向左移动' },
      { field: 'moveRight', label: '向右移动' },
      { field: 'interact', label: '互动 / 睡觉 / 工作台 / 修门' },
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
              <div class="mc-win-sub">4 倍随机村落 · 圆形雷达 · 三级工作台 · 加固大门 · 3 人联机</div>
            </div>
            <button id="g2CloseSubModal" class="g2-btn">关闭</button>
          </div>

          <div class="g2-guide-body">
            <div class="g2-guide-card">
              <h4>1. 随机大地图、丧尸听力与死亡重生</h4>
              <p>村落面积扩大至 <strong>4 倍（144×144）</strong>，民房每次开局随机刷新，右上角提供<strong>圆形小地图</strong>（含安全屋方向标）。丧尸拥有<strong>无视障碍的 3 格听力</strong>与智能绕障寻路。角色死亡不再直接结束游戏：<strong>安全区内死亡物品掉落地面，安全区外死亡清空随身物品</strong>，点击重生即在安全区复活；但<strong>安全区大门耐久归零则游戏结束</strong>！</p>
            </div>
            <div class="g2-guide-card">
              <h4>2. 废弃车辆、三级工具、工作台与合成表</h4>
              <p>手持<strong>锤子</strong>敲击废弃车辆 8 下可拆得 <strong>3 份铁</strong>（木/石/铁三级工具属性、耐久、采集效率为 1× / 2× / 3×）。在背包 2×2 合成台放入 <strong>40 份木/石/铁（每格 10 份）</strong>可合成木质(3×3)、石质(3×3)、铁质(5×5)工作台。手持工作台按 <strong>${fKey}</strong> 放置，对着工作台短按 <strong>${fKey}</strong> 打开并可用左侧<strong>合成表一键摆料</strong>，长按 <strong>${fKey}</strong> 读满圆环即可收回。任意受损工具 + 1 份对应材料可修复 25% 耐久！</p>
            </div>
            <div class="g2-guide-card">
              <h4>3. 安全屋、加固大门与多人联机（上限 3 人）</h4>
              <p>手持<strong>锤子</strong>靠近安全区大门会出现 <strong>${fKey}</strong> 提示：短按 <strong>${fKey}</strong> 修理房门（10木+10石，已加固的门需额外 +5 铁）；手持<strong>铁锤（扣 5 耐久）+ 20 份铁</strong>长按 <strong>${fKey}</strong> 至圆环走满即可<strong>加固大门</strong>（加固后免疫随时间自然掉耐久，后续破门怪/尸潮仍可造成伤害）。点击主菜单「<strong>多人联机</strong>」可创建 5 位房间号或直接点击在线房间随时加入，联机安全屋配备 3 张床，丧尸总上限翻倍且优先锁定最近或击伤自己的玩家，房主每 10 分钟及退出时自动保存联机进度。</p>
            </div>
            <div class="g2-guide-card">
              <h4>4. 基础操作（可在「游戏设置」自定义）</h4>
              <p>移动：<strong>${moveTxt}</strong> ｜ 攻击/采集：<strong>鼠标左键</strong> ｜ 吃喝/穿戴/背包拆堆：<strong>鼠标右键</strong> ｜ 快捷栏：<strong>1~9</strong> ｜ 主副手切换：<strong>${rKey}</strong> ｜ 互动/睡觉/长按跳夜/放收工作台/修门加固：<strong>${fKey}</strong> ｜ 背包：<strong>${eKey}</strong> ｜ 暂停：<strong>${pKey}</strong></p>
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

  private renderCoopLobbyRoomsHtml(): string {
    if (this.lobbyRooms.length === 0) {
      return `<div class="mc-win-sub" style="padding:14px 6px;text-align:center">暂无搜索到在线房间 · 可在左侧创建房间或输入好友房间号加入</div>`;
    }
    return this.lobbyRooms
      .map((r) => {
        const full = r.playerCount >= r.maxPlayers;
        return `
          <div class="g2-room-item">
            <div class="g2-room-item-meta">
              <div><strong>房间 ${r.roomCode}</strong> · ${r.hostName} ${r.reinforced ? '🛡️' : ''}</div>
              <div>第 ${r.day} 天 · ${r.phase} ｜ 人数 <strong>${r.playerCount}/${r.maxPlayers}</strong></div>
            </div>
            <button class="g2-btn primary" data-join-listed-room="${r.roomCode}" ${full ? 'disabled' : ''}>
              ${full ? '已满' : '加入'}
            </button>
          </div>
        `;
      })
      .join('');
  }

  private refreshLobbyRoomListDom(): void {
    const listEl = this.root.querySelector<HTMLElement>('#g2LobbyRoomList');
    if (!listEl) return;
    listEl.innerHTML = this.renderCoopLobbyRoomsHtml();
    listEl.querySelectorAll<HTMLButtonElement>('[data-join-listed-room]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.dataset.joinListedRoom ?? '';
        void this.joinCoopRoom(code);
      });
    });
  }

  private renderCoopLobbyModalHtml(): string {
    const savedCoops = game2SaveStore.listCoopSaves().filter((c) => c.activeRun !== null);
    const coopAutos = game2SaveStore.listCoopAutoSlots().filter((s): s is Game2SaveSlotEntry => s !== null);

    const savedCoopRows = savedCoops
      .slice(0, 3)
      .map(
        (c) => `
          <div class="g2-room-item">
            <div class="g2-room-item-meta">
              <div><strong>${c.slotName}</strong></div>
              <div>第 ${c.activeRun!.day} 天 · ${c.updatedAt}</div>
            </div>
            <button class="g2-btn" data-resume-coop-slot="${c.slotId}">继续开房</button>
          </div>
        `
      )
      .join('');

    const autoCoopRows = coopAutos
      .map(
        (a) => `
          <div class="g2-room-item">
            <div class="g2-room-item-meta">
              <div><strong>联机${a.label}</strong> · 第 ${a.day} 天 (${a.phase})</div>
              <div>${a.savedAt}</div>
            </div>
            <button class="g2-btn" data-resume-coop-auto="${a.slotIndex}">读取开房</button>
          </div>
        `
      )
      .join('');

    return `
      <div class="mc-backdrop" id="g2CoopLobbyBackdrop">
        <div class="g2-panel-modal" style="width:700px">
          <div class="mc-win-head">
            <div>
              <div class="mc-win-title">🌐 多人联机（最多 ${MAX_COOP_PLAYERS} 人 · 随时加入）</div>
              <div class="mc-win-sub">联机安全屋默认 3 张床 · 丧尸总上限翻倍 · 进度保存在房主端（含每 10 分钟自动存档）</div>
            </div>
            <button id="g2CloseSubModal" class="g2-btn">返回</button>
          </div>

          <div class="g2-input-row" style="margin-bottom:10px">
            <span class="mc-win-sub" style="font-size:12px;white-space:nowrap">幸存者昵称：</span>
            <input id="g2CoopNickInput" class="g2-text-input" maxlength="14" value="${this.playerNickname}" placeholder="输入你的昵称" />
          </div>

          ${this.lobbyBusyMsg ? `<div class="g2-menu-save-hint" style="margin:6px 0">${this.lobbyBusyMsg}</div>` : ''}

          <div class="g2-coop-grid">
            <div class="g2-coop-card">
              <div class="g2-sec-title">🏠 创建房间（房主）</div>
              <div class="mc-win-sub">房间号可手动输入，默认随机 5 位数字</div>
              <div class="g2-input-row">
                <input id="g2CreateRoomCodeInput" class="g2-text-input" maxlength="10" value="${this.createRoomCode}" placeholder="5位房间号" />
                <button id="g2RandCodeBtn" class="g2-btn" type="button">🎲 随机</button>
              </div>
              <button id="g2CreateRoomBtn" class="g2-btn primary" type="button" style="padding:8px 12px">
                ✨ 创建新联机房间
              </button>
              ${
                savedCoopRows || autoCoopRows
                  ? `<div class="mc-win-sub" style="margin-top:4px">房主联机存档（退出自动保存 + 10 分钟自动存档）：</div>
                     <div class="g2-room-list" style="max-height:110px">${savedCoopRows}${autoCoopRows}</div>`
                  : `<div class="mc-win-sub">房主退出时会自动关闭房间并保存联机存档。</div>`
              }
            </div>

            <div class="g2-coop-card">
              <div class="g2-sec-title">🚪 加入房间（支持中途加入）</div>
              <div class="g2-input-row">
                <input id="g2JoinRoomCodeInput" class="g2-text-input" maxlength="10" value="${this.joinRoomCodeInput}" placeholder="输入好友房间号" />
                <button id="g2JoinRoomBtn" class="g2-btn primary" type="button">加入</button>
              </div>
              <div class="mc-win-sub">当前在线房间列表（点击即可直接加入）：</div>
              <div class="g2-room-list" id="g2LobbyRoomList">
                ${this.renderCoopLobbyRoomsHtml()}
              </div>
            </div>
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
      ? `上次未结束单人局：第 ${saved.activeRun!.day} 天 · 击杀 ${saved.activeRun!.kills} 只丧尸`
      : '暂无进行中单人局 · 点击「开始游戏」或「多人联机」踏入末日孤村';

    return `
      <div class="g2-menu-backdrop">
        <div class="g2-menu-card">
          <div class="g2-menu-badge">POST-APOCALYPTIC SURVIVAL</div>
          <h1 class="g2-menu-title">末日孤村</h1>
          <div class="g2-menu-sub">Doomsday Village · 单人 / 3人联机生存</div>
          <div class="g2-menu-save-hint">${subInfo}</div>

          <div class="g2-menu-btns">
            <button id="g2MenuContinueBtn" class="g2-menu-btn primary" ${hasSave ? '' : 'disabled'}>▶️ 继续游戏</button>
            <button id="g2MenuStartBtn" class="g2-menu-btn">🎮 开始游戏</button>
            <button id="g2MenuLoadBtn" class="g2-menu-btn">📂 读取存档</button>
            <button id="g2MenuCoopBtn" class="g2-menu-btn">🌐 多人联机</button>
            <button id="g2MenuSettingsBtn" class="g2-menu-btn">⚙️ 游戏设置</button>
            <button id="g2MenuGuideBtn" class="g2-menu-btn">📖 游戏说明</button>
          </div>
        </div>
      </div>
    `;
  }

  private renderPauseMenuHtml(): string {
    const coopHint = this.coopSession
      ? ` ｜ 联机房间 ${this.coopSession.roomCode} (${this.isCoopHost() ? '退出将关闭房间并存档' : '队友'})`
      : '';
    return `
      <div class="mc-backdrop" id="g2PauseBackdrop">
        <div class="g2-menu-card pause-card">
          <h2 class="g2-pause-title">⏸️ 游戏已暂停</h2>
          <div class="g2-menu-sub">第 ${this.state.day} 天 · 击杀 ${this.state.kills} 只丧尸${coopHint}</div>
          <div class="g2-menu-btns">
            <button id="g2PauseResumeBtn" class="g2-menu-btn primary">▶️ 继续游戏</button>
            ${
              !this.coopSession
                ? `<button id="g2PauseSaveBtn" class="g2-menu-btn">💾 手动存档</button>
                   <button id="g2PauseLoadBtn" class="g2-menu-btn">📂 读取存档</button>`
                : this.isCoopHost()
                ? `<button id="g2PauseSaveCoopBtn" class="g2-menu-btn">💾 保存联机存档</button>`
                : ''
            }
            <button id="g2PauseSettingsBtn" class="g2-menu-btn">⚙️ 游戏设置</button>
            <button id="g2PauseGuideBtn" class="g2-menu-btn">📖 游戏说明</button>
            <button id="g2PauseMainMenuBtn" class="g2-menu-btn">🏠 ${this.isCoopHost() ? '关闭房间并返回主菜单' : '返回主菜单'}</button>
          </div>
        </div>
      </div>
    `;
  }

  private renderWorkbenchModalHtml(wb: PlacedWorkbench): string {
    const p = this.state.player;
    const dim = wb.tier === 3 ? 5 : 3;
    const recipes = getRecipesForBenchTier(wb.tier);
    const evalRes = evaluateCraftingGrid(this.benchGrid, dim, wb.tier);
    const craftPreview = evalRes?.output ?? null;
    const swapKeyLbl = formatKeyCodeLabel(this.settings.keys.swapHand);
    const interactLbl = formatKeyCodeLabel(this.settings.keys.interact);
    const tierTitle =
      wb.tier === 1
        ? '🪵 木质工作台（3×3 · 一级工具）'
        : wb.tier === 2
        ? '🪨 石质工作台（3×3 · 一/二级工具）'
        : '⛓️ 铁质工作台（5×5 · 全三级工具）';

    const recipeButtonsHtml = recipes
      .map((rec: CraftRecipeDef) => {
        const affordable = canAffordRecipe(p, this.benchGrid, rec);
        const total = getRecipeTotalMaterialCost(rec);
        const matShort = rec.material === 'wood' ? '木' : rec.material === 'stone' ? '石' : '铁';
        return `
          <button class="wb-recipe-btn ${affordable ? 'can-craft' : 'lacking'}"
            data-recipe-id="${rec.id}"
            title="${ITEM_META[rec.outputItemId].name}：需要 ${total}${matShort}（点击自动摆放到合成台）">
            <div class="wb-recipe-icon">${ITEM_SVG[rec.outputItemId]}</div>
            <span class="wb-recipe-name">${ITEM_META[rec.outputItemId].name}</span>
            <span class="wb-recipe-cost">${total}${matShort}</span>
          </button>
        `;
      })
      .join('');

    const benchGridHtml = this.benchGrid
      .map((st, idx) => this.renderSlotHtml({ loc: 'bench', index: idx }, st, { draggable: true }))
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

    return `
      <div class="mc-backdrop" id="mcBenchBackdrop">
        <div class="mc-window bench-window">
          <div class="mc-win-head">
            <div>
              <div class="mc-win-title">${tierTitle}</div>
              <div class="mc-win-sub">点击左侧合成表一键摆料 · 支持平移/镜像 · 也支持 1 份对应材料修复工具 +25% 耐久 · 右键材料可拆半</div>
            </div>
            <button id="mcBenchCloseBtn" class="g2-btn">关闭 (${interactLbl})</button>
          </div>

          <div class="wb-main-area">
            <div class="wb-recipe-book">
              <div class="mc-section-lbl"><span>📖 合成表</span><span>${recipes.length} 项</span></div>
              <div class="wb-recipe-grid">${recipeButtonsHtml}</div>
            </div>

            <div class="wb-craft-stage">
              <span class="mc-win-sub">${dim}×${dim} 合成网格（拖拽摆放或点击左侧图标自动排列）</span>
              <div class="mc-craft-row">
                <div class="${dim === 5 ? 'wb-grid-5' : 'wb-grid-3'}">${benchGridHtml}</div>
                <span class="mc-craft-arrow">➔</span>
                <button id="mcBenchOutputBtn" class="mc-slot mc-craft-output"
                  title="${craftPreview ? `点击领取：${ITEM_META[craftPreview.itemId].name}${craftPreview.durability !== undefined ? ` (${craftPreview.durability}/${craftPreview.maxDurability})` : ''}` : '摆好材料即可合成或修复'}">
                  ${
                    craftPreview
                      ? `<div class="mc-slot-svg">${ITEM_SVG[craftPreview.itemId]}</div>
                         ${craftPreview.durability !== undefined ? `<span class="mc-slot-count" style="color:#fef08a">${craftPreview.durability}</span>` : ''}`
                      : `<span class="mc-win-sub">成品</span>`
                  }
                </button>
              </div>
              <button id="mcBenchClearBtn" class="g2-btn" type="button" style="font-size:11px">↺ 收回网格内材料</button>
            </div>
          </div>

          <div class="mc-section-lbl"><span>主背包（10×2 = 20 格）</span><span>右键材料拆半 · 拖拽至工作台</span></div>
          <div class="mc-backpack-grid">${backpackHtml}</div>

          <div class="mc-section-lbl"><span>快捷物品栏（副手 ${swapKeyLbl} + 1~9 共 10 格）</span></div>
          <div class="mc-hotbar-modal-grid">
            ${this.renderSlotHtml({ loc: 'offHand' }, p.equipment.offHand, { keyLabel: swapKeyLbl, draggable: true })}
            ${hotbarHtml}
          </div>
        </div>
      </div>
    `;
  }

  private getCampfireItemsKey(cf: PlacedCampfire): string {
    const ser = (st: ItemStack | null) => (st ? `${st.itemId}:${st.count}` : '_');
    return [
      cf.hasPot ? '1' : '0',
      cf.inputs.map(ser).join(','),
      ser(cf.fuel),
      cf.outputs.map(ser).join(','),
    ].join('|');
  }

  private syncOpenCampfireLive(): void {
    if (!this.activeCampfireId) return;
    const cf = this.state.campfires.find((c) => c.id === this.activeCampfireId);
    if (!cf) {
      this.closeCampfireModal();
      return;
    }
    const itemsKey = this.getCampfireItemsKey(cf);
    if (itemsKey !== this.lastCampfireItemsKey) {
      this.syncModal();
      return;
    }
    // Smoothly update burn countdown & 3 input cooking progress bars in place without breaking drag!
    const flameEl = this.root.querySelector<HTMLElement>('#cfFlameBadge');
    if (flameEl) {
      const burning = cf.burnRemainingSec > 0.05;
      flameEl.classList.toggle('burning', burning);
      flameEl.textContent = burning
        ? `🔥 燃烧中 · 当前木头剩余 ${Math.ceil(cf.burnRemainingSec)}s`
        : '🕯️ 待机 · 放木头与生米/面粉/水自动烹饪';
    }
    for (let i = 0; i < 3; i++) {
      const fill = this.root.querySelector<HTMLElement>(`#cfCookFill_${i}`);
      if (fill) {
        const pct = Math.max(0, Math.min(100, (cf.cookProgressSec[i] / CAMPFIRE_COOK_ITEM_SEC) * 100));
        fill.style.width = `${pct.toFixed(1)}%`;
      }
    }
  }

  private renderCampfireModalHtml(cf: PlacedCampfire): string {
    const p = this.state.player;
    const swapKeyLbl = formatKeyCodeLabel(this.settings.keys.swapHand);
    const interactLbl = formatKeyCodeLabel(this.settings.keys.interact);
    const burning = cf.burnRemainingSec > 0.05;

    const inputsHtml = cf.inputs
      .map((st, idx) => {
        const pct = Math.max(0, Math.min(100, (cf.cookProgressSec[idx] / CAMPFIRE_COOK_ITEM_SEC) * 100));
        return `
          <div class="cf-slot-wrap">
            ${this.renderSlotHtml({ loc: 'cfInput', index: idx }, st, { keyLabel: '食材', draggable: true })}
            <div class="cf-cook-track"><div class="cf-cook-fill" id="cfCookFill_${idx}" style="width:${pct.toFixed(1)}%"></div></div>
          </div>
        `;
      })
      .join('');

    const outputsHtml = cf.outputs
      .map((st, idx) =>
        this.renderSlotHtml({ loc: 'cfOutput', index: idx }, st, { keyLabel: '成品', draggable: true })
      )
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

    return `
      <div class="mc-backdrop" id="mcCampfireBackdrop">
        <div class="mc-window">
          <div class="mc-win-head">
            <div>
              <div class="mc-win-title">🔥 篝火石锅烹饪</div>
              <div class="mc-win-sub">每 1 份木材燃烧 1 分钟，每分钟每格烹饪 3 个物品（生米→熟米 / 面粉→馒头 / 水→开水，回复翻倍）</div>
            </div>
            <button id="mcCampfireCloseBtn" class="g2-btn">关闭 (${interactLbl})</button>
          </div>

          <div class="cf-stage-area">
            <div class="cf-left-col">
              <span class="mc-win-sub">待烹饪食物 / 饮用水（3 格）</span>
              <div class="cf-inputs-row">${inputsHtml}</div>
              <div class="cf-flame-badge ${burning ? 'burning' : ''}" id="cfFlameBadge">
                ${burning ? `🔥 燃烧中 · 当前木头剩余 ${Math.ceil(cf.burnRemainingSec)}s` : '🕯️ 待机 · 放木头与生米/面粉/水自动烹饪'}
              </div>
              <div class="cf-slot-wrap">
                ${this.renderSlotHtml({ loc: 'cfFuel' }, cf.fuel, { keyLabel: '燃料', draggable: true })}
                <span class="mc-win-sub">木材（1 份 = 60 秒）</span>
              </div>
            </div>

            <span class="mc-craft-arrow">➔</span>

            <div class="cf-outputs-col">
              <span class="mc-win-sub">烹饪成品（4 格）</span>
              <div class="cf-outputs-grid">${outputsHtml}</div>
              <span class="mc-win-sub">双击或 Shift+左键快速取出</span>
            </div>
          </div>

          <div class="mc-section-lbl"><span>主背包（10×2 = 20 格）</span><span>双击/Shift+左键快速放入食材或木材 · 右键材料拆半</span></div>
          <div class="mc-backpack-grid">${backpackHtml}</div>

          <div class="mc-section-lbl"><span>快捷物品栏（副手 ${swapKeyLbl} + 1~9 共 10 格）</span></div>
          <div class="mc-hotbar-modal-grid">
            ${this.renderSlotHtml({ loc: 'offHand' }, p.equipment.offHand, { keyLabel: swapKeyLbl, draggable: true })}
            ${hotbarHtml}
          </div>
        </div>
      </div>
    `;
  }

  // ==================== MODAL SYNC & DISPATCH ====================

  private syncModal(): void {
    const modalSlot = this.root.querySelector<HTMLElement>('#g2ModalSlot');
    if (!modalSlot) return;

    if (this.subModal === 'settings') {
      modalSlot.innerHTML = this.renderSettingsModalHtml();
      this.bindSettingsModalEvents(modalSlot);
      return;
    }

    if (this.subModal === 'guide') {
      modalSlot.innerHTML = this.renderGuideModalHtml();
      const close = () => {
        this.subModal = 'none';
        this.syncModal();
      };
      modalSlot.querySelector('#g2CloseSubModal')?.addEventListener('click', close);
      modalSlot.querySelector('#g2CloseGuideBtn')?.addEventListener('click', close);
      modalSlot.querySelector('#g2GuideBackdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) close();
      });
      return;
    }

    if (this.subModal === 'confirm_reset') {
      modalSlot.innerHTML = this.renderConfirmResetModalHtml();
      const cancel = () => {
        this.subModal = 'none';
        this.syncModal();
      };
      modalSlot.querySelector('#g2CancelResetBtn')?.addEventListener('click', cancel);
      modalSlot.querySelector('#g2ConfirmResetBtn')?.addEventListener('click', () => this.startFreshGame());
      modalSlot.querySelector('#g2ConfirmResetBackdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) cancel();
      });
      return;
    }

    if (this.subModal === 'coop_lobby') {
      modalSlot.innerHTML = this.renderCoopLobbyModalHtml();
      const close = () => {
        this.stopLobbyBrowser();
        this.subModal = 'none';
        this.syncModal();
      };
      modalSlot.querySelector('#g2CloseSubModal')?.addEventListener('click', close);
      modalSlot.querySelector('#g2CoopLobbyBackdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) close();
      });

      const nickInput = modalSlot.querySelector<HTMLInputElement>('#g2CoopNickInput');
      nickInput?.addEventListener('input', () => {
        this.playerNickname = nickInput.value.trim() || '幸存者';
        try {
          window.localStorage.setItem(NICKNAME_STORAGE_KEY, this.playerNickname);
        } catch {
          // ignore
        }
      });

      const createInput = modalSlot.querySelector<HTMLInputElement>('#g2CreateRoomCodeInput');
      createInput?.addEventListener('input', () => {
        this.createRoomCode = createInput.value.trim();
      });

      const joinInput = modalSlot.querySelector<HTMLInputElement>('#g2JoinRoomCodeInput');
      joinInput?.addEventListener('input', () => {
        this.joinRoomCodeInput = joinInput.value.trim();
      });

      modalSlot.querySelector('#g2RandCodeBtn')?.addEventListener('click', () => {
        this.createRoomCode = generateRandom5DigitCode();
        if (createInput) createInput.value = this.createRoomCode;
      });

      modalSlot.querySelector('#g2CreateRoomBtn')?.addEventListener('click', () => {
        void this.hostCoopRoom(createInput?.value ?? this.createRoomCode);
      });

      modalSlot.querySelector('#g2JoinRoomBtn')?.addEventListener('click', () => {
        void this.joinCoopRoom(joinInput?.value ?? this.joinRoomCodeInput);
      });

      modalSlot.querySelectorAll<HTMLButtonElement>('[data-join-listed-room]').forEach((btn) => {
        btn.addEventListener('click', () => {
          void this.joinCoopRoom(btn.dataset.joinListedRoom ?? '');
        });
      });

      modalSlot.querySelectorAll<HTMLButtonElement>('[data-resume-coop-slot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const slotId = btn.dataset.resumeCoopSlot ?? '';
          const found = game2SaveStore.listCoopSaves().find((c) => c.slotId === slotId);
          if (found?.activeRun) {
            void this.hostCoopRoom(createInput?.value ?? this.createRoomCode, found.activeRun);
          }
        });
      });

      modalSlot.querySelectorAll<HTMLButtonElement>('[data-resume-coop-auto]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.resumeCoopAuto);
          const entry = game2SaveStore.listCoopAutoSlots()[idx];
          if (entry?.state) {
            void this.hostCoopRoom(createInput?.value ?? this.createRoomCode, entry.state);
          }
        });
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

    if (this.screenMode === 'menu') {
      modalSlot.innerHTML = this.renderMainMenuHtml();
      modalSlot.querySelector('#g2MenuContinueBtn')?.addEventListener('click', () => this.continueGame());
      modalSlot.querySelector('#g2MenuStartBtn')?.addEventListener('click', () => this.requestReset('menu'));
      modalSlot.querySelector('#g2MenuLoadBtn')?.addEventListener('click', () => {
        this.subModal = 'load_slots';
        this.syncModal();
      });
      modalSlot.querySelector('#g2MenuCoopBtn')?.addEventListener('click', () => this.openCoopLobby());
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

    // Gate Destroyed => GAME OVER!
    if (this.state.status === 'gameover') {
      modalSlot.innerHTML = `
        <div class="mc-backdrop">
          <div class="g2-modal-card">
            <h2>🚨 安全区大门已破损 · 游戏结束</h2>
            <p>
              <strong>${this.state.deathReason || '安全区大门已被破坏，丧尸涌入安全区，游戏结束！'}</strong><br/>
              存活天数：第 <strong>${this.state.day}</strong> 天 ｜ 击杀丧尸：<strong>${this.state.kills}</strong> 只
            </p>
            <div class="g2-confirm-actions" style="margin-top:14px">
              <button id="g2GameOverMenuBtn" class="g2-btn">🏠 返回主菜单</button>
              ${!this.coopSession ? `<button id="g2GameOverRestartBtn" class="g2-btn primary">🔄 重新开始</button>` : ''}
            </div>
          </div>
        </div>
      `;
      modalSlot.querySelector('#g2GameOverRestartBtn')?.addEventListener('click', () => this.startFreshGame());
      modalSlot.querySelector('#g2GameOverMenuBtn')?.addEventListener('click', () => {
        if (this.coopSession) {
          this.stopCoopSession(true);
        } else {
          game2SaveStore.clearSoloRun();
        }
        this.closeAllOverlays();
        this.screenMode = 'menu';
        this.paused = false;
        this.syncAllUi();
      });
      return;
    }

    // Player Death (Game does NOT end — click Respawn to revive in Safe House!)
    if (this.state.status === 'dead') {
      modalSlot.innerHTML = `
        <div class="mc-backdrop">
          <div class="g2-modal-card respawn-card">
            <h2>💀 你倒下了</h2>
            <p>
              <strong>${this.state.deathReason}</strong><br/>
              第 <strong>${this.state.day}</strong> 天 ｜ 击杀丧尸：<strong>${this.state.kills}</strong> 只<br/>
              <span style="color:#94a3b8;font-size:12px">安全区大门仍完好，点击下方按钮即可在安全区满状态重生</span>
            </p>
            <div class="g2-confirm-actions" style="margin-top:14px">
              <button id="g2RespawnSafeBtn" class="g2-btn primary">🔄 在安全区重生</button>
            </div>
          </div>
        </div>
      `;
      modalSlot.querySelector('#g2RespawnSafeBtn')?.addEventListener('click', () => {
        respawnPlayerInSafeHouse(this.state);
        this.persist();
        this.syncAllUi();
      });
      return;
    }

    if (this.paused) {
      modalSlot.innerHTML = this.renderPauseMenuHtml();
      modalSlot.querySelector('#g2PauseResumeBtn')?.addEventListener('click', () => this.togglePause());
      modalSlot.querySelector('#g2PauseSaveBtn')?.addEventListener('click', () => {
        this.pendingOverwriteSlot = null;
        this.subModal = 'save_slots';
        this.syncModal();
      });
      modalSlot.querySelector('#g2PauseSaveCoopBtn')?.addEventListener('click', () => {
        this.persist();
        this.showToast(`💾 联机房间 ${this.coopSession!.roomCode} 进度已保存`);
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
        this.closeAllOverlays();
        if (this.coopSession) {
          this.stopCoopSession(true);
        } else {
          this.persist();
        }
        this.paused = false;
        this.screenMode = 'menu';
        this.syncAllUi();
      });
      return;
    }

    // Campfire Stone Pot Cooking Modal
    if (this.activeCampfireId !== null) {
      const cf = this.state.campfires.find((c) => c.id === this.activeCampfireId);
      if (!cf) {
        this.closeCampfireModal();
        return;
      }
      this.lastCampfireItemsKey = this.getCampfireItemsKey(cf);
      modalSlot.innerHTML = this.renderCampfireModalHtml(cf);
      modalSlot.querySelector('#mcCampfireCloseBtn')?.addEventListener('click', () => this.closeCampfireModal());
      modalSlot.querySelector('#mcCampfireBackdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) this.closeCampfireModal();
      });
      this.bindInventorySlots(modalSlot, false);
      return;
    }

    // Workbench Modal (3x3 or 5x5 + Interactive Recipe Book)
    if (this.activeBenchId !== null) {
      const wb = this.state.workbenches.find((w) => w.id === this.activeBenchId);
      if (!wb) {
        this.closeWorkbenchModal();
        return;
      }
      modalSlot.innerHTML = this.renderWorkbenchModalHtml(wb);
      modalSlot.querySelector('#mcBenchCloseBtn')?.addEventListener('click', () => this.closeWorkbenchModal());
      modalSlot.querySelector('#mcBenchBackdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) this.closeWorkbenchModal();
      });
      modalSlot.querySelector('#mcBenchClearBtn')?.addEventListener('click', () => {
        this.returnBenchGridToInventory();
        this.syncModal();
        this.syncHud();
      });
      modalSlot.querySelector('#mcBenchOutputBtn')?.addEventListener('click', () => {
        const dim = wb.tier === 3 ? 5 : 3;
        const res = claimCraftingGridOutput(this.state, this.benchGrid, dim, wb.tier);
        if (res.message) this.showToast(res.message);
        this.flushPendingSounds();
        this.persist();
        this.syncModal();
        this.syncHud();
      });

      modalSlot.querySelectorAll<HTMLButtonElement>('[data-recipe-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rec = CRAFT_RECIPES.find((r) => r.id === btn.dataset.recipeId);
          if (!rec) return;
          const dim = wb.tier === 3 ? 5 : 3;
          const res = autoFillWorkbenchRecipe(
            this.state.player,
            this.benchGrid,
            dim,
            rec,
            () => `af_${this.state.nextId++}`
          );
          if (!res.ok && res.message) this.showToast(res.message);
          this.syncModal();
          this.syncHud();
        });
      });

      this.bindInventorySlots(modalSlot, false);
      return;
    }

    // Safe House Storage Chest Modal (10x5 = 50 slots)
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
                <div class="mc-win-sub">拖拽存取/合并 · Shift+左键或双击一键存入/取出 · 右键材料拆半 · ${interactLbl}/Esc 关闭</div>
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

    if (!this.bagOpen) {
      modalSlot.innerHTML = '';
      return;
    }

    // Backpack Modal (10x2 main bag + 2x2 craft with quick workbench fill buttons!)
    const p = this.state.player;
    const mainItem = getActiveMainHandItem(p);
    const hasArmor = p.equipment.chestArmor !== null && (p.equipment.chestArmor.durability ?? 0) > 0;
    const hasKnife = mainItem !== null && mainItem.itemId === 'white_knife' && (mainItem.durability ?? 0) > 0;
    const craftPreview = evaluateCraftGrid(p.craftGrid);
    const swapKeyLbl = formatKeyCodeLabel(this.settings.keys.swapHand);
    const bagKeyLbl = formatKeyCodeLabel(this.settings.keys.openBag);

    const benchRecipes2x2 = CRAFT_RECIPES.filter((r) => r.gridSize === 2);
    const quickBenchBtnsHtml = benchRecipes2x2
      .map((rec) => {
        const ok = canAffordRecipe(p, p.craftGrid, rec);
        const matShort = rec.material === 'wood' ? '40木' : rec.material === 'stone' ? '40石' : '40铁';
        return `
          <button class="mc-quick-bench-btn ${ok ? '' : 'lacking'}" data-quick-bench="${rec.id}"
            title="一键摆放 ${matShort}（每格 10 份）合成${ITEM_META[rec.outputItemId].name}">
            ${ITEM_META[rec.outputItemId].name} (${matShort})
          </button>
        `;
      })
      .join('');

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
              <div class="mc-win-sub">拖拽交换/合并 · Shift+左键快捷移动 · 右键食物使用 / 右键材料拆半 · ${bagKeyLbl}/Esc 关闭</div>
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
              <span class="mc-win-sub">2×2 合成工作台(10×4) / 同款合并(×1.25) / 1材料修工具(+25%)</span>
              <div class="mc-craft-row">
                <div class="mc-craft-grid">${craftGridHtml}</div>
                <span class="mc-craft-arrow">➔</span>
                <button id="mcCraftOutputBtn" class="mc-slot mc-craft-output" title="${craftPreview ? `点击合成：${ITEM_META[craftPreview.itemId].name}${craftPreview.durability !== undefined ? `（耐久 ${craftPreview.durability}/${craftPreview.maxDurability}）` : ''}` : '放入 4×10 材料合成工作台，或同款武器/护甲，或工具+1对应材料修复'}">
                  ${
                    craftPreview
                      ? `<div class="mc-slot-svg">${ITEM_SVG[craftPreview.itemId]}</div>
                         ${craftPreview.durability !== undefined ? `<span class="mc-slot-count" style="color:#fef08a">${craftPreview.durability}</span>` : ''}`
                      : `<span class="mc-win-sub">成品</span>`
                  }
                </button>
              </div>
              <div class="mc-quick-bench-row">${quickBenchBtnsHtml}</div>
            </div>
          </div>

          <div class="mc-section-lbl"><span>主背包（10×2 = 20 格）</span><span>同款堆叠上限 20 · 右键材料拆分一半</span></div>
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
      this.flushPendingSounds();
      this.persist();
      this.syncModal();
      this.syncHud();
    });

    modalSlot.querySelectorAll<HTMLButtonElement>('[data-quick-bench]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = CRAFT_RECIPES.find((r) => r.id === btn.dataset.quickBench);
        if (!rec) return;
        const res = autoFillWorkbenchRecipe(
          this.state.player,
          this.state.player.craftGrid,
          2,
          rec,
          () => `af2_${this.state.nextId++}`
        );
        if (!res.ok && res.message) this.showToast(res.message);
        this.syncModal();
        this.syncHud();
      });
    });

    this.bindInventorySlots(modalSlot, false);
  }

  // ==================== EXTENDED DRAG-DROP (SUPPORTS 3x3 / 5x5 BENCH & CAMPFIRE!) ====================

  private getActiveCampfire(): PlacedCampfire | null {
    if (!this.activeCampfireId) return null;
    return this.state.campfires.find((c) => c.id === this.activeCampfireId) ?? null;
  }

  private getExtSlot(addr: ExtendedSlotAddress): ItemStack | null {
    if (addr.loc === 'bench') return this.benchGrid[addr.index] ?? null;
    if (addr.loc === 'cfInput') return this.getActiveCampfire()?.inputs[addr.index] ?? null;
    if (addr.loc === 'cfFuel') return this.getActiveCampfire()?.fuel ?? null;
    if (addr.loc === 'cfOutput') return this.getActiveCampfire()?.outputs[addr.index] ?? null;
    const p = this.state.player;
    if (addr.loc === 'hotbar') return p.hotbar[addr.index] ?? null;
    if (addr.loc === 'backpack') return p.backpack[addr.index] ?? null;
    if (addr.loc === 'craft') return p.craftGrid[addr.index] ?? null;
    if (addr.loc === 'chest') return this.state.safeHouse.chest[addr.index] ?? null;
    if (addr.loc === 'offHand') return p.equipment.offHand;
    return p.equipment.chestArmor;
  }

  private setExtSlot(addr: ExtendedSlotAddress, val: ItemStack | null): void {
    if (addr.loc === 'bench') {
      this.benchGrid[addr.index] = val;
      return;
    }
    const cf = this.getActiveCampfire();
    if (addr.loc === 'cfInput') {
      if (cf) cf.inputs[addr.index] = val;
      return;
    }
    if (addr.loc === 'cfFuel') {
      if (cf) cf.fuel = val;
      return;
    }
    if (addr.loc === 'cfOutput') {
      if (cf) cf.outputs[addr.index] = val;
      return;
    }
    const p = this.state.player;
    if (addr.loc === 'hotbar') p.hotbar[addr.index] = val;
    else if (addr.loc === 'backpack') p.backpack[addr.index] = val;
    else if (addr.loc === 'craft') p.craftGrid[addr.index] = val;
    else if (addr.loc === 'chest') this.state.safeHouse.chest[addr.index] = val;
    else if (addr.loc === 'offHand') p.equipment.offHand = val;
    else p.equipment.chestArmor = val;
  }

  private moveExtSlots(from: ExtendedSlotAddress, to: ExtendedSlotAddress): { ok: boolean; message?: string } {
    const isExt = (a: ExtendedSlotAddress) =>
      a.loc === 'bench' || a.loc === 'cfInput' || a.loc === 'cfFuel' || a.loc === 'cfOutput';
    if (!isExt(from) && !isExt(to)) {
      return moveOrSwapSlots(this.state, from as SlotAddress, to as SlotAddress);
    }
    if (slotKey(from) === slotKey(to)) return { ok: false };
    const src = this.getExtSlot(from);
    const dst = this.getExtSlot(to);
    if (!src) return { ok: false };

    if (to.loc === 'cfOutput') {
      return { ok: false, message: '右侧成品栏只能取出烹饪完成的食物或开水' };
    }
    if (to.loc === 'cfInput' && getCookedItemForInput(src.itemId) === null) {
      return { ok: false, message: '上方仅可放入生米、面粉或饮用水' };
    }
    if (to.loc === 'cfFuel' && src.itemId !== 'wood') {
      return { ok: false, message: '下方燃料槽目前仅可放入木材' };
    }
    if (from.loc === 'cfInput' && dst && getCookedItemForInput(dst.itemId) === null) {
      return { ok: false, message: '上方仅可放入生米、面粉或饮用水' };
    }
    if (from.loc === 'cfFuel' && dst && dst.itemId !== 'wood') {
      return { ok: false, message: '下方燃料槽目前仅可放入木材' };
    }
    if (from.loc === 'cfOutput' && dst !== null) {
      return { ok: false, message: '请拖到空格子或直接双击取出成品' };
    }
    if (to.loc === 'chestArmor' && src.category !== 'armor') {
      return { ok: false, message: '胸甲栏只能穿戴护甲装备！' };
    }
    if (from.loc === 'chestArmor' && dst && dst.category !== 'armor') {
      return { ok: false, message: '胸甲栏只能穿戴护甲装备！' };
    }
    if (dst && src.itemId === dst.itemId && ITEM_META[src.itemId].stackable) {
      const maxS = getMaxStackForItem(src.itemId);
      const space = maxS - dst.count;
      if (space > 0) {
        const take = Math.min(space, src.count);
        dst.count += take;
        src.count -= take;
        if (src.count <= 0) this.setExtSlot(from, null);
        return { ok: true };
      }
    }
    this.setExtSlot(to, src);
    this.setExtSlot(from, dst);
    return { ok: true };
  }

  private quickTransferInCampfire(addr: ExtendedSlotAddress): { ok: boolean; message?: string } {
    const cf = this.getActiveCampfire();
    if (!cf) return { ok: false };
    const st = this.getExtSlot(addr);
    if (!st) return { ok: false };

    if (addr.loc === 'cfInput' || addr.loc === 'cfFuel' || addr.loc === 'cfOutput') {
      if (addItemToInventory(this.state.player, st)) {
        this.setExtSlot(addr, null);
        return { ok: true };
      }
      return { ok: false, message: '背包与快捷栏已满' };
    }

    // From player inventory -> route wood to fuel slot, cookable food/water to top 3 input slots!
    if (st.itemId === 'wood') {
      const maxS = getMaxStackForItem('wood');
      if (!cf.fuel) {
        cf.fuel = st;
        this.setExtSlot(addr, null);
        return { ok: true };
      }
      if (cf.fuel.itemId === 'wood' && cf.fuel.count < maxS) {
        const take = Math.min(st.count, maxS - cf.fuel.count);
        cf.fuel.count += take;
        st.count -= take;
        if (st.count <= 0) this.setExtSlot(addr, null);
        return { ok: true };
      }
      return { ok: false, message: '篝火燃料槽已满' };
    }

    if (getCookedItemForInput(st.itemId) !== null) {
      const maxS = getMaxStackForItem(st.itemId);
      for (let i = 0; i < 3 && st.count > 0; i++) {
        const cur = cf.inputs[i];
        if (cur && cur.itemId === st.itemId && cur.count < maxS) {
          const take = Math.min(st.count, maxS - cur.count);
          cur.count += take;
          st.count -= take;
        }
      }
      if (st.count <= 0) {
        this.setExtSlot(addr, null);
        return { ok: true };
      }
      for (let i = 0; i < 3; i++) {
        if (!cf.inputs[i]) {
          cf.inputs[i] = st;
          this.setExtSlot(addr, null);
          return { ok: true };
        }
      }
      return { ok: false, message: '篝火上方 3 个食材槽已满' };
    }

    return quickTransferSlot(this.state, addr as SlotAddress, false);
  }

  private bindInventorySlots(modalSlot: HTMLElement, preferChest: boolean): void {
    const syncCoopIfCampfire = () => {
      const cf = this.getActiveCampfire();
      if (cf && this.coopSession) this.coopSession.sendCampfireSync(cf);
    };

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
        const res = this.moveExtSlots(this.dragSource, addr);
        this.dragSource = null;
        if (res.message) this.showToast(res.message);
        if (preferChest && this.coopSession) this.coopSession.sendChestSync(this.state.safeHouse.chest);
        syncCoopIfCampfire();
        this.persist();
        this.syncModal();
        this.syncHud();
      });

      const handleQuickMove = () => {
        if (this.activeCampfireId !== null) {
          const res = this.quickTransferInCampfire(addr);
          if (res.message) this.showToast(res.message);
          syncCoopIfCampfire();
          this.persist();
          this.syncModal();
          this.syncHud();
          return;
        }
        if (addr.loc === 'bench') {
          const st = this.benchGrid[addr.index];
          if (st && addItemToInventory(this.state.player, st)) {
            this.benchGrid[addr.index] = null;
          }
          this.syncModal();
          this.syncHud();
          return;
        }
        const res = quickTransferSlot(this.state, addr as SlotAddress, preferChest);
        if (res.message) this.showToast(res.message);
        if (preferChest && this.coopSession) this.coopSession.sendChestSync(this.state.safeHouse.chest);
        this.persist();
        this.syncModal();
        this.syncHud();
      };

      btn.addEventListener('click', (e) => {
        if (!e.shiftKey) return;
        handleQuickMove();
      });

      btn.addEventListener('dblclick', () => {
        handleQuickMove();
      });

      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const st = this.getExtSlot(addr);
        if (!st) return;

        if (addr.loc === 'bench') {
          if (ITEM_META[st.itemId].stackable && st.count >= 2) {
            const half = Math.floor(st.count / 2);
            const emptyIdx = this.benchGrid.findIndex((x) => x === null);
            if (emptyIdx >= 0) {
              st.count -= half;
              this.benchGrid[emptyIdx] = createItemStack(`bsplit_${this.state.nextId++}`, st.itemId, half);
              this.syncModal();
              return;
            }
          }
          return;
        }

        if (addr.loc === 'cfInput' || addr.loc === 'cfFuel' || addr.loc === 'cfOutput') {
          return;
        }

        if (st.category === 'material' || (e.shiftKey && ITEM_META[st.itemId].stackable)) {
          const sp = splitSlotStack(this.state, addr as SlotAddress);
          if (sp.ok) {
            this.persist();
            this.syncModal();
            this.syncHud();
          }
          return;
        }

        const res = useConsumableAtSlot(this.state, addr as SlotAddress);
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
