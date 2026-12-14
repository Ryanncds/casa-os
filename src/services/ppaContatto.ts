import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { PpaConfig, PpaDeviceSummary, TransportMode } from '../types/devices';

const PPA_AUTH_URL = 'https://auth.ppacontatto.com.br/login/password';
const PPA_API_BASE = 'https://api.ppacontatto.com.br';
export const PPA_PULSE_DURATION_MS = 1000;

export const DEFAULT_PPA_CONFIG: PpaConfig = {
  email: import.meta.env.VITE_PPA_EMAIL ?? '',
  password: import.meta.env.VITE_PPA_PASSWORD ?? '',
  serial: import.meta.env.VITE_PPA_SERIAL ?? '',
};

interface PpaLoginResponse {
  token?: string;
  accessToken?: string;
  data?: { token?: string };
}

interface PpaRawDevice {
  serial?: string;
  id?: string;
  name?: string;
  online?: boolean;
}

interface PpaTokenCache {
  token: string;
  email: string;
  issuedAt: number;
}

let ppaTokenCache: PpaTokenCache | null = null;

async function ppaHttp<T>(
  method: 'GET' | 'POST',
  url: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<{ status: number; data: T }> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method,
      url,
      headers,
      data: body,
      connectTimeout: 4000,
      readTimeout: 5000,
    });
    return { status: res.status, data: res.data as T };
  }

  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed: T;
  try {
    parsed = (text ? JSON.parse(text) : {}) as T;
  } catch {
    parsed = {} as T;
  }
  return { status: res.status, data: parsed };
}

export async function loginPpaContatto(config: PpaConfig): Promise<string> {
  if (!config.email.trim() || !config.password.trim()) {
    throw new Error('E-mail e senha PPA Contatto não configurados.');
  }

  if (
    ppaTokenCache &&
    ppaTokenCache.email === config.email &&
    Date.now() - ppaTokenCache.issuedAt < 25 * 60_000
  ) {
    return ppaTokenCache.token;
  }

  const res = await ppaHttp<PpaLoginResponse>(
    'POST',
    PPA_AUTH_URL,
    { 'Content-Type': 'application/json' },
    {
      email: config.email.trim(),
      password: config.password,
    },
  );

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`PPA Auth HTTP ${res.status}`);
  }

  const token = res.data.token ?? res.data.accessToken ?? res.data.data?.token;
  if (!token) {
    throw new Error('Token PPA não retornado pela API.');
  }

  ppaTokenCache = {
    token,
    email: config.email,
    issuedAt: Date.now(),
  };
  return token;
}

export async function listPpaDevices(config: PpaConfig): Promise<PpaDeviceSummary[]> {
  const token = await loginPpaContatto(config);
  const res = await ppaHttp<PpaRawDevice[] | { devices?: PpaRawDevice[] }>(
    'GET',
    `${PPA_API_BASE}/devices`,
    {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  );

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`PPA Devices HTTP ${res.status}`);
  }

  const list = Array.isArray(res.data) ? res.data : (res.data.devices ?? []);
  return list.map((item) => ({
    serial: item.serial ?? item.id ?? '',
    name: item.name ?? 'Portão PPA',
    online: item.online !== false,
  }));
}

export async function triggerPpaGatePulse(
  config: PpaConfig,
  mode: TransportMode,
): Promise<{ ok: boolean; simulated: boolean; error?: string }> {
  if (mode === 'mock' || !config.email.trim() || !config.password.trim() || !config.serial.trim()) {
    await new Promise((resolve) => setTimeout(resolve, PPA_PULSE_DURATION_MS));
    return { ok: true, simulated: true };
  }

  try {
    const token = await loginPpaContatto(config);
    const serial = encodeURIComponent(config.serial.trim());
    const res = await ppaHttp<Record<string, unknown>>(
      'POST',
      `${PPA_API_BASE}/device/hardware/${serial}`,
      {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      {
        command: 'pulse',
        duration: PPA_PULSE_DURATION_MS,
      },
    );

    if (res.status < 200 || res.status >= 300) {
      return { ok: false, simulated: false, error: `PPA Hardware HTTP ${res.status}` };
    }
    return { ok: true, simulated: false };
  } catch (err) {
    return {
      ok: false,
      simulated: false,
      error: err instanceof Error ? err.message : 'Erro ao acionar portão PPA.',
    };
  }
}
