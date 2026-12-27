import Peer, { type DataConnection } from 'peerjs';
import type { RoleId } from '../core/types';
import type {
  CoopAction,
  CoopGameState,
  CoopLobbyMember,
  CoopNetPacket,
  CoopRoomState,
} from './coopTypes';

const PEER_PREFIX = 'muxin-relic-trial-';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.miwifi.com:3478' },
  { urls: 'stun:stun.qq.com:3478' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function buildInviteUrl(roomCode: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomCode.toUpperCase());
  return url.toString();
}

export function readRoomCodeFromUrl(): string {
  try {
    const url = new URL(window.location.href);
    return (url.searchParams.get('room') ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  } catch {
    return '';
  }
}

export interface CoopNetCallbacks {
  onStatus(status: 'idle' | 'connecting' | 'connected' | 'error', message: string): void;
  onRoomSync(room: CoopRoomState, localPlayerId: string): void;
  onGameSync(game: CoopGameState, sound?: string, toast?: string): void;
  onHostAction(actorPlayerId: string, action: CoopAction): void;
  onReturnLobby(): void;
}

/**
 * Host-authoritative WebRTC P2P multiplayer session powered by PeerJS.
 * Works directly on static hosting (GitHub Pages / local Vite) with zero backend server!
 */
export class CoopNetSession {
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private guestConns: Map<string, DataConnection> = new Map(); // playerId -> conn
  private cb: CoopNetCallbacks;

  public isHost = false;
  public localPlayerId = 'p1';
  public room: CoopRoomState | null = null;
  public latestGame: CoopGameState | null = null;

  constructor(cb: CoopNetCallbacks) {
    this.cb = cb;
  }

  public destroy(): void {
    try {
      this.hostConn?.close();
    } catch {
      // ignore
    }
    for (const c of this.guestConns.values()) {
      try {
        c.close();
      } catch {
        // ignore
      }
    }
    this.guestConns.clear();
    this.hostConn = null;
    try {
      this.peer?.destroy();
    } catch {
      // ignore
    }
    this.peer = null;
    this.room = null;
    this.latestGame = null;
    this.isHost = false;
  }

  public createRoom(
    hostName: string,
    hostRole: RoleId,
    mapId: string,
    difficulty: CoopRoomState['difficulty'],
    customSeed: string
  ): void {
    this.destroy();
    const roomCode = generateRoomCode();
    const peerId = `${PEER_PREFIX}${roomCode}`;
    this.isHost = true;
    this.localPlayerId = 'p1';
    this.room = {
      roomCode,
      mapId,
      difficulty,
      customSeed,
      inGame: false,
      members: [
        {
          playerId: 'p1',
          peerId,
          name: hostName.trim() || '房主',
          roleId: hostRole,
          ready: true,
          isHost: true,
          connected: true,
        },
      ],
    };

    this.cb.onStatus('connecting', `正在创建联机房间 ${roomCode}...`);
    const peer = new Peer(peerId, {
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      this.cb.onStatus('connected', `房间 ${roomCode} 已就绪！发给 1~2 位好友即可双人/三人联机`);
      if (this.room) this.cb.onRoomSync(this.room, this.localPlayerId);
    });

    peer.on('connection', (conn) => {
      conn.on('data', (raw) => {
        const pkt = raw as CoopNetPacket;
        this.handleHostIncoming(conn, pkt);
      });
      conn.on('close', () => {
        this.handleGuestDisconnect(conn);
      });
      conn.on('error', () => {
        this.handleGuestDisconnect(conn);
      });
    });

    peer.on('error', (err) => {
      this.cb.onStatus('error', `联机信令异常：${err.type || err.message}（可重试或先用本地同屏联机）`);
    });
  }

  public joinRoom(roomCodeRaw: string, guestName: string, guestRole: RoleId): void {
    this.destroy();
    const roomCode = roomCodeRaw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!roomCode) {
      this.cb.onStatus('error', '请输入正确的房间号');
      return;
    }

    this.isHost = false;
    this.cb.onStatus('connecting', `正在连接房间 ${roomCode}...`);

    const peer = new Peer({
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      const conn = peer.connect(`${PEER_PREFIX}${roomCode}`, { reliable: true });
      this.hostConn = conn;

      const connectTimeout = window.setTimeout(() => {
        if (!this.room) {
          this.cb.onStatus('error', `连接房间 ${roomCode} 超时，请确认房主在线且房间号无误`);
        }
      }, 12000);

      conn.on('open', () => {
        window.clearTimeout(connectTimeout);
        const hello: CoopNetPacket = {
          kind: 'hello',
          name: guestName.trim() || '冒险者',
          roleId: guestRole,
        };
        conn.send(hello);
      });

      conn.on('data', (raw) => {
        window.clearTimeout(connectTimeout);
        this.handleGuestIncoming(raw as CoopNetPacket);
      });

      conn.on('close', () => {
        this.cb.onStatus('error', '与房主的连接已断开');
      });

      conn.on('error', () => {
        this.cb.onStatus('error', '联机通道中断，请重新输入房间号加入');
      });
    });

    peer.on('error', (err) => {
      this.cb.onStatus('error', `无法连接联机服务：${err.type || err.message}`);
    });
  }

  private handleHostIncoming(conn: DataConnection, pkt: CoopNetPacket): void {
    if (!this.room) return;

    if (pkt.kind === 'hello') {
      // Check if an existing disconnected slot can be reclaimed (reconnect) or allocate p2/p3
      let assigned: CoopLobbyMember | undefined;
      const disconnectedSlot = this.room.members.find((m) => !m.isHost && !m.connected);
      if (disconnectedSlot) {
        disconnectedSlot.connected = true;
        disconnectedSlot.peerId = conn.peer;
        if (pkt.name) disconnectedSlot.name = pkt.name;
        assigned = disconnectedSlot;
      } else if (this.room.inGame) {
        conn.send({ kind: 'reject', reason: '该房间已开始游戏且无空位' } satisfies CoopNetPacket);
        return;
      } else if (this.room.members.length >= 3) {
        conn.send({ kind: 'reject', reason: '房间已满（最多支持 3 人联机）' } satisfies CoopNetPacket);
        return;
      } else {
        const usedIds = new Set(this.room.members.map((m) => m.playerId));
        const nextId = !usedIds.has('p2') ? 'p2' : 'p3';
        assigned = {
          playerId: nextId,
          peerId: conn.peer,
          name: pkt.name || (nextId === 'p2' ? '队友2' : '队友3'),
          roleId: pkt.roleId,
          ready: true,
          isHost: false,
          connected: true,
        };
        this.room.members.push(assigned);
      }

      this.guestConns.set(assigned.playerId, conn);
      conn.send({
        kind: 'welcome',
        assignedPlayerId: assigned.playerId,
        room: this.room,
        game: this.latestGame,
      } satisfies CoopNetPacket);
      this.broadcastRoom();
      return;
    }

    const senderEntry = [...this.guestConns.entries()].find(([, c]) => c === conn);
    if (!senderEntry) return;
    const [playerId] = senderEntry;

    if (pkt.kind === 'lobby_update') {
      const m = this.room.members.find((x) => x.playerId === playerId);
      if (m) {
        if (pkt.name !== undefined) m.name = pkt.name;
        if (pkt.roleId !== undefined) m.roleId = pkt.roleId;
        if (pkt.ready !== undefined) m.ready = pkt.ready;
        this.broadcastRoom();
      }
      return;
    }

    if (pkt.kind === 'action') {
      this.cb.onHostAction(playerId, pkt.action);
    }
  }

  private handleGuestDisconnect(conn: DataConnection): void {
    if (!this.room) return;
    const found = [...this.guestConns.entries()].find(([, c]) => c === conn);
    if (!found) return;
    const [playerId] = found;
    this.guestConns.delete(playerId);

    if (this.room.inGame) {
      const m = this.room.members.find((x) => x.playerId === playerId);
      if (m) m.connected = false;
    } else {
      this.room.members = this.room.members.filter((x) => x.playerId !== playerId);
    }
    this.broadcastRoom();
  }

  private handleGuestIncoming(pkt: CoopNetPacket): void {
    if (pkt.kind === 'reject') {
      this.cb.onStatus('error', pkt.reason);
      return;
    }
    if (pkt.kind === 'welcome') {
      this.localPlayerId = pkt.assignedPlayerId;
      this.room = pkt.room;
      this.latestGame = pkt.game;
      this.cb.onStatus('connected', `已加入房间 ${pkt.room.roomCode}（你是 ${pkt.assignedPlayerId.toUpperCase()}）`);
      this.cb.onRoomSync(pkt.room, this.localPlayerId);
      if (pkt.game) {
        this.cb.onGameSync(pkt.game);
      }
      return;
    }
    if (pkt.kind === 'room_sync') {
      this.room = pkt.room;
      this.cb.onRoomSync(pkt.room, this.localPlayerId);
      return;
    }
    if (pkt.kind === 'game_sync') {
      this.latestGame = pkt.game;
      this.cb.onGameSync(pkt.game, pkt.sound, pkt.toast);
      return;
    }
    if (pkt.kind === 'return_lobby') {
      this.latestGame = null;
      this.cb.onReturnLobby();
    }
  }

  public updateLocalLobby(patch: { name?: string; roleId?: RoleId; ready?: boolean }): void {
    if (!this.room) return;
    if (this.isHost) {
      const m = this.room.members.find((x) => x.playerId === this.localPlayerId);
      if (m) {
        if (patch.name !== undefined) m.name = patch.name;
        if (patch.roleId !== undefined) m.roleId = patch.roleId;
        if (patch.ready !== undefined) m.ready = patch.ready;
        this.broadcastRoom();
      }
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ kind: 'lobby_update', ...patch } satisfies CoopNetPacket);
    }
  }

  public updateHostRoomSettings(patch: {
    mapId?: string;
    difficulty?: CoopRoomState['difficulty'];
    customSeed?: string;
    inGame?: boolean;
  }): void {
    if (!this.isHost || !this.room) return;
    if (patch.mapId !== undefined) this.room.mapId = patch.mapId;
    if (patch.difficulty !== undefined) this.room.difficulty = patch.difficulty;
    if (patch.customSeed !== undefined) this.room.customSeed = patch.customSeed;
    if (patch.inGame !== undefined) this.room.inGame = patch.inGame;
    this.broadcastRoom();
  }

  public broadcastRoom(): void {
    if (!this.isHost || !this.room) return;
    const pkt: CoopNetPacket = { kind: 'room_sync', room: this.room };
    for (const c of this.guestConns.values()) {
      if (c.open) c.send(pkt);
    }
    this.cb.onRoomSync(this.room, this.localPlayerId);
  }

  public broadcastGame(game: CoopGameState, sound?: string, toast?: string): void {
    if (!this.isHost) return;
    this.latestGame = game;
    const pkt: CoopNetPacket = { kind: 'game_sync', game, sound, toast };
    for (const c of this.guestConns.values()) {
      if (c.open) c.send(pkt);
    }
    this.cb.onGameSync(game, sound, toast);
  }

  public broadcastReturnLobby(): void {
    if (!this.isHost) return;
    this.latestGame = null;
    if (this.room) {
      this.room.inGame = false;
      this.broadcastRoom();
    }
    const pkt: CoopNetPacket = { kind: 'return_lobby' };
    for (const c of this.guestConns.values()) {
      if (c.open) c.send(pkt);
    }
    this.cb.onReturnLobby();
  }

  public sendAction(action: CoopAction): void {
    if (this.isHost) {
      this.cb.onHostAction(this.localPlayerId, action);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ kind: 'action', action } satisfies CoopNetPacket);
    }
  }
}
