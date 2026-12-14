import { Capacitor } from '@capacitor/core';
import {
  BleClient,
  type BleDevice,
  type BleService,
  type ScanResult,
} from '@capacitor-community/bluetooth-le';
import type {
  BleCharacteristicRef,
  BleDeviceInfo,
  BleLogEntry,
  BleProtocolId,
  BleScannedDevice,
  BleZoneSlot,
  IllumiBleConfig,
  TransportMode,
} from '../types/devices';
import { clampByte, formatHexBytes, scaleRgbByBrightness } from './magicHome';

export const BLE_THROTTLE_MS = 85;
const MULTI_FRAME_PACE_MS = 45;
const MAX_LOG_ENTRIES = 12;

export const DEFAULT_ILLUMI_BLE_CONFIG: IllumiBleConfig = {
  syncZones: true,
  protocol: 'dmrrba-5a',
  lastPoolDeviceName: '',
  lastPoolDeviceId: '',
  lastWaterfallDeviceName: '',
  lastWaterfallDeviceId: '',
};

export interface BleProtocolMeta {
  id: BleProtocolId;
  label: string;
  shortHint: string;
}

export const BLE_PROTOCOLS: readonly BleProtocolMeta[] = [
  { id: 'dmrrba-5a', label: 'illumiHome (5A)', shortHint: '5A 07 01 · DMRRBA-007' },
  { id: 'hilighting-55', label: 'HiLighting (55)', shortHint: '55 07 01 · 6E400002' },
  { id: 'elk-bledom', label: 'ELK-BLEDOM (7E)', shortHint: '7E 07 05 · FFF0/FFF3' },
  { id: 'triones', label: 'Triones (56)', shortHint: '56 RR GG BB · FFE5' },
];

export const KNOWN_LED_SERVICE_UUIDS: readonly string[] = [
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ae00-0000-1000-8000-00805f9b34fb',
  '0000ffe5-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ffd5-0000-1000-8000-00805f9b34fb',
  '0000ffff-0000-1000-8000-00805f9b34fb',
  '0000ffb0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
];

const KNOWN_LED_SHORT_SERVICES = new Set([
  '6e400001',
  'fff0',
  'ae30',
  'ae00',
  'ffe5',
  'ffe0',
  'ffd5',
  'ffff',
  'ffb0',
  'ff00',
]);

const LED_NAME_KEYWORDS: readonly string[] = [
  'dmrrba',
  'illumi',
  'elk',
  'bledom',
  'triones',
  'led',
  'magic',
  'qhm',
  'melk',
  'lotus',
  'rgb',
  'pool',
  'lamp',
  'light',
  'zengge',
  'bj_led',
  'ihome',
  'strip',
  'ble',
];

const PREFERRED_WRITE_CHAR_SHORTS: readonly string[] = [
  '6e400002',
  'fff3',
  'ae01',
  'ae02',
  'ffe9',
  'ffd9',
  'ff01',
  'ff02',
  'ffe1',
  'ffb2',
];

interface WebBluetoothCharacteristicProperties {
  write: boolean;
  writeWithoutResponse: boolean;
}

interface WebBluetoothRemoteGATTCharacteristic {
  uuid: string;
  properties: WebBluetoothCharacteristicProperties;
  writeValueWithResponse(value: BufferSource): Promise<void>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
}

interface WebBluetoothRemoteGATTService {
  uuid: string;
  getCharacteristics(): Promise<WebBluetoothRemoteGATTCharacteristic[]>;
}

interface WebBluetoothRemoteGATTServer {
  connected: boolean;
  connect(): Promise<WebBluetoothRemoteGATTServer>;
  disconnect(): void;
  getPrimaryServices(): Promise<WebBluetoothRemoteGATTService[]>;
}

interface WebBluetoothDevice {
  id: string;
  name?: string;
  gatt?: WebBluetoothRemoteGATTServer;
  addEventListener(type: 'gattserverdisconnected', listener: () => void): void;
  removeEventListener(type: 'gattserverdisconnected', listener: () => void): void;
}

interface WebBluetoothApi {
  requestDevice(options: {
    acceptAllDevices?: boolean;
    optionalServices?: readonly string[];
  }): Promise<WebBluetoothDevice>;
}

interface NavigatorWithBluetooth {
  bluetooth?: WebBluetoothApi;
}

interface CharWriteProps {
  write: boolean;
  writeWithoutResponse: boolean;
}

interface NativeBleConnection {
  kind: 'native';
  deviceId: string;
  charProps: Map<string, CharWriteProps>;
}

interface WebBleConnection {
  kind: 'web';
  device: WebBluetoothDevice;
  characteristics: Map<string, WebBluetoothRemoteGATTCharacteristic>;
  onDisconnect: () => void;
}

type ActiveBleBackend = NativeBleConnection | WebBleConnection;

interface QueuedFrameItem {
  bytes: number[];
  note: string | undefined;
}

interface SlotWriteQueue {
  inFlight: boolean;
  pendingFrames: QueuedFrameItem[];
}

const activeBackends: Record<BleZoneSlot, ActiveBleBackend | null> = {
  pool: null,
  waterfall: null,
};

const bleConnections: Record<BleZoneSlot, BleDeviceInfo | null> = {
  pool: null,
  waterfall: null,
};

const colorModeReady: Record<BleZoneSlot, boolean> = {
  pool: false,
  waterfall: false,
};

const slotQueues: Record<BleZoneSlot, SlotWriteQueue> = {
  pool: { inFlight: false, pendingFrames: [] },
  waterfall: { inFlight: false, pendingFrames: [] },
};

const logEntries: BleLogEntry[] = [];
const logListeners = new Set<(entries: readonly BleLogEntry[]) => void>();
const connectionListeners = new Set<
  (state: Record<BleZoneSlot, BleDeviceInfo | null>) => void
>();

let nativeInitialized = false;
let scanStopTimer: ReturnType<typeof setTimeout> | null = null;

export function sanitizeBleProtocol(value: unknown): BleProtocolId {
  if (
    value === 'dmrrba-5a' ||
    value === 'hilighting-55' ||
    value === 'elk-bledom' ||
    value === 'triones'
  ) {
    return value;
  }
  return 'dmrrba-5a';
}

export function shortUuid(uuid: string): string {
  const clean = uuid.toLowerCase();
  if (clean.startsWith('0000') && clean.endsWith('-0000-1000-8000-00805f9b34fb')) {
    return clean.slice(4, 8).toUpperCase();
  }
  return clean.slice(0, 8).toUpperCase();
}

function formatClockNow(): string {
  return new Date().toLocaleTimeString('pt-BR', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function emitLogs(): void {
  const snapshot = [...logEntries];
  logListeners.forEach((listener) => listener(snapshot));
}

function emitConnections(): void {
  const snapshot: Record<BleZoneSlot, BleDeviceInfo | null> = {
    pool: bleConnections.pool ? { ...bleConnections.pool } : null,
    waterfall: bleConnections.waterfall ? { ...bleConnections.waterfall } : null,
  };
  connectionListeners.forEach((listener) => listener(snapshot));
}

export function pushBleLog(entry: Omit<BleLogEntry, 'id' | 'timestamp'>): void {
  logEntries.unshift({
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: formatClockNow(),
  });
  if (logEntries.length > MAX_LOG_ENTRIES) {
    logEntries.length = MAX_LOG_ENTRIES;
  }
  emitLogs();
}

export function clearBleLogs(): void {
  logEntries.length = 0;
  emitLogs();
}

export function subscribeBleLogs(
  listener: (entries: readonly BleLogEntry[]) => void,
): () => void {
  logListeners.add(listener);
  listener([...logEntries]);
  return () => {
    logListeners.delete(listener);
  };
}

export function getBleConnections(): Record<BleZoneSlot, BleDeviceInfo | null> {
  return {
    pool: bleConnections.pool ? { ...bleConnections.pool } : null,
    waterfall: bleConnections.waterfall ? { ...bleConnections.waterfall } : null,
  };
}

export function getConnectedBleSlots(): BleZoneSlot[] {
  const slots: BleZoneSlot[] = [];
  if (bleConnections.pool) slots.push('pool');
  if (bleConnections.waterfall) slots.push('waterfall');
  return slots;
}

export function subscribeBleConnections(
  listener: (state: Record<BleZoneSlot, BleDeviceInfo | null>) => void,
): () => void {
  connectionListeners.add(listener);
  listener(getBleConnections());
  return () => {
    connectionListeners.delete(listener);
  };
}

export function isBleSupported(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as unknown as NavigatorWithBluetooth).bluetooth);
}

export function buildBlePowerFrame(protocol: BleProtocolId, on: boolean): number[] {
  switch (protocol) {
    case 'dmrrba-5a':
      return [0x5a, 0x01, 0x02, on ? 0x01 : 0x00];
    case 'hilighting-55':
      return [0x55, 0x01, 0x02, on ? 0x01 : 0x00];
    case 'elk-bledom':
      return on
        ? [0x7e, 0x04, 0x04, 0xf0, 0x00, 0x01, 0xff, 0x00, 0xef]
        : [0x7e, 0x04, 0x04, 0x00, 0x00, 0x00, 0xff, 0x00, 0xef];
    case 'triones':
      return on ? [0xcc, 0x23, 0x33] : [0xcc, 0x24, 0x33];
  }
}

export function buildBleColorModeFrame(protocol: BleProtocolId): number[] | null {
  if (protocol === 'dmrrba-5a') {
    return [0x5a, 0x02, 0x01, 0x02];
  }
  return null;
}

export function buildBleRgbFrame(
  protocol: BleProtocolId,
  r: number,
  g: number,
  b: number,
): number[] {
  const red = clampByte(r);
  const green = clampByte(g);
  const blue = clampByte(b);

  switch (protocol) {
    case 'dmrrba-5a':
      return [0x5a, 0x07, 0x01, red, green, blue];
    case 'hilighting-55':
      return [0x55, 0x07, 0x01, red, green, blue];
    case 'elk-bledom':
      return [0x7e, 0x07, 0x05, 0x03, red, green, blue, 0x10, 0xef];
    case 'triones':
      return [0x56, red, green, blue, 0x00, 0xf0, 0xaa];
  }
}

export function buildBleBrightnessFrame(
  protocol: BleProtocolId,
  brightnessPct: number,
): number[] | null {
  const clampedPct = Math.max(1, Math.min(100, brightnessPct));

  if (protocol === 'dmrrba-5a') {
    const level = Math.round((clampedPct / 100) * 4095);
    return [0x5a, 0x03, 0x01, level & 0xff, (level >> 8) & 0xff];
  }

  if (protocol === 'hilighting-55') {
    const level = Math.max(1, Math.min(15, Math.round((clampedPct / 100) * 15)));
    return [0x55, 0x03, 0x01, 0xff, level];
  }

  return null;
}

function pickBestCharacteristic(
  refs: readonly BleCharacteristicRef[],
  fallbackProtocol: BleProtocolId,
  deviceName?: string,
): { chosen: BleCharacteristicRef | null; detectedProtocol: BleProtocolId } {
  if (refs.length === 0) {
    return { chosen: null, detectedProtocol: fallbackProtocol };
  }

  let chosen = refs[0] ?? null;
  let bestScore = -1;

  for (const ref of refs) {
    const cShort = shortUuid(ref.charUuid).toLowerCase();
    const prefIndex = PREFERRED_WRITE_CHAR_SHORTS.findIndex((p) => cShort.startsWith(p));
    const score = prefIndex === -1 ? 0 : 100 - prefIndex;
    if (score > bestScore) {
      bestScore = score;
      chosen = ref;
    }
  }

  if (!chosen) {
    return { chosen: null, detectedProtocol: fallbackProtocol };
  }

  const lowerName = (deviceName ?? '').toLowerCase();
  const sShort = shortUuid(chosen.serviceUuid).toLowerCase();
  const cShort = shortUuid(chosen.charUuid).toLowerCase();

  let detectedProtocol: BleProtocolId = fallbackProtocol;
  if (lowerName.includes('dmrrba') || sShort === '6e400001' || cShort === '6e400002') {
    detectedProtocol = 'dmrrba-5a';
  } else if (sShort === 'ffd5' || sShort === 'ffe5' || cShort === 'ffd9' || cShort === 'ffe9') {
    detectedProtocol = 'triones';
  } else if (sShort === 'fff0' || cShort === 'fff3') {
    detectedProtocol = 'elk-bledom';
  }

  return { chosen, detectedProtocol };
}

function charKey(serviceUuid: string, charUuid: string): string {
  return `${serviceUuid.toLowerCase()}::${charUuid.toLowerCase()}`;
}

async function ensureNativeInitialized(): Promise<void> {
  if (!nativeInitialized) {
    await BleClient.initialize();
    nativeInitialized = true;
  }
}

function isLikelyLedDevice(name: string, uuids: readonly string[]): boolean {
  const lowerName = name.toLowerCase();
  if (LED_NAME_KEYWORDS.some((kw) => lowerName.includes(kw))) {
    return true;
  }
  return uuids.some((u) => KNOWN_LED_SHORT_SERVICES.has(shortUuid(u).toLowerCase()));
}

function isAppleManufacturerData(manufacturerData?: Record<string, DataView>): boolean {
  if (!manufacturerData) return false;
  return Object.keys(manufacturerData).some((key) => {
    const lower = key.toLowerCase();
    return lower === '76' || lower === '0x004c' || lower === '004c' || lower === '4c';
  });
}

function sortScannedDevices(list: BleScannedDevice[]): BleScannedDevice[] {
  return [...list].sort((a, b) => {
    if (a.alreadyConnected !== b.alreadyConnected) return a.alreadyConnected ? -1 : 1;
    if (a.isLikelyLed !== b.isLikelyLed) return a.isLikelyLed ? -1 : 1;
    if (a.hasName !== b.hasName) return a.hasName ? -1 : 1;
    const rssiA = a.rssi ?? -127;
    const rssiB = b.rssi ?? -127;
    return rssiB - rssiA;
  });
}

export async function stopSmartNativeBleScan(): Promise<void> {
  if (scanStopTimer) {
    clearTimeout(scanStopTimer);
    scanStopTimer = null;
  }
  if (!Capacitor.isNativePlatform()) return;
  try {
    await BleClient.stopLEScan();
  } catch {
    // Ignore if scan was not running
  }
}

export async function startSmartNativeBleScan(
  onUpdate: (devices: BleScannedDevice[]) => void,
  onFinished: () => void,
  durationMs = 9000,
): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    onFinished();
    return;
  }

  await stopSmartNativeBleScan();
  await ensureNativeInitialized();

  const discoveredMap = new Map<string, BleScannedDevice>();

  try {
    const connected: BleDevice[] = await BleClient.getConnectedDevices([...KNOWN_LED_SERVICE_UUIDS]);
    for (const dev of connected) {
      const rawName = (dev.name ?? '').trim();
      const uuids = Array.isArray(dev.uuids) ? dev.uuids : [];
      discoveredMap.set(dev.deviceId, {
        deviceId: dev.deviceId,
        name: rawName || 'Controladora LED (Conectada no iOS)',
        hasName: rawName.length > 0,
        rssi: -35,
        uuids,
        isLikelyLed: true,
        alreadyConnected: true,
        isAppleBeacon: false,
      });
    }
    if (discoveredMap.size > 0) {
      onUpdate(sortScannedDevices(Array.from(discoveredMap.values())));
    }
  } catch {
    // Continue to active scan
  }

  await BleClient.requestLEScan({ allowDuplicates: true }, (result: ScanResult) => {
    const dev = result.device;
    const existing = discoveredMap.get(dev.deviceId);
    const rawName = (result.localName ?? dev.name ?? existing?.name ?? '').trim();
    const hasName = rawName.length > 0 && rawName !== 'Dispositivo sem nome';
    const nextUuids = Array.from(
      new Set([...(existing?.uuids ?? []), ...(result.uuids ?? dev.uuids ?? [])]),
    );
    const rssi =
      typeof result.rssi === 'number' && result.rssi < 0 ? result.rssi : (existing?.rssi ?? null);
    const apple =
      (existing?.isAppleBeacon ?? false) || isAppleManufacturerData(result.manufacturerData);
    const likelyLed =
      (existing?.alreadyConnected ?? false) || isLikelyLedDevice(rawName, nextUuids);

    discoveredMap.set(dev.deviceId, {
      deviceId: dev.deviceId,
      name: hasName ? rawName : 'Dispositivo sem nome',
      hasName,
      rssi,
      uuids: nextUuids,
      isLikelyLed: likelyLed,
      alreadyConnected: existing?.alreadyConnected ?? false,
      isAppleBeacon: apple,
    });

    onUpdate(sortScannedDevices(Array.from(discoveredMap.values())));
  });

  scanStopTimer = setTimeout(() => {
    scanStopTimer = null;
    void stopSmartNativeBleScan().finally(onFinished);
  }, durationMs);
}

export async function disconnectBleSlot(slot: BleZoneSlot): Promise<void> {
  const backend = activeBackends[slot];
  const existingInfo = bleConnections[slot];
  activeBackends[slot] = null;
  bleConnections[slot] = null;
  colorModeReady[slot] = false;
  slotQueues[slot] = { inFlight: false, pendingFrames: [] };
  emitConnections();

  if (!backend) return;

  try {
    if (backend.kind === 'native') {
      await BleClient.disconnect(backend.deviceId);
    } else {
      backend.device.removeEventListener('gattserverdisconnected', backend.onDisconnect);
      if (backend.device.gatt?.connected) {
        backend.device.gatt.disconnect();
      }
    }
  } catch {
    // Ignore disconnect cleanup failure
  }

  if (existingInfo) {
    pushBleLog({
      target: existingInfo.name,
      charShort: shortUuid(existingInfo.writeCharUuid),
      hexFrame: 'DISCONNECT',
      latencyMs: 0,
      ok: true,
      transport: 'ble',
      note: slot === 'pool' ? 'Piscina desconectada' : 'Cascata desconectada',
    });
  }
}

export async function connectNativeBleById(
  slot: BleZoneSlot,
  deviceId: string,
  deviceName: string,
  preferredProtocol: BleProtocolId,
): Promise<BleDeviceInfo> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Conexão direta por ID só está disponível no app iOS.');
  }

  await stopSmartNativeBleScan();
  await disconnectBleSlot(slot);
  await ensureNativeInitialized();

  const start = performance.now();

  await BleClient.connect(deviceId, () => {
    activeBackends[slot] = null;
    bleConnections[slot] = null;
    colorModeReady[slot] = false;
    slotQueues[slot] = { inFlight: false, pendingFrames: [] };
    emitConnections();
    pushBleLog({
      target: deviceName || 'illumiHome BLE',
      charShort: '—',
      hexFrame: 'LINK LOST',
      latencyMs: 0,
      ok: false,
      transport: 'ble',
      note: 'Conexão BLE encerrada',
    });
  });

  const services: BleService[] = await BleClient.getServices(deviceId);
  const refs: BleCharacteristicRef[] = [];
  const charProps = new Map<string, CharWriteProps>();

  for (const svc of services) {
    for (const ch of svc.characteristics) {
      if (ch.properties.writeWithoutResponse || ch.properties.write) {
        const sShort = shortUuid(svc.uuid);
        const cShort = shortUuid(ch.uuid);
        refs.push({
          serviceUuid: svc.uuid,
          charUuid: ch.uuid,
          label: `${sShort} → ${cShort}`,
        });
        charProps.set(charKey(svc.uuid, ch.uuid), {
          write: ch.properties.write,
          writeWithoutResponse: ch.properties.writeWithoutResponse,
        });
      }
    }
  }

  const { chosen, detectedProtocol } = pickBestCharacteristic(refs, preferredProtocol, deviceName);
  if (!chosen) {
    await BleClient.disconnect(deviceId).catch(() => undefined);
    throw new Error(
      'Este dispositivo não expõe serviço de escrita LED. Tente outro item da lista.',
    );
  }

  activeBackends[slot] = {
    kind: 'native',
    deviceId,
    charProps,
  };
  colorModeReady[slot] = false;

  const cleanName =
    deviceName && deviceName !== 'Dispositivo sem nome'
      ? deviceName
      : `LED ${shortUuid(chosen.serviceUuid)}`;

  const info: BleDeviceInfo = {
    id: deviceId,
    name: cleanName,
    serviceUuid: chosen.serviceUuid,
    writeCharUuid: chosen.charUuid,
    discoveredChars: refs,
    protocol: detectedProtocol,
    connected: true,
  };

  bleConnections[slot] = info;
  emitConnections();

  pushBleLog({
    target: info.name,
    charShort: shortUuid(chosen.charUuid),
    hexFrame: `GATT ${chosen.label}`,
    latencyMs: Math.max(1, Math.round(performance.now() - start)),
    ok: true,
    transport: 'ble',
    note: `${refs.length} char(s) · ${detectedProtocol}`,
  });

  return info;
}

export async function connectBleSlot(
  slot: BleZoneSlot,
  preferredProtocol: BleProtocolId,
): Promise<BleDeviceInfo> {
  if (!isBleSupported()) {
    throw new Error(
      'Bluetooth Web indisponível neste navegador. Use Opera/Chrome ou o CasaOS.ipa no iPhone.',
    );
  }

  await disconnectBleSlot(slot);
  const start = performance.now();

  if (Capacitor.isNativePlatform()) {
    await ensureNativeInitialized();
    const picked = await BleClient.requestDevice({
      optionalServices: [...KNOWN_LED_SERVICE_UUIDS],
      displayMode: 'list',
    });
    return connectNativeBleById(
      slot,
      picked.deviceId,
      picked.name ?? `illumiHome (${picked.deviceId.slice(0, 6)})`,
      preferredProtocol,
    );
  }

  const bt = (navigator as unknown as NavigatorWithBluetooth).bluetooth;
  if (!bt) {
    throw new Error('navigator.bluetooth indisponível.');
  }

  const device = await bt.requestDevice({
    acceptAllDevices: true,
    optionalServices: KNOWN_LED_SERVICE_UUIDS,
  });

  if (!device.gatt) {
    throw new Error('Dispositivo BLE selecionado não expõe servidor GATT.');
  }

  const server = await device.gatt.connect();
  const primaryServices = await server.getPrimaryServices();
  const refs: BleCharacteristicRef[] = [];
  const charMap = new Map<string, WebBluetoothRemoteGATTCharacteristic>();

  for (const svc of primaryServices) {
    const chars = await svc.getCharacteristics();
    for (const ch of chars) {
      if (ch.properties.writeWithoutResponse || ch.properties.write) {
        const sShort = shortUuid(svc.uuid);
        const cShort = shortUuid(ch.uuid);
        refs.push({
          serviceUuid: svc.uuid,
          charUuid: ch.uuid,
          label: `${sShort} → ${cShort}`,
        });
        charMap.set(charKey(svc.uuid, ch.uuid), ch);
      }
    }
  }

  const { chosen, detectedProtocol } = pickBestCharacteristic(refs, preferredProtocol, device.name);
  if (!chosen) {
    server.disconnect();
    throw new Error(
      'Nenhuma característica de escrita encontrada. Verifique se este é o controlador LED illumiHome.',
    );
  }

  const onDisconnect = () => {
    activeBackends[slot] = null;
    bleConnections[slot] = null;
    colorModeReady[slot] = false;
    slotQueues[slot] = { inFlight: false, pendingFrames: [] };
    emitConnections();
    pushBleLog({
      target: device.name ?? 'illumiHome BLE',
      charShort: shortUuid(chosen.charUuid),
      hexFrame: 'LINK LOST',
      latencyMs: 0,
      ok: false,
      transport: 'ble',
      note: 'Conexão BLE encerrada',
    });
  };

  device.addEventListener('gattserverdisconnected', onDisconnect);

  activeBackends[slot] = {
    kind: 'web',
    device,
    characteristics: charMap,
    onDisconnect,
  };
  colorModeReady[slot] = false;

  const info: BleDeviceInfo = {
    id: device.id,
    name: device.name ?? 'illumiHome BLE',
    serviceUuid: chosen.serviceUuid,
    writeCharUuid: chosen.charUuid,
    discoveredChars: refs,
    protocol: detectedProtocol,
    connected: true,
  };

  bleConnections[slot] = info;
  emitConnections();

  pushBleLog({
    target: info.name,
    charShort: shortUuid(chosen.charUuid),
    hexFrame: `GATT ${chosen.label}`,
    latencyMs: Math.max(1, Math.round(performance.now() - start)),
    ok: true,
    transport: 'ble',
    note: `${refs.length} char(s) · ${detectedProtocol}`,
  });

  return info;
}

export function selectBleCharacteristic(
  slot: BleZoneSlot,
  serviceUuid: string,
  charUuid: string,
): void {
  const current = bleConnections[slot];
  if (!current) return;
  bleConnections[slot] = {
    ...current,
    serviceUuid,
    writeCharUuid: charUuid,
  };
  emitConnections();
  pushBleLog({
    target: current.name,
    charShort: shortUuid(charUuid),
    hexFrame: `CHAR ${shortUuid(serviceUuid)} → ${shortUuid(charUuid)}`,
    latencyMs: 1,
    ok: true,
    transport: 'ble',
    note: 'Característica alterada',
  });
}

async function writeRawBleBytes(
  slot: BleZoneSlot,
  bytes: readonly number[],
  note?: string,
): Promise<boolean> {
  const backend = activeBackends[slot];
  const info = bleConnections[slot];
  const hexFrame = formatHexBytes(bytes);

  if (!backend || !info) {
    return false;
  }

  const start = performance.now();
  const payload = new Uint8Array(bytes);
  const cShort = shortUuid(info.writeCharUuid);

  try {
    if (backend.kind === 'native') {
      const view = new DataView(payload.buffer);
      const props = backend.charProps.get(charKey(info.serviceUuid, info.writeCharUuid));
      const preferWithResponse = props ? props.write : true;

      if (preferWithResponse) {
        try {
          await BleClient.write(backend.deviceId, info.serviceUuid, info.writeCharUuid, view);
        } catch {
          await BleClient.writeWithoutResponse(
            backend.deviceId,
            info.serviceUuid,
            info.writeCharUuid,
            view,
          );
        }
      } else {
        await BleClient.writeWithoutResponse(
          backend.deviceId,
          info.serviceUuid,
          info.writeCharUuid,
          view,
        );
      }
    } else {
      const ch = backend.characteristics.get(charKey(info.serviceUuid, info.writeCharUuid));
      if (!ch) {
        throw new Error('Característica GATT não encontrada.');
      }
      if (ch.properties.write) {
        await ch.writeValueWithResponse(payload);
      } else if (ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse) {
        await ch.writeValueWithoutResponse(payload);
      } else {
        await ch.writeValueWithResponse(payload);
      }
    }

    pushBleLog({
      target: info.name,
      charShort: cShort,
      hexFrame,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      ok: true,
      transport: 'ble',
      note,
    });
    return true;
  } catch (err) {
    pushBleLog({
      target: info.name,
      charShort: cShort,
      hexFrame,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      ok: false,
      transport: 'ble',
      note: err instanceof Error ? err.message : 'Erro de escrita GATT',
    });
    return false;
  }
}

async function enqueueSerializedFrames(
  slot: BleZoneSlot,
  frames: readonly QueuedFrameItem[],
): Promise<void> {
  if (frames.length === 0) return;
  const queue = slotQueues[slot];

  // Replace any backlog with the latest sequence to stay responsive during drags
  queue.pendingFrames = [...frames];
  if (queue.inFlight) return;

  queue.inFlight = true;
  try {
    while (queue.pendingFrames.length > 0) {
      const next = queue.pendingFrames.shift();
      if (!next) break;
      await writeRawBleBytes(slot, next.bytes, next.note);
      if (queue.pendingFrames.length > 0) {
        await new Promise((resolve) => setTimeout(resolve, MULTI_FRAME_PACE_MS));
      }
    }
  } finally {
    queue.inFlight = false;
  }
}

export async function sendBlePower(params: {
  slots: readonly BleZoneSlot[];
  on: boolean;
  protocol: BleProtocolId;
  mode: TransportMode;
}): Promise<void> {
  const bytes = buildBlePowerFrame(params.protocol, params.on);
  const hexFrame = formatHexBytes(bytes);

  if (params.mode === 'mock') {
    params.slots.forEach((slot) => {
      pushBleLog({
        target: slot === 'pool' ? 'mock-piscina' : 'mock-cascata',
        charShort: 'MOCK',
        hexFrame,
        latencyMs: 9,
        ok: true,
        transport: 'mock',
        note: `${params.protocol} · ${params.on ? 'ON' : 'OFF'}`,
      });
    });
    return;
  }

  await Promise.all(
    params.slots.map(async (slot) => {
      if (!params.on) {
        colorModeReady[slot] = false;
      }
      if (!bleConnections[slot]) {
        pushBleLog({
          target: slot === 'pool' ? 'Piscina (offline)' : 'Cascata (offline)',
          charShort: '—',
          hexFrame,
          latencyMs: 0,
          ok: false,
          transport: 'ble',
          note: 'Pareie o controlador BLE primeiro',
        });
        return;
      }
      await enqueueSerializedFrames(slot, [
        { bytes, note: `${params.protocol} · ${params.on ? 'ON' : 'OFF'}` },
      ]);
    }),
  );
}

export async function sendBleRgb(params: {
  slots: readonly BleZoneSlot[];
  r: number;
  g: number;
  b: number;
  brightness?: number;
  brightnessOnly?: boolean;
  on: boolean;
  sendPowerFirst?: boolean;
  protocol: BleProtocolId;
  mode: TransportMode;
}): Promise<void> {
  if (!params.on) {
    await sendBlePower({
      slots: params.slots,
      on: false,
      protocol: params.protocol,
      mode: params.mode,
    });
    return;
  }

  const brightness = params.brightness ?? 100;
  const nativeBrightnessProtocol =
    params.protocol === 'dmrrba-5a' || params.protocol === 'hilighting-55';
  const effectiveRgb = nativeBrightnessProtocol
    ? { r: clampByte(params.r), g: clampByte(params.g), b: clampByte(params.b) }
    : scaleRgbByBrightness({ r: params.r, g: params.g, b: params.b }, brightness);

  const rgbBytes = buildBleRgbFrame(
    params.protocol,
    effectiveRgb.r,
    effectiveRgb.g,
    effectiveRgb.b,
  );
  const brightBytes = buildBleBrightnessFrame(params.protocol, brightness);

  if (params.mode === 'mock') {
    const previewBytes = params.brightnessOnly && brightBytes ? brightBytes : rgbBytes;
    const hexFrame = formatHexBytes(previewBytes);
    params.slots.forEach((slot) => {
      pushBleLog({
        target: slot === 'pool' ? 'mock-piscina' : 'mock-cascata',
        charShort: 'MOCK',
        hexFrame,
        latencyMs: 11,
        ok: true,
        transport: 'mock',
        note: `${params.protocol} · ${params.brightnessOnly && brightBytes ? `Brilho ${brightness}%` : 'RGB'}`,
      });
    });
    return;
  }

  await Promise.all(
    params.slots.map(async (slot) => {
      if (!bleConnections[slot]) {
        pushBleLog({
          target: slot === 'pool' ? 'Piscina (offline)' : 'Cascata (offline)',
          charShort: '—',
          hexFrame: formatHexBytes(rgbBytes),
          latencyMs: 0,
          ok: false,
          transport: 'ble',
          note: 'Pareie o controlador BLE primeiro',
        });
        return;
      }

      const frames: QueuedFrameItem[] = [];

      if (params.sendPowerFirst || !colorModeReady[slot]) {
        if (params.sendPowerFirst) {
          frames.push({
            bytes: buildBlePowerFrame(params.protocol, true),
            note: `${params.protocol} · ON`,
          });
        }
        const modeFrame = buildBleColorModeFrame(params.protocol);
        if (modeFrame) {
          frames.push({
            bytes: modeFrame,
            note: `${params.protocol} · Modo RGB`,
          });
        }
        colorModeReady[slot] = true;
      }

      if (params.brightnessOnly && brightBytes) {
        frames.push({
          bytes: brightBytes,
          note: `${params.protocol} · Brilho ${brightness}%`,
        });
      } else {
        frames.push({
          bytes: rgbBytes,
          note: `${params.protocol} · RGB`,
        });
        if (params.sendPowerFirst && brightBytes && brightness < 100) {
          frames.push({
            bytes: brightBytes,
            note: `${params.protocol} · Brilho ${brightness}%`,
          });
        }
      }

      await enqueueSerializedFrames(slot, frames);
    }),
  );
}

interface QueuedBleSync {
  slots: BleZoneSlot[];
  r: number;
  g: number;
  b: number;
  brightness?: number;
  brightnessOnly?: boolean;
  on: boolean;
  sendPowerFirst?: boolean;
  protocol: BleProtocolId;
  mode: TransportMode;
}

interface ThrottleSlot {
  lastSentAt: number;
  lastSignature: string;
  timer: ReturnType<typeof setTimeout> | null;
  pending: QueuedBleSync | null;
}

const throttleSlots = new Map<string, ThrottleSlot>();

function buildSignature(payload: QueuedBleSync): string {
  const slotsKey = [...payload.slots].sort().join(',');
  return `${payload.mode}|${payload.protocol}|${slotsKey}|${payload.on ? '1' : '0'}|${payload.r},${payload.g},${payload.b}|${payload.brightness ?? 100}|${payload.brightnessOnly ? 'B' : 'C'}`;
}

export function queueThrottledBleSync(slotKey: string, payload: QueuedBleSync): void {
  const normalized: QueuedBleSync = {
    ...payload,
    r: clampByte(payload.r),
    g: clampByte(payload.g),
    b: clampByte(payload.b),
  };
  const signature = buildSignature(normalized);

  let slot = throttleSlots.get(slotKey);
  if (!slot) {
    slot = {
      lastSentAt: 0,
      lastSignature: '',
      timer: null,
      pending: null,
    };
    throttleSlots.set(slotKey, slot);
  }

  if (signature === slot.lastSignature && slot.pending === null) {
    return;
  }

  const now = performance.now();
  const elapsed = now - slot.lastSentAt;

  const dispatch = (item: QueuedBleSync, itemSig: string) => {
    const active = throttleSlots.get(slotKey);
    if (!active) return;
    active.lastSentAt = performance.now();
    active.lastSignature = itemSig;
    active.pending = null;
    void sendBleRgb(item);
  };

  if (elapsed >= BLE_THROTTLE_MS && slot.timer === null) {
    dispatch(normalized, signature);
    return;
  }

  slot.pending = normalized;
  if (slot.timer === null) {
    const waitMs = Math.max(10, BLE_THROTTLE_MS - elapsed);
    slot.timer = setTimeout(() => {
      const active = throttleSlots.get(slotKey);
      if (!active) return;
      active.timer = null;
      const pending = active.pending;
      if (!pending) return;
      const pendingSig = buildSignature(pending);
      if (pendingSig !== active.lastSignature) {
        dispatch(pending, pendingSig);
      } else {
        active.pending = null;
      }
    }, waitMs);
  }
}
