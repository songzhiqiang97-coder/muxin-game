import {
  buyUpgrade,
  castSkill,
  clickTile,
  createNewRun,
  getEffectiveAtk,
  getLockedTileKeys,
  getUpgradeCost,
  tileKey,
} from '../core/engine';
import type { GameState, RoleId, SpecId, Tile, UpgradeKey } from '../core/types';
import { ALL_MAPS, getMapTheme } from '../maps';
import { getRoleMeta, getSpecDef, ROLES, SPECS } from '../roles/specs';
import { saveStore } from '../save/SaveStore';
import { soundEngine } from './audio';
import { getMonsterIconSvg, getRoleIconSvg, getRuneSvg, ITEM_ICONS } from './icons';

export class TempleApp {
  private root: HTMLElement;
  private screen: 'lobby' | 'game' = 'lobby';
  private lobbyMode: 'solo' | 'coop' = 'solo';
  private selectedMapId = 'base_temple';
  private selectedRole: RoleId = 'warrior';
  private selectedSpec: SpecId = 'warrior_shield';
  private customSeed = '';

  private gameState: GameState | null = null;
  private armedSkillIndex: 0 | 1 | null = null;
  private toastText = '';
  private toastTimer: number | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.syncDefaultSpec();
    this.render();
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
    }, 2200);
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
    const state = createNewRun(this.selectedRole, this.selectedSpec, this.selectedMapId, seed, 'solo');
    const prev = saveStore.loadSoloProgress(this.selectedRole, this.selectedMapId);
    saveStore.saveSoloProgress(this.selectedRole, this.selectedMapId, {
      ...prev,
      bestFloor: Math.max(prev.bestFloor, 1),
      totalRuns: prev.totalRuns + 1,
      lastSpecId: this.selectedSpec,
      activeRun: state,
    });
    this.gameState = state;
    this.armedSkillIndex = null;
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
    this.armedSkillIndex = null;
    this.screen = 'game';
    this.render();
  }

  private handleTileClick(row: number, col: number): void {
    if (!this.gameState) return;

    if (this.armedSkillIndex !== null) {
      const res = castSkill(this.gameState, this.armedSkillIndex, row, col);
      if (res.sound) soundEngine.play(res.sound);
      if (res.ok) {
        this.armedSkillIndex = null;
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
      this.showToast(`需要 ${skill.cost} 点能量`);
      this.render();
      return;
    }

    if (skill.targetType === 'none') {
      this.armedSkillIndex = null;
      const res = castSkill(this.gameState, idx);
      if (res.sound) soundEngine.play(res.sound);
      if (res.ok) {
        this.persistCurrentGame();
      } else if (res.message) {
        this.showToast(res.message);
      }
      this.render();
      return;
    }

    // Toggle targeting mode
    this.armedSkillIndex = this.armedSkillIndex === idx ? null : idx;
    this.render();
  }

  private handleUpgradeClick(key: UpgradeKey): void {
    if (!this.gameState) return;
    const res = buyUpgrade(this.gameState, key);
    if (res.sound) soundEngine.play(res.sound);
    if (res.ok) {
      this.persistCurrentGame();
    } else if (res.message) {
      this.showToast(res.message);
    }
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
    const roleMeta = getRoleMeta(this.selectedRole);
    const activeRoleSave = saveStore.loadSoloProgress(this.selectedRole, this.selectedMapId);
    const coopSlots = saveStore.listCoopSlots();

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
          <div class="role-best">${p.bestFloor > 0 ? `最高 第 ${p.bestFloor} 层` : '尚未探索'}${p.activeRun ? ' · 有存档' : ''}</div>
        </button>
      `;
    }).join('');

    const specsHtml = roleMeta.specs
      .map((specId) => {
        const s = SPECS[specId];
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
            <span>选择职业与流派（单人独立存档）</span>
            <span class="panel-sub">3 职业 × 2 流派 · 各自存档互不影响</span>
          </div>
          <div class="role-tabs">${roleCardsHtml}</div>
          <div class="spec-grid">${specsHtml}</div>
          <div class="launch-bar">
            <input id="seedInput" class="seed-input" type="text" placeholder="可选：输入地图种子码（留空随机生成）" value="${this.customSeed}" />
            ${
              activeRoleSave.activeRun
                ? `<button id="resumeBtn" class="btn-secondary">继续 ${roleMeta.name} 第 ${activeRoleSave.activeRun.floor} 层</button>`
                : ''
            }
            <button id="startRunBtn" class="btn-primary">开始新试炼（第 1 层）</button>
          </div>
        </div>
      `
        : `
        <div class="panel coop-placeholder">
          <h3>三人联机合作模式（M3 阶段接入）</h3>
          <p>联机模式将启用更大的神庙石板棋盘（6×7 ~ 8×8）与每轮三人同时行动机制，需要战士、法师、牧师六大流派协同破关。</p>
          <p>当前底层 <code>src/save/SaveStore.ts</code> 已为联机预留完全独立的存档槽空间（当前联机存档槽：${coopSlots.length} 个），你的单人进度绝不会影响未来联机进度。</p>
          <button id="backToSoloBtn" class="btn-secondary">先体验单人基础地图试玩</button>
        </div>
      `;

    this.root.innerHTML = `
      <div class="app-shell">
        <header class="lobby-header">
          <div class="lobby-badge">M1 网页试玩原型 · 古代遗迹翻地板</div>
          <h1 class="lobby-title">遗迹试炼 · RELIC TRIAL</h1>
          <p class="lobby-subtitle">《不思议迷宫》式随机翻石板闯关 · 战/法/牧双流派构筑 · 单机与联机进度完全隔离</p>
        </header>

        <div class="mode-tabs">
          <button class="mode-tab ${this.lobbyMode === 'solo' ? 'active' : ''}" data-mode="solo">
            单人职业试炼 <span class="mode-tab-tag">5×5 / 5×6 地板</span>
          </button>
          <button class="mode-tab ${this.lobbyMode === 'coop' ? 'active' : ''}" data-mode="coop">
            三人联机合作 <span class="mode-tab-tag">6×7 ~ 8×8 · 独立存档</span>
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

    // Wire events
    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.lobbyMode = btn.dataset.mode === 'coop' ? 'coop' : 'solo';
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

  private renderTile(state: GameState, tile: Tile, lockedSet: Set<string>): string {
    const key = tileKey(tile.row, tile.col);
    const isLocked = !tile.revealed && lockedSet.has(key);
    const floats = state.recentEvents.filter((e) => e.row === tile.row && e.col === tile.col);
    const floatsHtml = floats
      .map((f) => `<div class="float-pop" style="color:${f.color}">${f.text}</div>`)
      .join('');

    const spec = getSpecDef(state.player.specId);
    const armedSkill = this.armedSkillIndex !== null ? spec.skills[this.armedSkillIndex] : null;
    const isValidTarget =
      armedSkill !== null &&
      (armedSkill.targetType === 'any_tile' ||
        (armedSkill.targetType === 'monster' &&
          tile.revealed &&
          tile.content === 'monster' &&
          tile.monster &&
          tile.monster.hp > 0));

    if (!tile.revealed) {
      return `
        <button class="tile covered ${isLocked ? 'locked' : ''} ${isValidTarget ? 'target-valid' : ''}"
          data-row="${tile.row}" data-col="${tile.col}"
          title="${isLocked ? '被相邻未冻结的怪物封锁，请先解决或冰冻怪物' : '点击翻开石板（+1 能量）'}">
          <div class="rune-mark">${getRuneSvg(tile.runeVariant)}</div>
          ${isLocked ? `<div class="tile-lock-overlay">${ITEM_ICONS.lock}</div>` : ''}
          ${floatsHtml}
        </button>
      `;
    }

    // Revealed monster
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
        <button class="tile revealed interactive ${m.isBoss ? 'boss-tile' : ''} ${isValidTarget ? 'target-valid' : ''}"
          data-row="${tile.row}" data-col="${tile.col}"
          title="${m.name} | 生命 ${m.hp}/${m.maxHp} | 攻击 ${m.atk} | ${m.status.frozen > 0 ? '已冻结，解除封锁' : `再过 ${m.countdown} 轮攻击`}">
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

    // Other revealed contents
    let inner = '';
    let interactive = false;
    let tooltip = '已翻开的石板空地';

    if (tile.content === 'entrance') {
      inner = `<div class="tile-icon">${ITEM_ICONS.entrance}</div><div class="tile-caption">入口</div>`;
      tooltip = '本层神庙入口';
    } else if (tile.content === 'key' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.key}</div><div class="tile-caption">钥匙</div>`;
      tooltip = '点击拾取神庙钥匙';
    } else if (tile.content === 'exit') {
      interactive = true;
      inner = `<div class="tile-icon">${state.hasKey ? ITEM_ICONS.exitOpen : ITEM_ICONS.exitLocked}</div><div class="tile-caption">${state.hasKey ? '进下层' : '已锁门'}</div>`;
      tooltip = state.hasKey ? '点击进入下一层' : '需要神庙钥匙开启';
    } else if (tile.content === 'chest' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.chest}</div><div class="tile-caption">宝箱</div>`;
      tooltip = '点击开启宝箱（探索点 + 能量）';
    } else if (tile.content === 'spring' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.spring}</div><div class="tile-caption">圣泉</div>`;
      tooltip = `点击回复 ${tile.healAmount ?? 20} 点生命与 3 点能量`;
    } else if (tile.content === 'monument' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.monument}</div><div class="tile-caption">石碑</div>`;
      tooltip = `点击参悟获得 ${tile.epAmount ?? 12} 探索点`;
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
    const effAtk = getEffectiveAtk(state);
    const hpPct = Math.max(0, Math.min(100, (state.player.hp / state.player.maxHp) * 100));
    const mpPct = Math.max(0, Math.min(100, (state.player.mp / state.player.maxMp) * 100));

    const buffs: string[] = [];
    if (state.player.guardTurns > 0) buffs.push(`坚守减伤 (${state.player.guardTurns}轮)`);
    if (state.player.furyBuffTurns > 0) buffs.push(`浴血加攻 (${state.player.furyBuffTurns}轮)`);
    if (state.player.sanctuaryTurns > 0) buffs.push(`神圣庇护 (${state.player.sanctuaryTurns}轮)`);

    const skillsHtml = spec.skills
      .map((sk, idx) => {
        const i = idx as 0 | 1;
        const armed = this.armedSkillIndex === i;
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
      { key: 'hp', label: '强化体魄', gain: '+12 上限并回血' },
      { key: 'def', label: '强化护甲', gain: '+1 防御' },
      { key: 'mastery', label: '流派专精', gain: '技能增强/+1⚡上限' },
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

    const tilesHtml = state.grid
      .map((row) => row.map((tile) => this.renderTile(state, tile, lockedSet)).join(''))
      .join('');

    const armedSkill = this.armedSkillIndex !== null ? spec.skills[this.armedSkillIndex] : null;
    const targetBannerHtml = armedSkill
      ? `
        <div class="target-banner">
          <span>🎯 正在释放【${armedSkill.name}】：请点击棋盘上高亮的目标${armedSkill.targetType === 'monster' ? '怪物' : '石板'}</span>
          <button id="cancelSkillBtn" class="btn-ghost">取消</button>
        </div>
      `
      : this.toastText
        ? `<div class="target-banner"><span>💡 ${this.toastText}</span></div>`
        : '';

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

    const modalHtml =
      state.status === 'gameover' || state.status === 'victory'
        ? `
          <div class="modal-backdrop">
            <div class="modal-card">
              <h2>${state.status === 'victory' ? '🏆 遗迹试炼通关！' : '💀 探索中止'}</h2>
              <p>
                职业：${spec.roleName} · ${spec.name}<br/>
                抵达层数：第 ${state.floor} 层 ｜ 击败怪物：${state.monstersDefeated} 只 ｜ 翻开石板：${state.tilesFlipped} 块<br/>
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
            <span class="floor-badge">${theme.name} · 第 ${state.floor} / ${theme.maxFloors} 层${state.floor % 10 === 0 ? '（首领层）' : ''}</span>
            <button id="copySeedBtn" class="seed-chip" title="点击复制本局种子码">种子: ${state.seed} 📋</button>
            <span class="key-pill ${state.hasKey ? 'has-key' : ''}">${state.hasKey ? '🔑 已持钥匙（可下层）' : '🔒 未找到钥匙'}</span>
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
                <div class="hero-sub">单人试炼 · 第 ${state.turn} 轮</div>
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
                <span>⚡ 能量（翻板/攻击 +1）</span>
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
              点击石板翻开，点击已显露怪物普攻；怪物右上角圆圈为攻击倒计时，未冻结怪物会封锁上下左右 4 块石板。
            </div>
          </main>

          <aside class="panel log-panel">
            <div class="panel-title">
              <span>探索日志</span>
              <span class="panel-sub">${state.rows}×${state.cols} 棋盘</span>
            </div>
            <div class="log-list">${logsHtml}</div>
            <div class="legend-box">
              <div><strong>🔑 钥匙 & 石门</strong>：每层必刷，拾取钥匙后点击石门进下层（可先清怪刷探索点再下楼）。</div>
              <div><strong>⛓️ 石板封锁</strong>：未冻结怪物锁住上下左右石板；冰法冻结可立刻解封！</div>
              <div><strong>💾 自动存档</strong>：每步自动保存到当前职业专属单人槽，切职业互不干扰。</div>
            </div>
          </aside>
        </div>
      </div>
      ${modalHtml}
    `;

    // Wire game screen events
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

    this.root.querySelectorAll<HTMLButtonElement>('[data-upgrade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.upgrade as UpgradeKey;
        this.handleUpgradeClick(key);
      });
    });

    this.root.querySelector('#cancelSkillBtn')?.addEventListener('click', () => {
      this.armedSkillIndex = null;
      this.render();
    });

    this.root.querySelector('#copySeedBtn')?.addEventListener('click', () => {
      if (navigator.clipboard) {
        void navigator.clipboard.writeText(state.seed);
      }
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
      this.armedSkillIndex = null;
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
      this.armedSkillIndex = null;
      this.render();
    });
  }
}
