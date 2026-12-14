export type ThemeMode = 'dark' | 'light';

export type AppTab = 'home' | 'pool' | 'connections';

export type TransportMode = 'ble' | 'mock';

export type BleProtocolId = 'elk-bledom' | 'hilighting-7e' | 'triones' | 'zengge-ble';

export type BleZoneSlot = 'pool' | 'waterfall';

export interface BleCharacteristicRef {
  serviceUuid: string;
  charUuid: string;
  label: string;
}

export interface BleScannedDevice {
  deviceId: string;
  name: string;
  hasName: boolean;
  rssi: number | null;
  uuids: string[];
  isLikelyLed: boolean;
  alreadyConnected: boolean;
  isAppleBeacon: boolean;
}

export interface BleDeviceInfo {
  id: string;
  name: string;
  serviceUuid: string;
  writeCharUuid: string;
  discoveredChars: BleCharacteristicRef[];
  protocol: BleProtocolId;
  connected: boolean;
}

export interface IllumiBleConfig {
  syncZones: boolean;
  protocol: BleProtocolId;
  lastPoolDeviceName: string;
  lastPoolDeviceId: string;
  lastWaterfallDeviceName: string;
  lastWaterfallDeviceId: string;
}

export interface BleLogEntry {
  id: string;
  timestamp: string;
  target: string;
  charShort: string;
  hexFrame: string;
  latencyMs: number;
  ok: boolean;
  transport: TransportMode;
  note?: string;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface PoolZoneState {
  on: boolean;
  color: RgbColor;
  brightness: number; // 10..100
}

export type HouseRoom = 'Todos' | 'Piscina' | 'Cozinha' | 'Garagem' | 'Luminárias';

export type SwitchKind = 'filament' | 'motor' | 'ambient';

export interface HouseSwitchDevice {
  id: string;
  name: string;
  subtitle: string;
  room: Exclude<HouseRoom, 'Todos'>;
  kind: SwitchKind;
  on: boolean;
  tuyaDeviceId: string;
  dpCode: string;
}

export interface TuyaConfig {
  apiBase: string;
  clientId: string;
  clientSecret: string;
}

export type GateStatus = 'closed' | 'pulsing' | 'open';

export interface PpaConfig {
  email: string;
  password: string;
  serial: string;
}

export interface PpaDeviceSummary {
  serial: string;
  name: string;
  online: boolean;
}
