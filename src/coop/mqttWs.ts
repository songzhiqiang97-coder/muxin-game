/**
 * Lightweight, zero-dependency MQTT 3.1.1 over WebSocket (WSS) client.
 * Uses pure outbound TLS WebSockets (no UDP/STUN/NAT hole-punching needed!),
 * guaranteeing 100% connectivity across China mobile 4G/5G, symmetric NATs, and Wi-Fi.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeRemainingLength(len: number): number[] {
  const out: number[] = [];
  let x = len;
  do {
    let byte = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) byte |= 0x80;
    out.push(byte);
  } while (x > 0);
  return out;
}

function decodeRemainingLength(
  buf: Uint8Array,
  start: number
): { length: number; nextPos: number } | null {
  let multiplier = 1;
  let value = 0;
  let pos = start;
  let byte = 0;
  do {
    if (pos >= buf.length) return null;
    byte = buf[pos++];
    value += (byte & 127) * multiplier;
    multiplier *= 128;
    if (multiplier > 128 * 128 * 128 * 128) return null;
  } while ((byte & 128) !== 0);
  return { length: value, nextPos: pos };
}

function encodeUtf8String(str: string): Uint8Array {
  const bytes = textEncoder.encode(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function buildPacket(firstByte: number, bodyParts: Uint8Array[]): Uint8Array {
  const bodyLen = bodyParts.reduce((s, p) => s + p.length, 0);
  const remLen = encodeRemainingLength(bodyLen);
  const pkt = new Uint8Array(1 + remLen.length + bodyLen);
  pkt[0] = firstByte;
  pkt.set(remLen, 1);
  let offset = 1 + remLen.length;
  for (const part of bodyParts) {
    pkt.set(part, offset);
    offset += part.length;
  }
  return pkt;
}

export interface MqttWsCallbacks {
  onReady(): void;
  onMessage(topic: string, payload: string): void;
  onError(reason: string): void;
  onClose(): void;
}

export class MqttWsClient {
  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private packetId = 1;
  private closed = false;
  private ready = false;
  private cb: MqttWsCallbacks;

  constructor(url: string, clientId: string, cb: MqttWsCallbacks, timeoutMs = 8000) {
    this.cb = cb;
    try {
      const ws = new WebSocket(url, ['mqtt']);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      this.connectTimer = setTimeout(() => {
        if (!this.ready && !this.closed) {
          this.close();
          this.cb.onError('连接中继服务器超时');
        }
      }, timeoutMs);

      ws.onopen = () => {
        if (this.closed) return;
        const proto = encodeUtf8String('MQTT');
        const header = new Uint8Array([0x04, 0x02, 0x00, 0x1e]); // v3.1.1, cleanSession=1, keepAlive=30s
        const cid = encodeUtf8String(clientId);
        ws.send(buildPacket(0x10, [proto, header, cid]));
      };

      ws.onmessage = (ev) => {
        if (this.closed) return;
        if (ev.data instanceof ArrayBuffer) {
          this.handleBytes(new Uint8Array(ev.data));
        } else if (ev.data instanceof Blob) {
          void ev.data.arrayBuffer().then((ab) => {
            if (!this.closed) this.handleBytes(new Uint8Array(ab));
          });
        }
      };

      ws.onerror = () => {
        if (!this.closed) {
          this.cleanupTimers();
          this.cb.onError('WebSocket 通道连接失败');
        }
      };

      ws.onclose = () => {
        this.cleanupTimers();
        if (!this.closed) {
          this.closed = true;
          this.cb.onClose();
        }
      };
    } catch (err) {
      this.cb.onError(String(err));
    }
  }

  private cleanupTimers(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private handleBytes(buf: Uint8Array): void {
    let offset = 0;
    while (offset < buf.length) {
      const header = buf[offset];
      const pktType = header >> 4;
      const rem = decodeRemainingLength(buf, offset + 1);
      if (!rem) break;
      const bodyStart = rem.nextPos;
      const bodyEnd = bodyStart + rem.length;
      if (bodyEnd > buf.length) break;

      if (pktType === 2) {
        // CONNACK
        const returnCode = buf[bodyStart + 1];
        if (returnCode === 0) {
          this.ready = true;
          if (this.connectTimer) {
            clearTimeout(this.connectTimer);
            this.connectTimer = null;
          }
          this.pingTimer = setInterval(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
              this.ws.send(new Uint8Array([0xc0, 0x00])); // PINGREQ
            }
          }, 20000);
          this.cb.onReady();
        } else {
          this.cb.onError(`中继握手被拒 (code ${returnCode})`);
          this.close();
        }
      } else if (pktType === 3) {
        // PUBLISH
        const qos = (header >> 1) & 0x03;
        const topicLen = (buf[bodyStart] << 8) | buf[bodyStart + 1];
        const topicStart = bodyStart + 2;
        const topicEnd = topicStart + topicLen;
        const topic = textDecoder.decode(buf.subarray(topicStart, topicEnd));
        const payloadStart = qos > 0 ? topicEnd + 2 : topicEnd;
        const payload = textDecoder.decode(buf.subarray(payloadStart, bodyEnd));
        this.cb.onMessage(topic, payload);
      }

      offset = bodyEnd;
    }
  }

  public subscribe(topic: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const pid = this.packetId++;
    const pidBytes = new Uint8Array([(pid >> 8) & 0xff, pid & 0xff]);
    const topicBytes = encodeUtf8String(topic);
    const qosByte = new Uint8Array([0x00]);
    this.ws.send(buildPacket(0x82, [pidBytes, topicBytes, qosByte]));
  }

  public publish(topic: string, payload: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const topicBytes = encodeUtf8String(topic);
    const payloadBytes = textEncoder.encode(payload);
    this.ws.send(buildPacket(0x30, [topicBytes, payloadBytes]));
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    this.cleanupTimers();
    try {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(new Uint8Array([0xe0, 0x00])); // DISCONNECT
      }
      this.ws?.close();
    } catch {
      // ignore
    }
    this.ws = null;
  }
}
