import { getGame2Config, isGame2TunerConnected, startGame2TunerBridge } from '../core/config';
import {
  applyGame2LiveCheat,
  canRepairDoorMaterials,
  claimCraftOutput,
  createNewGame2State,
  formatCycleClock,
  getPlayerEffectiveAtk,
  getPlayerEffectiveDef,
  isNightTime,
  isPlayerNearBed,
  isPlayerNearDoor,
  moveOrSwapSlots,
  quickTransferSlot,
  repairSafeHouseDoor,
  returnCraftGridToInventory,
  selectHotbarSlot,
  skipNightBySleeping,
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
import { game2SaveStore } from '../save/SaveStore';
import { computeCamera, renderGame2Canvas } from './canvasRenderer';
import { ITEM_SVG, renderSurvivorPaperDollSvg } from './sprites';

function parseSlotDataset(el: HTMLElement): SlotAddress | null {
  const loc = el.dataset.slotLoc;
  if (loc === 'hotbar') return { loc: 'hotbar', index: Number(el.dataset.slotIdx) };
  if (loc === 'backpack') return { loc: 'backpack', index: Number(el.dataset.slotIdx) };
  if (loc === 'craft') return { loc: 'craft', index: Number(el.dataset.slotIdx) };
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
  private input: InputState = { up: false, down: false, left: false, right: false };
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private mouseClientX = 0;
  private mouseClientY = 0;
  private lastFrameMs = performance.now();
  private lastHudSyncMs = 0;
  private lastSaveMs = 0;

  private bagOpen = false;
  private dragSource: SlotAddress | null = null;
  private lastWorldOverlayKey = '';
  private toastText = '';
  private toastTimer: number | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    const saved = game2SaveStore.loadSolo();
    this.state = saved.activeRun ?? createNewGame2State();

    this.mountViewport();
    this.bindInputs();
    this.syncHud();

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

  private showToast(text: string): void {
    this.toastText = text;
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastText = '';
      this.syncHud();
    }, 2400);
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

  private mountViewport(): void {
    this.root.innerHTML = `
      <div class="g2-viewport">
        <canvas id="game2Canvas"></canvas>
        <div class="g2-topbar" id="g2Topbar"></div>
        <div id="g2ToastSlot"></div>
        <div class="g2-world-overlay" id="g2WorldOverlay"></div>
        <div class="g2-bottom-hud" id="g2BottomHud"></div>
        <div id="g2ModalSlot"></div>
      </div>
    `;

    this.canvas = this.root.querySelector<HTMLCanvasElement>('#game2Canvas');
    this.ctx = this.canvas?.getContext('2d') ?? null;

    this.canvas?.addEventListener('mousemove', (e) => {
      this.mouseClientX = e.clientX;
      this.mouseClientY = e.clientY;
      this.updateFacingFromMouse();
    });

    this.canvas?.addEventListener('mousedown', (e) => {
      if (this.bagOpen || this.state.status !== 'playing') return;
      if (e.button === 0) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        triggerPlayerAttack(this.state, w.x, w.y);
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
        if (this.bagOpen) return;
        const delta = e.deltaY > 0 ? 1 : -1;
        const next = (this.state.player.selectedHotbarIndex + delta + 10) % 10;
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
    if (!this.canvas || this.bagOpen || this.state.status !== 'playing' || this.state.player.isSleeping) return;
    const w = this.screenToWorld(this.mouseClientX, this.mouseClientY);
    this.state.player.facingAngle = Math.atan2(w.y - this.state.player.y, w.x - this.state.player.x);
  }

  private toggleBackpack(): void {
    if (this.state.status !== 'playing') return;
    this.bagOpen = !this.bagOpen;
    if (!this.bagOpen) {
      returnCraftGridToInventory(this.state);
      this.dragSource = null;
    } else {
      this.input = { up: false, down: false, left: false, right: false };
    }
    this.syncModal();
    this.syncHud();
  }

  private bindInputs(): void {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const code = e.code;
      const k = e.key.toLowerCase();

      // Use physical key `e.code` first so Windows Chinese IME never blocks E / F / WASD / 1-9!
      if (code === 'KeyE' || k === 'e') {
        e.preventDefault();
        this.toggleBackpack();
        return;
      }
      if ((code === 'Escape' || k === 'escape') && this.bagOpen) {
        e.preventDefault();
        this.toggleBackpack();
        return;
      }
      if (code === 'KeyF' || k === 'f') {
        e.preventDefault();
        swapMainAndOffHand(this.state);
        this.persist();
        this.syncHud();
        if (this.bagOpen) this.syncModal();
        return;
      }

      // Hotbar keys 1-9 and 0 (slot 10)
      if (/^Digit[1-9]$/.test(code)) {
        selectHotbarSlot(this.state, Number(code.slice(5)) - 1);
        this.syncHud();
        if (this.bagOpen) this.syncModal();
        return;
      }
      if (code === 'Digit0') {
        selectHotbarSlot(this.state, 9);
        this.syncHud();
        if (this.bagOpen) this.syncModal();
        return;
      }
      if (k >= '1' && k <= '9') {
        selectHotbarSlot(this.state, Number(k) - 1);
        this.syncHud();
        if (this.bagOpen) this.syncModal();
        return;
      }
      if (k === '0') {
        selectHotbarSlot(this.state, 9);
        this.syncHud();
        if (this.bagOpen) this.syncModal();
        return;
      }

      if (this.bagOpen) return;
      if (code === 'KeyW' || code === 'ArrowUp' || k === 'w' || k === 'arrowup') this.input.up = true;
      if (code === 'KeyS' || code === 'ArrowDown' || k === 's' || k === 'arrowdown') this.input.down = true;
      if (code === 'KeyA' || code === 'ArrowLeft' || k === 'a' || k === 'arrowleft') this.input.left = true;
      if (code === 'KeyD' || code === 'ArrowRight' || k === 'd' || k === 'arrowright') this.input.right = true;
    });

    window.addEventListener('keyup', (e) => {
      const code = e.code;
      const k = e.key.toLowerCase();
      if (code === 'KeyW' || code === 'ArrowUp' || k === 'w' || k === 'arrowup') this.input.up = false;
      if (code === 'KeyS' || code === 'ArrowDown' || k === 's' || k === 'arrowdown') this.input.down = false;
      if (code === 'KeyA' || code === 'ArrowLeft' || k === 'a' || k === 'arrowleft') this.input.left = false;
      if (code === 'KeyD' || code === 'ArrowRight' || k === 'd' || k === 'arrowright') this.input.right = false;
    });

    window.addEventListener('blur', () => {
      this.input = { up: false, down: false, left: false, right: false };
    });
  }

  private loop(nowMs: number): void {
    const dt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;

    stepGame2(this.state, dt, this.bagOpen ? { up: false, down: false, left: false, right: false } : this.input);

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
      this.syncHud();
      if (this.state.status === 'dead') this.syncModal();
    }

    if (nowMs - this.lastSaveMs >= 3000) {
      this.lastSaveMs = nowMs;
      this.persist();
    }

    requestAnimationFrame((ts) => this.loop(ts));
  }

  /**
   * Positions the world-space Bed (Sleep / Wake + Skip Night) and Door (Repair) buttons directly over the objects!
   */
  private syncWorldInteractOverlay(camX: number, camY: number): void {
    const overlay = this.root.querySelector<HTMLElement>('#g2WorldOverlay');
    if (!overlay) return;
    if (this.bagOpen || this.state.status !== 'playing') {
      if (this.lastWorldOverlayKey !== 'hidden') {
        overlay.innerHTML = '';
        this.lastWorldOverlayKey = 'hidden';
      }
      return;
    }

    const s = this.state;
    const sh = s.safeHouse;
    const cfg = getGame2Config();
    const nearBed = isPlayerNearBed(s);
    const sleeping = s.player.isSleeping;
    const night = isNightTime(s);
    const showBed = sleeping || (nearBed && sh.durability > 0);
    const showDoor = isPlayerNearDoor(s) && sh.durability < sh.maxDurability;
    const canRepair = showDoor && canRepairDoorMaterials(s);

    const bedScreenX = Math.round(sh.bedX - camX);
    const bedScreenY = Math.round(sh.bedY - camY);
    const doorScreenX = Math.round(sh.doorX - camX);
    const doorScreenY = Math.round(sh.doorY - camY + 6);

    const structKey = `${showBed}|${sleeping}|${night}|${showDoor}|${canRepair}`;
    if (structKey !== this.lastWorldOverlayKey) {
      this.lastWorldOverlayKey = structKey;
      let html = '';
      if (showBed) {
        if (sleeping) {
          html += `
            <div class="g2-world-anchor" id="g2BedAnchor" style="left:${bedScreenX}px;top:${bedScreenY}px">
              <button id="g2WakeBtn" class="g2-world-btn wake-btn">☀️ 起床</button>
              <button id="g2SkipNightWorldBtn" class="g2-world-btn night-btn ${night ? '' : 'dimmed'}">⏭️ 跳过夜晚</button>
            </div>
          `;
        } else {
          html += `
            <div class="g2-world-anchor" id="g2BedAnchor" style="left:${bedScreenX}px;top:${bedScreenY}px">
              <button id="g2SleepWorldBtn" class="g2-world-btn">🛏️ 睡觉</button>
            </div>
          `;
        }
      }
      if (showDoor) {
        html += `
          <div class="g2-world-anchor" id="g2DoorAnchor" style="left:${doorScreenX}px;top:${doorScreenY}px">
            <button id="g2RepairWorldBtn" class="g2-world-btn ${canRepair ? '' : 'dimmed'}">
              🔨 修复 (${cfg.material.repairDoorWoodCost}木 ${cfg.material.repairDoorStoneCost}石)
            </button>
          </div>
        `;
      }
      overlay.innerHTML = html;

      overlay.querySelector('#g2SleepWorldBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const res = startSleepingOnBed(this.state);
        if (res.message) this.showToast(res.message);
        this.syncHud();
      });
      overlay.querySelector('#g2WakeBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        wakeUpFromBed(this.state);
        this.syncHud();
      });
      overlay.querySelector('#g2SkipNightWorldBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!isNightTime(this.state)) return;
        const res = skipNightBySleeping(this.state);
        if (res.message) this.showToast(res.message);
        this.persist();
        this.syncHud();
      });
      overlay.querySelector('#g2RepairWorldBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!canRepairDoorMaterials(this.state)) return;
        repairSafeHouseDoor(this.state);
        this.persist();
        this.syncHud();
      });
    } else {
      const bedAnchor = overlay.querySelector<HTMLElement>('#g2BedAnchor');
      if (bedAnchor) {
        bedAnchor.style.left = `${bedScreenX}px`;
        bedAnchor.style.top = `${bedScreenY}px`;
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

  private syncHud(): void {
    const s = this.state;
    const p = s.player;
    const clk = formatCycleClock(s);
    const night = isNightTime(s);
    const effAtk = getPlayerEffectiveAtk(s);
    const effDef = getPlayerEffectiveDef(s);
    const pct = (v: number, m: number) => Math.max(0, Math.min(100, (v / Math.max(1, m)) * 100));

    // 1. Floating Topbar
    const topbar = this.root.querySelector('#g2Topbar');
    if (topbar) {
      topbar.innerHTML = `
        <div class="g2-top-group">
          <span class="g2-chip ${night ? 'night' : 'day'}">${night ? '🌙' : '☀️'} 第 ${s.day} 天 · ${clk.phase} ${clk.remainingText}</span>
          <span class="g2-chip ${p.inSafeZone && s.safeHouse.durability > 0 ? 'safe' : 'danger'}">
            ${p.inSafeZone && s.safeHouse.durability > 0 ? `🏠 安全屋 · 房门 ${s.safeHouse.durability}/${s.safeHouse.maxDurability}` : s.safeHouse.durability <= 0 ? '🚨 房门已破损' : '⚠️ 村落危险区'}
          </span>
          <span class="g2-chip">🧟 丧尸 ${s.zombies.length} · 击杀 ${s.kills}</span>
          ${p.poison ? `<span class="g2-chip poison">☠️ 中毒 ${Math.ceil(p.poison.remainingSec)}s</span>` : ''}
          ${isGame2TunerConnected() ? `<span class="g2-chip tuner">🔧 修改器已连</span>` : ''}
        </div>
        <div class="g2-top-group">
          <button id="g2BagBtn" class="g2-btn">🎒 背包 (E)</button>
          <button id="g2SaveBtn" class="g2-btn">💾 存档</button>
          <button id="g2ResetBtn" class="g2-btn">🔄 重开</button>
        </div>
      `;
      topbar.querySelector('#g2BagBtn')?.addEventListener('click', () => this.toggleBackpack());
      topbar.querySelector('#g2SaveBtn')?.addEventListener('click', () => {
        this.persist();
        this.showToast('💾 存档已保存');
      });
      topbar.querySelector('#g2ResetBtn')?.addEventListener('click', () => {
        game2SaveStore.clearSoloRun();
        this.state = createNewGame2State();
        this.bagOpen = false;
        this.persist();
        this.syncModal();
        this.syncHud();
      });
    }

    // 2. Toast
    const toastSlot = this.root.querySelector('#g2ToastSlot');
    if (toastSlot) {
      toastSlot.innerHTML = this.toastText ? `<div class="g2-toast">${this.toastText}</div>` : '';
    }

    // 3. Immersive Bottom HUD (EXACT requested layout!)
    const bottomHud = this.root.querySelector('#g2BottomHud');
    if (bottomHud) {
      const mainItem = getActiveMainHandItem(p);
      const offItem = p.equipment.offHand;
      const armorItem = p.equipment.chestArmor;
      const fmtDur = (st: ItemStack | null) =>
        st && st.durability !== undefined ? `${st.durability}/${st.maxDurability}` : '--';

      const hotbarHtml = p.hotbar
        .map((st, idx) =>
          this.renderSlotHtml({ loc: 'hotbar', index: idx }, st, {
            keyLabel: idx === 9 ? '0' : String(idx + 1),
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
            <div class="g2-offhand-wrap" title="副手槽（按 F 与当前主手快速切换）">
              ${this.renderSlotHtml({ loc: 'offHand' }, offItem, { keyLabel: 'F' })}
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

      // Clicking a hotbar slot switches to it; right-clicking consumes food/water/medicine!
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

  private syncModal(): void {
    const modalSlot = this.root.querySelector('#g2ModalSlot');
    if (!modalSlot) return;

    if (this.state.status === 'dead') {
      modalSlot.innerHTML = `
        <div class="mc-backdrop">
          <div class="g2-modal-card">
            <h2>💀 你在末日孤村倒下了</h2>
            <p>
              死因：<strong>${this.state.deathReason}</strong><br/>
              存活天数：第 <strong>${this.state.day}</strong> 天 ｜ 击杀丧尸：<strong>${this.state.kills}</strong> 只
            </p>
            <button id="g2RespawnBtn" class="g2-btn primary" style="margin-top:12px;padding:8px 20px">🔄 重新开始生存</button>
          </div>
        </div>
      `;
      modalSlot.querySelector('#g2RespawnBtn')?.addEventListener('click', () => {
        game2SaveStore.clearSoloRun();
        this.state = createNewGame2State();
        this.bagOpen = false;
        this.persist();
        this.syncModal();
        this.syncHud();
      });
      return;
    }

    if (!this.bagOpen) {
      modalSlot.innerHTML = '';
      return;
    }

    const p = this.state.player;
    const mainItem = getActiveMainHandItem(p);
    const hasArmor = p.equipment.chestArmor !== null && (p.equipment.chestArmor.durability ?? 0) > 0;
    const hasKnife = mainItem !== null && mainItem.itemId === 'white_knife' && (mainItem.durability ?? 0) > 0;
    const craftPreview = evaluateCraftGrid(p.craftGrid);

    const craftGridHtml = p.craftGrid
      .map((st, idx) => this.renderSlotHtml({ loc: 'craft', index: idx }, st, { draggable: true }))
      .join('');

    const backpackHtml = p.backpack
      .map((st, idx) => this.renderSlotHtml({ loc: 'backpack', index: idx }, st, { draggable: true }))
      .join('');

    const hotbarHtml = p.hotbar
      .map((st, idx) =>
        this.renderSlotHtml({ loc: 'hotbar', index: idx }, st, {
          keyLabel: idx === 9 ? '0' : String(idx + 1),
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
              <div class="mc-win-sub">拖拽交换/合并物品 · Shift+左键或双击快捷切换 · 右键吃喝/穿戴 · E/Esc 关闭</div>
            </div>
            <button id="mcCloseBtn" class="g2-btn">关闭 (E)</button>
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
                <span class="mc-win-sub">副手 (F)</span>
                ${this.renderSlotHtml({ loc: 'offHand' }, p.equipment.offHand, { keyLabel: 'F', draggable: true })}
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

          <div class="mc-section-lbl"><span>主背包（5×4 = 20 格）</span><span>同款堆叠上限 20 · 武器/胸甲单格 1 件</span></div>
          <div class="mc-backpack-grid">${backpackHtml}</div>

          <div class="mc-section-lbl"><span>快捷物品栏（10 格 · 键盘 1~9 / 0 切换）</span></div>
          <div class="mc-hotbar-modal-grid">${hotbarHtml}</div>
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

    // Bind Drag-Drop, Shift/Double-Click Quick Transfer & Right-Click Consume on EVERY slot!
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
          const res = quickTransferSlot(this.state, addr);
          if (res.message) this.showToast(res.message);
          this.persist();
          this.syncModal();
          this.syncHud();
        }
      });

      btn.addEventListener('dblclick', () => {
        const res = quickTransferSlot(this.state, addr);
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
}
