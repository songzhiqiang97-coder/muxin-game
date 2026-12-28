import { getGame2Config, isGame2TunerConnected, startGame2TunerBridge } from '../core/config';
import {
  applyGame2LiveCheat,
  createNewGame2State,
  formatCycleClock,
  getPlayerEffectiveAtk,
  getPlayerEffectiveDef,
  isNightTime,
  repairSafeHouseDoor,
  skipNightBySleeping,
  stepGame2,
  synthesizeTwoGearSlots,
  togglePlayerSleep,
  triggerPlayerAttack,
  useOrEquipBagSlot,
  type GearSlotRef,
  type InputState,
} from '../core/engine';
import { canSynthesizeItems, countItemInBag, ITEM_META, RARITY_META } from '../core/items';
import type { Game2State, ItemStack } from '../core/types';
import { game2SaveStore } from '../save/SaveStore';
import { renderGame2Canvas } from './canvasRenderer';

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

  private synthMode = false;
  private synthFirstRef: GearSlotRef | null = null;
  private toastText = '';
  private toastTimer: number | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    const saved = game2SaveStore.loadSolo();
    this.state = saved.activeRun ?? createNewGame2State();

    this.mountShell();
    this.bindGlobalInputs();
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
        this.showToast('🔧 已从数值修改器同步最新参数！');
        this.syncHud();
      },
      (cmd) => {
        applyGame2LiveCheat(this.state, cmd);
        this.persist();
        this.showToast(`🔧 修改器指令已生效：${cmd.action}`);
        this.syncHud();
      },
      () => {
        this.syncHud();
      }
    );

    requestAnimationFrame((ts) => this.loop(ts));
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

  private mountShell(): void {
    this.root.innerHTML = `
      <div class="g2-shell">
        <header class="g2-topbar" id="g2Topbar"></header>
        <div class="g2-main">
          <aside class="g2-panel" id="g2LeftPanel"></aside>
          <main class="g2-canvas-wrap" id="g2CanvasWrap">
            <canvas id="game2Canvas"></canvas>
            <div id="g2ToastSlot"></div>
            <div class="g2-canvas-hint">WASD 移动（敏捷越高越快） · 鼠标左键朝指针挥刀攻击 · 靠近掉落物自动拾取 · 虚线圈为 5 格视野</div>
          </main>
          <aside class="g2-panel" id="g2RightPanel"></aside>
        </div>
      </div>
      <div id="g2ModalSlot"></div>
    `;

    this.canvas = this.root.querySelector<HTMLCanvasElement>('#game2Canvas');
    this.ctx = this.canvas?.getContext('2d') ?? null;

    this.canvas?.addEventListener('mousemove', (e) => {
      this.mouseClientX = e.clientX;
      this.mouseClientY = e.clientY;
      this.updateFacingFromMouse();
    });

    this.canvas?.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.canvas) return;
      this.mouseClientX = e.clientX;
      this.mouseClientY = e.clientY;
      const worldPt = this.screenToWorld(e.clientX, e.clientY);
      triggerPlayerAttack(this.state, worldPt.x, worldPt.y);
      this.syncHud();
    });
  }

  private screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    if (!this.canvas) return { x: this.state.player.x, y: this.state.player.y };
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const worldW = this.state.mapTilesW * this.state.tileSize;
    const worldH = this.state.mapTilesH * this.state.tileSize;
    const camX = Math.max(0, Math.min(worldW - rect.width, this.state.player.x - rect.width / 2));
    const camY = Math.max(0, Math.min(worldH - rect.height, this.state.player.y - rect.height / 2));
    return { x: camX + sx, y: camY + sy };
  }

  private updateFacingFromMouse(): void {
    if (!this.canvas || this.state.status !== 'playing') return;
    const w = this.screenToWorld(this.mouseClientX, this.mouseClientY);
    this.state.player.facingAngle = Math.atan2(w.y - this.state.player.y, w.x - this.state.player.x);
  }

  private bindGlobalInputs(): void {
    const setKey = (key: string, down: boolean) => {
      const k = key.toLowerCase();
      if (k === 'w' || k === 'arrowup') this.input.up = down;
      if (k === 's' || k === 'arrowdown') this.input.down = down;
      if (k === 'a' || k === 'arrowleft') this.input.left = down;
      if (k === 'd' || k === 'arrowright') this.input.right = down;
    };
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      setKey(e.key, true);
    });
    window.addEventListener('keyup', (e) => setKey(e.key, false));
    window.addEventListener('blur', () => {
      this.input = { up: false, down: false, left: false, right: false };
    });
  }

  private loop(nowMs: number): void {
    const dt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;

    stepGame2(this.state, dt, this.input);

    // Resize canvas cleanly to container
    if (this.canvas && this.ctx) {
      const rect = this.canvas.getBoundingClientRect();
      const w = Math.max(300, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      renderGame2Canvas(this.ctx, w, h, this.state);
    }

    if (nowMs - this.lastHudSyncMs >= 160) {
      this.lastHudSyncMs = nowMs;
      this.syncHud();
    }

    if (nowMs - this.lastSaveMs >= 3000) {
      this.lastSaveMs = nowMs;
      this.persist();
    }

    requestAnimationFrame((ts) => this.loop(ts));
  }

  private isRefEqual(a: GearSlotRef | null, b: GearSlotRef): boolean {
    if (!a) return false;
    if (a.loc !== b.loc) return false;
    if (a.loc === 'bag' && b.loc === 'bag') return a.index === b.index;
    return true;
  }

  private handleGearSlotInteraction(ref: GearSlotRef): void {
    const p = this.state.player;
    const stack: ItemStack | null =
      ref.loc === 'mainHand'
        ? p.equipment.mainHand
        : ref.loc === 'bodyArmor'
          ? p.equipment.bodyArmor
          : p.bag[ref.index] ?? null;

    if (this.synthMode) {
      if (!stack || (stack.category !== 'weapon' && stack.category !== 'armor')) {
        this.showToast('合成模式：请选择两件同款同品质的武器或防具！');
        return;
      }
      if (!this.synthFirstRef) {
        this.synthFirstRef = ref;
        this.syncHud();
        return;
      }
      if (this.isRefEqual(this.synthFirstRef, ref)) {
        this.synthFirstRef = null;
        this.syncHud();
        return;
      }
      const res = synthesizeTwoGearSlots(this.state, this.synthFirstRef, ref);
      this.synthFirstRef = null;
      this.synthMode = false;
      if (res.message) this.showToast(res.message);
      this.persist();
      this.syncHud();
      return;
    }

    if (ref.loc === 'bag') {
      const res = useOrEquipBagSlot(this.state, ref.index);
      if (res.message) this.showToast(res.message);
      this.persist();
      this.syncHud();
    } else {
      this.showToast('点击【🔧 装备合成】后，可选中已穿戴与背包中的同款装备合并提升 +25% 耐久！');
    }
  }

  private renderSlotButton(ref: GearSlotRef, label: string, stack: ItemStack | null): string {
    const isPicked = this.isRefEqual(this.synthFirstRef, ref);
    const dataAttr =
      ref.loc === 'bag' ? `data-slot-loc="bag" data-slot-idx="${ref.index}"` : `data-slot-loc="${ref.loc}"`;

    if (!stack) {
      return `
        <button class="g2-slot" ${dataAttr}>
          <span class="g2-slot-tag">${label}</span>
          <span class="g2-slot-sub">空</span>
        </button>
      `;
    }

    const meta = ITEM_META[stack.itemId];
    const rMeta = RARITY_META[stack.rarity];
    const sub =
      stack.durability !== undefined
        ? `耐久 ${stack.durability}/${stack.maxDurability}`
        : `×${stack.count}`;
    return `
      <button class="g2-slot ${isPicked ? 'synth-pick' : ''}"
        style="border-color:${isPicked ? '#facc15' : rMeta.color};background:${rMeta.bg}"
        title="${meta.name}（${rMeta.name}）：${meta.description()}"
        ${dataAttr}>
        <span class="g2-slot-tag">${label}</span>
        <span class="g2-slot-icon">${meta.icon}</span>
        <span class="g2-slot-name">${meta.name}</span>
        <span class="g2-slot-sub">${sub}</span>
      </button>
    `;
  }

  private syncHud(): void {
    const cfg = getGame2Config();
    const s = this.state;
    const p = s.player;
    const clk = formatCycleClock(s);
    const night = isNightTime(s);
    const effAtk = getPlayerEffectiveAtk(s);
    const effDef = getPlayerEffectiveDef(s);
    const woodCount = countItemInBag(p, 'wood');
    const stoneCount = countItemInBag(p, 'stone');

    // 1. Topbar
    const topbar = this.root.querySelector('#g2Topbar');
    if (topbar) {
      topbar.innerHTML = `
        <div class="g2-top-left">
          <span class="g2-title">☣️ 末日孤村 · 新手村生存</span>
          <span class="g2-pill ${night ? 'night' : 'day'}">${night ? '🌙' : '☀️'} 第 ${s.day} 天 · ${clk.phase}（剩余 ${clk.remainingText}）</span>
          <span class="g2-pill ${p.inSafeZone && s.safeHouse.durability > 0 ? 'safe' : 'danger'}">
            ${p.inSafeZone && s.safeHouse.durability > 0 ? '🏠 安全屋内' : s.safeHouse.durability <= 0 ? '🚨 房门破损' : '⚠️ 村落危险区'}
          </span>
          <span class="g2-pill">🧟 周边丧尸 ${s.zombies.length} · 击杀 ${s.kills}</span>
          ${isGame2TunerConnected() ? `<span class="g2-pill tuner">🔧 修改器已连接</span>` : ''}
        </div>
        <div class="g2-top-right">
          <button id="g2SaveBtn" class="g2-btn">💾 立即存档</button>
          <button id="g2ResetBtn" class="g2-btn">🔄 重新开局</button>
        </div>
      `;
      topbar.querySelector('#g2SaveBtn')?.addEventListener('click', () => {
        this.persist();
        this.showToast('💾 单人末日存档已保存！');
      });
      topbar.querySelector('#g2ResetBtn')?.addEventListener('click', () => {
        game2SaveStore.clearSoloRun();
        this.state = createNewGame2State();
        this.synthMode = false;
        this.synthFirstRef = null;
        this.persist();
        this.syncHud();
      });
    }

    // 2. Left Panel: 7 Core Stats + Safe House Controls
    const left = this.root.querySelector('#g2LeftPanel');
    if (left) {
      const pct = (v: number, m: number) => Math.max(0, Math.min(100, (v / Math.max(1, m)) * 100));
      const canRepair =
        s.safeHouse.durability < s.safeHouse.maxDurability &&
        woodCount >= cfg.material.repairDoorWoodCost &&
        stoneCount >= cfg.material.repairDoorStoneCost;

      left.innerHTML = `
        <div class="g2-section-title"><span>❤️ 幸存者状态（归 0 即死亡）</span></div>

        ${
          p.poison
            ? `<div class="g2-poison-banner">☠️ 中毒中！每秒 -${p.poison.dps} 血（剩余 ${Math.ceil(p.poison.remainingSec)} 秒）</div>`
            : ''
        }

        <div class="g2-bar-row">
          <div class="g2-bar-head"><span>❤️ 生命 ${p.inSafeZone && s.safeHouse.durability > 0 ? `(+${cfg.player.safeHpRegenPerMin * (p.isSleeping ? cfg.player.sleepHpRegenMult : 1)}/分)` : ''}</span><strong>${Math.ceil(p.hp)} / ${p.maxHp}</strong></div>
          <div class="g2-bar-track"><div class="g2-bar-fill fill-hp" style="width:${pct(p.hp, p.maxHp)}%"></div></div>
        </div>

        <div class="g2-bar-row">
          <div class="g2-bar-head"><span>🧠 精神 ${p.isSleeping ? `(+${cfg.player.sleepSanityRegenPerMin}/分)` : `(-${cfg.player.sanityDrainPerMin}/分)`}</span><strong>${Math.ceil(p.sanity)} / ${p.maxSanity}</strong></div>
          <div class="g2-bar-track"><div class="g2-bar-fill fill-sanity" style="width:${pct(p.sanity, p.maxSanity)}%"></div></div>
        </div>

        <div class="g2-bar-row">
          <div class="g2-bar-head"><span>🍚 食物 (-${cfg.player.foodDrainPerMin}/分)</span><strong>${Math.ceil(p.food)} / ${p.maxFood}</strong></div>
          <div class="g2-bar-track"><div class="g2-bar-fill fill-food" style="width:${pct(p.food, p.maxFood)}%"></div></div>
        </div>

        <div class="g2-bar-row">
          <div class="g2-bar-head"><span>💧 水分 (-${cfg.player.waterDrainPerMin}/分)</span><strong>${Math.ceil(p.water)} / ${p.maxWater}</strong></div>
          <div class="g2-bar-track"><div class="g2-bar-fill fill-water" style="width:${pct(p.water, p.maxWater)}%"></div></div>
        </div>

        <div class="g2-stat-grid">
          <div class="g2-stat-box"><div class="g2-stat-val">${effAtk}</div><div class="g2-stat-lbl">⚔️ 攻击</div></div>
          <div class="g2-stat-box"><div class="g2-stat-val">${effDef}</div><div class="g2-stat-lbl">🛡️ 防御</div></div>
          <div class="g2-stat-box"><div class="g2-stat-val">${p.agility}</div><div class="g2-stat-lbl">👟 敏捷</div></div>
        </div>

        <div class="g2-house-box">
          <div class="g2-section-title" style="margin-bottom:4px">
            <span>🏠 安全屋房门</span>
            <span style="font-size:11px;color:${p.inSafeZone ? '#fb923c' : '#86efac'}">${p.inSafeZone ? `屋内损耗 -${cfg.player.safeHouseDrainPerMin}/分` : '出门免损耗'}</span>
          </div>
          <div class="g2-bar-row" style="margin-bottom:4px">
            <div class="g2-bar-head"><span>房门耐久</span><strong>${s.safeHouse.durability} / ${s.safeHouse.maxDurability}</strong></div>
            <div class="g2-bar-track"><div class="g2-bar-fill fill-door" style="width:${pct(s.safeHouse.durability, s.safeHouse.maxDurability)}%"></div></div>
          </div>
          <div style="font-size:11px;color:var(--muted)">当前建材：🪵 ${woodCount} 木材 ｜ 🪨 ${stoneCount} 石头</div>
          <div class="g2-house-actions">
            <button id="g2RepairBtn" class="g2-btn ${canRepair ? 'safe-btn' : ''}" ${canRepair ? '' : 'disabled'}>
              🔨 修门（${cfg.material.repairDoorWoodCost}木+${cfg.material.repairDoorStoneCost}石 → +${cfg.player.repairDoorDurability}耐久）
            </button>
            <button id="g2SleepBtn" class="g2-btn ${p.isSleeping ? 'primary' : ''}" ${p.inSafeZone && s.safeHouse.durability > 0 ? '' : 'disabled'}>
              ${p.isSleeping ? '☀️ 停止睡觉（精神恢复中）' : '🛏️ 安全屋睡觉（+15精神/分 · 回血×2）'}
            </button>
            <button id="g2SkipNightBtn" class="g2-btn primary" ${p.inSafeZone && night && s.safeHouse.durability > 0 ? '' : 'disabled'}>
              ⏭️ 睡觉跳过夜晚（直达次日清晨）
            </button>
          </div>
        </div>
      `;

      left.querySelector('#g2RepairBtn')?.addEventListener('click', () => {
        const res = repairSafeHouseDoor(this.state);
        if (res.message) this.showToast(res.message);
        this.persist();
        this.syncHud();
      });
      left.querySelector('#g2SleepBtn')?.addEventListener('click', () => {
        const res = togglePlayerSleep(this.state);
        if (res.message) this.showToast(res.message);
        this.syncHud();
      });
      left.querySelector('#g2SkipNightBtn')?.addEventListener('click', () => {
        const res = skipNightBySleeping(this.state);
        if (res.message) this.showToast(res.message);
        this.persist();
        this.syncHud();
      });
    }

    // 3. Right Panel: Equipment Slots + 8-Slot Backpack + +25% Gear Synthesis + Log
    const right = this.root.querySelector('#g2RightPanel');
    if (right) {
      // Check if player owns any synthesizable pair
      const allGear: ItemStack[] = [
        ...(p.equipment.mainHand ? [p.equipment.mainHand] : []),
        ...(p.equipment.bodyArmor ? [p.equipment.bodyArmor] : []),
        ...(p.bag.filter((x): x is ItemStack => x !== null && (x.category === 'weapon' || x.category === 'armor'))),
      ];
      let hasPair = false;
      for (let i = 0; i < allGear.length; i++) {
        for (let j = i + 1; j < allGear.length; j++) {
          if (canSynthesizeItems(allGear[i], allGear[j])) hasPair = true;
        }
      }

      const bagHtml = p.bag
        .map((st, idx) => this.renderSlotButton({ loc: 'bag', index: idx }, `格${idx + 1}`, st))
        .join('');

      const logsHtml = s.logs
        .slice(0, 18)
        .map(
          (l) => `<div class="g2-log-item tone-${l.tone}"><span class="g2-log-time">${l.timeText}</span>${l.text}</div>`
        )
        .join('');

      right.innerHTML = `
        <div class="g2-section-title">
          <span>🎒 装备栏与背包（${p.bag.filter(Boolean).length}/${p.bag.length}）</span>
          <button id="g2SynthToggleBtn" class="g2-btn ${this.synthMode ? 'primary' : ''}">
            ${this.synthMode ? '取消合成' : `🔧 同款合成${hasPair ? ' ✨' : ''}`}
          </button>
        </div>

        ${
          this.synthMode
            ? `<div class="g2-synth-bar"><span>${this.synthFirstRef ? '请点击第 2 件同款装备/武器完成合成（总耐久 ×1.25）！' : '请点击第 1 件要保留合成的武器或防具'}</span></div>`
            : ''
        }

        <div class="g2-equip-grid">
          ${this.renderSlotButton({ loc: 'mainHand' }, '主手', p.equipment.mainHand)}
          <div class="g2-slot" title="副手槽（后续版本扩展盾牌/手电）"><span class="g2-slot-tag">副手</span><span class="g2-slot-sub">预留</span></div>
          ${this.renderSlotButton({ loc: 'bodyArmor' }, '防具', p.equipment.bodyArmor)}
        </div>

        <div class="g2-bag-grid">${bagHtml}</div>

        <div class="g2-section-title" style="margin-top:4px">
          <span>📜 生存日志</span>
          <span style="font-size:10.5px;color:var(--muted)">点击食物/水/药使用</span>
        </div>
        <div class="g2-log-list">${logsHtml}</div>
      `;

      right.querySelector('#g2SynthToggleBtn')?.addEventListener('click', () => {
        this.synthMode = !this.synthMode;
        this.synthFirstRef = null;
        this.syncHud();
      });

      right.querySelectorAll<HTMLButtonElement>('[data-slot-loc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const loc = btn.dataset.slotLoc;
          if (loc === 'mainHand') this.handleGearSlotInteraction({ loc: 'mainHand' });
          else if (loc === 'bodyArmor') this.handleGearSlotInteraction({ loc: 'bodyArmor' });
          else if (loc === 'bag') this.handleGearSlotInteraction({ loc: 'bag', index: Number(btn.dataset.slotIdx) });
        });
      });
    }

    // 4. Toast
    const toastSlot = this.root.querySelector('#g2ToastSlot');
    if (toastSlot) {
      toastSlot.innerHTML = this.toastText ? `<div class="g2-toast">${this.toastText}</div>` : '';
    }

    // 5. Death Modal
    const modalSlot = this.root.querySelector('#g2ModalSlot');
    if (modalSlot) {
      if (s.status === 'dead') {
        modalSlot.innerHTML = `
          <div class="g2-modal-backdrop">
            <div class="g2-modal-card">
              <h2>💀 你在末日孤村倒下了</h2>
              <p>
                死因：<strong>${s.deathReason}</strong><br/>
                存活天数：第 <strong>${s.day}</strong> 天 ｜ 击杀丧尸：<strong>${s.kills}</strong> 只
              </p>
              <button id="g2RespawnBtn" class="g2-btn primary" style="margin-top:12px;padding:8px 20px">🔄 重新开始生存</button>
            </div>
          </div>
        `;
        modalSlot.querySelector('#g2RespawnBtn')?.addEventListener('click', () => {
          game2SaveStore.clearSoloRun();
          this.state = createNewGame2State();
          this.synthMode = false;
          this.synthFirstRef = null;
          this.persist();
          this.syncHud();
        });
      } else {
        modalSlot.innerHTML = '';
      }
    }
  }
}
