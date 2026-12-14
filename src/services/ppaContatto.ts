import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { GateStatus, PpaConfig, PpaDeviceSummary, TransportMode } from '../types/devices';

const PPA_AUTH_URL = 'https://auth.ppacontatto.com.br/login/password';
const PPA_REFRESH_URL = 'https://auth.ppacontatto.com.br/token/renew';
const PPA_API_BASE = 'https://api.ppacontatto.com.br';
export const PPA_PULSE_DURATION_MS = 1000;

export const DEFAULT_PPA_CONFIG: PpaConfig = {
  email: import.meta.env.VITE_PPA_EMAIL ?? '',
  password: import.meta.env.VITE_PPA_PASSWORD ?? '',
  serial: import.meta.env.VITE_PPA_SERIAL ?? '',
};

const PPA_COMMON_HEADERS: Record<string, string> = {
  Accept: '*/*',
  'Content-Type': 'application/json',
  'User-Agent': 'Contatto/1 CFNetwork/3826.500.131 Darwin/24.5.0',
};

interface PpaLoginResponse {
  accessToken?: string;
  refreshToken?: string;
  token?: string;
  data?: { accessToken?: string; refreshToken?: string; token?: string };
}

interface PpaRawDevice {
  serial?: string;
  id?: string;
  name?: string;
  online?: boolean;
}

interface PpaReportEntry {
  target?: string;
}

interface PpaTokenCache {
  accessToken: string;
  refreshToken: string;
  email: string;
  issuedAt: number;
}

let ppaTokenCache: PpaTokenCache | null = null;

async function ppaHttpRaw(
  method: 'GET' | 'POST',
  url: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<{ status: number; text: string; data: unknown }> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method,
      url,
      headers,
      data: body,
      connectTimeout: 5000,
      readTimeout: 6000,
    });
    const text =
      typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? {});
    return { status: res.status, text, data: res.data };
  }

  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? (JSON.parse(text) as unknown) : {};
  } catch {
    parsed = text;
  }
  return { status: res.status, text, data: parsed };
}

function isTokenExpired(status: number, bodyText: string): boolean {
  if (status === 401 || status === 400) return true;
  if (status === 500) {
    const lower = bodyText.toLowerCase();
    return lower.includes('tokenexpirederror') || lower.includes('jwt expired');
  }
  return false;
}

export async function loginPpaContatto(config: PpaConfig, force = false): Promise<string> {
  if (!config.email.trim() || !config.password.trim()) {
    throw new Error('Informe e-mail e senha da conta PPA Contatto.');
  }

  if (
    !force &&
    ppaTokenCache &&
    ppaTokenCache.email === config.email &&
    Date.now() - ppaTokenCache.issuedAt < 25 * 60_000
  ) {
    return ppaTokenCache.accessToken;
  }

  const res = await ppaHttpRaw('POST', PPA_AUTH_URL, PPA_COMMON_HEADERS, {
    email: config.email.trim(),
    password: config.password,
  });

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Falha no login PPA (HTTP ${res.status}).`);
  }

  const payload = res.data as PpaLoginResponse;
  const accessToken =
    payload.accessToken ?? payload.token ?? payload.data?.accessToken ?? payload.data?.token;
  const refreshToken = payload.refreshToken ?? payload.data?.refreshToken ?? '';

  if (!accessToken) {
    throw new Error('Token de acesso PPA não retornado.');
  }

  ppaTokenCache = {
    accessToken,
    refreshToken,
    email: config.email,
    issuedAt: Date.now(),
  };
  return accessToken;
}

async function refreshOrLoginPpa(config: PpaConfig): Promise<string> {
  if (ppaTokenCache?.refreshToken && ppaTokenCache.email === config.email) {
    const res = await ppaHttpRaw('POST', PPA_REFRESH_URL, PPA_COMMON_HEADERS, {
      refreshToken: ppaTokenCache.refreshToken,
    });
    if (res.status >= 200 && res.status < 300) {
      const payload = res.data as PpaLoginResponse;
      const accessToken = payload.accessToken ?? payload.token;
      if (accessToken) {
        ppaTokenCache = {
          accessToken,
          refreshToken: payload.refreshToken ?? ppaTokenCache.refreshToken,
          email: config.email,
          issuedAt: Date.now(),
        };
        return accessToken;
      }
    }
  }
  return loginPpaContatto(config, true);
}

async function ppaAuthorizedRequest(
  method: 'GET' | 'POST',
  url: string,
  config: PpaConfig,
  body?: unknown,
): Promise<{ status: number; text: string; data: unknown }> {
  let token = await loginPpaContatto(config);
  let res = await ppaHttpRaw(
    method,
    url,
    { ...PPA_COMMON_HEADERS, Authorization: `Bearer ${token}` },
    body,
  );

  if (isTokenExpired(res.status, res.text)) {
    token = await refreshOrLoginPpa(config);
    res = await ppaHttpRaw(
      method,
      url,
      { ...PPA_COMMON_HEADERS, Authorization: `Bearer ${token}` },
      body,
    );
  }

  return res;
}

export async function listPpaDevices(config: PpaConfig): Promise<PpaDeviceSummary[]> {
  const res = await ppaAuthorizedRequest('GET', `${PPA_API_BASE}/devices`, config);
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Erro ao listar portões PPA (HTTP ${res.status}).`);
  }

  const raw = res.data as PpaRawDevice[] | { devices?: PpaRawDevice[] };
  const list = Array.isArray(raw) ? raw : (raw.devices ?? []);
  return list
    .map((item) => ({
      serial: item.serial ?? item.id ?? '',
      name: item.name ?? 'Portão PPA',
      online: item.online !== false,
    }))
    .filter((item) => item.serial.length > 0);
}

export async function fetchPpaGateStatus(
  config: PpaConfig,
  mode: TransportMode,
): Promise<GateStatus | null> {
  if (mode === 'mock' || !config.email.trim() || !config.password.trim() || !config.serial.trim()) {
    return null;
  }

  try {
    const serial = encodeURIComponent(config.serial.trim());
    const res = await ppaAuthorizedRequest(
      'GET',
      `${PPA_API_BASE}/device/${serial}/reports?page=0&total=10`,
      config,
    );
    if (res.status < 200 || res.status >= 300) return null;

    const list = Array.isArray(res.data) ? (res.data as PpaReportEntry[]) : [];
    for (const report of list) {
      const target = (report.target ?? '').toLowerCase();
      if (target.startsWith('gate:')) {
        const val = target.slice(5).trim();
        if (val.includes('open') || val.includes('aberto')) return 'open';
        if (val.includes('close') || val.includes('fechado')) return 'closed';
      }
    }
    return null;
  } catch {
    return null;
  }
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
    const serial = encodeURIComponent(config.serial.trim());
    const res = await ppaAuthorizedRequest(
      'POST',
      `${PPA_API_BASE}/device/hardware/${serial}`,
      config,
      { hardware: 'gate' },
    );

    if (res.status < 200 || res.status >= 300) {
      return { ok: false, simulated: false, error: `Falha ao acionar portão (HTTP ${res.status}).` };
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
