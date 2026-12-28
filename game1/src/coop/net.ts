import type { RoleId } from '../core/types';
import type {
  CoopAction,
  CoopGameState,
  CoopLobbyMember,
  CoopNetPacket,
  CoopRoomState,
} from './coopTypes';
import { MqttWsClient } from './mqttWs';

const PUBLIC_DEMO_URL = 'https://songzhiqiang97-coder.github.io/muxin-game-demo/';
const TOPIC_PREFIX = 'muxin_relic_trial/v2/room';

interface RelayBroker {
  codePrefix: 'E' | 'H';
  label: string;
  url: string;
}

const RELAY_BROKERS: RelayBroker[] = [
  { codePrefix: 'E', label: '线路1(EMQX)', url: 'wss://broker.emqx.io:8084/mqtt' },
  { codePrefix: 'H', label: '线路2(HiveMQ)', url: 'wss://broker.hivemq.com:8884/mqtt' },
];

type WireEnvelope =
  | { from: string; to?: string; pkt: CoopNetPacket }
  | { from: string; pkt: { kind: 'bye' } };

function makeClientId(): string {
  return `mx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function generateRoomCode(prefix: 'E' | 'H' = 'E'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = prefix;
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function buildInviteUrl(roomCode: string): string {
  const cleanCode = roomCode.trim().toUpperCase();
  try {
    const loc = window.location;
    // If host is running locally on localhost/127.0.0.1, point invite link to the public online demo URL!
    if (loc.hostname === 'localhost' || loc.hostname === '127.0.0.1' || loc.protocol === 'file:') {
      return `${PUBLIC_DEMO_URL}?room=${encodeURIComponent(cleanCode)}`;
    }
    const url = new URL(loc.href);
    url.searchParams.set('room', cleanCode);
    return url.toString();
  } catch {
    return `${PUBLIC_DEMO_URL}?room=${encodeURIComponent(cleanCode)}`;
  }
}

export function readRoomCodeFromUrl(): string {
  try {
    const url = new URL(window.location.href);
    return (url.searchParams.get('room') ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);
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
 * Host-authoritative multiplayer transport over pure WSS (MQTT-over-WebSocket) relay.
 * Works through symmetric NAT, mobile 4G/5G, cross-ISP (Telecom/Unicom/Mobile), and firewalls
 * with zero backend server to host!
 */
export class CoopNetSession {
  private client: MqttWsClient | null = null;
  private clientId = makeClientId();
  private retryHelloTimer: ReturnType<typeof setInterval> | null = null;
  private joinTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private joinedConfirmed = false;
  private cb: CoopNetCallbacks;

  // Map guest clientId -> playerId ('p2' | 'p3')
  private guestClientMap: Map<string, string> = new Map();

  public isHost = false;
  public localPlayerId = 'p1';
  public room: CoopRoomState | null = null;
  public latestGame: CoopGameState | null = null;

  constructor(cb: CoopNetCallbacks) {
    this.cb = cb;
  }

  private toHostTopic(roomCode: string): string {
    return `${TOPIC_PREFIX}/${roomCode}/c2h`;
  }

  private fromHostTopic(roomCode: string): string {
    return `${TOPIC_PREFIX}/${roomCode}/h2c`;
  }

  private clearGuestTimers(): void {
    if (this.retryHelloTimer) {
      clearInterval(this.retryHelloTimer);
      this.retryHelloTimer = null;
    }
    if (this.joinTimeoutTimer) {
      clearTimeout(this.joinTimeoutTimer);
      this.joinTimeoutTimer = null;
    }
  }

  public destroy(): void {
    this.clearGuestTimers();
    if (this.client && this.room && !this.isHost) {
      try {
        const bye: WireEnvelope = { from: this.clientId, pkt: { kind: 'bye' } };
        this.client.publish(this.toHostTopic(this.room.roomCode), JSON.stringify(bye));
      } catch {
        // ignore
      }
    }
    this.client?.close();
    this.client = null;
    this.guestClientMap.clear();
    this.room = null;
    this.latestGame = null;
    this.isHost = false;
    this.joinedConfirmed = false;
  }

  public createRoom(
    hostName: string,
    hostRole: RoleId,
    mapId: string,
    difficulty: CoopRoomState['difficulty'],
    customSeed: string
  ): void {
    this.destroy();
    this.isHost = true;
    this.localPlayerId = 'p1';
    this.clientId = makeClientId();
    this.tryCreateOnBroker(0, hostName, hostRole, mapId, difficulty, customSeed);
  }

  private tryCreateOnBroker(
    brokerIdx: number,
    hostName: string,
    hostRole: RoleId,
    mapId: string,
    difficulty: CoopRoomState['difficulty'],
    customSeed: string
  ): void {
    const broker = RELAY_BROKERS[brokerIdx];
    if (!broker) {
      this.cb.onStatus('error', '所有联机中继线路暂时不可达，请检查网络或先用本地同屏联机');
      return;
    }

    const roomCode = generateRoomCode(broker.codePrefix);
    this.room = {
      roomCode,
      mapId,
      difficulty,
      customSeed,
      inGame: false,
      members: [
        {
          playerId: 'p1',
          peerId: this.clientId,
          name: hostName.trim() || '房主',
          roleId: hostRole,
          ready: true,
          isHost: true,
          connected: true,
        },
      ],
    };

    this.cb.onStatus('connecting', `正在连接 ${broker.label} 创建房间 ${roomCode}...`);

    let opened = false;
    const client = new MqttWsClient(
      broker.url,
      this.clientId,
      {
        onReady: () => {
          opened = true;
          client.subscribe(this.toHostTopic(roomCode));
          this.cb.onStatus(
            'connected',
            `房间 ${roomCode} 已就绪（${broker.label} · 穿透防卡顿）！发链接给 1~2 位好友即可双人/三人联机`
          );
          if (this.room) this.cb.onRoomSync(this.room, this.localPlayerId);
        },
        onMessage: (_topic, payload) => {
          this.handleHostPayload(payload);
        },
        onError: () => {
          if (!opened && brokerIdx + 1 < RELAY_BROKERS.length) {
            client.close();
            this.tryCreateOnBroker(brokerIdx + 1, hostName, hostRole, mapId, difficulty, customSeed);
          } else {
            this.cb.onStatus('error', `${broker.label} 连接中断，请点击重新创建房间`);
          }
        },
        onClose: () => {
          if (opened && this.room) {
            this.cb.onStatus('error', '联机通道已断开，请重新创建房间');
          }
        },
      },
      7000
    );
    this.client = client;
  }

  public joinRoom(roomCodeRaw: string, guestName: string, guestRole: RoleId): void {
    this.destroy();
    const roomCode = roomCodeRaw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!roomCode) {
      this.cb.onStatus('error', '请输入正确的 5 位房间号');
      return;
    }

    this.isHost = false;
    this.joinedConfirmed = false;
    this.clientId = makeClientId();

    const broker =
      RELAY_BROKERS.find((b) => roomCode.startsWith(b.codePrefix)) ?? RELAY_BROKERS[0];

    this.cb.onStatus('connecting', `正在通过 ${broker.label} 加入房间 ${roomCode}...`);

    const client = new MqttWsClient(
      broker.url,
      this.clientId,
      {
        onReady: () => {
          client.subscribe(this.fromHostTopic(roomCode));
          const sendHello = () => {
            if (this.joinedConfirmed) return;
            const env: WireEnvelope = {
              from: this.clientId,
              pkt: {
                kind: 'hello',
                name: guestName.trim() || '冒险者',
                roleId: guestRole,
              },
            };
            client.publish(this.toHostTopic(roomCode), JSON.stringify(env));
          };

          // Small delay so broker registers SUBSCRIBE before Host replies, then retry every 1.6s
          setTimeout(sendHello, 250);
          this.retryHelloTimer = setInterval(sendHello, 1600);
          this.joinTimeoutTimer = setTimeout(() => {
            if (!this.joinedConfirmed) {
              this.clearGuestTimers();
              this.cb.onStatus(
                'error',
                `连接房间 ${roomCode} 超时：请确认房主页面仍在房间内（不要刷新或关掉房主网页）且房间号完全一致`
              );
            }
          }, 12000);
        },
        onMessage: (_topic, payload) => {
          this.handleGuestPayload(payload);
        },
        onError: (reason) => {
          this.clearGuestTimers();
          this.cb.onStatus('error', `无法连接 ${broker.label}：${reason}`);
        },
        onClose: () => {
          this.clearGuestTimers();
          if (this.joinedConfirmed) {
            this.cb.onStatus('error', '与联机中继服务器的连接已断开，可重新输入房间号重连');
          }
        },
      },
      7500
    );
    this.client = client;
  }

  private publishFromHost(pkt: CoopNetPacket, targetClientId?: string): void {
    if (!this.client || !this.room) return;
    const env: WireEnvelope = { from: this.clientId, to: targetClientId, pkt };
    this.client.publish(this.fromHostTopic(this.room.roomCode), JSON.stringify(env));
  }

  private handleHostPayload(raw: string): void {
    if (!this.room) return;
    let env: WireEnvelope;
    try {
      env = JSON.parse(raw) as WireEnvelope;
    } catch {
      return;
    }
    if (!env || env.from === this.clientId) return;

    if (env.pkt.kind === 'bye') {
      const pid = this.guestClientMap.get(env.from);
      if (!pid) return;
      this.guestClientMap.delete(env.from);
      if (this.room.inGame) {
        const m = this.room.members.find((x) => x.playerId === pid);
        if (m) m.connected = false;
      } else {
        this.room.members = this.room.members.filter((x) => x.playerId !== pid);
      }
      this.broadcastRoom();
      return;
    }

    const pkt = env.pkt;

    if (pkt.kind === 'hello') {
      // Idempotent handling if guest retried hello!
      const existingPid = this.guestClientMap.get(env.from);
      if (existingPid) {
        this.publishFromHost(
          { kind: 'welcome', assignedPlayerId: existingPid, room: this.room, game: this.latestGame },
          env.from
        );
        return;
      }

      let assigned: CoopLobbyMember | undefined;
      const disconnectedSlot = this.room.members.find((m) => !m.isHost && !m.connected);
      if (disconnectedSlot) {
        disconnectedSlot.connected = true;
        disconnectedSlot.peerId = env.from;
        if (pkt.name) disconnectedSlot.name = pkt.name;
        assigned = disconnectedSlot;
      } else if (this.room.inGame) {
        this.publishFromHost({ kind: 'reject', reason: '该房间已开始游戏且无空位' }, env.from);
        return;
      } else if (this.room.members.length >= 3) {
        this.publishFromHost({ kind: 'reject', reason: '房间已满（最多支持 3 人联机）' }, env.from);
        return;
      } else {
        const usedIds = new Set(this.room.members.map((m) => m.playerId));
        const nextId = !usedIds.has('p2') ? 'p2' : 'p3';
        assigned = {
          playerId: nextId,
          peerId: env.from,
          name: pkt.name || (nextId === 'p2' ? '队友2' : '队友3'),
          roleId: pkt.roleId,
          ready: true,
          isHost: false,
          connected: true,
        };
        this.room.members.push(assigned);
      }

      this.guestClientMap.set(env.from, assigned.playerId);
      this.publishFromHost(
        {
          kind: 'welcome',
          assignedPlayerId: assigned.playerId,
          room: this.room,
          game: this.latestGame,
        },
        env.from
      );
      this.broadcastRoom();
      return;
    }

    const playerId = this.guestClientMap.get(env.from);
    if (!playerId) return;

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

  private handleGuestPayload(raw: string): void {
    let env: WireEnvelope;
    try {
      env = JSON.parse(raw) as WireEnvelope;
    } catch {
      return;
    }
    if (!env || env.from === this.clientId) return;
    if ('to' in env && env.to && env.to !== this.clientId) return;
    if (env.pkt.kind === 'bye') return;

    const pkt = env.pkt;

    if (pkt.kind === 'reject') {
      this.clearGuestTimers();
      this.cb.onStatus('error', pkt.reason);
      return;
    }

    if (pkt.kind === 'welcome') {
      this.joinedConfirmed = true;
      this.clearGuestTimers();
      this.localPlayerId = pkt.assignedPlayerId;
      this.room = pkt.room;
      this.latestGame = pkt.game;
      this.cb.onStatus(
        'connected',
        `已成功加入房间 ${pkt.room.roomCode}（你是 ${pkt.assignedPlayerId.toUpperCase()}）`
      );
      this.cb.onRoomSync(pkt.room, this.localPlayerId);
      if (pkt.game) this.cb.onGameSync(pkt.game);
      return;
    }

    if (!this.joinedConfirmed) return;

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
    } else if (this.client) {
      const env: WireEnvelope = { from: this.clientId, pkt: { kind: 'lobby_update', ...patch } };
      this.client.publish(this.toHostTopic(this.room.roomCode), JSON.stringify(env));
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
    this.publishFromHost({ kind: 'room_sync', room: this.room });
    this.cb.onRoomSync(this.room, this.localPlayerId);
  }

  public broadcastGame(game: CoopGameState, sound?: string, toast?: string): void {
    if (!this.isHost) return;
    this.latestGame = game;
    this.publishFromHost({ kind: 'game_sync', game, sound, toast });
    this.cb.onGameSync(game, sound, toast);
  }

  public broadcastReturnLobby(): void {
    if (!this.isHost) return;
    this.latestGame = null;
    if (this.room) {
      this.room.inGame = false;
      this.broadcastRoom();
    }
    this.publishFromHost({ kind: 'return_lobby' });
    this.cb.onReturnLobby();
  }

  public sendAction(action: CoopAction): void {
    if (this.isHost) {
      this.cb.onHostAction(this.localPlayerId, action);
    } else if (this.client && this.room) {
      const env: WireEnvelope = { from: this.clientId, pkt: { kind: 'action', action } };
      this.client.publish(this.toHostTopic(this.room.roomCode), JSON.stringify(env));
    }
  }
}
