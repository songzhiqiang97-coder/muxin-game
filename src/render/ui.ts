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
  canTargetTileForSkill,
  castActiveSkill,
  clickTile,
  createNewRun,
  discardFromBag,
  equipFromBag,
  getActiveTileClueDistance,
  getEffectiveAtk,
  getEffectiveDef,
  getLockedTileKeys,
  getMeleeReachableMonsterKeys,
  getReachableTileKeys,
  hasBlockingModal,
  MAX_ACTIVE_SKILLS,
  MAX_PASSIVE_SKILLS,
  MAX_SKILL_BAG,
  resolveBagOverflow,
  resolveChestSkill,
  selectLevelUpChoice,
  selectSynthesisChoice,
  startBagSynthesis,
  tileKey,
  unequipToBag,
} from '../core/engine';
import { getNextRarity, getRarityMeta, getRarityWeights, RARITIES, RARITY_ORDER } from '../core/rarity';
import type { DifficultyId, GameState, RarityId, RoleId, Tile } from '../core/types';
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
  private bagOpen = false;
  private selectedSynthUids: Set<string> = new Set();
  private swappingBagUid: string | null = null;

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
      if (key === 'ESCAPE') {
        if (this.armedSlotIndex !== null) {
          this.armedSlotIndex = null;
          this.render();
        } else if (this.bagOpen) {
          this.bagOpen = false;
          this.swappingBagUid = null;
          this.render();
        }
        return;
      }

      if (key === 'B') {
        e.preventDefault();
        this.bagOpen = !this.bagOpen;
        this.swappingBagUid = null;
        this.render();
        return;
      }

      if (this.bagOpen) return;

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
    this.bagOpen = false;
    this.selectedSynthUids.clear();
    this.swappingBagUid = null;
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
    this.bagOpen = false;
    this.selectedSynthUids.clear();
    this.swappingBagUid = null;
    this.screen = 'game';
    this.render();
  }

  private handleTileClick(row: number, col: number): void {
    if (!this.gameState || hasBlockingModal(this.gameState)) return;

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

    if ((eq.currentCd ?? 0) > 0) {
      soundEngine.play('error');
      this.showToast(`【${tpl.name}】冷却中（还剩 ${eq.currentCd} 回合）`);
      this.render();
      return;
    }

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

  private getSynthesizableRarities(state: GameState): Array<{ rarity: RarityId; count: number }> {
    const out: Array<{ rarity: RarityId; count: number }> = [];
    for (const r of RARITY_ORDER) {
      if (!getNextRarity(r)) continue;
      const count = state.player.skillBag.filter((s) => s.rarity === r).length;
      if (count >= 3) out.push({ rarity: r, count });
    }
    return out;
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
              <div class="role-best">${p.bestFloor > 0 ? `最高 第 ${p.bestFloor}/${cfg.maxFloors} 层 · Lv.${p.bestLevel}` : '尚未探索'}${p.activeRun ? ' · 有存档' : ''}</div>
            </div>
          </div>
          <div class="spec-stats">
            <span>❤️ ${st.baseHp}</span>
            <span>⚔️ ${st.baseAtk}</span>
            <span>🛡️ ${st.baseDef}</span>
            <span>⚡ ${st.baseMaxMp}</span>
          </div>
          <div class="role-starter-box">
            <strong>[Q] ${starter.icon} ${starter.name}</strong>（${starter.cost}⚡ · CD${starter.cooldown}）：${starter.description('white')}
          </div>
          <div class="role-tagline">${r.tagline}</div>
        </button>
      `;
    }).join('');

    const rarityLegendHtml = RARITY_ORDER.map((rid) => {
      const m = RARITIES[rid];
      return `<span class="rarity-chip" style="color:${m.color};border-color:${m.color};background:${m.bgTint}">${m.shortName}</span>`;
    }).join('');

    const rightPanelHtml =
      this.lobbyMode === 'solo'
        ? `
        <div class="panel">
          <div class="panel-title">
            <span>选择难度与职业（24 职业专属 + 12 全职业中立技能）</span>
            <span class="panel-sub">${cfg.maxFloors}层 · ${cfg.soloBoardSize}×${cfg.soloBoardSize} · ${cfg.chestsPerFloor}箱=${cfg.chestsPerFloor}钥匙</span>
          </div>
          <div class="diff-grid">${diffHtml}</div>
          <div style="font-size:11.5px;color:var(--text-muted);margin:-6px 0 12px 2px;">${activeDiffMeta.description}</div>

          <div class="role-rich-grid">${roleCardsHtml}</div>

          <div class="rarity-bar-note">
            <span>前期主打白绿运营 · 蓝紫倍率发力 · 黄红质变（3同色合成高阶三选一）：</span>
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
          <p>联机模式将启用更大的 <strong>${cfg.coopBoardSize}×${cfg.coopBoardSize}</strong> 神庙棋盘，谁打开宝箱就随机掉落对应角色的专属技能，三人自由构筑与三合一合成配合闯关！</p>
          <p>底层 <code>src/save/SaveStore.ts</code> 已隔离联机存档槽（当前：${coopSlots.length} 个），你的单人进度绝不影响联机进度。</p>
          <button id="backToSoloBtn" class="btn-secondary">先体验单人 7×7 试炼</button>
        </div>
      `;

    this.root.innerHTML = `
      <div class="app-shell">
        <header class="lobby-header">
          <div class="lobby-badge-row">
            <span class="lobby-badge">V0.6 · 84技能(含12全职业中立探查) · 技能冷却CD · 10格背包三合一 · 深坑绕路</span>
            ${isTunerConnected() ? `<span class="tuner-pill">🔧 数值修改器已连接</span>` : ''}
          </div>
          <h1 class="lobby-title">遗迹试炼 · RELIC TRIAL</h1>
          <p class="lobby-subtitle">前期白绿技能 + 单属性扎实运营 · 怪物带护甲每回合压迫 · 三同色合成突破高阶 · 打完 Boss 解封下层石门</p>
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
    reachableSet: Set<string>,
    meleeSet: Set<string>
  ): string {
    const key = tileKey(tile.row, tile.col);
    const isLocked = !tile.revealed && lockedSet.has(key);
    const isReachable = !tile.revealed && reachableSet.has(key);
    const floats = state.recentEvents.filter((e) => e.row === tile.row && e.col === tile.col);
    const floatsHtml = floats
      .map((f) => `<div class="float-pop" style="color:${f.color}">${f.text}</div>`)
      .join('');

    const isValidTarget =
      this.armedSlotIndex !== null &&
      canTargetTileForSkill(state, this.armedSlotIndex, tile.row, tile.col);

    if (tile.revealed && tile.content === 'pit') {
      return `
        <button class="tile revealed pit-tile ${isValidTarget ? 'target-valid' : ''}"
          data-row="${tile.row}" data-col="${tile.col}"
          title="深坑障碍格：无法通行，必须绕路探索（远程法术可越过深坑施放）">
          <div class="tile-icon">${ITEM_ICONS.pit}</div>
          <div class="tile-caption" style="color:#8b7b6b">深坑</div>
          ${floatsHtml}
        </button>
      `;
    }

    if (!tile.revealed) {
      const stateClass = isLocked ? 'locked' : isReachable ? 'reachable' : 'distant';
      const scoutClass = tile.scoutMark ? `scout-${tile.scoutMark}` : '';
      let scoutBadgeHtml = '';
      if (tile.scoutMark === 'boss') scoutBadgeHtml = `<span class="scout-badge scout-b-boss">👑BOSS</span>`;
      else if (tile.scoutMark === 'monster') scoutBadgeHtml = `<span class="scout-badge scout-b-mob">👁️潜怪</span>`;
      else if (tile.scoutMark === 'treasure') scoutBadgeHtml = `<span class="scout-badge scout-b-loot">🎁宝物</span>`;
      else if (tile.scoutMark === 'scan_danger') scoutBadgeHtml = `<span class="scout-badge scout-b-danger">⚠️藏怪</span>`;
      else if (tile.scoutMark === 'scan_safe') scoutBadgeHtml = `<span class="scout-badge scout-b-safe">✓安全</span>`;

      const isScoutedMob = tile.scoutMark === 'monster' || tile.scoutMark === 'boss';
      const title = isValidTarget
        ? '可对未翻石板释放技能触发【玩家偷袭】：若下方藏怪将造成双倍伤害且本回合不反击！'
        : isLocked
          ? '被相邻未冻结的怪物封锁，请先清除或冰冻怪物！'
          : isReachable
            ? isScoutedMob
              ? '已探查出怪物位置！直接翻开即可触发【玩家偷袭】，造成双倍伤害且怪物本回合不反击！'
              : '点击翻开石板（耗1回合，+1魔力；盲翻出未探查怪物将遭【怪物偷袭】承受双倍伤害！）'
            : '距离过远，请先翻开相邻石板逐步探索过去';
      return `
        <button class="tile covered ${stateClass} ${scoutClass} ${isValidTarget ? 'target-valid' : ''}"
          data-row="${tile.row}" data-col="${tile.col}" title="${title}">
          <div class="rune-mark">${getRuneSvg(tile.runeVariant)}</div>
          ${scoutBadgeHtml}
          ${isLocked ? `<div class="tile-lock-overlay">${ITEM_ICONS.lock}</div>` : ''}
          ${floatsHtml}
        </button>
      `;
    }

    if (tile.content === 'monster' && tile.monster && tile.monster.hp > 0) {
      const m = tile.monster;
      const inMelee = meleeSet.has(key);
      const hpPct = Math.max(0, Math.min(100, (m.hp / m.maxHp) * 100));
      const cdClass = m.status.frozen > 0 ? 'frozen' : m.countdown <= 1 ? 'danger' : '';
      const statuses: string[] = [];
      if (m.status.frozen > 0) statuses.push(`❄️${m.status.frozen}`);
      if (m.status.burn > 0) statuses.push(`🔥${m.status.burn}`);
      if (m.status.poison > 0) statuses.push(`☠️${m.status.poison}`);
      if (m.status.armorBreak > 0) statuses.push(`破甲`);
      if (m.status.weakened > 0) statuses.push(`虚弱`);
      if (!inMelee) statuses.push(`远方`);

      return `
        <button class="tile revealed interactive monster-tile ${m.isBoss ? 'boss-tile' : ''} ${inMelee ? '' : 'distant-monster'} ${isValidTarget ? 'target-valid' : ''}"
          style="--m-accent:${m.accentColor}"
          data-row="${tile.row}" data-col="${tile.col}"
          title="${m.isBoss ? '【本层 Boss · 击败解封石门并掉钥匙】' : ''}${m.name}（${m.title}）| 血 ${m.hp}/${m.maxHp} | 攻 ${m.atk} | 防 ${m.def} | ${inMelee ? '已连通近战范围' : '未连通远方怪物（需翻板靠近或用远程技能攻击）'} | ${m.status.frozen > 0 ? '已冻结' : m.countdown === 1 ? '下回合立刻攻击！' : `剩余 ${m.countdown} 回合攻击`}">
          ${m.isBoss ? `<span class="boss-crown-tag">👑 BOSS</span>` : ''}
          <span class="m-atk-badge">⚔${m.atk}${m.def > 0 ? ` 🛡${m.def}` : ''}</span>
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
      tooltip = '点击拾取宝箱钥匙（不耗回合）';
    } else if (tile.content === 'exit') {
      interactive = true;
      inner = `<div class="tile-icon">${state.exitUnlocked ? ITEM_ICONS.exitOpen : ITEM_ICONS.exitLocked}</div><div class="tile-caption">${state.exitUnlocked ? '进下层' : 'Boss封印'}</div>`;
      tooltip = state.exitUnlocked ? '本层 Boss 已击败，点击石门进入下一层' : '石门被封印：击败本层守关 Boss 后自动开启';
    } else if (tile.content === 'chest' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.chestLocked}</div><div class="tile-caption">🔑技能箱</div>`;
      tooltip = '职业技能宝箱：消耗 1 把钥匙 + 1 回合开启，掉落本职业技能';
    } else if (tile.content === 'spring' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.spring}</div><div class="tile-caption">圣泉</div>`;
      tooltip = `点击饮用回复 ${tile.healAmount ?? 16} 点生命与 3 点魔力`;
    } else if (tile.content === 'monument' && !tile.collected) {
      interactive = true;
      inner = `<div class="tile-icon">${ITEM_ICONS.monument}</div><div class="tile-caption">经验碑</div>`;
      tooltip = `点击参悟获得 ${tile.epAmount ?? 14} 探索经验`;
    } else if (tile.content === 'empty' && tile.hasClue) {
      const dist = getActiveTileClueDistance(state, tile);
      if (dist !== null) {
        const cls = dist === 1 ? 'clue-near' : dist === 2 ? 'clue-mid' : 'clue-far';
        inner = `<div class="clue-badge ${cls}"><span class="clue-num">${dist}</span><span class="clue-lbl">怪距</span></div>`;
        tooltip = `一次性感应符文：指向的最近隐藏怪物相距 ${dist} 格（翻出该怪后消失）`;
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

  private renderSkillBagModal(state: GameState): string {
    const bag = state.player.skillBag;
    const synthGroups = this.getSynthesizableRarities(state);

    // Clean up any stale selected UIDs
    const validIds = new Set(bag.map((b) => b.uid));
    for (const id of [...this.selectedSynthUids]) {
      if (!validIds.has(id)) this.selectedSynthUids.delete(id);
    }

    const selectedItems = bag.filter((b) => this.selectedSynthUids.has(b.uid));
    const canManualSynth =
      selectedItems.length === 3 &&
      selectedItems.every((x) => x.rarity === selectedItems[0].rarity) &&
      getNextRarity(selectedItems[0].rarity) !== null;

    const quickSynthHtml =
      synthGroups.length > 0
        ? `<div class="quick-synth-bar">
            <span style="font-size:12px;color:var(--gold);font-weight:700">✨ 快捷三合一合成：</span>
            ${synthGroups
              .map(({ rarity, count }) => {
                const rm = getRarityMeta(rarity);
                const nextRm = getRarityMeta(getNextRarity(rarity)!);
                return `<button class="quick-synth-btn" style="border-color:${nextRm.color};color:${nextRm.color}" data-quick-synth="${rarity}">
                  3${rm.shortName} → ${nextRm.shortName}（三选一）[${count}件]
                </button>`;
              })
              .join('')}
          </div>`
        : `<div class="quick-synth-bar" style="color:var(--text-muted);font-size:12px">凑齐 3 个同品质技能（白/绿/蓝/紫/黄）即可三合一合成高一阶品质（三选一）！也可以先把技能栏里低品质技能点【卸】放回背包凑齐 3 个。</div>`;

    // If currently picking which bar slot to replace with a bag skill
    let swapPickerHtml = '';
    if (this.swappingBagUid) {
      const targetBagItem = bag.find((b) => b.uid === this.swappingBagUid);
      if (targetBagItem) {
        const tpl = getSkillTemplate(targetBagItem.skillId);
        const rm = getRarityMeta(targetBagItem.rarity);
        const bar = tpl.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
        swapPickerHtml = `
          <div class="swap-picker-box">
            <div class="swap-picker-title">请选择要被【${rm.shortName}·${tpl.icon}${tpl.name}】替换的${tpl.kind === 'active' ? '主动' : '被动'}技能槽（旧技能将自动退回背包）：</div>
            <div class="swap-slot-row">
              ${bar
                .map((eq, idx) => {
                  const ot = getSkillTemplate(eq.skillId);
                  const orm = getRarityMeta(eq.rarity);
                  const keyLbl = tpl.kind === 'active' ? ACTIVE_HOTKEYS[idx] : `被${idx + 1}`;
                  return `<button class="swap-slot-btn" style="border-color:${orm.color}" data-swap-slot="${idx}">
                    <strong>[${keyLbl}] ${ot.icon} ${ot.name}</strong>
                    <span style="color:${orm.color};font-size:11px">${orm.shortName}</span>
                  </button>`;
                })
                .join('')}
              <button id="cancelSwapBtn" class="btn-ghost">取消</button>
            </div>
          </div>
        `;
      }
    }

    const bagCardsHtml =
      bag.length === 0
        ? `<div class="inv-empty" style="padding:26px">技能背包目前为空（0 / ${MAX_SKILL_BAG}）。重复技能或满栏技能会自动存入此处，也可以点击技能栏上的【卸】把技能放进背包凑三合一！</div>`
        : `<div class="bag-grid">${bag
            .map((item) => {
              const tpl = getSkillTemplate(item.skillId);
              const rm = getRarityMeta(item.rarity);
              const isSelected = this.selectedSynthUids.has(item.uid);
              const bar = tpl.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
              const maxBar = tpl.kind === 'active' ? MAX_ACTIVE_SKILLS : MAX_PASSIVE_SKILLS;
              const sameIdx = bar.findIndex((s) => s.skillId === item.skillId);
              const equipLabel =
                sameIdx >= 0
                  ? '替换同名'
                  : bar.length < maxBar
                    ? '装备'
                    : '换入技能栏';

              return `
                <div class="bag-item-card ${isSelected ? 'synth-selected' : ''} rarity-card-${item.rarity}"
                  style="--r-color:${rm.color};--r-bg:${rm.bgTint}">
                  <div class="bag-item-top">
                    <span class="bag-item-name">${tpl.icon} <strong>${tpl.name}</strong></span>
                    <span class="rarity-pill" style="color:${rm.color};border-color:${rm.color}">${rm.shortName} · ${tpl.kind === 'active' ? `${tpl.cost}⚡·CD${tpl.cooldown}` : '被动'}</span>
                  </div>
                  <div class="bag-item-desc">${tpl.description(item.rarity)}</div>
                  <div class="bag-item-actions">
                    ${
                      getNextRarity(item.rarity)
                        ? `<button class="btn-mini ${isSelected ? 'btn-mini-on' : ''}" data-synth-toggle="${item.uid}">${isSelected ? '✓ 已选合成' : '选作合成'}</button>`
                        : `<span style="font-size:10.5px;color:#ff8a8a">最高神话</span>`
                    }
                    <button class="btn-mini btn-mini-gold" data-bag-equip="${item.uid}">${equipLabel}</button>
                    <button class="btn-mini" data-bag-discard="${item.uid}" title="分解为少量经验">分解</button>
                  </div>
                </div>
              `;
            })
            .join('')}</div>`;

    return `
      <div class="modal-backdrop">
        <div class="modal-card modal-bag">
          <div class="bag-header">
            <div>
              <h2>🎒 技能背包与三合一合成（${bag.length} / ${MAX_SKILL_BAG}）</h2>
              <p style="margin:2px 0 0;text-align:left">随时替换技能栏里的技能，或任选 3 个同品质技能合成高一阶技能（三选一）</p>
            </div>
            <button id="closeBagBtn" class="btn-ghost">关闭 (Esc)</button>
          </div>
          ${quickSynthHtml}
          ${swapPickerHtml}
          ${bagCardsHtml}
          <div class="bag-footer">
            <span style="font-size:12px;color:var(--text-muted)">当前勾选合成：${selectedItems.length} / 3</span>
            <div style="display:flex;gap:8px">
              <button id="manualSynthBtn" class="btn-primary" ${canManualSynth ? '' : 'disabled'}>✨ 三合一合成选中技能（三选一）</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderModals(state: GameState): string {
    // 1. Bag Overflow Modal (10/10 full)
    if (state.pendingBagOverflow) {
      const ov = state.pendingBagOverflow;
      const tpl = getSkillTemplate(ov.skillId);
      const rm = getRarityMeta(ov.rarity);
      return `
        <div class="modal-backdrop">
          <div class="modal-card modal-wide">
            <h2>📦 技能背包已满（${MAX_SKILL_BAG}/${MAX_SKILL_BAG}）</h2>
            <p>请选择背包中 1 个旧技能替换为新技能，或放弃新技能转化为经验：</p>
            <div class="incoming-skill-preview rarity-card-${ov.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}">
              <div class="choice-rarity-tag" style="color:${rm.color}">新获得 · ${rm.name}</div>
              <div class="choice-title">${tpl.icon} ${tpl.name}</div>
              <div class="choice-desc">${tpl.description(ov.rarity)}</div>
            </div>
            <div class="replace-grid">
              ${state.player.skillBag
                .map((b) => {
                  const bt = getSkillTemplate(b.skillId);
                  const brm = getRarityMeta(b.rarity);
                  return `<button class="replace-slot-card" style="--r-color:${brm.color};--r-bg:${brm.bgTint}" data-overflow-replace="${b.uid}">
                    <div class="replace-slot-top">
                      <span>${bt.icon} <strong>${bt.name}</strong></span>
                      <span class="rarity-pill" style="color:${brm.color};border-color:${brm.color}">${brm.shortName}</span>
                    </div>
                    <div class="choice-desc">${bt.description(b.rarity)}</div>
                  </button>`;
                })
                .join('')}
            </div>
            <div class="modal-actions" style="margin-top:12px">
              <button id="overflowDiscardBtn" class="btn-ghost">放弃新技能（转为经验）</button>
            </div>
          </div>
        </div>
      `;
    }

    // 2. 3-in-1 Synthesis 3-Choice Modal!
    if (state.pendingSynthesis) {
      const syn = state.pendingSynthesis;
      const rm = getRarityMeta(syn.targetRarity);
      const cardsHtml = syn.choices
        .map((c) => {
          const tpl = getSkillTemplate(c.skillId);
          return `
            <button class="choice-card rarity-card-${c.rarity}"
              style="--r-color:${rm.color};--r-bg:${rm.bgTint}"
              data-synth-pick="${c.choiceId}">
              <div class="choice-rarity-tag" style="color:${rm.color}">${rm.name}</div>
              <div class="choice-icon">${tpl.icon}</div>
              <div class="choice-title">${tpl.name}</div>
              <div class="choice-sub">${c.kind === 'active' ? `主动技能 · ${tpl.cost}⚡ · CD${tpl.cooldown}` : '被动技能'} · ${tpl.roleId === 'neutral' ? '中立/' : ''}${tpl.tag}</div>
              <div class="choice-desc">${tpl.description(c.rarity)}</div>
              <div class="choice-pick-btn" style="border-color:${rm.color};color:${rm.color}">选择此合成技能</div>
            </button>
          `;
        })
        .join('');

      return `
        <div class="modal-backdrop">
          <div class="modal-card modal-wide">
            <div class="milestone-banner" style="border-color:${rm.color};color:${rm.color}">✨ 三合一合成成功！</div>
            <h2>请选择 1 个【${rm.name}】技能</h2>
            <p>若技能栏有空位且未重名将自动装备，否则自动存入技能背包</p>
            <div class="choice-grid">${cardsHtml}</div>
          </div>
        </div>
      `;
    }

    // 3. Chest Skill Reward Modal
    if (state.pendingChestSkill) {
      const ch = state.pendingChestSkill;
      const tpl = getSkillTemplate(ch.skillId);
      const rm = getRarityMeta(ch.rarity);
      const roleMeta = getRoleMeta(state.player.roleId);
      const bar = ch.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
      const maxBar = ch.kind === 'active' ? MAX_ACTIVE_SKILLS : MAX_PASSIVE_SKILLS;
      const willAutoEquip = bar.length < maxBar && !bar.some((s) => s.skillId === ch.skillId);

      return `
        <div class="modal-backdrop">
          <div class="modal-card modal-chest">
            <h2>🎁 职业技能宝箱开启！</h2>
            <p>掉落【${tpl.roleId === 'neutral' ? '全职业中立' : roleMeta.name}】${ch.kind === 'active' ? '主动' : '被动'}技能</p>
            <div class="choice-card single-chest-card rarity-card-${ch.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}">
              <div class="choice-rarity-tag" style="color:${rm.color}">${rm.name}</div>
              <div class="choice-icon">${tpl.icon}</div>
              <div class="choice-title">${tpl.name}</div>
              <div class="choice-sub">${tpl.roleId === 'neutral' ? '中立/' : ''}${tpl.tag}${ch.kind === 'active' ? ` · ${tpl.cost}⚡ · CD${tpl.cooldown}` : ''}</div>
              <div class="choice-desc">${tpl.description(ch.rarity)}</div>
            </div>
            <div class="modal-actions" style="margin-top:16px">
              <button id="chestAcceptBtn" class="btn-primary">${willAutoEquip ? '直接装备到技能栏' : '收入技能背包（可替换/合成）'}</button>
              <button id="chestDiscardBtn" class="btn-ghost">分解为探索经验</button>
            </div>
          </div>
        </div>
      `;
    }

    // 4. Level-Up 3-Choice Modal
    if (state.pendingLevelChoices) {
      const targetLevel = state.player.level - state.pendingLevelUps + 1;
      const isMilestone = state.pendingLevelIsMilestone;
      const cfg = getActiveBalanceConfig();
      const weights = getRarityWeights(targetLevel, state.floor, cfg, isMilestone ? 1.8 : 0);
      const totalW = Object.values(weights).reduce((a, b) => a + b, 0);
      const bluePlusPct = Math.round(((weights.blue + weights.purple + weights.yellow + weights.red) / totalW) * 100);
      const yellowRedPct = Math.round(((weights.yellow + weights.red) / totalW) * 100);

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
            ${isMilestone ? `<div class="milestone-banner">🌟 每 5 级突破里程碑 · 三项必出全技能！</div>` : ''}
            <h2>⬆️ 升级至 Lv.${targetLevel} · 请三选一构筑</h2>
            <p>第 ${state.floor} 层 × Lv.${targetLevel}：蓝及以上概率 <strong>${bluePlusPct}%</strong>${yellowRedPct > 0 ? ` ｜ 黄/红概率 <strong>${yellowRedPct}%</strong>` : ' ｜ 黄/红将在中后期解锁'}${state.pendingLevelUps > 1 ? `（还有 ${state.pendingLevelUps} 次升级待选）` : ''}</p>
            <div class="choice-grid">${cardsHtml}</div>
          </div>
        </div>
      `;
    }

    // 5. Skill Bag Modal (when toggled open)
    if (this.bagOpen && state.status === 'playing') {
      return this.renderSkillBagModal(state);
    }

    // 6. Game Over / Victory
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
              开启宝箱：${state.chestsOpened} 个 ｜ 三合一合成：${state.synthesesDone} 次<br/>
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
    const meleeSet = getMeleeReachableMonsterKeys(state);
    const effAtk = getEffectiveAtk(state);
    const effDef = getEffectiveDef(state);
    const hpPct = Math.max(0, Math.min(100, (state.player.hp / state.player.maxHp) * 100));
    const mpPct = Math.max(0, Math.min(100, (state.player.mp / state.player.maxMp) * 100));
    const xpPct = Math.max(0, Math.min(100, (state.player.xp / Math.max(1, state.player.xpToNext)) * 100));
    const diffMeta = DIFFICULTY_META.find((d) => d.id === state.difficulty) ?? DIFFICULTY_META[1];
    const nextMilestone = Math.ceil((state.player.level + 1) / 5) * 5;
    const synthReadyCount = this.getSynthesizableRarities(state).length;

    const buffs: string[] = [];
    if (state.player.guardTurns > 0) buffs.push(`坚守减伤 (${state.player.guardTurns}轮)`);
    if (state.player.furyBuffTurns > 0) buffs.push(`浴血加攻 +${state.player.furyAtkBonus} (${state.player.furyBuffTurns}轮)`);
    if (state.player.sanctuaryTurns > 0) buffs.push(`神圣庇护 (${state.player.sanctuaryTurns}轮)`);
    if (state.player.iceBarrierTurns > 0) buffs.push(`寒冰护体 (${state.player.iceBarrierTurns}轮)`);
    if (state.player.nextSpellBonus > 0) buffs.push(`奥术增伤 +${state.player.nextSpellBonus}`);
    if (state.player.immortalShieldReady) buffs.push(`🕊️不朽圣契`);

    const activeSlotsHtml = ACTIVE_HOTKEYS.map((hotkey, idx) => {
      const eq = state.player.activeSkills[idx];
      if (!eq) {
        return `
          <div class="skill-slot-empty">
            <span class="hotkey-badge empty">${hotkey}</span>
            <span>空主动槽 · 升级/开箱/背包装备</span>
          </div>
        `;
      }
      const tpl = getSkillTemplate(eq.skillId);
      const rm = getRarityMeta(eq.rarity);
      const cdLeft = eq.currentCd ?? 0;
      const armed = this.armedSlotIndex === idx;
      const canCast =
        cdLeft <= 0 &&
        state.player.mp >= tpl.cost &&
        state.status === 'playing' &&
        !hasBlockingModal(state);
      const canUnequip = state.player.activeSkills.length > 1 && state.player.skillBag.length < MAX_SKILL_BAG;
      const costOrCd =
        cdLeft > 0
          ? `<span class="cd-pill">⏳ 冷却 ${cdLeft}</span>`
          : `${tpl.targetType !== 'none' ? (tpl.active?.isRanged ? '远程·' : '近战·') : ''}${tpl.cost}⚡·CD${tpl.cooldown}`;
      return `
        <div class="skill-slot-wrap">
          <button class="skill-btn rarity-slot-${eq.rarity} ${armed ? 'armed' : ''} ${cdLeft > 0 ? 'on-cooldown' : ''}"
            style="--r-color:${rm.color};--r-bg:${rm.bgTint}"
            data-active-idx="${idx}" ${canCast ? '' : 'disabled'}>
            <div class="skill-top">
              <span class="skill-name">
                <span class="hotkey-badge" style="border-color:${rm.color};color:${rm.color}">${hotkey}</span>
                ${armed ? '🎯 ' : ''}${tpl.icon} ${tpl.name}
                <span class="rarity-mini" style="color:${rm.color};margin-left:3px">[${rm.shortName}]</span>
              </span>
              <span class="skill-cost">${costOrCd}</span>
            </div>
            <div class="skill-desc">${tpl.description(eq.rarity)}</div>
          </button>
          ${canUnequip ? `<button class="unequip-btn" data-unequip-kind="active" data-unequip-idx="${idx}" title="卸下放入背包（可用于替换或三合一合成）">卸</button>` : ''}
        </div>
      `;
    }).join('');

    const passiveSlotsHtml = Array.from({ length: MAX_PASSIVE_SKILLS }, (_, idx) => {
      const eq = state.player.passiveSkills[idx];
      if (!eq) {
        return `<div class="passive-slot-empty">被动槽 ${idx + 1} · 空</div>`;
      }
      const tpl = getSkillTemplate(eq.skillId);
      const rm = getRarityMeta(eq.rarity);
      const canUnequip = state.player.skillBag.length < MAX_SKILL_BAG;
      return `
        <div class="passive-slot-card rarity-slot-${eq.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}">
          <div class="passive-slot-top">
            <span>${tpl.icon} <strong>${tpl.name}</strong> <span class="rarity-mini" style="color:${rm.color}">[${rm.shortName}]</span></span>
            ${canUnequip ? `<button class="unequip-inline" data-unequip-kind="passive" data-unequip-idx="${idx}" title="卸下放入背包">卸</button>` : ''}
          </div>
          <div class="passive-slot-desc">${tpl.description(eq.rarity)}</div>
        </div>
      `;
    }).join('');

    const tilesHtml = state.grid
      .map((row) => row.map((tile) => this.renderTile(state, tile, lockedSet, reachableSet, meleeSet)).join(''))
      .join('');

    // Fixed-height status/notice bar placed BELOW the dungeon board so the board NEVER jumps!
    let bottomStatusHtml = `<div class="board-status-idle">普攻同步交锋 · 技能先手结算 · 盲翻藏怪遭<strong>双倍偷袭</strong> · 探查翻开/技能盲打触发<strong>玩家双倍偷袭</strong> · <strong>B</strong> 技能背包</div>`;
    if (this.armedSlotIndex !== null) {
      const eq = state.player.activeSkills[this.armedSlotIndex];
      if (eq) {
        const tpl = getSkillTemplate(eq.skillId);
        const rangeHint = tpl.active?.isRanged ? '全图远程（无视距离与深坑）' : '近战范围（已连通怪或相邻未翻板）';
        bottomStatusHtml = `
          <div class="target-banner-bottom">
            <span>🎯 [${ACTIVE_HOTKEYS[this.armedSlotIndex]}] 【${tpl.name}】${rangeHint}：点击青框目标释放（打中未翻潜怪触发双倍偷袭且免反击！Esc 取消）</span>
            <button id="cancelArmedBtn" class="btn-ghost">取消</button>
          </div>
        `;
      }
    } else if (this.toastText) {
      bottomStatusHtml = `<div class="target-banner-bottom"><span>💡 ${this.toastText}</span></div>`;
    }

    const logsHtml = state.logs
      .slice(0, 16)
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
            <span class="key-pill ${state.exitUnlocked ? 'has-key' : ''}">${state.exitUnlocked ? '🚪 Boss已破 · 石门开启' : '🔒 石门待破Boss'}</span>
            ${isTunerConnected() ? `<span class="tuner-pill">🔧 修改器已连</span>` : ''}
          </div>
          <div class="topbar-right">
            <button id="openBagTopBtn" class="btn-bag ${synthReadyCount > 0 ? 'synth-ready' : ''}">
              🎒 技能背包 (${state.player.skillBag.length}/${MAX_SKILL_BAG})${synthReadyCount > 0 ? ' · ✨可合成!' : ''}
            </button>
            <button id="muteBtn" class="btn-ghost">${soundEngine.muted ? '🔇' : '🔊'}</button>
            <button id="returnLobbyBtn" class="btn-ghost">返回大厅</button>
          </div>
        </div>

        <div class="game-layout">
          <aside class="panel">
            <div class="hero-header">
              <div class="hero-emblem" style="color:${roleMeta.color};border-color:${roleMeta.color}">${getRoleIconSvg(state.player.roleId)}</div>
              <div>
                <div class="hero-title">${roleMeta.name} · <span style="color:var(--gold)">Lv.${state.player.level}</span></div>
                <div class="hero-sub">第 ${state.turn} 回合 · 全技能突破 Lv.${nextMilestone}</div>
              </div>
            </div>

            <div class="bar-block">
              <div class="bar-label">
                <span>❤️ 生命 ${state.player.shield > 0 ? `<strong style="color:var(--shield)">(+${state.player.shield}盾)</strong>` : ''}</span>
                <strong>${state.player.hp} / ${state.player.maxHp}</strong>
              </div>
              <div class="bar-track"><div class="bar-fill bar-hp" style="width:${hpPct}%"></div></div>
            </div>

            <div class="bar-block">
              <div class="bar-label">
                <span>⚡ 魔力（翻板/普攻 +1）</span>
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
              <div class="stat-box"><div class="stat-box-val">${effDef}</div><div class="stat-box-lbl">防御</div></div>
              <div class="stat-box"><div class="stat-box-val">${state.player.shield}</div><div class="stat-box-lbl">护盾</div></div>
            </div>

            ${buffs.length > 0 ? `<div class="buff-row">${buffs.map((b) => `<span class="buff-tag">${b}</span>`).join('')}</div>` : ''}

            <div class="panel-title" style="margin:10px 0 6px;font-size:13px">
              <span>主动技能栏（${state.player.activeSkills.length}/${MAX_ACTIVE_SKILLS}）</span>
              <span class="panel-sub">Q / W / E / R</span>
            </div>
            <div class="skill-list">${activeSlotsHtml}</div>
          </aside>

          <main class="panel board-panel">
            <div class="temple-board" style="grid-template-columns: repeat(${state.cols}, minmax(0, 1fr));">
              ${tilesHtml}
            </div>
            <div class="board-status-slot">
              ${bottomStatusHtml}
            </div>
          </main>

          <aside class="panel right-panel">
            <div class="inv-section">
              <div class="panel-title">
                <span>🔮 被动技能栏（${state.player.passiveSkills.length}/${MAX_PASSIVE_SKILLS}）</span>
                <button id="openBagSideBtn" class="btn-mini btn-mini-gold">背包 ${state.player.skillBag.length}/${MAX_SKILL_BAG}</button>
              </div>
              <div class="passive-slot-list">${passiveSlotsHtml}</div>
            </div>

            <div class="panel-title">
              <span>📜 探索日志</span>
              <span class="panel-sub">已合成 ${state.synthesesDone} 次</span>
            </div>
            <div class="log-list">${logsHtml}</div>
            <div class="legend-box">
              <div><strong>🧭 空白格数字</strong>：一次性感应最近隐藏怪距离，翻出该怪后数字消失。</div>
              <div><strong>✨ 三合一合成</strong>：背包中 3 个同色技能可合成为高一阶品质（三选一）！</div>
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

    this.root.querySelectorAll<HTMLButtonElement>('[data-unequip-idx]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const kind = btn.dataset.unequipKind === 'passive' ? 'passive' : 'active';
        const res = unequipToBag(state, kind, Number(btn.dataset.unequipIdx));
        if (res.sound) soundEngine.play(res.sound);
        if (res.ok) this.persistCurrentGame();
        else if (res.message) this.showToast(res.message);
        this.render();
      });
    });

    this.root.querySelector('#cancelArmedBtn')?.addEventListener('click', () => {
      this.armedSlotIndex = null;
      this.render();
    });

    // Open / Close Skill Bag
    const toggleBag = () => {
      if (hasBlockingModal(state)) return;
      this.bagOpen = !this.bagOpen;
      this.swappingBagUid = null;
      this.render();
    };
    this.root.querySelector('#openBagTopBtn')?.addEventListener('click', toggleBag);
    this.root.querySelector('#openBagSideBtn')?.addEventListener('click', toggleBag);
    this.root.querySelector('#closeBagBtn')?.addEventListener('click', () => {
      this.bagOpen = false;
      this.swappingBagUid = null;
      this.render();
    });

    // Skill Bag actions
    this.root.querySelectorAll<HTMLButtonElement>('[data-quick-synth]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rarity = btn.dataset.quickSynth as RarityId;
        const uids = state.player.skillBag
          .filter((s) => s.rarity === rarity)
          .slice(0, 3)
          .map((s) => s.uid);
        const res = startBagSynthesis(state, uids);
        if (res.sound) soundEngine.play(res.sound);
        if (res.ok) {
          this.selectedSynthUids.clear();
          this.swappingBagUid = null;
          this.bagOpen = false;
          this.persistCurrentGame();
        } else if (res.message) {
          this.showToast(res.message);
        }
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-synth-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.synthToggle || '';
        if (this.selectedSynthUids.has(uid)) {
          this.selectedSynthUids.delete(uid);
        } else {
          // If selecting a different rarity, clear previous selection automatically for UX convenience
          const item = state.player.skillBag.find((s) => s.uid === uid);
          if (item) {
            const firstSelected = state.player.skillBag.find((s) => this.selectedSynthUids.has(s.uid));
            if (firstSelected && firstSelected.rarity !== item.rarity) {
              this.selectedSynthUids.clear();
            }
            if (this.selectedSynthUids.size < 3) {
              this.selectedSynthUids.add(uid);
            }
          }
        }
        this.render();
      });
    });

    this.root.querySelector('#manualSynthBtn')?.addEventListener('click', () => {
      const res = startBagSynthesis(state, [...this.selectedSynthUids]);
      if (res.sound) soundEngine.play(res.sound);
      if (res.ok) {
        this.selectedSynthUids.clear();
        this.swappingBagUid = null;
        this.bagOpen = false;
        this.persistCurrentGame();
      } else if (res.message) {
        this.showToast(res.message);
      }
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-bag-equip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.bagEquip || '';
        const item = state.player.skillBag.find((s) => s.uid === uid);
        if (!item) return;
        const tpl = getSkillTemplate(item.skillId);
        const bar = tpl.kind === 'active' ? state.player.activeSkills : state.player.passiveSkills;
        const maxBar = tpl.kind === 'active' ? MAX_ACTIVE_SKILLS : MAX_PASSIVE_SKILLS;
        const sameIdx = bar.findIndex((s) => s.skillId === item.skillId);

        if (sameIdx >= 0 || bar.length < maxBar) {
          const res = equipFromBag(state, uid);
          if (res.sound) soundEngine.play(res.sound);
          if (res.ok) {
            this.selectedSynthUids.delete(uid);
            this.swappingBagUid = null;
            this.persistCurrentGame();
          } else if (res.message) this.showToast(res.message);
          this.render();
        } else {
          // Bar is full -> show slot swap picker inside bag modal
          this.swappingBagUid = uid;
          this.render();
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-swap-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.swappingBagUid) return;
        const res = equipFromBag(state, this.swappingBagUid, Number(btn.dataset.swapSlot));
        if (res.sound) soundEngine.play(res.sound);
        if (res.ok) {
          this.selectedSynthUids.delete(this.swappingBagUid);
          this.swappingBagUid = null;
          this.persistCurrentGame();
        } else if (res.message) this.showToast(res.message);
        this.render();
      });
    });

    this.root.querySelector('#cancelSwapBtn')?.addEventListener('click', () => {
      this.swappingBagUid = null;
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-bag-discard]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.bagDiscard || '';
        const res = discardFromBag(state, uid);
        if (res.sound) soundEngine.play(res.sound);
        this.selectedSynthUids.delete(uid);
        this.persistCurrentGame();
        this.render();
      });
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

    // Synthesis 3-Choice Modal
    this.root.querySelectorAll<HTMLButtonElement>('[data-synth-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = selectSynthesisChoice(state, btn.dataset.synthPick || '');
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

    // Bag Overflow Modal
    this.root.querySelectorAll<HTMLButtonElement>('[data-overflow-replace]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = resolveBagOverflow(state, btn.dataset.overflowReplace || null);
        if (res.sound) soundEngine.play(res.sound);
        this.persistCurrentGame();
        this.render();
      });
    });

    this.root.querySelector('#overflowDiscardBtn')?.addEventListener('click', () => {
      const res = resolveBagOverflow(state, null);
      if (res.sound) soundEngine.play(res.sound);
      this.persistCurrentGame();
      this.render();
    });

    // Topbar & End-of-Run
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
      this.bagOpen = false;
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
      this.bagOpen = false;
      this.render();
    });
  }
}
