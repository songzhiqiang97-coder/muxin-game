import type {
  Game2State,
  GroundDrop,
  ItemStack,
  PlacedCampfire,
  PlacedWorkbench,
  RemotePlayerState,
  ZombieEntity,
} from '../core/types';
import { MqttWsClient } from './mqttWs';

export const MAX_COOP_PLAYERS = 3;

const BROKER_URLS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

const LOBBY_TOPIC = 'muxin_game2/v6/lobby/rooms';
const roomTopic = (code: string) => `muxin_game2/v6/room/${code}`;

export interface LobbyRoomEntry {
  roomCode: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  day: number;
  phase: '白天' | '夜晚';
  reinforced: boolean;
  lastSeenMs: number;
}

export function generateRandom5DigitCode(): string {
  return String(10000 + Math.floor(Math.random() * 90000));
}

function connectFirstAvailableBroker(
  clientIdPrefix: string,
  onMessage: (topic: string, payload: string) => void,
  onClose?: () => void
): Promise<MqttWsClient> {
  return new Promise((resolve, reject) => {
    let idx = 0;
    const tryNext = () => {
      if (idx >= BROKER_URLS.length) {
        reject(new Error('所有联机中继服务器均连接失败，请检查网络连接'));
        return;
      }
      const url = BROKER_URLS[idx++];
      const cid = `${clientIdPrefix}_${Math.random().toString(36).slice(2, 9)}`;
      let settled = false;
      const client = new MqttWsClient(
        url,
        cid,
        {
          onReady: () => {
            if (!settled) {
              settled = true;
              resolve(client);
            }
          },
          onMessage,
          onError: () => {
            if (!settled) {
              settled = true;
              client.close();
              tryNext();
            }
          },
          onClose: () => {
            if (settled) onClose?.();
          },
        },
        6500
      );
    };
    tryNext();
  });
}

/**
 * Lightweight lobby watcher that listens on the shared room directory topic
 * so players clicking "多人联机" can see active rooms and click one to join!
 */
export class Game2LobbyBrowser {
  private client: MqttWsClient | null = null;
  private rooms = new Map<string, LobbyRoomEntry>();
  private pruneTimer: number | null = null;
  private onUpdate: (rooms: LobbyRoomEntry[]) => void;
  private closed = false;

  constructor(onUpdate: (rooms: LobbyRoomEntry[]) => void) {
    this.onUpdate = onUpdate;
  }

  public async start(): Promise<void> {
    if (this.closed || this.client) return;
    try {
      this.client = await connectFirstAvailableBroker('g2lobby', (_topic, payload) => {
        try {
          const msg = JSON.parse(payload) as {
            type?: string;
            roomCode?: string;
            hostName?: string;
            playerCount?: number;
            maxPlayers?: number;
            day?: number;
            phase?: '白天' | '夜晚';
            reinforced?: boolean;
            closed?: boolean;
          };
          if (msg.type !== 'room_ad' || !msg.roomCode) return;
          if (msg.closed) {
            this.rooms.delete(msg.roomCode);
          } else {
            this.rooms.set(msg.roomCode, {
              roomCode: msg.roomCode,
              hostName: msg.hostName || '房主',
              playerCount: msg.playerCount ?? 1,
              maxPlayers: msg.maxPlayers ?? MAX_COOP_PLAYERS,
              day: msg.day ?? 1,
              phase: msg.phase ?? '白天',
              reinforced: Boolean(msg.reinforced),
              lastSeenMs: Date.now(),
            });
          }
          this.emitSorted();
        } catch {
          // ignore malformed ad
        }
      });
      if (this.closed) {
        this.client.close();
        this.client = null;
        return;
      }
      this.client.subscribe(LOBBY_TOPIC);
      this.pruneTimer = window.setInterval(() => {
        const now = Date.now();
        let changed = false;
        for (const [code, entry] of this.rooms.entries()) {
          if (now - entry.lastSeenMs > 12000) {
            this.rooms.delete(code);
            changed = true;
          }
        }
        if (changed) this.emitSorted();
      }, 3000);
    } catch {
      // Lobby directory stays empty if offline
    }
  }

  private emitSorted(): void {
    const arr = Array.from(this.rooms.values()).sort((a, b) => b.lastSeenMs - a.lastSeenMs);
    this.onUpdate(arr);
  }

  public getRooms(): LobbyRoomEntry[] {
    return Array.from(this.rooms.values()).sort((a, b) => b.lastSeenMs - a.lastSeenMs);
  }

  public stop(): void {
    this.closed = true;
    if (this.pruneTimer) {
      window.clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
    this.client?.close();
    this.client = null;
  }
}

export interface CompactWorldTick {
  day: number;
  timeInCycleSec: number;
  kills: number;
  status: Game2State['status'];
  deathReason: string;
  coopPartySize: number;
  coopSkipReadyCount: number;
  doorDurability: number;
  doorMaxDurability: number;
  doorReinforced: boolean;
  mainQuestStage: number;
  boilWaterQuestStage: number;
  chest: Array<ItemStack | null>;
  workbenches: PlacedWorkbench[];
  campfires: PlacedCampfire[];
  zombies: Array<Pick<ZombieEntity, 'id' | 'x' | 'y' | 'facingAngle' | 'walkPhase' | 'hp' | 'maxHp' | 'hitFlashSec' | 'lungeAnimSec' | 'aggroed'>>;
  drops: GroundDrop[];
  obstacleIds: string[];
  players: RemotePlayerState[];
}

export interface GuestAttackPayload {
  senderId: string;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  atk: number;
  hasWeapon: boolean;
  toolKind: 'axe' | 'pickaxe' | 'hammer' | null;
  toolEff: number;
}

export interface Game2CoopHandlers {
  getState(): Game2State;
  getLocalPose(): RemotePlayerState;
  getPhaseLabel(): '白天' | '夜晚';
  onHostStateChanged?(): void;
  onGuestSnapshot(state: Game2State, hostId: string): void;
  onGuestWorldTick(tick: CompactWorldTick): void;
  onGuestBitten(atk: number): void;
  onGuestAttackReceived?(payload: GuestAttackPayload): void;
  onGuestDropPickup?(dropId: string): void;
  onGuestBenchPlace?(wb: PlacedWorkbench): void;
  onGuestBenchPickup?(benchId: string): void;
  onGuestCampfirePlace?(cf: PlacedCampfire): void;
  onGuestCampfireSync?(cf: PlacedCampfire): void;
  onGuestDoorRepair?(delta: number): void;
  onGuestDoorReinforce?(): void;
  onGuestQuestStage?(reinforceStage: number, boilStage: number): void;
  onGuestChestSync?(chest: Array<ItemStack | null>): void;
  onPeerNotice(msg: string): void;
  onHostClosed(): void;
}

export class Game2CoopSession {
  public readonly role: 'host' | 'guest';
  public readonly roomCode: string;
  public readonly localId: string;
  public readonly playerName: string;

  private client: MqttWsClient | null = null;
  private handlers: Game2CoopHandlers;
  private adTimer: number | null = null;
  private syncTimer: number | null = null;
  private joinRetryTimer: number | null = null;
  private peerLastSeen = new Map<string, number>();
  private peerPoses = new Map<string, RemotePlayerState>();
  private closed = false;
  private snapshotResolved = false;

  constructor(role: 'host' | 'guest', roomCode: string, playerName: string, handlers: Game2CoopHandlers) {
    this.role = role;
    this.roomCode = roomCode.trim();
    this.playerName = playerName.trim() || (role === 'host' ? '房主' : '幸存者');
    this.localId = `${role}_${Math.random().toString(36).slice(2, 9)}`;
    this.handlers = handlers;
  }

  public async connect(): Promise<void> {
    this.client = await connectFirstAvailableBroker(
      `g2_${this.role}`,
      (topic, payload) => this.handleMessage(topic, payload),
      () => {
        if (!this.closed) {
          this.handlers.onPeerNotice('⚠️ 与联机服务器断开连接');
        }
      }
    );
    if (this.closed) {
      this.client.close();
      return;
    }

    this.client.subscribe(roomTopic(this.roomCode));

    if (this.role === 'host') {
      // Broadcast room advertisement every 3.5s so players see us in the live room directory!
      this.publishRoomAd(false);
      this.adTimer = window.setInterval(() => this.publishRoomAd(false), 3500);

      // Broadcast authoritative world tick at ~8 Hz and prune timed-out guests (> 12s silent)
      this.syncTimer = window.setInterval(() => {
        this.pruneStalePeers();
        this.broadcastWorldTick();
      }, 125);
    } else {
      // Guest: request snapshot from host (works even if host is mid-game!)
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          if (!this.snapshotResolved) {
            this.stop();
            reject(new Error(`加入房间 ${this.roomCode} 超时，请确认房主在线且房间号无误`));
          }
        }, 8500);

        const origSnap = this.handlers.onGuestSnapshot;
        this.handlers.onGuestSnapshot = (st, hostId) => {
          if (!this.snapshotResolved) {
            this.snapshotResolved = true;
            window.clearTimeout(timeout);
            if (this.joinRetryTimer) {
              window.clearInterval(this.joinRetryTimer);
              this.joinRetryTimer = null;
            }
            origSnap(st, hostId);
            resolve();
          }
        };

        const sendJoin = () => {
          this.sendRoomMsg({
            type: 'join_req',
            senderId: this.localId,
            name: this.playerName,
            pose: this.handlers.getLocalPose(),
          });
        };
        sendJoin();
        this.joinRetryTimer = window.setInterval(sendJoin, 1500);
      });

      // Once joined, broadcast local player pose at 10 Hz
      this.syncTimer = window.setInterval(() => {
        this.sendRoomMsg({
          type: 'player_pose',
          senderId: this.localId,
          pose: this.handlers.getLocalPose(),
        });
      }, 100);
    }
  }

  private sendRoomMsg(obj: Record<string, unknown>): void {
    if (!this.client || this.closed) return;
    this.client.publish(roomTopic(this.roomCode), JSON.stringify(obj));
  }

  private publishRoomAd(isClosed: boolean): void {
    if (!this.client || this.role !== 'host') return;
    const st = this.handlers.getState();
    this.client.publish(
      LOBBY_TOPIC,
      JSON.stringify({
        type: 'room_ad',
        roomCode: this.roomCode,
        hostName: this.playerName,
        playerCount: 1 + this.peerPoses.size,
        maxPlayers: MAX_COOP_PLAYERS,
        day: st.day,
        phase: this.handlers.getPhaseLabel(),
        reinforced: st.safeHouse.reinforced,
        closed: isClosed,
      })
    );
  }

  private pruneStalePeers(): void {
    const now = Date.now();
    let changed = false;
    for (const [pid, ts] of this.peerLastSeen.entries()) {
      if (now - ts > 12000) {
        const name = this.peerPoses.get(pid)?.name ?? '队友';
        this.peerLastSeen.delete(pid);
        this.peerPoses.delete(pid);
        changed = true;
        this.handlers.onPeerNotice(`👋 ${name} 已离开房间`);
      }
    }
    if (changed) this.syncPeersToState();
  }

  private syncPeersToState(): void {
    const st = this.handlers.getState();
    st.remotePlayers = Array.from(this.peerPoses.values());
    st.coopPartySize = Math.min(MAX_COOP_PLAYERS, 1 + st.remotePlayers.length);
    const readyOthers = st.remotePlayers.filter((rp) => rp.isSleeping && rp.skipNightConfirmed).length;
    st.coopSkipReadyCount = (st.player.isSleeping && st.player.skipNightConfirmed ? 1 : 0) + readyOthers;
  }

  private broadcastWorldTick(): void {
    if (this.role !== 'host' || this.closed) return;
    this.syncPeersToState();
    const st = this.handlers.getState();
    const hostPose = this.handlers.getLocalPose();
    const allPlayers: RemotePlayerState[] = [hostPose, ...Array.from(this.peerPoses.values())];
    const tick: CompactWorldTick = {
      day: st.day,
      timeInCycleSec: st.timeInCycleSec,
      kills: st.kills,
      status: st.status === 'gameover' ? 'gameover' : 'playing',
      deathReason: st.status === 'gameover' ? st.deathReason : '',
      coopPartySize: st.coopPartySize,
      coopSkipReadyCount: st.coopSkipReadyCount,
      doorDurability: st.safeHouse.durability,
      doorMaxDurability: st.safeHouse.maxDurability,
      doorReinforced: st.safeHouse.reinforced,
      mainQuestStage: st.mainQuest?.stageIndex ?? 0,
      boilWaterQuestStage: st.boilWaterQuest?.stageIndex ?? 0,
      chest: st.safeHouse.chest,
      workbenches: st.workbenches,
      campfires: st.campfires,
      zombies: st.zombies.map((z) => ({
        id: z.id,
        x: Math.round(z.x),
        y: Math.round(z.y),
        facingAngle: Number(z.facingAngle.toFixed(2)),
        walkPhase: Number(z.walkPhase.toFixed(2)),
        hp: z.hp,
        maxHp: z.maxHp,
        hitFlashSec: z.hitFlashSec,
        lungeAnimSec: z.lungeAnimSec,
        aggroed: z.aggroed,
      })),
      drops: st.drops,
      obstacleIds: st.obstacles.filter((o) => o.kind === 'tree' || o.kind === 'rock' || o.kind === 'car').map((o) => o.id),
      players: allPlayers,
    };
    this.sendRoomMsg({ type: 'world_tick', senderId: this.localId, tick });
  }

  public sendRemoteBiteToGuest(targetId: string, atk: number): void {
    if (this.role !== 'host') return;
    this.sendRoomMsg({ type: 'you_were_bitten', senderId: this.localId, targetId, atk });
  }

  public sendGuestAttack(payload: Omit<GuestAttackPayload, 'senderId'>): void {
    if (this.role !== 'guest') return;
    this.sendRoomMsg({ type: 'guest_attack', senderId: this.localId, ...payload });
  }

  public sendGuestDropPickup(dropId: string): void {
    if (this.role !== 'guest') return;
    this.sendRoomMsg({ type: 'guest_pickup_drop', senderId: this.localId, dropId });
  }

  public sendGuestBenchPlace(wb: PlacedWorkbench): void {
    if (this.role !== 'guest') return;
    this.sendRoomMsg({ type: 'guest_bench_place', senderId: this.localId, wb });
  }

  public sendGuestBenchPickup(benchId: string): void {
    if (this.role !== 'guest') return;
    this.sendRoomMsg({ type: 'guest_bench_pickup', senderId: this.localId, benchId });
  }

  public sendGuestCampfirePlace(cf: PlacedCampfire): void {
    if (this.role !== 'guest') return;
    this.sendRoomMsg({ type: 'guest_campfire_place', senderId: this.localId, cf });
  }

  public sendCampfireSync(cf: PlacedCampfire): void {
    if (this.role === 'guest') {
      this.sendRoomMsg({ type: 'guest_campfire_sync', senderId: this.localId, cf });
    } else {
      this.broadcastWorldTick();
    }
  }

  public sendGuestDoorRepair(delta: number): void {
    if (this.role !== 'guest') return;
    this.sendRoomMsg({ type: 'guest_door_repair', senderId: this.localId, delta });
  }

  public sendGuestDoorReinforce(): void {
    if (this.role !== 'guest') return;
    this.sendRoomMsg({ type: 'guest_door_reinforce', senderId: this.localId });
  }

  public sendGuestQuestStage(reinforceStage: number, boilStage: number): void {
    if (this.role !== 'guest') return;
    this.sendRoomMsg({ type: 'guest_quest_stage', senderId: this.localId, reinforceStage, boilStage });
  }

  public sendChestSync(chest: Array<ItemStack | null>): void {
    if (this.role === 'guest') {
      this.sendRoomMsg({ type: 'guest_chest_sync', senderId: this.localId, chest });
    } else {
      this.broadcastWorldTick();
    }
  }

  private handleMessage(_topic: string, payload: string): void {
    if (this.closed) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      return;
    }
    if (msg.senderId === this.localId) return;

    if (this.role === 'host') {
      const sid = String(msg.senderId ?? '');
      if (msg.type === 'join_req' && sid) {
        if (!this.peerPoses.has(sid) && this.peerPoses.size >= MAX_COOP_PLAYERS - 1) {
          this.sendRoomMsg({ type: 'room_full', senderId: this.localId, targetId: sid });
          return;
        }
        const pose = msg.pose as RemotePlayerState;
        const isNew = !this.peerPoses.has(sid);
        this.peerPoses.set(sid, { ...pose, id: sid, name: String(msg.name || '队友') });
        this.peerLastSeen.set(sid, Date.now());
        this.syncPeersToState();
        const st = this.handlers.getState();
        const cleanSnapshot = JSON.parse(JSON.stringify({ ...st, floats: [], pendingSounds: [] })) as Game2State;
        this.sendRoomMsg({
          type: 'snapshot',
          senderId: this.localId,
          targetId: sid,
          hostId: this.localId,
          state: cleanSnapshot,
        });
        if (isNew) {
          this.handlers.onPeerNotice(`🤝 ${String(msg.name || '队友')} 加入了房间 (${1 + this.peerPoses.size}/${MAX_COOP_PLAYERS})`);
          this.publishRoomAd(false);
        }
        return;
      }

      if (msg.type === 'player_pose' && sid) {
        const pose = msg.pose as RemotePlayerState;
        this.peerPoses.set(sid, { ...pose, id: sid });
        this.peerLastSeen.set(sid, Date.now());
        this.syncPeersToState();
        return;
      }

      if (msg.type === 'peer_leave' && sid) {
        const name = this.peerPoses.get(sid)?.name ?? '队友';
        this.peerPoses.delete(sid);
        this.peerLastSeen.delete(sid);
        this.syncPeersToState();
        this.handlers.onPeerNotice(`👋 ${name} 退出了房间`);
        this.publishRoomAd(false);
        return;
      }

      if (msg.type === 'guest_attack') {
        this.handlers.onGuestAttackReceived?.(msg as unknown as GuestAttackPayload);
        return;
      }
      if (msg.type === 'guest_pickup_drop') {
        this.handlers.onGuestDropPickup?.(String(msg.dropId ?? ''));
        return;
      }
      if (msg.type === 'guest_bench_place' && msg.wb) {
        this.handlers.onGuestBenchPlace?.(msg.wb as PlacedWorkbench);
        return;
      }
      if (msg.type === 'guest_bench_pickup') {
        this.handlers.onGuestBenchPickup?.(String(msg.benchId ?? ''));
        return;
      }
      if (msg.type === 'guest_campfire_place' && msg.cf) {
        this.handlers.onGuestCampfirePlace?.(msg.cf as PlacedCampfire);
        return;
      }
      if (msg.type === 'guest_campfire_sync' && msg.cf) {
        this.handlers.onGuestCampfireSync?.(msg.cf as PlacedCampfire);
        return;
      }
      if (msg.type === 'guest_door_repair') {
        this.handlers.onGuestDoorRepair?.(Number(msg.delta ?? 10));
        return;
      }
      if (msg.type === 'guest_door_reinforce') {
        this.handlers.onGuestDoorReinforce?.();
        return;
      }
      if (msg.type === 'guest_quest_stage') {
        this.handlers.onGuestQuestStage?.(Number(msg.reinforceStage ?? 0), Number(msg.boilStage ?? 0));
        return;
      }
      if (msg.type === 'guest_chest_sync' && Array.isArray(msg.chest)) {
        this.handlers.onGuestChestSync?.(msg.chest as Array<ItemStack | null>);
        return;
      }
      return;
    }

    // Guest message handling
    if (msg.type === 'room_full' && msg.targetId === this.localId) {
      this.handlers.onPeerNotice('⚠️ 房间人数已满（上限 3 人）');
      this.stop();
      return;
    }

    if (msg.type === 'snapshot' && msg.targetId === this.localId && msg.state) {
      this.handlers.onGuestSnapshot(msg.state as Game2State, String(msg.hostId ?? 'host'));
      return;
    }

    if (msg.type === 'world_tick' && msg.tick) {
      this.handlers.onGuestWorldTick(msg.tick as CompactWorldTick);
      return;
    }

    if (msg.type === 'you_were_bitten' && msg.targetId === this.localId) {
      this.handlers.onGuestBitten(Number(msg.atk ?? 10));
      return;
    }

    if (msg.type === 'host_closed') {
      this.handlers.onHostClosed();
      this.stop();
    }
  }

  public stop(): void {
    if (this.closed) return;
    if (this.role === 'host') {
      this.publishRoomAd(true);
      this.sendRoomMsg({ type: 'host_closed', senderId: this.localId });
    } else {
      this.sendRoomMsg({ type: 'peer_leave', senderId: this.localId });
    }
    this.closed = true;
    if (this.adTimer) window.clearInterval(this.adTimer);
    if (this.syncTimer) window.clearInterval(this.syncTimer);
    if (this.joinRetryTimer) window.clearInterval(this.joinRetryTimer);
    this.adTimer = null;
    this.syncTimer = null;
    this.joinRetryTimer = null;
    this.client?.close();
    this.client = null;
  }
}
