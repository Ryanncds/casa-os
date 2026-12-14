export type ThemeMode = 'dark' | 'light';

export type AppTab = 'home' | 'lights' | 'devices';

export type TransportMode = 'ble' | 'mock';

export type BleProtocolId = 'dmrrba-5a' | 'hilighting-55' | 'elk-bledom' | 'triones';

export type BleZoneSlot = 'pool' | 'waterfall';

export type ZoneTarget = 'all' | 'pool' | 'waterfall';

export type LightMode = 'color' | 'white' | 'effect';

export type LightControlTab = 'color' | 'white' | 'effect' | 'timer';

export type BleTimerRepeat = 'daily' | 'weekdays' | 'weekends' | 'once';

export interface BleTimerSchedule {
  id: string;
  hour: number;
  minute: number;
  action: 'on' | 'off';
  repeat: BleTimerRepeat;
  enabled: boolean;
}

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
  mode: LightMode;
  color: RgbColor;
  kelvin: number; // 1800..12000
  effectId: number; // 0..9
  effectSpeed: number; // 1..100
  brightness: number; // 1..100
}

export type HouseRoom = 'Tudo' | 'Piscina' | 'Cozinha' | 'Garagem' | 'Externo';

export type SwitchKind = 'filament' | 'motor' | 'ambient';

export interface HouseSwitchDevice {
  id: string;
  name: string;
  room: Exclude<HouseRoom, 'Tudo'>;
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

export interface TuyaDiscoveredDevice {
  id: string;
  name: string;
  category: string;
  online: boolean;
  switchCodes: string[];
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
