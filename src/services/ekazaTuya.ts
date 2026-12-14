import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type {
  HouseSwitchDevice,
  TransportMode,
  TuyaConfig,
  TuyaDiscoveredDevice,
} from '../types/devices';

export const DEFAULT_TUYA_CONFIG: TuyaConfig = {
  apiBase: import.meta.env.VITE_TUYA_API_BASE ?? 'https://openapi.tuyaus.com',
  clientId: import.meta.env.VITE_TUYA_CLIENT_ID ?? '',
  clientSecret: import.meta.env.VITE_TUYA_CLIENT_SECRET ?? '',
};

export const DEFAULT_HOUSE_SWITCHES: HouseSwitchDevice[] = [
  {
    id: 'pendentes-pergolado',
    name: 'Pergolado',
    room: 'Piscina',
    kind: 'filament',
    on: false,
    tuyaDeviceId: '',
    dpCode: 'switch_1',
  },
  {
    id: 'postes-balizadores',
    name: 'Balizadores',
    room: 'Externo',
    kind: 'filament',
    on: false,
    tuyaDeviceId: '',
    dpCode: 'switch_1',
  },
  {
    id: 'motor-cascata',
    name: 'Motor Cascata',
    room: 'Piscina',
    kind: 'motor',
    on: false,
    tuyaDeviceId: '',
    dpCode: 'switch_1',
  },
  {
    id: 'bomba-piscina',
    name: 'Bomba Piscina',
    room: 'Piscina',
    kind: 'motor',
    on: false,
    tuyaDeviceId: '',
    dpCode: 'switch_2',
  },
  {
    id: 'luz-cozinha',
    name: 'Cozinha',
    room: 'Cozinha',
    kind: 'ambient',
    on: false,
    tuyaDeviceId: '',
    dpCode: 'switch_1',
  },
  {
    id: 'luz-garagem',
    name: 'Garagem',
    room: 'Garagem',
    kind: 'ambient',
    on: false,
    tuyaDeviceId: '',
    dpCode: 'switch_1',
  },
  {
    id: 'luminarias-externas',
    name: 'Luminárias',
    room: 'Externo',
    kind: 'filament',
    on: false,
    tuyaDeviceId: '',
    dpCode: 'switch_1',
  },
];

interface TuyaTokenCache {
  accessToken: string;
  expiresAt: number;
  clientId: string;
}

interface TuyaApiResponse<T> {
  success: boolean;
  code?: number;
  msg?: string;
  result?: T;
}

interface TuyaTokenResult {
  access_token: string;
  expire_time: number;
}

interface TuyaRawDevice {
  id?: string;
  name?: string;
  customName?: string;
  category?: string;
  isOnline?: boolean;
}

interface TuyaStatusItem {
  code?: string;
  value?: unknown;
}

let cachedToken: TuyaTokenCache | null = null;

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(message: string): Promise<string> {
  const encoded = new TextEncoder().encode(message);
  const hash = await crypto.subtle.digest('SHA-256', encoded);
  return toHex(hash);
}

async function hmacSha256UpperHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return toHex(signature).toUpperCase();
}

async function buildTuyaHeaders(params: {
  method: 'GET' | 'POST';
  pathAndQuery: string;
  bodyString: string;
  config: TuyaConfig;
  accessToken?: string;
}): Promise<Record<string, string>> {
  const t = Date.now().toString();
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const contentSha256 = await sha256Hex(params.bodyString);
  const stringToSign = [params.method, contentSha256, '', params.pathAndQuery].join('\n');
  const signPayload = `${params.config.clientId}${params.accessToken ?? ''}${t}${nonce}${stringToSign}`;
  const sign = await hmacSha256UpperHex(params.config.clientSecret, signPayload);

  const headers: Record<string, string> = {
    client_id: params.config.clientId,
    t,
    nonce,
    sign_method: 'HMAC-SHA256',
    sign,
  };

  if (params.accessToken) {
    headers.access_token = params.accessToken;
  }
  if (params.bodyString.length > 0) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function tuyaRequest<T>(
  method: 'GET' | 'POST',
  apiBase: string,
  pathAndQuery: string,
  headers: Record<string, string>,
  bodyObject?: unknown,
): Promise<TuyaApiResponse<T>> {
  const url = `${apiBase.replace(/\/+$/, '')}${pathAndQuery}`;
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method,
      url,
      headers,
      data: bodyObject,
      connectTimeout: 5000,
      readTimeout: 6000,
    });
    return res.data as TuyaApiResponse<T>;
  }

  const res = await fetch(url, {
    method,
    headers,
    body: bodyObject !== undefined ? JSON.stringify(bodyObject) : undefined,
  });
  return (await res.json()) as TuyaApiResponse<T>;
}

export async function getTuyaAccessToken(config: TuyaConfig): Promise<string> {
  if (!config.clientId.trim() || !config.clientSecret.trim()) {
    throw new Error('Informe Client ID e Client Secret da conta Tuya/Ekaza.');
  }

  if (
    cachedToken &&
    cachedToken.clientId === config.clientId &&
    Date.now() < cachedToken.expiresAt - 60_000
  ) {
    return cachedToken.accessToken;
  }

  const path = '/v1.0/token?grant_type=1';
  const headers = await buildTuyaHeaders({
    method: 'GET',
    pathAndQuery: path,
    bodyString: '',
    config,
  });

  const data = await tuyaRequest<TuyaTokenResult>('GET', config.apiBase, path, headers);
  if (!data.success || !data.result?.access_token) {
    throw new Error(data.msg ?? 'Falha ao autenticar na Tuya.');
  }

  cachedToken = {
    accessToken: data.result.access_token,
    expiresAt: Date.now() + data.result.expire_time * 1000,
    clientId: config.clientId,
  };

  return cachedToken.accessToken;
}

export async function listTuyaCloudDevices(config: TuyaConfig): Promise<TuyaDiscoveredDevice[]> {
  const token = await getTuyaAccessToken(config);
  const path = '/v2.0/cloud/thing/device?page_size=20';
  const headers = await buildTuyaHeaders({
    method: 'GET',
    pathAndQuery: path,
    bodyString: '',
    config,
    accessToken: token,
  });

  const res = await tuyaRequest<TuyaRawDevice[]>('GET', config.apiBase, path, headers);
  if (!res.success || !Array.isArray(res.result)) {
    throw new Error(res.msg ?? 'Não foi possível importar dispositivos Ekaza.');
  }

  return res.result
    .filter((d): d is TuyaRawDevice & { id: string } => typeof d.id === 'string' && d.id.length > 0)
    .map((d) => ({
      id: d.id,
      name: (d.customName || d.name || 'Interruptor Ekaza').trim(),
      category: d.category ?? 'switch',
      online: d.isOnline !== false,
      switchCodes: ['switch_1', 'switch_2', 'switch_3', 'switch'],
    }));
}

export async function fetchEkazaSwitchState(
  device: HouseSwitchDevice,
  config: TuyaConfig,
): Promise<boolean | null> {
  if (!config.clientId.trim() || !config.clientSecret.trim() || !device.tuyaDeviceId.trim()) {
    return null;
  }

  try {
    const token = await getTuyaAccessToken(config);
    const path = `/v1.0/iot-03/devices/${encodeURIComponent(device.tuyaDeviceId.trim())}/status`;
    const headers = await buildTuyaHeaders({
      method: 'GET',
      pathAndQuery: path,
      bodyString: '',
      config,
      accessToken: token,
    });
    const res = await tuyaRequest<TuyaStatusItem[]>('GET', config.apiBase, path, headers);
    if (!res.success || !Array.isArray(res.result)) return null;

    const targetCode = device.dpCode || 'switch_1';
    const match = res.result.find((s) => s.code === targetCode) ?? res.result[0];
    return typeof match?.value === 'boolean' ? match.value : null;
  } catch {
    return null;
  }
}

export async function sendEkazaSwitchCommand(params: {
  device: HouseSwitchDevice;
  nextOn: boolean;
  config: TuyaConfig;
  mode: TransportMode;
}): Promise<{ ok: boolean; simulated: boolean; error?: string }> {
  const { device, nextOn, config, mode } = params;

  if (
    mode === 'mock' ||
    !config.clientId.trim() ||
    !config.clientSecret.trim() ||
    !device.tuyaDeviceId.trim()
  ) {
    return { ok: true, simulated: true };
  }

  try {
    const token = await getTuyaAccessToken(config);
    const path = `/v1.0/iot-03/devices/${encodeURIComponent(device.tuyaDeviceId.trim())}/commands`;
    const body = {
      commands: [{ code: device.dpCode || 'switch_1', value: nextOn }],
    };
    const bodyString = JSON.stringify(body);
    const headers = await buildTuyaHeaders({
      method: 'POST',
      pathAndQuery: path,
      bodyString,
      config,
      accessToken: token,
    });

    const response = await tuyaRequest<boolean>('POST', config.apiBase, path, headers, body);
    if (!response.success) {
      return { ok: false, simulated: false, error: response.msg ?? 'Comando rejeitado.' };
    }
    return { ok: true, simulated: false };
  } catch (err) {
    return {
      ok: false,
      simulated: false,
      error: err instanceof Error ? err.message : 'Erro de comunicação Ekaza.',
    };
  }
}
