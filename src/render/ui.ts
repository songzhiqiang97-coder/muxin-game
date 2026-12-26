import {
  DIFFICULTY_META,
  getActiveBalanceConfig,
  getDifficultyPreset,
  isTunerConnected,
  setActiveBalanceConfig,
  startTunerBridge,
} from '../core/balance';
import {
  ACTIVE_HOTKEYS,
  applyLiveCheat,
  castActiveSkill,
  clickTile,
  confirmSkillReplace,
  createNewRun,
  getEffectiveAtk,
  getLockedTileKeys,
  getNearestHiddenMonsterDistance,
  getReachableTileKeys,
  hasBlockingModal,
  MAX_ACTIVE_SKILLS,
  MAX_PASSIVE_SKILLS,
  resolveChestSkill,
  selectLevelUpChoice,
  tileKey,
} from '../core/engine';
import { getRarityMeta, getRarityWeights, RARITIES, RARITY_ORDER } from '../core/rarity';
import type { DifficultyId, GameState, RoleId, Tile } from '../core/types';
import { ALL_MAPS, getMapTheme } from '../maps';
import { getRoleBaseStats, getRoleMeta, getSkillTemplate, ROLES } from '../roles/skills';
import { saveStore } from '../save/SaveStore';
import { soundEngine } from './audio';
import { getMonsterIconSvg, getRoleIconSvg, getRuneSvg, ITEM_ICONS } from './icons';

export class TempleApp {
  private root: HTMLElement;
  private screen: 'lobby' | 'game' = 'lobby';
  private lobbyMode: 'solo' | 'coop' = 'solo';
  private selectedMapId = 'base_temple';
  private selectedDifficulty: DifficultyId = 'normal';
  private selectedRole: RoleId = 'warrior';
  private customSeed = '';

  private gameState: GameState | null = null;
  private armedSlotIndex: number | null = null;
  private toastText = '';
  private toastTimer: number | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.selectedDifficulty = getActiveBalanceConfig().difficulty;
    this.bindKeyboardHotkeys();
    this.render();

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

  private bindKeyboardHotkeys(): void {
    window.addEventListener('keydown', (e) => {
      if (this.screen !== 'game' || !this.gameState) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (hasBlockingModal(this.gameState)) return;

      const key = e.key.toUpperCase();
      if (key === 'ESCAPE' && this.armedSlotIndex !== null) {
        this.armedSlotIndex = null;
        this.render();
        return;
      }

      const idx = ACTIVE_HOTKEYS.indexOf(key as (typeof ACTIVE_HOTKEYS)[number]);
      if (idx >= 0 && idx < this.gameState.player.activeSkills.length) {
        e.preventDefault();
        this.handleActiveSkillClick(idx);
      }
    });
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
    saveStore.saveSoloProgress(roleId, mapId, {
      ...prev,
      bestFloor: Math.max(prev.bestFloor, this.gameState.floor),
      bestLevel: Math.max(prev.bestLevel, this.gameState.player.level),
      activeRun: this.gameState.status === 'playing' ? this.gameState : null,
    });
  }

  private startNewSoloRun(overrideSeed?: string): void {
    const seed = overrideSeed ?? this.customSeed;
    const state = createNewRun(
      this.selectedRole,
      this.selectedMapId,
      seed,
      'solo',
      this.selectedDifficulty
    );
    const prev = saveStore.loadSoloProgress(this.selectedRole, this.selectedMapId);
    saveStore.saveSoloProgress(this.selectedRole, this.selectedMapId, {
      ...prev,
      bestFloor: Math.max(prev.bestFloor, 1),
      bestLevel: Math.max(prev.bestLevel, 1),
      totalRuns: prev.totalRuns + 1,
      activeRun: state,
    });
    this.gameState = state;
    this.armedSlotIndex = null;
    this.screen = 'game';
    soundEngine.play('descend');
    this.render();
  }

  private resumeSoloRun(roleId: RoleId): void {
    const saved = saveStore.loadSoloProgress(roleId, this.selectedMapId);
    if (!saved.activeRun) return;
    this.selectedRole = roleId;
    this.gameState = saved.activeRun;
    this.armedSlotIndex = null;
    this.screen = 'game';
    this.render();
  }

  private handleTileClick(row: number, col: number): void {
    if (!this.gameState) return;
    if (hasBlockingModal(this.gameState)) return;

    if (this.armedSlotIndex !== null) {
      const res = castActiveSkill(this.gameState, this.armedSlotIndex, row, col);
      if (res.sound) soundEngine.play(res.sound);
      if (res.ok) {
        this.armedSlotIndex = null;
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

  private handleActiveSkillClick(slotIndex: number): void {
    if (!this.gameState || hasBlockingModal(this.gameState)) return;
    const eq = this.gameState.player.activeSkills[slotIndex];
    if (!eq) return;
    const tpl = getSkillTemplate(eq.skillId);

    if (this.gameState.player.mp < tpl.cost) {
      soundEngine.play('error');
      this.showToast(`释放【${tpl.name}】需要 ${tpl.cost} 点魔力`);
      this.render();
      return;
    }

    if (tpl.targetType === 'none') {
      this.armedSlotIndex = null;
      const res = castActiveSkill(this.gameState, slotIndex);
      if (res.sound) soundEngine.play(res.sound);
      if (res.ok) this.persistCurrentGame();
      else if (res.message) this.showToast(res.message);
      this.render();
      return;
    }

    this.armedSlotIndex = this.armedSlotIndex === slotIndex ? null : slotIndex;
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
      const st = getRoleBaseStats(r.id);
      const starter = getSkillTemplate(r.starterSkillId);
      const selected = r.id === this.selectedRole;
      return `
        <button class="role-card-rich ${selected ? 'selected' : ''}" style="--role-color:${r.color}" data-role-id="${r.id}">
          <div class="role-rich-head">
            <div class="role-icon-inline" style="color:${r.color}">${getRoleIconSvg(r.id)}</div>
            <div>
              <div class="role-name" style="color:${r.color}">${r.name} · <span style="color:var(--text-muted);font-weight:500;font-size:12px">${r.title}</span></div>
              <div class="role-best">${p.bestFloor > 0 ? `最高 第 ${p.bestFloor}/${cfg.maxFloors} 层 · Lv.${p.bestLevel}` : '尚未探索'}${p.activeRun ? ' · 有进行中存档' : ''}</div>
            </div>
          </div>
          <div class="spec-stats">
            <span>❤️ ${st.baseHp}</span>
            <span>⚔️ ${st.baseAtk}</span>
            <span>🛡️ ${st.baseDef}</span>
            <span>⚡ ${st.baseMaxMp}</span>
          </div>
          <div class="role-starter-box">
            <strong>[Q] ${starter.icon} ${starter.name}</strong>（${starter.cost}⚡）：${starter.description(1, 'white')}
          </div>
          <div class="role-tagline">${r.tagline}</div>
        </button>
      `;
    }).join('');

    const rarityLegendHtml = RARITY_ORDER.map((rid) => {
      const m = RARITIES[rid];
      return `<span class="rarity-chip" style="color:${m.color};border-color:${m.color};background:${m.bgTint}">${m.name.split(' · ')[0]}</span>`;
    }).join('');

    const rightPanelHtml =
      this.lobbyMode === 'solo'
        ? `
        <div class="panel">
          <div class="panel-title">
            <span>选择难度与职业（局内自由搭配流派）</span>
            <span class="panel-sub">${cfg.maxFloors}层 · ${cfg.soloBoardSize}×${cfg.soloBoardSize} · 空白线索 ${Math.round(cfg.emptyClueChance * 100)}%</span>
          </div>
          <div class="diff-grid">${diffHtml}</div>
          <div style="font-size:11.5px;color:var(--text-muted);margin:-6px 0 12px 2px;">${activeDiffMeta.description}</div>

          <div class="role-rich-grid">${roleCardsHtml}</div>

          <div class="rarity-bar-note">
            <span>6 阶品质（等级越高 + 层数越深，高级掉率越高）：</span>
            <div class="rarity-chip-row">${rarityLegendHtml}</div>
          </div>

          <div class="launch-bar">
            <input id="seedInput" class="seed-input" type="text" placeholder="可选：输入种子码（留空随机）" value="${this.customSeed}" />
            ${
              activeRoleSave.activeRun
                ? `<button id="resumeBtn" class="btn-secondary">继续 ${roleMeta.name} 第 ${activeRoleSave.activeRun.floor} 层 (Lv.${activeRoleSave.activeRun.player.level})</button>`
                : ''
            }
            <button id="startRunBtn" class="btn-primary">开始新试炼（1~${cfg.maxFloors} 层）</button>
          </div>
        </div>
      `
        : `
        <div class="panel coop-placeholder">
          <h3>三人联机合作模式（M3 阶段接入）</h3>
          <p>联机模式将启用更大的 <strong>${cfg.coopBoardSize}×${cfg.coopBoardSize}</strong> 神庙棋盘，谁打开宝箱就随机掉落对应角色的专属技能，三人自由构筑配合闯关！</p>
          <p>底层 <code>src/save/SaveStore.ts</code> 已隔离联机存档槽（当前：${coopSlots.length} 个），你的单人进度绝不影响联机进度。</p>
          <button id="backToSoloBtn" class="btn-secondary">先体验单人 7×7 试炼</button>
        </div>
      `;

    this.root.innerHTML = `
      <div class="app-shell">
        <header class="lobby-header">
          <div class="lobby-badge-row">
            <span class="lobby-badge">V0.3 · 自由构筑肉鸽翻地板 · 4主动(QWER) + 4被动 · 6阶品质</span>
            ${isTunerConnected() ? `<span class="tuner-pill">🔧 数值修改器已连接</span>` : ''}
          </div>
          <h1 class="lobby-title">遗迹试炼 · RELIC TRIAL</h1>
          <p class="lobby-subtitle">开局单特色技能 · 探索升级三选一（每5级必出全技能）· 宝箱掉落本职业技能 · 层数越深品质越强</p>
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

    let armedTarget: 'none' | 'monster' | 'any_tile' | null = null;
    if (this.armedSlotIndex !== null) {
      const eq = state.player.activeSkills[this.armedSlotIndex];
      if (eq) armedTarget = getSkillTemplate(eq.skillId).targetType;
    }

    const isValidTarget =
      armedTarget !== null &&
      (armedTarget === 'any_tile' ||
        (armedTarget === 'monster' &&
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
      inner = `<div class="tile-icon">${ITEM_ICONS.chestLocked}</div><div class="tile-caption">🔑技能箱</div>`;
      tooltip = '职业技能宝箱：消耗 1 把钥匙 + 1 回合开启，随机掉落本职业技能（品质随层数/等级提升）';
    } else if (tile.content === 'spring' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.spring}</div><div class="tile-caption">圣泉</div>`;
      tooltip = `点击饮用回复 ${tile.healAmount ?? 20} 点生命与 3 点魔力`;
    } else if (tile.content === 'monument' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.monument}</div><div class="tile-caption">经验碑</div>`;
      tooltip = `点击参悟获得 ${tile.epAmount ?? 16} 探索经验`;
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

  private renderModals(state: GameState): string {
    // 1. Skill Replace Modal (4/4 slots full!)
    if (state.pendingSkillReplace) {
      const rep = state.pendingSkillReplace;
      const newTpl = getSkillTemplate(rep.skillId);
      const newR = getRarityMeta(rep.rarity);
      const existingArr =
        rep.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;

      const slotsHtml = existingArr
        .map((eq, idx) => {
          const tpl = getSkillTemplate(eq.skillId);
          const rm = getRarityMeta(eq.rarity);
          const hotkeyBadge =
            rep.kind === 'active' ? `<span class="hotkey-badge">${ACTIVE_HOTKEYS[idx]}</span>` : `<span class="hotkey-badge">被${idx + 1}</span>`;
          return `
            <button class="replace-slot-card rarity-card-${eq.rarity}"
              style="--r-color:${rm.color};--r-bg:${rm.bgTint}"
              data-replace-idx="${idx}">
              <div class="replace-slot-top">
                <span>${hotkeyBadge} ${tpl.icon} <strong>${tpl.name}</strong></span>
                <span class="rarity-pill" style="color:${rm.color};border-color:${rm.color}">Lv.${eq.level} · ${rm.name.split(' · ')[0]}</span>
              </div>
              <div class="choice-desc">${tpl.description(eq.level, eq.rarity)}</div>
              <div class="replace-cta">点击覆盖此槽位</div>
            </button>
          `;
        })
        .join('');

      return `
        <div class="modal-backdrop">
          <div class="modal-card modal-wide">
            <h2>🔄 ${rep.kind === 'active' ? '主动技能栏（4/4）' : '被动技能栏（4/4）'}已满</h2>
            <p>请选择要被覆盖的旧技能槽位，或放弃新技能转化为探索经验：</p>
            <div class="incoming-skill-preview rarity-card-${rep.rarity}" style="--r-color:${newR.color};--r-bg:${newR.bgTint}">
              <div class="choice-rarity-tag" style="color:${newR.color}">新技能 · ${newR.name}</div>
              <div class="choice-title">${newTpl.icon} ${newTpl.name} ${rep.kind === 'active' ? `(${newTpl.cost}⚡)` : ''}</div>
              <div class="choice-desc">${newTpl.description(1, rep.rarity)}</div>
            </div>
            <div class="replace-grid">${slotsHtml}</div>
            <div class="modal-actions" style="margin-top:14px">
              <button id="cancelReplaceBtn" class="btn-ghost">放弃新技能（转为探索经验）</button>
            </div>
          </div>
        </div>
      `;
    }

    // 2. Chest Skill Reward Modal
    if (state.pendingChestSkill) {
      const ch = state.pendingChestSkill;
      const tpl = getSkillTemplate(ch.skillId);
      const rm = getRarityMeta(ch.rarity);
      const roleMeta = getRoleMeta(state.player.roleId);
      const isOwned = ch.existingSlotIndex !== null;
      const arr = ch.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
      const maxSlots = ch.kind === 'active' ? MAX_ACTIVE_SKILLS : MAX_PASSIVE_SKILLS;
      const acceptLabel = isOwned
        ? `融合强化（Lv.+${rm.upgradeLevels}）`
        : arr.length >= maxSlots
          ? '选择替换已有技能槽'
          : `装备到${ch.kind === 'active' ? '主动' : '被动'}栏`;

      return `
        <div class="modal-backdrop">
          <div class="modal-card modal-chest">
            <h2>🎁 职业技能宝箱开启！</h2>
            <p>掉落【${roleMeta.name}】专属${ch.kind === 'active' ? '主动' : '被动'}技能（已受第 ${state.floor} 层与 Lv.${state.player.level} 掉率加成）</p>
            <div class="choice-card single-chest-card rarity-card-${ch.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}">
              <div class="choice-rarity-tag" style="color:${rm.color}">${rm.name}</div>
              <div class="choice-icon">${tpl.icon}</div>
              <div class="choice-title">${tpl.name}</div>
              <div class="choice-sub">${tpl.tag}${ch.kind === 'active' ? ` · ${tpl.cost}⚡` : ''}</div>
              <div class="choice-desc">${tpl.description(1, ch.rarity)}</div>
            </div>
            <div class="modal-actions" style="margin-top:16px">
              <button id="chestAcceptBtn" class="btn-primary">${acceptLabel}</button>
              <button id="chestDiscardBtn" class="btn-ghost">分解为探索经验</button>
            </div>
          </div>
        </div>
      `;
    }

    // 3. Level-Up 3-Choice Modal
    if (state.pendingLevelChoices) {
      const targetLevel = state.player.level - state.pendingLevelUps + 1;
      const isMilestone = state.pendingLevelIsMilestone;
      const cfg = getActiveBalanceConfig();
      const weights = getRarityWeights(targetLevel, state.floor, cfg, isMilestone ? 2.5 : 0);
      const totalW = Object.values(weights).reduce((a, b) => a + b, 0);
      const highTierPct = Math.round(((weights.purple + weights.yellow + weights.red) / totalW) * 100);

      const cardsHtml = state.pendingLevelChoices
        .map((c) => {
          const rm = getRarityMeta(c.rarity);
          return `
            <button class="choice-card rarity-card-${c.rarity}"
              style="--r-color:${rm.color};--r-bg:${rm.bgTint}"
              data-choice-id="${c.choiceId}">
              <div class="choice-rarity-tag" style="color:${rm.color}">${rm.name}</div>
              <div class="choice-icon">${c.icon}</div>
              <div class="choice-title">${c.title}</div>
              <div class="choice-sub">${c.subtitle}</div>
              <div class="choice-desc">${c.description}</div>
              <div class="choice-pick-btn" style="border-color:${rm.color};color:${rm.color}">选择此项</div>
            </button>
          `;
        })
        .join('');

      return `
        <div class="modal-backdrop">
          <div class="modal-card modal-wide">
            ${
              isMilestone
                ? `<div class="milestone-banner">🌟 每 5 级突破里程碑 · 三项必出全技能！</div>`
                : ''
            }
            <h2>⬆️ 升级至 Lv.${targetLevel} · 请三选一构筑</h2>
            <p>第 ${state.floor} 层 × Lv.${targetLevel} 当前紫/黄/红高品质概率约 <strong>${highTierPct}%</strong>${state.pendingLevelUps > 1 ? `（还有 ${state.pendingLevelUps} 次升级待选）` : ''}</p>
            <div class="choice-grid">${cardsHtml}</div>
          </div>
        </div>
      `;
    }

    // 4. Game Over / Victory
    if (state.status === 'gameover' || state.status === 'victory') {
      const roleMeta = getRoleMeta(state.player.roleId);
      const diffMeta = DIFFICULTY_META.find((d) => d.id === state.difficulty) ?? DIFFICULTY_META[1];
      return `
        <div class="modal-backdrop">
          <div class="modal-card">
            <h2>${state.status === 'victory' ? '🏆 遗迹试炼通关！' : '💀 探索中止'}</h2>
            <p>
              难度：${diffMeta.name} ｜ 职业：${roleMeta.name}（Lv.${state.player.level}）<br/>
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
      `;
    }

    return '';
  }

  private renderGame(state: GameState): void {
    const theme = getMapTheme(state.mapId);
    const roleMeta = getRoleMeta(state.player.roleId);
    const lockedSet = getLockedTileKeys(state);
    const reachableSet = getReachableTileKeys(state);
    const effAtk = getEffectiveAtk(state);
    const hpPct = Math.max(0, Math.min(100, (state.player.hp / state.player.maxHp) * 100));
    const mpPct = Math.max(0, Math.min(100, (state.player.mp / state.player.maxMp) * 100));
    const xpPct = Math.max(0, Math.min(100, (state.player.xp / Math.max(1, state.player.xpToNext)) * 100));
    const diffMeta = DIFFICULTY_META.find((d) => d.id === state.difficulty) ?? DIFFICULTY_META[1];
    const nextMilestone = Math.ceil((state.player.level + 1) / 5) * 5;

    const buffs: string[] = [];
    if (state.player.guardTurns > 0) buffs.push(`坚守减伤 (${state.player.guardTurns}轮)`);
    if (state.player.furyBuffTurns > 0) buffs.push(`浴血加攻 +${state.player.furyAtkBonus} (${state.player.furyBuffTurns}轮)`);
    if (state.player.sanctuaryTurns > 0) buffs.push(`神圣庇护 (${state.player.sanctuaryTurns}轮)`);
    if (state.player.iceBarrierTurns > 0) buffs.push(`寒冰护体 (${state.player.iceBarrierTurns}轮)`);
    if (state.player.nextSpellBonus > 0) buffs.push(`奥术增伤 +${state.player.nextSpellBonus}`);
    if (state.player.immortalShieldReady) buffs.push(`🕊️不朽圣契`);

    // 4 Active Skill Slots (Q / W / E / R)
    const activeSlotsHtml = ACTIVE_HOTKEYS.map((hotkey, idx) => {
      const eq = state.player.activeSkills[idx];
      if (!eq) {
        return `
          <div class="skill-slot-empty">
            <span class="hotkey-badge empty">${hotkey}</span>
            <span>空主动槽 · 升级或开宝箱习得</span>
          </div>
        `;
      }
      const tpl = getSkillTemplate(eq.skillId);
      const rm = getRarityMeta(eq.rarity);
      const armed = this.armedSlotIndex === idx;
      const canCast =
        state.player.mp >= tpl.cost && state.status === 'playing' && !hasBlockingModal(state);
      return `
        <button class="skill-btn rarity-slot-${eq.rarity} ${armed ? 'armed' : ''}"
          style="--r-color:${rm.color};--r-bg:${rm.bgTint}"
          data-active-idx="${idx}" ${canCast ? '' : 'disabled'}>
          <div class="skill-top">
            <span class="skill-name">
              <span class="hotkey-badge" style="border-color:${rm.color};color:${rm.color}">${hotkey}</span>
              ${armed ? '🎯 ' : ''}${tpl.icon} ${tpl.name}
              <span class="skill-lv">Lv.${eq.level}</span>
            </span>
            <span class="skill-cost">${tpl.cost}⚡${tpl.endsTurn ? '' : '·瞬'}</span>
          </div>
          <div class="skill-desc">${tpl.description(eq.level, eq.rarity)}</div>
        </button>
      `;
    }).join('');

    // 4 Passive Skill Slots
    const passiveSlotsHtml = Array.from({ length: MAX_PASSIVE_SKILLS }, (_, idx) => {
      const eq = state.player.passiveSkills[idx];
      if (!eq) {
        return `<div class="passive-slot-empty">被动槽 ${idx + 1} · 空（升级或开宝箱习得）</div>`;
      }
      const tpl = getSkillTemplate(eq.skillId);
      const rm = getRarityMeta(eq.rarity);
      return `
        <div class="passive-slot-card rarity-slot-${eq.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}">
          <div class="passive-slot-top">
            <span>${tpl.icon} <strong>${tpl.name}</strong> <span class="skill-lv">Lv.${eq.level}</span></span>
            <span class="rarity-mini" style="color:${rm.color}">${rm.name.split(' · ')[0]}</span>
          </div>
          <div class="passive-slot-desc">${tpl.description(eq.level, eq.rarity)}</div>
        </div>
      `;
    }).join('');

    const tilesHtml = state.grid
      .map((row) => row.map((tile) => this.renderTile(state, tile, lockedSet, reachableSet)).join(''))
      .join('');

    let targetBannerHtml = '';
    if (this.armedSlotIndex !== null) {
      const eq = state.player.activeSkills[this.armedSlotIndex];
      if (eq) {
        const tpl = getSkillTemplate(eq.skillId);
        targetBannerHtml = `
          <div class="target-banner">
            <span>🎯 [${ACTIVE_HOTKEYS[this.armedSlotIndex]}] 正在释放【${tpl.name}】：请点击高亮目标${tpl.targetType === 'monster' ? '怪物' : '石板'}（Esc 取消）</span>
            <button id="cancelArmedBtn" class="btn-ghost">取消</button>
          </div>
        `;
      }
    } else if (this.toastText) {
      targetBannerHtml = `<div class="target-banner"><span>💡 ${this.toastText}</span></div>`;
    }

    const logsHtml = state.logs
      .slice(0, 18)
      .map(
        (l) => `
          <div class="log-item tone-${l.tone}">
            <span class="log-turn">R${l.turn}</span>${l.text}
          </div>
        `
      )
      .join('');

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
              <div class="hero-emblem" style="color:${roleMeta.color};border-color:${roleMeta.color}">${getRoleIconSvg(state.player.roleId)}</div>
              <div>
                <div class="hero-title">${roleMeta.name} · <span style="color:var(--gold)">Lv.${state.player.level}</span></div>
                <div class="hero-sub">第 ${state.turn} 回合 · 距全技能突破 Lv.${nextMilestone}</div>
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

            <div class="bar-block">
              <div class="bar-label">
                <span>✨ 探索升级经验</span>
                <strong>${state.player.xp} / ${state.player.xpToNext}</strong>
              </div>
              <div class="bar-track"><div class="bar-fill bar-xp" style="width:${xpPct}%"></div></div>
            </div>

            <div class="stat-grid stat-grid-3">
              <div class="stat-box"><div class="stat-box-val">${effAtk}</div><div class="stat-box-lbl">攻击</div></div>
              <div class="stat-box"><div class="stat-box-val">${state.player.def}</div><div class="stat-box-lbl">护甲</div></div>
              <div class="stat-box"><div class="stat-box-val">${state.player.shield}</div><div class="stat-box-lbl">护盾</div></div>
            </div>

            ${buffs.length > 0 ? `<div class="buff-row">${buffs.map((b) => `<span class="buff-tag">${b}</span>`).join('')}</div>` : ''}

            <div class="panel-title" style="margin:10px 0 6px;font-size:13px">
              <span>主动技能栏（${state.player.activeSkills.length}/${MAX_ACTIVE_SKILLS}）</span>
              <span class="panel-sub">快捷键 Q / W / E / R</span>
            </div>
            <div class="skill-list">${activeSlotsHtml}</div>
          </aside>

          <main class="panel board-panel">
            ${targetBannerHtml}
            <div class="temple-board" style="grid-template-columns: repeat(${state.cols}, minmax(0, 1fr));">
              ${tilesHtml}
            </div>
            <div class="board-footer-tip">
              按键盘 <strong>Q / W / E / R</strong> 快捷释放主动技能；探索攒满经验自动升级三选一（每 5 级必出全技能），宝箱必掉本职业技能！
            </div>
          </main>

          <aside class="panel right-panel">
            <div class="inv-section">
              <div class="panel-title">
                <span>🔮 被动技能栏（${state.player.passiveSkills.length}/${MAX_PASSIVE_SKILLS}）</span>
                <span class="panel-sub">自由搭配流派</span>
              </div>
              <div class="passive-slot-list">${passiveSlotsHtml}</div>
            </div>

            <div class="panel-title">
              <span>📜 探索日志</span>
              <span class="panel-sub">Boss 距入口 ≥3 格</span>
            </div>
            <div class="log-list">${logsHtml}</div>
            <div class="legend-box">
              <div><strong>🧭 空白格数字</strong>：距此格最近未显露怪物（含Boss）的格数。</div>
              <div><strong>🔑 宝箱/石门</strong>：每层 Boss 掉 1 钥匙；开技能箱（耗1钥匙+1回合）必掉本职业技能！</div>
            </div>
          </aside>
        </div>
      </div>
      ${this.renderModals(state)}
    `;

    // Board & Skill events
    this.root.querySelectorAll<HTMLButtonElement>('.tile').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.handleTileClick(Number(btn.dataset.row), Number(btn.dataset.col));
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-active-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.handleActiveSkillClick(Number(btn.dataset.activeIdx));
      });
    });

    this.root.querySelector('#cancelArmedBtn')?.addEventListener('click', () => {
      this.armedSlotIndex = null;
      this.render();
    });

    // Level-Up 3-Choice Modal
    this.root.querySelectorAll<HTMLButtonElement>('[data-choice-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = selectLevelUpChoice(state, btn.dataset.choiceId || '');
        if (res.sound) soundEngine.play(res.sound);
        this.persistCurrentGame();
        this.render();
      });
    });

    // Chest Skill Modal
    this.root.querySelector('#chestAcceptBtn')?.addEventListener('click', () => {
      const res = resolveChestSkill(state, 'accept');
      if (res.sound) soundEngine.play(res.sound);
      this.persistCurrentGame();
      this.render();
    });

    this.root.querySelector('#chestDiscardBtn')?.addEventListener('click', () => {
      const res = resolveChestSkill(state, 'discard');
      if (res.sound) soundEngine.play(res.sound);
      this.persistCurrentGame();
      this.render();
    });

    // Replace Skill Modal
    this.root.querySelectorAll<HTMLButtonElement>('[data-replace-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = confirmSkillReplace(state, Number(btn.dataset.replaceIdx));
        if (res.sound) soundEngine.play(res.sound);
        this.persistCurrentGame();
        this.render();
      });
    });

    this.root.querySelector('#cancelReplaceBtn')?.addEventListener('click', () => {
      const res = confirmSkillReplace(state, null);
      if (res.sound) soundEngine.play(res.sound);
      this.persistCurrentGame();
      this.render();
    });

    // Topbar & End-of-Run Modal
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
      this.armedSlotIndex = null;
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
      this.armedSlotIndex = null;
      this.render();
    });
  }
}
