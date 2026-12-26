import {
  DIFFICULTY_META,
  getActiveBalanceConfig,
  getDifficultyPreset,
  isTunerConnected,
  setActiveBalanceConfig,
  startTunerBridge,
} from '../core/balance';
import {
  applyLiveCheat,
  buyUpgrade,
  castSkill,
  clickTile,
  createNewRun,
  getEffectiveAtk,
  getLockedTileKeys,
  getNearestHiddenMonsterDistance,
  getReachableTileKeys,
  getUpgradeCost,
  tileKey,
  useInventoryItem,
} from '../core/engine';
import { getItemDef } from '../core/items';
import type { DifficultyId, GameState, RoleId, SpecId, Tile, UpgradeKey } from '../core/types';
import { ALL_MAPS, getMapTheme } from '../maps';
import { getRoleMeta, getSpecDef, ROLES } from '../roles/specs';
import { saveStore } from '../save/SaveStore';
import { soundEngine } from './audio';
import { getMonsterIconSvg, getRoleIconSvg, getRuneSvg, ITEM_ICONS } from './icons';

type ArmedAction =
  | { kind: 'skill'; index: 0 | 1 }
  | { kind: 'item'; uid: string; itemId: string }
  | null;

export class TempleApp {
  private root: HTMLElement;
  private screen: 'lobby' | 'game' = 'lobby';
  private lobbyMode: 'solo' | 'coop' = 'solo';
  private selectedMapId = 'base_temple';
  private selectedDifficulty: DifficultyId = 'normal';
  private selectedRole: RoleId = 'warrior';
  private selectedSpec: SpecId = 'warrior_shield';
  private customSeed = '';

  private gameState: GameState | null = null;
  private armedAction: ArmedAction = null;
  private toastText = '';
  private toastTimer: number | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.selectedDifficulty = getActiveBalanceConfig().difficulty;
    this.syncDefaultSpec();
    this.render();

    // Live connection to standalone Windows .exe tuner
    startTunerBridge(
      (cfg) => {
        this.selectedDifficulty = cfg.difficulty;
        this.showToast(`已从数值修改器同步配置（${cfg.maxFloors}层 / ${cfg.soloBoardSize}×${cfg.soloBoardSize}）`);
        this.render();
      },
      (cmd) => {
        if (this.gameState) {
          applyLiveCheat(this.gameState, cmd);
          this.persistCurrentGame();
          soundEngine.play('loot');
          this.showToast(`修改器指令已生效：${cmd.action}`);
          this.render();
        } else {
          this.showToast('请先进入一局游戏再使用战局修改指令');
          this.render();
        }
      },
      () => {
        this.render();
      }
    );
  }

  private syncDefaultSpec(): void {
    const roleMeta = getRoleMeta(this.selectedRole);
    if (!roleMeta.specs.includes(this.selectedSpec)) {
      const saved = saveStore.loadSoloProgress(this.selectedRole, this.selectedMapId);
      if (saved.lastSpecId && roleMeta.specs.includes(saved.lastSpecId)) {
        this.selectedSpec = saved.lastSpecId;
      } else {
        this.selectedSpec = roleMeta.specs[0];
      }
    }
  }

  private showToast(text: string): void {
    this.toastText = text;
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastText = '';
      this.render();
    }, 2400);
  }

  private persistCurrentGame(): void {
    if (!this.gameState || this.gameState.mode !== 'solo') return;
    const roleId = this.gameState.player.roleId;
    const mapId = this.gameState.mapId;
    const prev = saveStore.loadSoloProgress(roleId, mapId);
    const bestFloor = Math.max(prev.bestFloor, this.gameState.floor);
    saveStore.saveSoloProgress(roleId, mapId, {
      ...prev,
      bestFloor,
      lastSpecId: this.gameState.player.specId,
      activeRun: this.gameState.status === 'playing' ? this.gameState : null,
    });
  }

  private startNewSoloRun(overrideSeed?: string): void {
    const seed = overrideSeed ?? this.customSeed;
    const state = createNewRun(
      this.selectedRole,
      this.selectedSpec,
      this.selectedMapId,
      seed,
      'solo',
      this.selectedDifficulty
    );
    const prev = saveStore.loadSoloProgress(this.selectedRole, this.selectedMapId);
    saveStore.saveSoloProgress(this.selectedRole, this.selectedMapId, {
      ...prev,
      bestFloor: Math.max(prev.bestFloor, 1),
      totalRuns: prev.totalRuns + 1,
      lastSpecId: this.selectedSpec,
      activeRun: state,
    });
    this.gameState = state;
    this.armedAction = null;
    this.screen = 'game';
    soundEngine.play('descend');
    this.render();
  }

  private resumeSoloRun(roleId: RoleId): void {
    const saved = saveStore.loadSoloProgress(roleId, this.selectedMapId);
    if (!saved.activeRun) return;
    this.selectedRole = roleId;
    this.selectedSpec = saved.activeRun.player.specId;
    this.gameState = saved.activeRun;
    this.armedAction = null;
    this.screen = 'game';
    this.render();
  }

  private handleTileClick(row: number, col: number): void {
    if (!this.gameState) return;

    if (this.armedAction) {
      const res =
        this.armedAction.kind === 'skill'
          ? castSkill(this.gameState, this.armedAction.index, row, col)
          : useInventoryItem(this.gameState, this.armedAction.uid, row, col);
      if (res.sound) soundEngine.play(res.sound);
      if (res.ok) {
        this.armedAction = null;
        this.persistCurrentGame();
      } else if (res.message) {
        this.showToast(res.message);
      }
      this.render();
      return;
    }

    const res = clickTile(this.gameState, row, col);
    if (res.sound) soundEngine.play(res.sound);
    if (res.ok) {
      this.persistCurrentGame();
    } else if (res.message) {
      this.showToast(res.message);
    }
    this.render();
  }

  private handleSkillClick(idx: 0 | 1): void {
    if (!this.gameState) return;
    const spec = getSpecDef(this.gameState.player.specId);
    const skill = spec.skills[idx];

    if (this.gameState.player.mp < skill.cost) {
      soundEngine.play('error');
      this.showToast(`需要 ${skill.cost} 点魔力`);
      this.render();
      return;
    }

    if (skill.targetType === 'none') {
      this.armedAction = null;
      const res = castSkill(this.gameState, idx);
      if (res.sound) soundEngine.play(res.sound);
      if (res.ok) this.persistCurrentGame();
      else if (res.message) this.showToast(res.message);
      this.render();
      return;
    }

    if (this.armedAction?.kind === 'skill' && this.armedAction.index === idx) {
      this.armedAction = null;
    } else {
      this.armedAction = { kind: 'skill', index: idx };
    }
    this.render();
  }

  private handleItemClick(uid: string, itemId: string): void {
    if (!this.gameState) return;
    const def = getItemDef(itemId);

    if (def.category === 'spell' && this.gameState.player.mp < def.mpCost) {
      soundEngine.play('error');
      this.showToast(`释放【${def.name}】需要 ${def.mpCost} 点魔力`);
      this.render();
      return;
    }

    if (def.targetType === 'none') {
      this.armedAction = null;
      const res = useInventoryItem(this.gameState, uid);
      if (res.sound) soundEngine.play(res.sound);
      if (res.ok) this.persistCurrentGame();
      else if (res.message) this.showToast(res.message);
      this.render();
      return;
    }

    if (this.armedAction?.kind === 'item' && this.armedAction.uid === uid) {
      this.armedAction = null;
    } else {
      this.armedAction = { kind: 'item', uid, itemId };
    }
    this.render();
  }

  private handleUpgradeClick(key: UpgradeKey): void {
    if (!this.gameState) return;
    const res = buyUpgrade(this.gameState, key);
    if (res.sound) soundEngine.play(res.sound);
    if (res.ok) this.persistCurrentGame();
    else if (res.message) this.showToast(res.message);
    this.render();
  }

  private render(): void {
    if (this.screen === 'lobby' || !this.gameState) {
      this.renderLobby();
    } else {
      this.renderGame(this.gameState);
    }
  }

  private renderLobby(): void {
    const cfg = getActiveBalanceConfig();
    const roleMeta = getRoleMeta(this.selectedRole);
    const activeRoleSave = saveStore.loadSoloProgress(this.selectedRole, this.selectedMapId);
    const coopSlots = saveStore.listCoopSlots();
    const activeDiffMeta =
      DIFFICULTY_META.find((d) => d.id === this.selectedDifficulty) ?? DIFFICULTY_META[1];

    const diffHtml = DIFFICULTY_META.map((d) => {
      const selected = d.id === this.selectedDifficulty;
      return `
        <button class="diff-card ${selected ? 'selected' : ''}" style="--diff-color:${d.color}" data-diff-id="${d.id}">
          <div class="diff-name" style="color:${d.color}">${d.name}</div>
          <div class="diff-badge">${d.badge}</div>
        </button>
      `;
    }).join('');

    const mapsHtml = ALL_MAPS.map((m) => {
      const selected = m.id === this.selectedMapId;
      return `
        <button class="map-card ${selected ? 'selected' : ''} ${m.unlocked ? '' : 'locked'}"
          data-map-id="${m.id}" ${m.unlocked ? '' : 'disabled'}>
          <div class="map-card-top">
            <span class="map-name">${m.name}</span>
            <span class="map-subtitle">${m.subtitle}</span>
          </div>
          <div class="map-desc">${m.description}</div>
          <div class="tag-row">
            ${m.featureTags.map((t) => `<span class="pill">${t}</span>`).join('')}
          </div>
        </button>
      `;
    }).join('');

    const roleCardsHtml = ROLES.map((r) => {
      const p = saveStore.loadSoloProgress(r.id, this.selectedMapId);
      const selected = r.id === this.selectedRole;
      return `
        <button class="role-card ${selected ? 'selected' : ''}" data-role-id="${r.id}">
          <div class="role-icon" style="color:${r.color}">${getRoleIconSvg(r.id)}</div>
          <div class="role-name">${r.name}</div>
          <div class="role-best">${p.bestFloor > 0 ? `最高 第 ${p.bestFloor}/${cfg.maxFloors} 层` : '尚未探索'}${p.activeRun ? ' · 有存档' : ''}</div>
        </button>
      `;
    }).join('');

    const specsHtml = roleMeta.specs
      .map((specId) => {
        const s = getSpecDef(specId);
        const selected = specId === this.selectedSpec;
        return `
          <button class="spec-card ${selected ? 'selected' : ''}"
            style="--spec-accent:${s.accentColor}"
            data-spec-id="${s.id}">
            <div class="spec-head">
              <span class="spec-name" style="color:${s.accentColor}">${s.name}</span>
              <span class="spec-sub">${s.subtitle}</span>
            </div>
            <div class="spec-stats">
              <span>❤️ ${s.baseHp}</span>
              <span>⚔️ ${s.baseAtk}</span>
              <span>🛡️ ${s.baseDef}</span>
              <span>⚡ ${s.baseMaxMp}</span>
            </div>
            <div class="spec-passive"><strong>被动 · ${s.passiveName}：</strong>${s.passiveDesc}</div>
            ${s.skills
              .map(
                (sk) =>
                  `<div class="spec-skill-mini"><strong>[${sk.cost}⚡ ${sk.name}]</strong> ${sk.description}</div>`
              )
              .join('')}
          </button>
        `;
      })
      .join('');

    const rightPanelHtml =
      this.lobbyMode === 'solo'
        ? `
        <div class="panel">
          <div class="panel-title">
            <span>选择难度等级与职业流派</span>
            <span class="panel-sub">${cfg.maxFloors}层 · ${cfg.soloBoardSize}×${cfg.soloBoardSize} · 空白线索 ${Math.round(cfg.emptyClueChance * 100)}%</span>
          </div>
          <div class="diff-grid">${diffHtml}</div>
          <div style="font-size:11.5px;color:var(--text-muted);margin:-6px 0 12px 2px;">${activeDiffMeta.description}</div>
          <div class="role-tabs">${roleCardsHtml}</div>
          <div class="spec-grid">${specsHtml}</div>
          <div class="launch-bar">
            <input id="seedInput" class="seed-input" type="text" placeholder="可选：输入种子码（留空随机）" value="${this.customSeed}" />
            ${
              activeRoleSave.activeRun
                ? `<button id="resumeBtn" class="btn-secondary">继续 ${roleMeta.name} 第 ${activeRoleSave.activeRun.floor} 层</button>`
                : ''
            }
            <button id="startRunBtn" class="btn-primary">开始新试炼（1~${cfg.maxFloors} 层）</button>
          </div>
        </div>
      `
        : `
        <div class="panel coop-placeholder">
          <h3>三人联机合作模式（M3 阶段接入）</h3>
          <p>联机模式将启用更大的 <strong>${cfg.coopBoardSize}×${cfg.coopBoardSize}</strong> 神庙棋盘与每轮三人同时行动机制，战法牧六流派协同挑战每层 Boss。</p>
          <p>底层 <code>src/save/SaveStore.ts</code> 已隔离联机存档槽（当前：${coopSlots.length} 个），你的单人进度绝不影响联机进度。</p>
          <button id="backToSoloBtn" class="btn-secondary">先体验单人 7×7 试炼</button>
        </div>
      `;

    this.root.innerHTML = `
      <div class="app-shell">
        <header class="lobby-header">
          <div class="lobby-badge-row">
            <span class="lobby-badge">V0.2 · 10层 7×7 遗迹翻地板 · 20分钟快节奏一局</span>
            ${isTunerConnected() ? `<span class="tuner-pill">🔧 数值修改器已连接</span>` : ''}
          </div>
          <h1 class="lobby-title">遗迹试炼 · RELIC TRIAL</h1>
          <p class="lobby-subtitle">入口四格渐进探索 · 每层守关 Boss 掉钥匙 · 钥匙抉择开宝箱拿法术/果实或开下层门 · 空白格扫雷式怪物距离线索</p>
        </header>

        <div class="mode-tabs">
          <button class="mode-tab ${this.lobbyMode === 'solo' ? 'active' : ''}" data-mode="solo">
            单人职业试炼 <span class="mode-tab-tag">${cfg.soloBoardSize}×${cfg.soloBoardSize} · ${cfg.maxFloors}层</span>
          </button>
          <button class="mode-tab ${this.lobbyMode === 'coop' ? 'active' : ''}" data-mode="coop">
            三人联机合作 <span class="mode-tab-tag">${cfg.coopBoardSize}×${cfg.coopBoardSize} · 独立存档</span>
          </button>
        </div>

        <div class="lobby-grid">
          <div class="panel">
            <div class="panel-title">
              <span>选择遗迹地图</span>
              <span class="panel-sub">插件化扩展 · 先验第 1 张基础图</span>
            </div>
            <div class="map-list">${mapsHtml}</div>
          </div>
          ${rightPanelHtml}
        </div>
      </div>
    `;

    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.lobbyMode = btn.dataset.mode === 'coop' ? 'coop' : 'solo';
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-diff-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const diff = (btn.dataset.diffId as DifficultyId) || 'normal';
        this.selectedDifficulty = diff;
        setActiveBalanceConfig(getDifficultyPreset(diff));
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-map-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        this.selectedMapId = btn.dataset.mapId || 'base_temple';
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-role-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedRole = (btn.dataset.roleId as RoleId) || 'warrior';
        this.syncDefaultSpec();
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-spec-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedSpec = (btn.dataset.specId as SpecId) || 'warrior_shield';
        this.render();
      });
    });

    const seedInput = this.root.querySelector<HTMLInputElement>('#seedInput');
    seedInput?.addEventListener('input', () => {
      this.customSeed = seedInput.value;
    });

    this.root.querySelector('#startRunBtn')?.addEventListener('click', () => {
      this.startNewSoloRun();
    });

    this.root.querySelector('#resumeBtn')?.addEventListener('click', () => {
      this.resumeSoloRun(this.selectedRole);
    });

    this.root.querySelector('#backToSoloBtn')?.addEventListener('click', () => {
      this.lobbyMode = 'solo';
      this.render();
    });
  }

  private getArmedTargetType(state: GameState): 'none' | 'monster' | 'any_tile' | null {
    if (!this.armedAction) return null;
    if (this.armedAction.kind === 'skill') {
      return getSpecDef(state.player.specId).skills[this.armedAction.index].targetType;
    }
    return getItemDef(this.armedAction.itemId).targetType;
  }

  private getArmedName(state: GameState): string {
    if (!this.armedAction) return '';
    if (this.armedAction.kind === 'skill') {
      return getSpecDef(state.player.specId).skills[this.armedAction.index].name;
    }
    return getItemDef(this.armedAction.itemId).name;
  }

  private renderTile(
    state: GameState,
    tile: Tile,
    lockedSet: Set<string>,
    reachableSet: Set<string>
  ): string {
    const key = tileKey(tile.row, tile.col);
    const isLocked = !tile.revealed && lockedSet.has(key);
    const isReachable = !tile.revealed && reachableSet.has(key);
    const floats = state.recentEvents.filter((e) => e.row === tile.row && e.col === tile.col);
    const floatsHtml = floats
      .map((f) => `<div class="float-pop" style="color:${f.color}">${f.text}</div>`)
      .join('');

    const targetType = this.getArmedTargetType(state);
    const isValidTarget =
      targetType !== null &&
      (targetType === 'any_tile' ||
        (targetType === 'monster' &&
          tile.revealed &&
          tile.content === 'monster' &&
          tile.monster &&
          tile.monster.hp > 0));

    if (!tile.revealed) {
      const stateClass = isLocked ? 'locked' : isReachable ? 'reachable' : 'distant';
      const title = isLocked
        ? '被相邻未冻结的怪物封锁，请先清除或冰冻怪物！'
        : isReachable
          ? '点击翻开石板（耗1回合，+1魔力）'
          : '距离过远，请先翻开相邻石板逐步探索过去';
      return `
        <button class="tile covered ${stateClass} ${isValidTarget ? 'target-valid' : ''}"
          data-row="${tile.row}" data-col="${tile.col}" title="${title}">
          <div class="rune-mark">${getRuneSvg(tile.runeVariant)}</div>
          ${isLocked ? `<div class="tile-lock-overlay">${ITEM_ICONS.lock}</div>` : ''}
          ${floatsHtml}
        </button>
      `;
    }

    // Revealed Monster / Boss
    if (tile.content === 'monster' && tile.monster && tile.monster.hp > 0) {
      const m = tile.monster;
      const hpPct = Math.max(0, Math.min(100, (m.hp / m.maxHp) * 100));
      const cdClass = m.status.frozen > 0 ? 'frozen' : m.countdown <= 1 ? 'danger' : '';
      const statuses: string[] = [];
      if (m.status.frozen > 0) statuses.push(`❄️${m.status.frozen}`);
      if (m.status.burn > 0) statuses.push(`🔥${m.status.burn}`);
      if (m.status.poison > 0) statuses.push(`☠️${m.status.poison}`);
      if (m.status.armorBreak > 0) statuses.push(`破甲`);
      if (m.status.weakened > 0) statuses.push(`虚弱`);

      return `
        <button class="tile revealed interactive monster-tile ${m.isBoss ? 'boss-tile' : ''} ${isValidTarget ? 'target-valid' : ''}"
          style="--m-accent:${m.accentColor}"
          data-row="${tile.row}" data-col="${tile.col}"
          title="${m.isBoss ? '【本层 Boss · 必掉钥匙】' : ''}${m.name}（${m.title}）| 生命 ${m.hp}/${m.maxHp} | 攻击 ${m.atk} | ${m.status.frozen > 0 ? '已冻结（解除封锁）' : m.countdown === 1 ? '下回合立刻攻击！' : `每 ${m.maxCountdown} 回合攻击（剩余 ${m.countdown}）`}">
          ${m.isBoss ? `<span class="boss-crown-tag">👑 BOSS</span>` : ''}
          <span class="m-atk-badge">⚔${m.atk}</span>
          <span class="m-cd-badge ${cdClass}">${m.status.frozen > 0 ? '❄' : m.countdown}</span>
          <div class="tile-icon">${getMonsterIconSvg(m.icon)}</div>
          ${
            statuses.length > 0
              ? `<div class="m-status-row">${statuses.map((s) => `<span class="m-status-pill">${s}</span>`).join('')}</div>`
              : ''
          }
          <div class="m-hp-wrap">
            <div class="m-hp-bar" style="width:${hpPct}%"></div>
            <span class="m-hp-text">${m.hp}/${m.maxHp}</span>
          </div>
          ${floatsHtml}
        </button>
      `;
    }

    // Other revealed tiles
    let inner = '';
    let interactive = false;
    let tooltip = '已翻开的空白石板';

    if (tile.content === 'entrance') {
      inner = `<div class="tile-icon">${ITEM_ICONS.entrance}</div><div class="tile-caption">入口</div>`;
      tooltip = '本层神庙入口';
    } else if (tile.content === 'key' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.key}</div><div class="tile-caption">钥匙</div>`;
      tooltip = '点击拾取神庙钥匙（不耗回合）';
    } else if (tile.content === 'exit') {
      interactive = true;
      inner = `<div class="tile-icon">${state.exitUnlocked ? ITEM_ICONS.exitOpen : ITEM_ICONS.exitLocked}</div><div class="tile-caption">${state.exitUnlocked ? '进下层' : '🔑开门'}</div>`;
      tooltip = state.exitUnlocked ? '石门已开，点击进入下一层' : '需消耗 1 把钥匙开启下层石门';
    } else if (tile.content === 'chest' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.chestLocked}</div><div class="tile-caption">🔑宝箱</div>`;
      tooltip = '上锁宝箱：消耗 1 把钥匙 + 1 回合开启，必得 1 件法术或果实道具';
    } else if (tile.content === 'spring' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.spring}</div><div class="tile-caption">圣泉</div>`;
      tooltip = `点击饮用回复 ${tile.healAmount ?? 20} 点生命与 3 点魔力`;
    } else if (tile.content === 'monument' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.monument}</div><div class="tile-caption">石碑</div>`;
      tooltip = `点击参悟获得 ${tile.epAmount ?? 14} 探索点`;
    } else if (tile.content === 'empty' && tile.hasClue) {
      const dist = getNearestHiddenMonsterDistance(state, tile.row, tile.col);
      if (dist !== null) {
        const cls = dist === 1 ? 'clue-near' : dist === 2 ? 'clue-mid' : 'clue-far';
        inner = `<div class="clue-badge ${cls}"><span class="clue-num">${dist}</span><span class="clue-lbl">怪距</span></div>`;
        tooltip = `感应符文：距离此格最近的未显露怪物（含Boss）相距 ${dist} 格！`;
      } else {
        inner = `<div class="clue-clear">✦</div>`;
        tooltip = '感应符文：本层所有隐藏怪物均已显露或清除';
      }
    }

    return `
      <button class="tile revealed ${interactive ? 'interactive' : ''} ${isValidTarget ? 'target-valid' : ''}"
        data-row="${tile.row}" data-col="${tile.col}" title="${tooltip}">
        ${inner}
        ${floatsHtml}
      </button>
    `;
  }

  private renderGame(state: GameState): void {
    const theme = getMapTheme(state.mapId);
    const spec = getSpecDef(state.player.specId);
    const lockedSet = getLockedTileKeys(state);
    const reachableSet = getReachableTileKeys(state);
    const effAtk = getEffectiveAtk(state);
    const hpPct = Math.max(0, Math.min(100, (state.player.hp / state.player.maxHp) * 100));
    const mpPct = Math.max(0, Math.min(100, (state.player.mp / state.player.maxMp) * 100));
    const diffMeta = DIFFICULTY_META.find((d) => d.id === state.difficulty) ?? DIFFICULTY_META[1];

    const buffs: string[] = [];
    if (state.player.guardTurns > 0) buffs.push(`坚守减伤 (${state.player.guardTurns}轮)`);
    if (state.player.furyBuffTurns > 0) buffs.push(`浴血加攻 (${state.player.furyBuffTurns}轮)`);
    if (state.player.sanctuaryTurns > 0) buffs.push(`神圣庇护 (${state.player.sanctuaryTurns}轮)`);

    const skillsHtml = spec.skills
      .map((sk, idx) => {
        const i = idx as 0 | 1;
        const armed = this.armedAction?.kind === 'skill' && this.armedAction.index === i;
        const canAfford = state.player.mp >= sk.cost && state.status === 'playing';
        return `
          <button class="skill-btn ${armed ? 'armed' : ''}" data-skill-idx="${i}" ${canAfford ? '' : 'disabled'}>
            <div class="skill-top">
              <span class="skill-name">${armed ? '🎯 ' : ''}${sk.name}</span>
              <span class="skill-cost">${sk.cost} ⚡${sk.endsTurn ? '' : ' · 瞬发'}</span>
            </div>
            <div class="skill-desc">${sk.description}</div>
          </button>
        `;
      })
      .join('');

    const upgrades: Array<{ key: UpgradeKey; label: string; gain: string }> = [
      { key: 'atk', label: '强化武器', gain: '+2 攻击' },
      { key: 'hp', label: '强化体魄', gain: '+14 上限并回血' },
      { key: 'def', label: '强化护甲', gain: '+1 防御' },
      { key: 'mastery', label: '流派专精', gain: '技能增强/+1⚡' },
    ];

    const upgradesHtml = upgrades
      .map((u) => {
        const cost = getUpgradeCost(state, u.key);
        const canBuy = state.player.ep >= cost && state.status === 'playing';
        return `
          <button class="upgrade-btn" data-upgrade="${u.key}" ${canBuy ? '' : 'disabled'}>
            <div class="upgrade-name">${u.label}</div>
            <div class="upgrade-meta">${u.gain} · ${cost} EP</div>
          </button>
        `;
      })
      .join('');

    const inventoryHtml =
      state.player.inventory.length === 0
        ? `<div class="inv-empty">背包空空如也——用钥匙打开遗迹宝箱，必得 1 件法术道具或永久属性果实！</div>`
        : `<div class="inv-list">${state.player.inventory
            .map((entry) => {
              const def = getItemDef(entry.itemId);
              const armed = this.armedAction?.kind === 'item' && this.armedAction.uid === entry.uid;
              const disabled =
                state.status !== 'playing' || (def.category === 'spell' && state.player.mp < def.mpCost);
              return `
                <button class="inv-card ${armed ? 'armed' : ''}"
                  style="--item-accent:${def.accentColor}"
                  data-item-uid="${entry.uid}" data-item-id="${entry.itemId}"
                  ${disabled ? 'disabled' : ''}>
                  <div class="inv-card-top">
                    <span>${armed ? '🎯 ' : ''}${def.icon} ${def.name}</span>
                    <span class="inv-tag">${def.category === 'spell' ? `法术 ${def.mpCost}⚡` : '果实 · 永久'}</span>
                  </div>
                  <div class="inv-desc">${def.description}</div>
                </button>
              `;
            })
            .join('')}</div>`;

    const tilesHtml = state.grid
      .map((row) => row.map((tile) => this.renderTile(state, tile, lockedSet, reachableSet)).join(''))
      .join('');

    const targetType = this.getArmedTargetType(state);
    const targetBannerHtml = targetType
      ? `
        <div class="target-banner">
          <span>🎯 正在使用【${this.getArmedName(state)}】：请点击棋盘上高亮的目标${targetType === 'monster' ? '怪物' : '石板'}</span>
          <button id="cancelArmedBtn" class="btn-ghost">取消</button>
        </div>
      `
      : this.toastText
        ? `<div class="target-banner"><span>💡 ${this.toastText}</span></div>`
        : '';

    const logsHtml = state.logs
      .slice(0, 20)
      .map(
        (l) => `
          <div class="log-item tone-${l.tone}">
            <span class="log-turn">R${l.turn}</span>${l.text}
          </div>
        `
      )
      .join('');

    const modalHtml =
      state.status === 'gameover' || state.status === 'victory'
        ? `
          <div class="modal-backdrop">
            <div class="modal-card">
              <h2>${state.status === 'victory' ? '🏆 遗迹试炼通关！' : '💀 探索中止'}</h2>
              <p>
                难度：${diffMeta.name} ｜ 职业：${spec.roleName} · ${spec.name}<br/>
                抵达层数：第 ${state.floor} / ${state.maxFloors} 层 ｜ 击败怪物：${state.monstersDefeated} 只<br/>
                开启宝箱：${state.chestsOpened} 个 ｜ 翻开石板：${state.tilesFlipped} 块<br/>
                地图种子：<strong>${state.seed}</strong>
              </p>
              <div class="modal-actions">
                <button id="replaySameSeedBtn" class="btn-secondary">复现同种子重来</button>
                <button id="replayNewSeedBtn" class="btn-primary">随机新种子再战</button>
                <button id="modalLobbyBtn" class="btn-ghost">返回大厅</button>
              </div>
            </div>
          </div>
        `
        : '';

    this.root.innerHTML = `
      <div class="app-shell">
        <div class="topbar">
          <div class="topbar-left">
            <span class="floor-badge">${theme.name} · 第 ${state.floor} / ${state.maxFloors} 层</span>
            <span class="pill" style="color:${diffMeta.color};border-color:${diffMeta.color}">${diffMeta.name}</span>
            <button id="copySeedBtn" class="seed-chip" title="点击复制本局种子码">种子: ${state.seed} 📋</button>
            <span class="key-pill ${state.keys > 0 ? 'has-key' : ''}">🔑 钥匙 ×${state.keys}</span>
            ${state.exitUnlocked ? `<span class="key-pill has-key">🚪 石门已开</span>` : ''}
            ${isTunerConnected() ? `<span class="tuner-pill">🔧 修改器已连</span>` : ''}
          </div>
          <div class="topbar-right">
            <button id="muteBtn" class="btn-ghost">${soundEngine.muted ? '🔇 音效关' : '🔊 音效开'}</button>
            <button id="returnLobbyBtn" class="btn-ghost">返回大厅（自动存档）</button>
          </div>
        </div>

        <div class="game-layout">
          <aside class="panel">
            <div class="hero-header">
              <div class="hero-emblem" style="color:${spec.accentColor};border-color:${spec.accentColor}">${getRoleIconSvg(state.player.roleId)}</div>
              <div>
                <div class="hero-title">${spec.roleName} · <span style="color:${spec.accentColor}">${spec.name}</span></div>
                <div class="hero-sub">第 ${state.turn} 回合 · ${state.rows}×${state.cols} 神庙</div>
              </div>
            </div>

            <div class="bar-block">
              <div class="bar-label">
                <span>❤️ 生命值 ${state.player.shield > 0 ? `<strong style="color:var(--shield)">(+${state.player.shield} 护盾)</strong>` : ''}</span>
                <strong>${state.player.hp} / ${state.player.maxHp}</strong>
              </div>
              <div class="bar-track"><div class="bar-fill bar-hp" style="width:${hpPct}%"></div></div>
            </div>

            <div class="bar-block">
              <div class="bar-label">
                <span>⚡ 魔力（翻板/攻击 +1）</span>
                <strong>${state.player.mp} / ${state.player.maxMp}</strong>
              </div>
              <div class="bar-track"><div class="bar-fill bar-mp" style="width:${mpPct}%"></div></div>
            </div>

            <div class="stat-grid">
              <div class="stat-box"><div class="stat-box-val">${effAtk}</div><div class="stat-box-lbl">攻击</div></div>
              <div class="stat-box"><div class="stat-box-val">${state.player.def}</div><div class="stat-box-lbl">护甲</div></div>
              <div class="stat-box"><div class="stat-box-val">${state.player.shield}</div><div class="stat-box-lbl">护盾</div></div>
              <div class="stat-box"><div class="stat-box-val">Lv.${state.player.mastery}</div><div class="stat-box-lbl">专精</div></div>
            </div>

            ${buffs.length > 0 ? `<div class="buff-row">${buffs.map((b) => `<span class="buff-tag">${b}</span>`).join('')}</div>` : ''}

            <div class="passive-box">
              <strong>被动 · ${spec.passiveName}：</strong>${spec.passiveDesc}
            </div>

            <div class="skill-list">${skillsHtml}</div>

            <div class="upgrade-section">
              <div class="ep-header">
                <span>🏛️ 神庙探索强化</span>
                <span class="ep-val">${state.player.ep} EP</span>
              </div>
              <div class="upgrade-grid">${upgradesHtml}</div>
            </div>
          </aside>

          <main class="panel board-panel">
            ${targetBannerHtml}
            <div class="temple-board" style="grid-template-columns: repeat(${state.cols}, minmax(0, 1fr));">
              ${tilesHtml}
            </div>
            <div class="board-footer-tip">
              亮金边框为当前可探索石板（需从入口相邻四格向外拓展）；普通小怪每回合攻击一次，建议优先清怪再翻板！
            </div>
          </main>

          <aside class="panel right-panel">
            <div class="inv-section">
              <div class="panel-title">
                <span>🎒 道具背包（${state.player.inventory.length}）</span>
                <span class="panel-sub">使用均耗 1 回合</span>
              </div>
              ${inventoryHtml}
            </div>

            <div class="panel-title">
              <span>📜 探索日志</span>
              <span class="panel-sub">Boss 距入口 ≥3 格</span>
            </div>
            <div class="log-list">${logsHtml}</div>
            <div class="legend-box">
              <div><strong>🧭 空白格数字</strong>：距此格最近未显露怪物（含Boss）的格数，红圈 1 表示紧邻怪物！</div>
              <div><strong>🔑 钥匙策略</strong>：每层 Boss 必掉 1 把钥匙；开宝箱（得法术/果实，耗1回合）与开石门均需 1 把钥匙。</div>
            </div>
          </aside>
        </div>
      </div>
      ${modalHtml}
    `;

    this.root.querySelectorAll<HTMLButtonElement>('.tile').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = Number(btn.dataset.row);
        const c = Number(btn.dataset.col);
        this.handleTileClick(r, c);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-skill-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.skillIdx) as 0 | 1;
        this.handleSkillClick(idx);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-item-uid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.itemUid || '';
        const itemId = btn.dataset.itemId || '';
        this.handleItemClick(uid, itemId);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-upgrade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.upgrade as UpgradeKey;
        this.handleUpgradeClick(key);
      });
    });

    this.root.querySelector('#cancelArmedBtn')?.addEventListener('click', () => {
      this.armedAction = null;
      this.render();
    });

    this.root.querySelector('#copySeedBtn')?.addEventListener('click', () => {
      if (navigator.clipboard) void navigator.clipboard.writeText(state.seed);
      this.showToast(`已复制种子码：${state.seed}`);
      this.render();
    });

    this.root.querySelector('#muteBtn')?.addEventListener('click', () => {
      soundEngine.muted = !soundEngine.muted;
      this.render();
    });

    this.root.querySelector('#returnLobbyBtn')?.addEventListener('click', () => {
      this.persistCurrentGame();
      this.screen = 'lobby';
      this.armedAction = null;
      this.render();
    });

    this.root.querySelector('#replaySameSeedBtn')?.addEventListener('click', () => {
      this.startNewSoloRun(state.seed);
    });

    this.root.querySelector('#replayNewSeedBtn')?.addEventListener('click', () => {
      this.startNewSoloRun('');
    });

    this.root.querySelector('#modalLobbyBtn')?.addEventListener('click', () => {
      this.screen = 'lobby';
      this.armedAction = null;
      this.render();
    });
  }
}
