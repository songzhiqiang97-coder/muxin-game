import {
  ACTIVE_HOTKEYS,
  canCoopHeroTargetTile,
  computeCoopReach,
  getActiveHero,
  getCoopActiveClueDistance,
  getCoopHeroEffectiveAtk,
  getCoopHeroEffectiveDef,
  getCoopLockedTileKeys,
  hasHeroBlockingModal,
  MAX_ACTIVE_SKILLS,
  MAX_PASSIVE_SKILLS,
  MAX_SKILL_BAG,
  tileKey,
} from '../coop/coopEngine';
import type { CoopGameState, CoopHeroState, CoopRoomState } from '../coop/coopTypes';
import { DIFFICULTY_META, getActiveBalanceConfig } from '../core/balance';
import { getRemainingMonsterStats } from '../core/engine';
import { getNextRarity, getRarityMeta, getRarityWeights, RARITY_ORDER } from '../core/rarity';
import type { DifficultyId, RarityId, RoleId, Tile } from '../core/types';
import { getMapTheme } from '../maps';
import { getRoleMeta, ROLES } from '../roles/skills';
import { getSkillTemplate } from '../roles/skills';
import type { CoopSlotProgress } from '../save/SaveStore';
import { soundEngine } from './audio';
import { getMonsterIconSvg, getRoleIconSvg, getRuneSvg, ITEM_ICONS } from './icons';

export interface HotseatSlotConfig {
  playerId: string;
  name: string;
  roleId: RoleId;
}

export interface CoopLobbyViewOptions {
  coopSubMode: 'online' | 'hotseat';
  selectedDifficulty: DifficultyId;
  selectedMapId: string;
  customSeed: string;
  myName: string;
  myRole: RoleId;
  joinCode: string;
  netStatus: 'idle' | 'connecting' | 'connected' | 'error';
  netMessage: string;
  room: CoopRoomState | null;
  isHost: boolean;
  localPlayerId: string;
  hotseatCount: 2 | 3;
  hotseatSlots: HotseatSlotConfig[];
  savedSlots: CoopSlotProgress[];
}

export function renderCoopLobbyPanel(opt: CoopLobbyViewOptions): string {
  const cfg = getActiveBalanceConfig();
  const activeDiff = DIFFICULTY_META.find((d) => d.id === opt.selectedDifficulty) ?? DIFFICULTY_META[1];

  const diffHtml = DIFFICULTY_META.map((d) => {
    const selected = d.id === opt.selectedDifficulty;
    const disabled = opt.room && !opt.isHost ? 'disabled' : '';
    return `
      <button class="diff-card ${selected ? 'selected' : ''}" style="--diff-color:${d.color}" data-diff-id="${d.id}" ${disabled}>
        <div class="diff-name" style="color:${d.color}">${d.name}</div>
        <div class="diff-badge">${d.badge}</div>
      </button>
    `;
  }).join('');

  const savedSlotsHtml =
    opt.savedSlots.length === 0
      ? ''
      : `
      <div class="coop-saves-box">
        <div class="coop-sub-title">💾 独立联机存档（与单人进度严格隔离）</div>
        <div class="coop-save-list">
          ${opt.savedSlots
            .slice(0, 4)
            .map(
              (s) => `
            <div class="coop-save-row">
              <div>
                <strong>${s.slotName}</strong>
                <span class="coop-save-meta">${s.playerCount}人 · ${s.partySummary} · 第 ${s.activeRun?.floor ?? s.bestFloor} 层</span>
              </div>
              <div style="display:flex;gap:6px">
                ${
                  s.activeRun && (!opt.room || (opt.isHost && opt.room.members.length === s.playerCount))
                    ? `<button class="btn-mini btn-mini-gold" data-coop-resume="${s.slotId}">继续存档</button>`
                    : ''
                }
                <button class="btn-mini" data-coop-del-slot="${s.slotId}">删</button>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;

  const roleSelectOptions = (cur: RoleId) =>
    ROLES.map((r) => `<option value="${r.id}" ${r.id === cur ? 'selected' : ''}>${r.name}（${r.title}）</option>`).join('');

  let bodyHtml = '';

  if (opt.coopSubMode === 'online') {
    if (!opt.room) {
      bodyHtml = `
        <div class="coop-profile-row">
          <label class="coop-field">
            <span>你的昵称</span>
            <input id="coopMyName" class="seed-input" type="text" maxlength="12" value="${opt.myName}" placeholder="输入昵称" />
          </label>
          <label class="coop-field">
            <span>选择出战职业</span>
            <select id="coopMyRole" class="coop-select">${roleSelectOptions(opt.myRole)}</select>
          </label>
        </div>

        <div class="coop-entry-grid">
          <div class="coop-entry-card">
            <h4>🏠 创建联机房间（房主）</h4>
            <p>生成专属 5 位房间码与一键邀请链接，发给 1~2 位好友即可双人或三人实时联机！</p>
            <input id="seedInput" class="seed-input" type="text" placeholder="可选：自定义地图种子（留空随机）" value="${opt.customSeed}" style="width:100%;margin-bottom:10px" />
            <button id="coopCreateRoomBtn" class="btn-primary" style="width:100%">创建 2~3 人联机房间</button>
          </div>

          <div class="coop-entry-card">
            <h4>🔗 加入好友房间（队友）</h4>
            <p>输入房主发给你的 5 位房间号（或直接点开房主的邀请链接自动填入）即可加入队伍！</p>
            <input id="coopJoinCode" class="seed-input coop-code-input" type="text" maxlength="8" placeholder="例如：A7K9X" value="${opt.joinCode}" style="width:100%;margin-bottom:10px" />
            <button id="coopJoinRoomBtn" class="btn-secondary" style="width:100%">输入房间号加入</button>
          </div>
        </div>

        ${
          opt.netMessage
            ? `<div class="coop-net-banner status-${opt.netStatus}">${opt.netMessage}</div>`
            : ''
        }
        ${savedSlotsHtml}
      `;
    } else {
      const room = opt.room;
      const canStart = opt.isHost && room.members.length >= 2;
      const slotsHtml = [0, 1, 2]
        .map((idx) => {
          const m = room.members[idx];
          if (!m) {
            return `
              <div class="coop-member-card empty">
                <div class="coop-member-tag">P${idx + 1}</div>
                <div class="coop-member-empty-txt">${idx === 1 ? '等待第 2 位好友加入（满 2 人即可开局）' : '可选第 3 位好友加入（支持 3 人小队）'}</div>
              </div>
            `;
          }
          const rMeta = getRoleMeta(m.roleId);
          const isMe = m.playerId === opt.localPlayerId;
          return `
            <div class="coop-member-card ${isMe ? 'is-me' : ''}" style="--role-color:${rMeta.color}">
              <div class="coop-member-head">
                <span class="coop-member-tag" style="border-color:${rMeta.color};color:${rMeta.color}">${m.playerId.toUpperCase()}${m.isHost ? ' · 房主' : ''}${isMe ? ' · 你' : ''}</span>
                <span class="coop-conn-dot ${m.connected ? 'on' : 'off'}">${m.connected ? '● 在线' : '○ 离线'}</span>
              </div>
              <div class="coop-member-main">
                <div class="role-icon-inline" style="color:${rMeta.color}">${getRoleIconSvg(m.roleId)}</div>
                <div style="flex:1">
                  <div class="coop-member-name">${m.name}</div>
                  ${
                    isMe
                      ? `<select id="coopInRoomRole" class="coop-select compact">${roleSelectOptions(m.roleId)}</select>`
                      : `<div class="coop-member-role" style="color:${rMeta.color}">${rMeta.name} · ${rMeta.title}</div>`
                  }
                </div>
              </div>
            </div>
          `;
        })
        .join('');

      bodyHtml = `
        <div class="coop-room-hero">
          <div>
            <div class="coop-room-label">当前联机房间号（支持 2~3 人）</div>
            <div class="coop-room-code">${room.roomCode}</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button id="coopCopyInviteBtn" class="btn-primary">📋 复制邀请链接发给朋友</button>
            <button id="coopCopyCodeBtn" class="btn-secondary">复制房间号</button>
            <button id="coopLeaveRoomBtn" class="btn-ghost">离开房间</button>
          </div>
        </div>

        ${
          opt.netMessage
            ? `<div class="coop-net-banner status-${opt.netStatus}">${opt.netMessage}</div>`
            : ''
        }

        <div class="coop-member-grid">${slotsHtml}</div>

        <div class="launch-bar" style="margin-top:14px">
          ${
            opt.isHost
              ? `<button id="coopStartOnlineBtn" class="btn-primary" ${canStart ? '' : 'disabled'}>
                  ${canStart ? `🚀 开始 ${room.members.length} 人联机试炼（9×9 · ${cfg.maxFloors}层）` : '⏳ 至少等待 1 位好友加入后即可出发'}
                </button>`
              : `<div class="coop-wait-hint">⏳ 已就绪！等待房主点击开始游戏（你可随时在上方切换自己的职业）</div>`
          }
        </div>
        ${opt.isHost ? savedSlotsHtml : ''}
      `;
    }
  } else {
    // Local Hot-Seat 2~3P Mode
    const activeSlots = opt.hotseatSlots.slice(0, opt.hotseatCount);
    const hotseatCardsHtml = activeSlots
      .map((s, idx) => {
        const rMeta = getRoleMeta(s.roleId);
        return `
          <div class="coop-member-card" style="--role-color:${rMeta.color}">
            <div class="coop-member-head">
              <span class="coop-member-tag" style="border-color:${rMeta.color};color:${rMeta.color}">P${idx + 1}</span>
              <span style="font-size:11px;color:${rMeta.color}">${rMeta.name}</span>
            </div>
            <div class="coop-member-main" style="margin-top:6px">
              <div class="role-icon-inline" style="color:${rMeta.color}">${getRoleIconSvg(s.roleId)}</div>
              <div style="flex:1;display:flex;flex-direction:column;gap:6px">
                <input class="seed-input compact" data-hotseat-name="${idx}" value="${s.name}" maxlength="10" placeholder="角色昵称" />
                <select class="coop-select compact" data-hotseat-role="${idx}">${roleSelectOptions(s.roleId)}</select>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    bodyHtml = `
      <div class="coop-hotseat-top">
        <span style="font-size:12.5px;color:var(--text-muted)">选择小队人数（同一台设备轮流操作，方便双人/三人同屏游玩或自己体验职业配合）：</span>
        <div style="display:flex;gap:8px">
          <button class="btn-mini ${opt.hotseatCount === 2 ? 'btn-mini-on' : ''}" data-hotseat-count="2">👥 双人小队</button>
          <button class="btn-mini ${opt.hotseatCount === 3 ? 'btn-mini-on' : ''}" data-hotseat-count="3">👨‍👩‍👦 三人小队</button>
        </div>
      </div>

      <div class="coop-member-grid">${hotseatCardsHtml}</div>

      <div class="launch-bar" style="margin-top:14px">
        <input id="seedInput" class="seed-input" type="text" placeholder="可选：输入地图种子（留空随机）" value="${opt.customSeed}" />
        <button id="coopStartHotseatBtn" class="btn-primary">🚀 开始 ${opt.hotseatCount} 人本地同屏联机（${cfg.coopBoardSize}×${cfg.coopBoardSize}）</button>
      </div>
      ${savedSlotsHtml}
    `;
  }

  return `
    <div class="panel">
      <div class="panel-title">
        <span>多人联机合作模式（支持 2 人 / 3 人小队）</span>
        <span class="panel-sub">${cfg.coopBoardSize}×${cfg.coopBoardSize} 大棋盘 · 独立存档 · 职业协同</span>
      </div>

      <div class="coop-subtabs">
        <button class="coop-subtab ${opt.coopSubMode === 'online' ? 'active' : ''}" data-coop-sub="online">🌐 在线好友联机（房间码 / 邀请链接）</button>
        <button class="coop-subtab ${opt.coopSubMode === 'hotseat' ? 'active' : ''}" data-coop-sub="hotseat">🖥️ 本地同屏联机（2~3 人热座）</button>
      </div>

      <div class="diff-grid">${diffHtml}</div>
      <div style="font-size:11.5px;color:var(--text-muted);margin:-6px 0 12px 2px;">${activeDiff.description} ｜ 联机特色：战士护盾嘲讽承伤 · 牧师治疗可救起倒地队友 · 宝箱掉落开启者职业技能</div>

      ${bodyHtml}
    </div>
  `;
}

export interface CoopGameViewOptions {
  state: CoopGameState;
  isOnline: boolean;
  roomCode: string | null;
  localPlayerId: string;
  viewPlayerId: string;
  armedSlotIndex: number | null;
  bagOpen: boolean;
  selectedSynthUids: Set<string>;
  swappingBagUid: string | null;
  toastText: string;
}

function getSynthesizableRaritiesForHero(hero: CoopHeroState): Array<{ rarity: RarityId; count: number }> {
  const out: Array<{ rarity: RarityId; count: number }> = [];
  for (const r of RARITY_ORDER) {
    if (!getNextRarity(r)) continue;
    const count = hero.skillBag.filter((s) => s.rarity === r).length;
    if (count >= 3) out.push({ rarity: r, count });
  }
  return out;
}

function renderCoopTile(
  state: CoopGameState,
  viewHero: CoopHeroState,
  isMyTurn: boolean,
  armedSlotIndex: number | null,
  tile: Tile,
  lockedSet: Set<string>,
  reachableSet: Set<string>,
  meleeSet: Set<string>
): string {
  const key = tileKey(tile.row, tile.col);
  const isLocked = !tile.revealed && lockedSet.has(key);
  const isReachable = !tile.revealed && reachableSet.has(key);
  const floats = state.recentEvents.filter((e) => e.row === tile.row && e.col === tile.col);
  const floatsHtml = floats.map((f) => `<div class="float-pop" style="color:${f.color}">${f.text}</div>`).join('');

  const isValidTarget =
    isMyTurn &&
    armedSlotIndex !== null &&
    canCoopHeroTargetTile(state, viewHero, armedSlotIndex, tile.row, tile.col);

  if (tile.revealed && tile.content === 'pit') {
    return `
      <button class="tile revealed pit-tile ${isValidTarget ? 'target-valid' : ''}" data-row="${tile.row}" data-col="${tile.col}" title="深坑障碍格：无法通行，必须绕路探索">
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

    return `
      <button class="tile covered ${stateClass} ${scoutClass} ${isValidTarget ? 'target-valid' : ''}" data-row="${tile.row}" data-col="${tile.col}">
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
    if (!inMelee) statuses.push(`远`);

    return `
      <button class="tile revealed interactive monster-tile ${m.isBoss ? 'boss-tile' : ''} ${inMelee ? '' : 'distant-monster'} ${isValidTarget ? 'target-valid' : ''}"
        style="--m-accent:${m.accentColor}" data-row="${tile.row}" data-col="${tile.col}"
        title="${m.name} | 血 ${m.hp}/${m.maxHp} | 攻 ${m.atk} | 防 ${m.def}">
        ${m.isBoss ? `<span class="boss-crown-tag">👑 BOSS</span>` : ''}
        <span class="m-atk-badge">⚔${m.atk}${m.def > 0 ? ` 🛡${m.def}` : ''}</span>
        <span class="m-cd-badge ${cdClass}">${m.status.frozen > 0 ? '❄' : m.countdown}</span>
        <div class="tile-icon">${getMonsterIconSvg(m.icon)}</div>
        ${statuses.length > 0 ? `<div class="m-status-row">${statuses.map((s) => `<span class="m-status-pill">${s}</span>`).join('')}</div>` : ''}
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
  if (tile.content === 'entrance') {
    inner = `<div class="tile-icon">${ITEM_ICONS.entrance}</div><div class="tile-caption">入口</div>`;
  } else if (tile.content === 'key' && !tile.collected) {
    interactive = true;
    inner = `<div class="tile-icon">${ITEM_ICONS.key}</div><div class="tile-caption">钥匙</div>`;
  } else if (tile.content === 'exit') {
    interactive = true;
    inner = `<div class="tile-icon">${state.exitUnlocked ? ITEM_ICONS.exitOpen : ITEM_ICONS.exitLocked}</div><div class="tile-caption">${state.exitUnlocked ? '进下层' : 'Boss封印'}</div>`;
  } else if (tile.content === 'chest' && !tile.collected) {
    interactive = true;
    inner = `<div class="tile-icon">${ITEM_ICONS.chestLocked}</div><div class="tile-caption">🔑技能箱</div>`;
  } else if (tile.content === 'spring' && !tile.collected) {
    interactive = true;
    inner = `<div class="tile-icon">${ITEM_ICONS.spring}</div><div class="tile-caption">全队泉</div>`;
  } else if (tile.content === 'monument' && !tile.collected) {
    interactive = true;
    inner = `<div class="tile-icon">${ITEM_ICONS.monument}</div><div class="tile-caption">经验碑</div>`;
  } else if (tile.content === 'empty' && tile.hasClue) {
    const dist = getCoopActiveClueDistance(state, tile);
    if (dist !== null) {
      const cls = dist === 1 ? 'clue-near' : dist === 2 ? 'clue-mid' : 'clue-far';
      inner = `<div class="clue-badge ${cls}"><span class="clue-num">${dist}</span><span class="clue-lbl">怪距</span></div>`;
    }
  }

  return `
    <button class="tile revealed ${interactive ? 'interactive' : ''} ${isValidTarget ? 'target-valid' : ''}" data-row="${tile.row}" data-col="${tile.col}">
      ${inner}
      ${floatsHtml}
    </button>
  `;
}

function renderCoopModals(opt: CoopGameViewOptions, modalHero: CoopHeroState): string {
  const state = opt.state;
  const roleMeta = getRoleMeta(modalHero.roleId);
  const heroPrefix = `[${modalHero.playerId.toUpperCase()} · ${modalHero.name}]`;

  if (modalHero.pendingBagOverflow) {
    const ov = modalHero.pendingBagOverflow;
    const tpl = getSkillTemplate(ov.skillId);
    const rm = getRarityMeta(ov.rarity);
    return `
      <div class="modal-backdrop">
        <div class="modal-card modal-wide">
          <h2>📦 ${heroPrefix} 技能背包已满（${MAX_SKILL_BAG}/${MAX_SKILL_BAG}）</h2>
          <p>请选择背包中 1 个旧技能替换为新技能，或放弃新技能转为经验：</p>
          <div class="incoming-skill-preview rarity-card-${ov.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}">
            <div class="choice-rarity-tag" style="color:${rm.color}">新获得 · ${rm.name}</div>
            <div class="choice-title">${tpl.icon} ${tpl.name}</div>
            <div class="choice-desc">${tpl.description(ov.rarity)}</div>
          </div>
          <div class="replace-grid">
            ${modalHero.skillBag
              .map((b) => {
                const bt = getSkillTemplate(b.skillId);
                const brm = getRarityMeta(b.rarity);
                return `<button class="replace-slot-card" style="--r-color:${brm.color};--r-bg:${brm.bgTint}" data-coop-overflow-replace="${b.uid}" data-modal-hero="${modalHero.playerId}">
                  <div class="replace-slot-top"><span>${bt.icon} <strong>${bt.name}</strong></span><span class="rarity-pill" style="color:${brm.color};border-color:${brm.color}">${brm.shortName}</span></div>
                  <div class="choice-desc">${bt.description(b.rarity)}</div>
                </button>`;
              })
              .join('')}
          </div>
          <div class="modal-actions" style="margin-top:12px">
            <button id="coopOverflowDiscardBtn" data-modal-hero="${modalHero.playerId}" class="btn-ghost">放弃新技能（转为经验）</button>
          </div>
        </div>
      </div>
    `;
  }

  if (modalHero.pendingSynthesis) {
    const syn = modalHero.pendingSynthesis;
    const rm = getRarityMeta(syn.targetRarity);
    return `
      <div class="modal-backdrop">
        <div class="modal-card modal-wide">
          <div class="milestone-banner" style="border-color:${rm.color};color:${rm.color}">✨ ${heroPrefix} 三合一合成成功！</div>
          <h2>请选择 1 个【${rm.name}】技能</h2>
          <div class="choice-grid">
            ${syn.choices
              .map((c) => {
                const tpl = getSkillTemplate(c.skillId);
                return `<button class="choice-card rarity-card-${c.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}" data-coop-synth-pick="${c.choiceId}" data-modal-hero="${modalHero.playerId}">
                  <div class="choice-rarity-tag" style="color:${rm.color}">${rm.name}</div>
                  <div class="choice-icon">${tpl.icon}</div>
                  <div class="choice-title">${tpl.name}</div>
                  <div class="choice-sub">${c.kind === 'active' ? `主动 · ${tpl.cost}⚡ · CD${tpl.cooldown}` : '被动'} · ${tpl.roleId === 'neutral' ? '中立/' : ''}${tpl.tag}</div>
                  <div class="choice-desc">${tpl.description(c.rarity)}</div>
                  <div class="choice-pick-btn" style="border-color:${rm.color};color:${rm.color}">选择此技能</div>
                </button>`;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  if (modalHero.pendingChestSkill) {
    const ch = modalHero.pendingChestSkill;
    const tpl = getSkillTemplate(ch.skillId);
    const rm = getRarityMeta(ch.rarity);
    return `
      <div class="modal-backdrop">
        <div class="modal-card modal-chest">
          <h2>🎁 ${heroPrefix} 技能宝箱开启！</h2>
          <p>掉落【${tpl.roleId === 'neutral' ? '全职业中立' : roleMeta.name}】${ch.kind === 'active' ? '主动' : '被动'}技能</p>
          <div class="choice-card single-chest-card rarity-card-${ch.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}">
            <div class="choice-rarity-tag" style="color:${rm.color}">${rm.name}</div>
            <div class="choice-icon">${tpl.icon}</div>
            <div class="choice-title">${tpl.name}</div>
            <div class="choice-sub">${tpl.roleId === 'neutral' ? '中立/' : ''}${tpl.tag}${ch.kind === 'active' ? ` · ${tpl.cost}⚡ · CD${tpl.cooldown}` : ''}</div>
            <div class="choice-desc">${tpl.description(ch.rarity)}</div>
          </div>
          <div class="modal-actions" style="margin-top:16px">
            <button id="coopChestAcceptBtn" data-modal-hero="${modalHero.playerId}" class="btn-primary">收入技能栏 / 背包</button>
            <button id="coopChestDiscardBtn" data-modal-hero="${modalHero.playerId}" class="btn-ghost">分解为经验</button>
          </div>
        </div>
      </div>
    `;
  }

  if (modalHero.pendingLevelChoices) {
    const targetLevel = modalHero.level - modalHero.pendingLevelUps + 1;
    const isMilestone = modalHero.pendingLevelIsMilestone;
    const cfg = getActiveBalanceConfig();
    const weights = getRarityWeights(targetLevel, state.floor, cfg, isMilestone ? 1.8 : 0);
    const totalW = Object.values(weights).reduce((a, b) => a + b, 0);
    const bluePlusPct = Math.round(((weights.blue + weights.purple + weights.yellow + weights.red) / totalW) * 100);
    return `
      <div class="modal-backdrop">
        <div class="modal-card modal-wide">
          ${isMilestone ? `<div class="milestone-banner">🌟 每 5 级突破里程碑 · 三项必出全技能！</div>` : ''}
          <h2>⬆️ ${heroPrefix} 升级至 Lv.${targetLevel} · 请三选一</h2>
          <p>第 ${state.floor} 层 × Lv.${targetLevel} · 蓝及以上概率 <strong>${bluePlusPct}%</strong>${modalHero.pendingLevelUps > 1 ? `（还有 ${modalHero.pendingLevelUps} 次待选）` : ''}</p>
          <div class="choice-grid">
            ${modalHero.pendingLevelChoices
              .map((c) => {
                const rm = getRarityMeta(c.rarity);
                return `<button class="choice-card rarity-card-${c.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}" data-coop-choice-id="${c.choiceId}" data-modal-hero="${modalHero.playerId}">
                  <div class="choice-rarity-tag" style="color:${rm.color}">${rm.name}</div>
                  <div class="choice-icon">${c.icon}</div>
                  <div class="choice-title">${c.title}</div>
                  <div class="choice-sub">${c.subtitle}</div>
                  <div class="choice-desc">${c.description}</div>
                  <div class="choice-pick-btn" style="border-color:${rm.color};color:${rm.color}">选择此项</div>
                </button>`;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  if (opt.bagOpen && state.status === 'playing') {
    const bag = modalHero.skillBag;
    const synthGroups = getSynthesizableRaritiesForHero(modalHero);
    const validIds = new Set(bag.map((b) => b.uid));
    for (const id of [...opt.selectedSynthUids]) if (!validIds.has(id)) opt.selectedSynthUids.delete(id);
    const selectedItems = bag.filter((b) => opt.selectedSynthUids.has(b.uid));
    const canManualSynth =
      selectedItems.length === 3 &&
      selectedItems.every((x) => x.rarity === selectedItems[0].rarity) &&
      getNextRarity(selectedItems[0].rarity) !== null;

    let swapPickerHtml = '';
    if (opt.swappingBagUid) {
      const targetBagItem = bag.find((b) => b.uid === opt.swappingBagUid);
      if (targetBagItem) {
        const tpl = getSkillTemplate(targetBagItem.skillId);
        const rm = getRarityMeta(targetBagItem.rarity);
        const bar = tpl.kind === 'active' ? modalHero.activeSkills : modalHero.passiveSkills;
        swapPickerHtml = `
          <div class="swap-picker-box">
            <div class="swap-picker-title">请选择要被【${rm.shortName}·${tpl.name}】替换的技能槽：</div>
            <div class="swap-slot-row">
              ${bar
                .map((eq, idx) => {
                  const ot = getSkillTemplate(eq.skillId);
                  const orm = getRarityMeta(eq.rarity);
                  const keyLbl = tpl.kind === 'active' ? ACTIVE_HOTKEYS[idx] : `被${idx + 1}`;
                  return `<button class="swap-slot-btn" style="border-color:${orm.color}" data-coop-swap-slot="${idx}"><strong>[${keyLbl}] ${ot.icon} ${ot.name}</strong></button>`;
                })
                .join('')}
              <button id="cancelSwapBtn" class="btn-ghost">取消</button>
            </div>
          </div>
        `;
      }
    }

    return `
      <div class="modal-backdrop">
        <div class="modal-card modal-bag">
          <div class="bag-header">
            <div>
              <h2>🎒 ${heroPrefix} 技能背包（${bag.length} / ${MAX_SKILL_BAG}）</h2>
              <p style="margin:2px 0 0;text-align:left">随时替换技能或 3 同色合成高阶三选一</p>
            </div>
            <button id="closeBagBtn" class="btn-ghost">关闭 (Esc)</button>
          </div>
          <div class="quick-synth-bar">
            ${
              synthGroups.length > 0
                ? synthGroups
                    .map(({ rarity, count }) => {
                      const rm = getRarityMeta(rarity);
                      const nextRm = getRarityMeta(getNextRarity(rarity)!);
                      return `<button class="quick-synth-btn" style="border-color:${nextRm.color};color:${nextRm.color}" data-coop-quick-synth="${rarity}">3${rm.shortName} → ${nextRm.shortName} [${count}件]</button>`;
                    })
                    .join('')
                : `<span style="font-size:12px;color:var(--text-muted)">凑齐 3 个同品质技能即可三合一合成高阶三选一！</span>`
            }
          </div>
          ${swapPickerHtml}
          ${
            bag.length === 0
              ? `<div class="inv-empty" style="padding:24px">技能背包为空</div>`
              : `<div class="bag-grid">${bag
                  .map((item) => {
                    const tpl = getSkillTemplate(item.skillId);
                    const rm = getRarityMeta(item.rarity);
                    const isSelected = opt.selectedSynthUids.has(item.uid);
                    return `
                      <div class="bag-item-card ${isSelected ? 'synth-selected' : ''} rarity-card-${item.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}">
                        <div class="bag-item-top">
                          <span class="bag-item-name">${tpl.icon} <strong>${tpl.name}</strong></span>
                          <span class="rarity-pill" style="color:${rm.color};border-color:${rm.color}">${rm.shortName} · ${tpl.kind === 'active' ? `${tpl.cost}⚡·CD${tpl.cooldown}` : '被动'}</span>
                        </div>
                        <div class="bag-item-desc">${tpl.description(item.rarity)}</div>
                        <div class="bag-item-actions">
                          ${getNextRarity(item.rarity) ? `<button class="btn-mini ${isSelected ? 'btn-mini-on' : ''}" data-synth-toggle="${item.uid}">${isSelected ? '✓ 已选' : '选合成'}</button>` : ''}
                          <button class="btn-mini btn-mini-gold" data-coop-bag-equip="${item.uid}">装备/替换</button>
                          <button class="btn-mini" data-coop-bag-discard="${item.uid}">分解</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}</div>`
          }
          <div class="bag-footer">
            <span style="font-size:12px;color:var(--text-muted)">已勾选：${selectedItems.length} / 3</span>
            <button id="coopManualSynthBtn" class="btn-primary" ${canManualSynth ? '' : 'disabled'}>✨ 三合一合成</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.status === 'victory' || state.status === 'gameover') {
    return `
      <div class="modal-backdrop">
        <div class="modal-card">
          <h2>${state.status === 'victory' ? '🏆 多人联机试炼通关！' : '💀 全队探索中止'}</h2>
          <p>
            队伍：${state.players.map((p) => `${p.name}(Lv.${p.level})`).join(' · ')}<br/>
            抵达层数：第 ${state.floor} / ${state.maxFloors} 层 ｜ 击败怪物：${state.monstersDefeated} 只<br/>
            开启宝箱：${state.chestsOpened} 个 ｜ 地图种子：<strong>${state.seed}</strong>
          </p>
          <div class="modal-actions">
            <button id="coopReturnLobbyBtn" class="btn-primary">返回联机大厅</button>
          </div>
        </div>
      </div>
    `;
  }

  return '';
}

export function renderCoopGameScreen(opt: CoopGameViewOptions): string {
  const state = opt.state;
  const theme = getMapTheme(state.mapId);
  const diffMeta = DIFFICULTY_META.find((d) => d.id === state.difficulty) ?? DIFFICULTY_META[1];
  const mobStats = getRemainingMonsterStats(state);
  const activeHero = getActiveHero(state);

  // Online mode: always show local player's own hero controls; Hot-seat: follow active turn hero!
  const viewHero =
    state.players.find((p) => p.playerId === (opt.isOnline ? opt.localPlayerId : opt.viewPlayerId)) ?? activeHero;
  const isMyTurn = !opt.isOnline || activeHero.playerId === opt.localPlayerId;
  const modalHero = opt.isOnline
    ? viewHero
    : state.players.find((p) => hasHeroBlockingModal(p)) ?? viewHero;

  const roleMeta = getRoleMeta(viewHero.roleId);
  const reach = computeCoopReach(state);
  const lockedSet = getCoopLockedTileKeys(state);
  const effAtk = getCoopHeroEffectiveAtk(viewHero);
  const effDef = getCoopHeroEffectiveDef(viewHero);
  const hpPct = Math.max(0, Math.min(100, (viewHero.hp / viewHero.maxHp) * 100));
  const mpPct = Math.max(0, Math.min(100, (viewHero.mp / viewHero.maxMp) * 100));
  const xpPct = Math.max(0, Math.min(100, (viewHero.xp / Math.max(1, viewHero.xpToNext)) * 100));
  const synthReady = getSynthesizableRaritiesForHero(viewHero).length;

  const partyRosterHtml = state.players
    .map((p) => {
      const rm = getRoleMeta(p.roleId);
      const isActive = p.playerId === activeHero.playerId;
      const hasActed = state.actedPlayerIdsThisRound.includes(p.playerId);
      const pHpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
      return `
        <div class="party-mini-card ${isActive ? 'active-turn' : ''} ${p.downed ? 'downed' : ''}"
          style="--p-color:${p.badgeColor}" data-coop-inspect="${p.playerId}">
          <div class="party-mini-top">
            <span class="party-mini-name">
              <strong style="color:${p.badgeColor}">${p.playerId.toUpperCase()}</strong> ${p.name}
              <span style="color:${rm.color};font-size:10.5px">(${rm.name} Lv.${p.level})</span>
            </span>
            <span class="party-mini-state">
              ${p.downed ? '💀倒地' : isActive ? '▶行动中' : hasActed ? '✓已动' : '⏳待动'}
            </span>
          </div>
          <div class="party-mini-bars">
            <div class="bar-track" style="height:6px;flex:1"><div class="bar-fill bar-hp" style="width:${pHpPct}%"></div></div>
            <span class="party-mini-nums">❤️${p.hp}/${p.maxHp}${p.shield > 0 ? ` 🛡${p.shield}` : ''} ⚡${p.mp}${p.tauntTurns > 0 ? ' 🛡️嘲讽' : ''}</span>
          </div>
        </div>
      `;
    })
    .join('');

  const activeSlotsHtml = ACTIVE_HOTKEYS.map((hotkey, idx) => {
    const eq = viewHero.activeSkills[idx];
    if (!eq) {
      return `<div class="skill-slot-empty"><span class="hotkey-badge empty">${hotkey}</span><span>空主动槽</span></div>`;
    }
    const tpl = getSkillTemplate(eq.skillId);
    const rm = getRarityMeta(eq.rarity);
    const cdLeft = eq.currentCd ?? 0;
    const armed = opt.armedSlotIndex === idx;
    const canCast =
      isMyTurn &&
      !viewHero.downed &&
      cdLeft <= 0 &&
      viewHero.mp >= tpl.cost &&
      state.status === 'playing' &&
      !hasHeroBlockingModal(modalHero);
    const canUnequip = viewHero.activeSkills.length > 1 && viewHero.skillBag.length < MAX_SKILL_BAG;
    const costOrCd =
      cdLeft > 0
        ? `<span class="cd-pill">⏳ 冷却 ${cdLeft}</span>`
        : `${tpl.targetType !== 'none' ? (tpl.active?.isRanged ? '远程·' : '近战·') : ''}${tpl.cost}⚡·CD${tpl.cooldown}`;
    return `
      <div class="skill-slot-wrap">
        <button class="skill-btn rarity-slot-${eq.rarity} ${armed ? 'armed' : ''} ${cdLeft > 0 ? 'on-cooldown' : ''}"
          style="--r-color:${rm.color};--r-bg:${rm.bgTint}"
          data-coop-active-idx="${idx}" ${canCast ? '' : 'disabled'}>
          <div class="skill-top">
            <span class="skill-name">
              <span class="hotkey-badge" style="border-color:${rm.color};color:${rm.color}">${hotkey}</span>
              ${armed ? '🎯 ' : ''}${tpl.icon} ${tpl.name}
              <span class="rarity-mini" style="color:${rm.color}">[${rm.shortName}]</span>
            </span>
            <span class="skill-cost">${costOrCd}</span>
          </div>
          <div class="skill-desc">${tpl.description(eq.rarity)}</div>
        </button>
        ${canUnequip ? `<button class="unequip-btn" data-coop-unequip-kind="active" data-coop-unequip-idx="${idx}">卸</button>` : ''}
      </div>
    `;
  }).join('');

  const passiveSlotsHtml = Array.from({ length: MAX_PASSIVE_SKILLS }, (_, idx) => {
    const eq = viewHero.passiveSkills[idx];
    if (!eq) return `<div class="passive-slot-empty">被动槽 ${idx + 1} · 空</div>`;
    const tpl = getSkillTemplate(eq.skillId);
    const rm = getRarityMeta(eq.rarity);
    return `
      <div class="passive-slot-card rarity-slot-${eq.rarity}" style="--r-color:${rm.color};--r-bg:${rm.bgTint}">
        <div class="passive-slot-top">
          <span>${tpl.icon} <strong>${tpl.name}</strong> <span class="rarity-mini" style="color:${rm.color}">[${rm.shortName}]</span></span>
          ${viewHero.skillBag.length < MAX_SKILL_BAG ? `<button class="unequip-inline" data-coop-unequip-kind="passive" data-coop-unequip-idx="${idx}">卸</button>` : ''}
        </div>
        <div class="passive-slot-desc">${tpl.description(eq.rarity)}</div>
      </div>
    `;
  }).join('');

  const tilesHtml = state.grid
    .map((row) =>
      row
        .map((tile) =>
          renderCoopTile(
            state,
            viewHero,
            isMyTurn,
            opt.armedSlotIndex,
            tile,
            lockedSet,
            reach.adjacentCovered,
            reach.meleeMonsters
          )
        )
        .join('')
    )
    .join('');

  let bottomStatusHtml = isMyTurn
    ? `<div class="board-status-idle">🎯 轮到 <strong>${activeHero.name}</strong> 行动！全队各行动 1 次后结算怪物回合 · <strong>Q/W/E/R</strong> 放技能 · <strong>B</strong> 背包</div>`
    : `<div class="board-status-idle">⏳ 等待队友 <strong>${activeHero.name}</strong> 行动中……（你可随时打开背包合成技能或发消息配合）</div>`;
  if (isMyTurn && opt.armedSlotIndex !== null) {
    const eq = viewHero.activeSkills[opt.armedSlotIndex];
    if (eq) {
      const tpl = getSkillTemplate(eq.skillId);
      bottomStatusHtml = `
        <div class="target-banner-bottom">
          <span>🎯 [${ACTIVE_HOTKEYS[opt.armedSlotIndex]}] 【${tpl.name}】：点击青框目标释放（打中未翻潜怪触发双倍偷袭！Esc 取消）</span>
          <button id="cancelArmedBtn" class="btn-ghost">取消</button>
        </div>
      `;
    }
  } else if (opt.toastText) {
    bottomStatusHtml = `<div class="target-banner-bottom"><span>💡 ${opt.toastText}</span></div>`;
  }

  const logsHtml = state.logs
    .slice(0, 18)
    .map((l) => `<div class="log-item tone-${l.tone}"><span class="log-turn">R${l.turn}</span>${l.text}</div>`)
    .join('');

  return `
    <div class="app-shell">
      <div class="topbar">
        <div class="topbar-left">
          <span class="floor-badge">${theme.name} · 第 ${state.floor}/${state.maxFloors} 层 · ${state.players.length}人联机</span>
          <span class="pill" style="color:${diffMeta.color};border-color:${diffMeta.color}">${diffMeta.name}</span>
          ${opt.roomCode ? `<button id="coopCopyRoomIngameBtn" class="seed-chip" title="点击复制邀请链接">房间: ${opt.roomCode} 📋</button>` : ''}
          <span class="key-pill ${mobStats.totalAlive === 0 ? 'has-key' : 'mob-count-pill'}">${mobStats.totalAlive === 0 ? '✨ 本层已清怪' : `👹 剩余怪物 ${mobStats.totalAlive}${mobStats.bossAlive ? '（含Boss）' : ''}`}</span>
          <span class="key-pill ${state.keys > 0 ? 'has-key' : ''}">🔑 钥匙 ×${state.keys}</span>
          <span class="key-pill ${state.exitUnlocked ? 'has-key' : ''}">${state.exitUnlocked ? '🚪 Boss已破' : '🔒 待破Boss'}</span>
          <span class="key-pill ${isMyTurn ? 'turn-my-pill' : ''}">🎯 轮到：${activeHero.name}</span>
        </div>
        <div class="topbar-right">
          <button id="openBagTopBtn" class="btn-bag ${synthReady > 0 ? 'synth-ready' : ''}">
            🎒 背包 (${viewHero.skillBag.length}/${MAX_SKILL_BAG})${synthReady > 0 ? ' ✨' : ''}
          </button>
          <button id="muteBtn" class="btn-ghost">${soundEngine.muted ? '🔇' : '🔊'}</button>
          <button id="coopReturnLobbyBtn" class="btn-ghost">返回大厅</button>
        </div>
      </div>

      <div class="game-layout">
        <aside class="panel">
          <div class="panel-title" style="margin-bottom:6px;font-size:12.5px">
            <span>👥 联机小队（第 ${state.round} 轮）</span>
            <span class="panel-sub">${opt.isOnline ? '在线同步' : '本地同屏'}</span>
          </div>
          <div class="party-roster-list">${partyRosterHtml}</div>

          <div class="hero-header" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-stone)">
            <div class="hero-emblem" style="color:${roleMeta.color};border-color:${roleMeta.color}">${getRoleIconSvg(viewHero.roleId)}</div>
            <div>
              <div class="hero-title">${viewHero.name} · <span style="color:var(--gold)">Lv.${viewHero.level}</span></div>
              <div class="hero-sub">${roleMeta.name}${viewHero.tauntTurns > 0 ? ' · 🛡️嘲讽护卫中' : ''}${viewHero.downed ? ' · 💀重伤倒地' : ''}</div>
            </div>
          </div>

          <div class="bar-block">
            <div class="bar-label"><span>❤️ 生命 ${viewHero.shield > 0 ? `<strong style="color:var(--shield)">(+${viewHero.shield}盾)</strong>` : ''}</span><strong>${viewHero.hp}/${viewHero.maxHp}</strong></div>
            <div class="bar-track"><div class="bar-fill bar-hp" style="width:${hpPct}%"></div></div>
          </div>
          <div class="bar-block">
            <div class="bar-label"><span>⚡ 魔力</span><strong>${viewHero.mp}/${viewHero.maxMp}</strong></div>
            <div class="bar-track"><div class="bar-fill bar-mp" style="width:${mpPct}%"></div></div>
          </div>
          <div class="bar-block">
            <div class="bar-label"><span>✨ 经验</span><strong>${viewHero.xp}/${viewHero.xpToNext}</strong></div>
            <div class="bar-track"><div class="bar-fill bar-xp" style="width:${xpPct}%"></div></div>
          </div>

          <div class="stat-grid stat-grid-3">
            <div class="stat-box"><div class="stat-box-val">${effAtk}</div><div class="stat-box-lbl">攻击</div></div>
            <div class="stat-box"><div class="stat-box-val">${effDef}</div><div class="stat-box-lbl">防御</div></div>
            <div class="stat-box"><div class="stat-box-val">${viewHero.shield}</div><div class="stat-box-lbl">护盾</div></div>
          </div>

          <div class="panel-title" style="margin:8px 0 6px;font-size:12.5px">
            <span>主动技能（${viewHero.activeSkills.length}/${MAX_ACTIVE_SKILLS}）</span>
            <button id="coopPassTurnBtn" class="btn-mini" ${isMyTurn && !viewHero.downed && !hasHeroBlockingModal(modalHero) ? '' : 'disabled'} title="跳过本次行动并回复 +1 魔力">⏭️ 蓄力(+1⚡)</button>
          </div>
          <div class="skill-list">${activeSlotsHtml}</div>
        </aside>

        <main class="panel board-panel">
          <div class="temple-board coop-board" style="grid-template-columns: repeat(${state.cols}, minmax(0, 1fr));">
            ${tilesHtml}
          </div>
          <div class="board-status-slot">${bottomStatusHtml}</div>
        </main>

        <aside class="panel right-panel">
          <div class="inv-section">
            <div class="panel-title">
              <span>🔮 被动技能（${viewHero.passiveSkills.length}/${MAX_PASSIVE_SKILLS}）</span>
              <button id="openBagSideBtn" class="btn-mini btn-mini-gold">背包 ${viewHero.skillBag.length}/${MAX_SKILL_BAG}</button>
            </div>
            <div class="passive-slot-list">${passiveSlotsHtml}</div>
          </div>

          <div class="panel-title">
            <span>📜 团队战报与交流</span>
            <span class="panel-sub">已合成 ${state.synthesesDone}</span>
          </div>
          <div class="coop-chat-bar">
            <input id="coopChatInput" class="seed-input compact" type="text" maxlength="50" placeholder="发一句给队友配合（回车发送）" />
            <button id="coopChatSendBtn" class="btn-mini btn-mini-gold">发送</button>
          </div>
          <div class="log-list">${logsHtml}</div>
        </aside>
      </div>
    </div>
    ${renderCoopModals(opt, modalHero)}
  `;
}
