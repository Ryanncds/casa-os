import net from 'node:net';
import dgram from 'node:dgram';
import type http from 'node:http';
import type { Connect, Plugin } from 'vite';

export type WifiProtocolKind = 'zengge-5577' | 'tuya-lan';

export interface DiscoveredDevice {
  ip: string;
  mac: string;
  model: string;
  protocol: WifiProtocolKind;
}

export interface TcpCommandResult {
  ip: string;
  ok: boolean;
  latencyMs: number;
  hexFrame: string;
  error?: string;
}

interface PowerRequestBody {
  ip?: unknown;
  on?: unknown;
}

interface RgbRequestBody {
  ip?: unknown;
  r?: unknown;
  g?: unknown;
  b?: unknown;
}

interface SyncRequestBody {
  ips?: unknown;
  r?: unknown;
  g?: unknown;
  b?: unknown;
  on?: unknown;
  sendPowerFirst?: unknown;
}

const MAGIC_HOME_TCP_PORT = 5577;
const MAGIC_HOME_UDP_PORT = 48899;
const TUYA_UDP_PORTS = [6666, 6667] as const;
const TCP_TIMEOUT_MS = 2500;
const UDP_DISCOVERY_MS = 1800;
const DISCOVERY_PAYLOAD = Buffer.from('HF-A11ASSISTHREAD', 'ascii');

const POWER_ON_FRAME = Uint8Array.from([0x71, 0x23, 0x0f, 0xa3]);
const POWER_OFF_FRAME = Uint8Array.from([0x71, 0x24, 0x0f, 0xa4]);

export function magicHomeChecksum(bytes: readonly number[]): number {
  return bytes.reduce((acc, b) => acc + b, 0) & 0xff;
}

function clampByte(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(255, Math.round(numeric)));
}

export function buildRgbFrame(r: unknown, g: unknown, b: unknown): Uint8Array {
  const red = clampByte(r);
  const green = clampByte(g);
  const blue = clampByte(b);
  const payload = [0x31, red, green, blue, 0x00, 0x00, 0x0f];
  const checksum = magicHomeChecksum(payload);
  return Uint8Array.from([...payload, checksum]);
}

export function formatHexFrame(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

function isValidIpv4(ip: string): boolean {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const n = Number(part);
    return n >= 0 && n <= 255;
  });
}

function sendTcpFrames(
  ip: string,
  frames: readonly Uint8Array[],
  timeoutMs = TCP_TIMEOUT_MS,
): Promise<TcpCommandResult> {
  const cleanIp = ip.trim();
  const hexFrame = frames.map((f) => formatHexFrame(f)).join(' | ');

  if (!isValidIpv4(cleanIp)) {
    return Promise.resolve({
      ip: cleanIp,
      ok: false,
      latencyMs: 0,
      hexFrame,
      error: 'Endereço IPv4 inválido.',
    });
  }

  return new Promise((resolve) => {
    const start = performance.now();
    const socket = new net.Socket();
    let settled = false;
    let breathingTimer: NodeJS.Timeout | null = null;

    const finish = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      if (breathingTimer) {
        clearTimeout(breathingTimer);
        breathingTimer = null;
      }
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      socket.removeAllListeners();
      socket.destroy();
      resolve(error ? { ip: cleanIp, ok, latencyMs, hexFrame, error } : { ip: cleanIp, ok, latencyMs, hexFrame });
    };

    socket.setNoDelay(true);
    socket.setTimeout(timeoutMs);

    socket.once('error', (err: Error) => {
      finish(false, err.message);
    });

    socket.once('timeout', () => {
      finish(false, `Timeout TCP (${timeoutMs}ms)`);
    });

    socket.connect({ host: cleanIp, port: MAGIC_HOME_TCP_PORT }, () => {
      const writeNext = (index: number) => {
        if (settled) return;
        const frame = frames[index];
        if (!frame) {
          socket.end(() => {
            finish(true);
          });
          return;
        }
        socket.write(Buffer.from(frame), (err?: Error | null) => {
          if (err) {
            finish(false, err.message);
            return;
          }
          if (index + 1 < frames.length) {
            breathingTimer = setTimeout(() => writeNext(index + 1), 15);
          } else {
            socket.end(() => {
              finish(true);
            });
          }
        });
      };

      writeNext(0);
    });
  });
}

function discoverMagicHome(timeoutMs = UDP_DISCOVERY_MS): Promise<DiscoveredDevice[]> {
  return new Promise((resolve) => {
    const byIp = new Map<string, DiscoveredDevice>();
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    let retryTimer: NodeJS.Timeout | null = null;
    let doneTimer: NodeJS.Timeout | null = null;
    let closed = false;

    const finalize = () => {
      if (closed) return;
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (doneTimer) clearTimeout(doneTimer);
      try {
        socket.close();
      } catch {
        // Ignore already-closed socket
      }
      resolve(Array.from(byIp.values()));
    };

    socket.on('error', () => {
      finalize();
    });

    socket.on('message', (msg: Buffer) => {
      const text = msg.toString('ascii').trim();
      if (!text || text === 'HF-A11ASSISTHREAD') return;
      const parts = text.split(',').map((s) => s.trim());
      const ip = parts[0] ?? '';
      if (!isValidIpv4(ip)) return;
      if (!byIp.has(ip)) {
        byIp.set(ip, {
          ip,
          mac: parts[1] ?? 'DESCONHECIDO',
          model: parts[2] ?? 'Zengge / MagicHome',
          protocol: 'zengge-5577',
        });
      }
    });

    socket.on('listening', () => {
      try {
        socket.setBroadcast(true);
        socket.send(DISCOVERY_PAYLOAD, MAGIC_HOME_UDP_PORT, '255.255.255.255');
        retryTimer = setTimeout(() => {
          if (!closed) {
            try {
              socket.send(DISCOVERY_PAYLOAD, MAGIC_HOME_UDP_PORT, '255.255.255.255');
            } catch {
              // Ignore broadcast retry failure
            }
          }
        }, 450);
      } catch {
        finalize();
      }
    });

    try {
      socket.bind(0);
    } catch {
      finalize();
      return;
    }

    doneTimer = setTimeout(finalize, timeoutMs);
  });
}

function parseTuyaBeaconJson(raw: Buffer, remoteIp: string): DiscoveredDevice | null {
  const text = raw.toString('utf8');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return isValidIpv4(remoteIp)
      ? { ip: remoteIp, mac: 'UDP-6666', model: 'Tuya / Ekaza Beacon', protocol: 'tuya-lan' }
      : null;
  }

  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      ip?: unknown;
      gwId?: unknown;
      productKey?: unknown;
    };
    const ip = typeof parsed.ip === 'string' && isValidIpv4(parsed.ip) ? parsed.ip : remoteIp;
    if (!isValidIpv4(ip)) return null;
    const gwId = typeof parsed.gwId === 'string' ? parsed.gwId : 'TUYA-LAN';
    const productKey = typeof parsed.productKey === 'string' ? parsed.productKey : 'Tuya Wi-Fi';
    return {
      ip,
      mac: gwId,
      model: productKey,
      protocol: 'tuya-lan',
    };
  } catch {
    return isValidIpv4(remoteIp)
      ? { ip: remoteIp, mac: 'UDP-6666', model: 'Tuya Wi-Fi (Encrypted)', protocol: 'tuya-lan' }
      : null;
  }
}

function listenTuyaPort(port: number, timeoutMs: number): Promise<DiscoveredDevice[]> {
  return new Promise((resolve) => {
    const byIp = new Map<string, DiscoveredDevice>();
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    let closed = false;
    let timer: NodeJS.Timeout | null = null;

    const finalize = () => {
      if (closed) return;
      closed = true;
      if (timer) clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // Ignore already-closed socket
      }
      resolve(Array.from(byIp.values()));
    };

    socket.on('error', () => {
      finalize();
    });

    socket.on('message', (msg: Buffer, rinfo) => {
      const device = parseTuyaBeaconJson(msg, rinfo.address);
      if (device && !byIp.has(device.ip)) {
        byIp.set(device.ip, device);
      }
    });

    try {
      socket.bind(port);
    } catch {
      finalize();
      return;
    }

    timer = setTimeout(finalize, timeoutMs);
  });
}

async function scanAllWifiDevices(timeoutMs = UDP_DISCOVERY_MS): Promise<DiscoveredDevice[]> {
  const [zenggeDevices, ...tuyaGroups] = await Promise.all([
    discoverMagicHome(timeoutMs),
    ...TUYA_UDP_PORTS.map((port) => listenTuyaPort(port, timeoutMs)),
  ]);

  const merged = new Map<string, DiscoveredDevice>();
  for (const device of zenggeDevices) {
    merged.set(device.ip, device);
  }
  for (const group of tuyaGroups) {
    for (const device of group) {
      if (!merged.has(device.ip)) {
        merged.set(device.ip, device);
      }
    }
  }
  return Array.from(merged.values());
}

function readJsonBody<T>(req: Connect.IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;

    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new Error('Payload too large'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({} as T);
        return;
      }
      try {
        resolve(JSON.parse(raw) as T);
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });

    req.on('error', (err: Error) => {
      reject(err);
    });
  });
}

function sendJson(res: http.ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.end(JSON.stringify(body));
}

function createMagicHomeMiddleware(): Connect.NextHandleFunction {
  return async (req, res, next) => {
    const urlPath = (req.url ?? '').split('?')[0];
    const isMagicHomeRoute = urlPath.startsWith('/api/magichome/');
    const isIllumiRoute = urlPath.startsWith('/api/illumihome/');
    if (!isMagicHomeRoute && !isIllumiRoute) {
      next();
      return;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.end();
      return;
    }

    const action = urlPath.replace(/^\/api\/(magichome|illumihome)\//, '');

    try {
      if (req.method === 'GET' && (action === 'discover' || action === 'scan')) {
        const devices = await scanAllWifiDevices();
        sendJson(res, 200, { devices });
        return;
      }

      if (req.method === 'POST' && action === 'power') {
        const body = await readJsonBody<PowerRequestBody>(req);
        const ip = typeof body.ip === 'string' ? body.ip : '';
        const on = Boolean(body.on);
        const frame = on ? POWER_ON_FRAME : POWER_OFF_FRAME;
        const result = await sendTcpFrames(ip, [frame]);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && action === 'rgb') {
        const body = await readJsonBody<RgbRequestBody>(req);
        const ip = typeof body.ip === 'string' ? body.ip : '';
        const frame = buildRgbFrame(body.r, body.g, body.b);
        const result = await sendTcpFrames(ip, [frame]);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && action === 'sync') {
        const body = await readJsonBody<SyncRequestBody>(req);
        const rawIps = Array.isArray(body.ips) ? body.ips : [];
        const ips = Array.from(
          new Set(
            rawIps
              .filter((item): item is string => typeof item === 'string')
              .map((item) => item.trim())
              .filter((item) => item.length > 0),
          ),
        );

        if (ips.length === 0) {
          sendJson(res, 400, { error: 'Nenhum IP Wi-Fi informado.', results: [] });
          return;
        }

        const on = body.on !== false;
        const sendPowerFirst = body.sendPowerFirst === true;
        const frames: Uint8Array[] = on
          ? sendPowerFirst
            ? [POWER_ON_FRAME, buildRgbFrame(body.r, body.g, body.b)]
            : [buildRgbFrame(body.r, body.g, body.b)]
          : [POWER_OFF_FRAME];

        const settled = await Promise.allSettled(ips.map((ip) => sendTcpFrames(ip, frames)));
        const results: TcpCommandResult[] = settled.map((entry, idx) => {
          if (entry.status === 'fulfilled') return entry.value;
          return {
            ip: ips[idx] ?? 'unknown',
            ok: false,
            latencyMs: 0,
            hexFrame: frames.map((f) => formatHexFrame(f)).join(' | '),
            error: entry.reason instanceof Error ? entry.reason.message : 'Erro TCP desconhecido',
          };
        });

        sendJson(res, 200, { results });
        return;
      }

      sendJson(res, 404, { error: 'Endpoint Wi-Fi LED não encontrado.' });
    } catch (err) {
      sendJson(res, 400, {
        error: err instanceof Error ? err.message : 'Erro ao processar requisição Wi-Fi.',
      });
    }
  };
}

export function magicHomePlugin(): Plugin {
  const middleware = createMagicHomeMiddleware();
  return {
    name: 'casa-os-lan-bridge',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
