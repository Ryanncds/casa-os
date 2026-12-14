import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Bluetooth,
  BluetoothConnected,
  ChevronDown,
  Power,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  BleDeviceInfo,
  BleLogEntry,
  BleProtocolId,
  BleScannedDevice,
  BleZoneSlot,
  IllumiBleConfig,
  RgbColor,
  TransportMode,
} from '../types/devices';
import {
  BLE_PROTOCOLS,
  connectBleSlot,
  connectNativeBleById,
  disconnectBleSlot,
  getConnectedBleSlots,
  isBleSupported,
  selectBleCharacteristic,
  sendBlePower,
  sendBleRgb,
  sendBleWhite,
  shortUuid,
  startSmartNativeBleScan,
  stopSmartNativeBleScan,
  subscribeBleLogs,
} from '../services/illumiBle';

interface BluetoothViewProps {
  transportMode: TransportMode;
  onChangeTransportMode: (mode: TransportMode) => void;
  bleConfig: IllumiBleConfig;
  onUpdateBleConfig: (patch: Partial<IllumiBleConfig>) => void;
  bleConnections: Record<BleZoneSlot, BleDeviceInfo | null>;
  poolOn: boolean;
  onQuickPoolColor: (color: RgbColor, on: boolean) => void;
  onQuickWhite: (kelvin: number) => void;
}

export function BluetoothView({
  transportMode,
  onChangeTransportMode,
  bleConfig,
  onUpdateBleConfig,
  bleConnections,
  poolOn,
  onQuickPoolColor,
  onQuickWhite,
}: BluetoothViewProps) {
  const isNative = Capacitor.isNativePlatform();
  const [connectingSlot, setConnectingSlot] = useState<BleZoneSlot | null>(null);
  const [scannerSlot, setScannerSlot] = useState<BleZoneSlot | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scannedDevices, setScannedDevices] = useState<BleScannedDevice[]>([]);
  const [hideNoise, setHideNoise] = useState(true);
  const [bleError, setBleError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [bleLogs, setBleLogs] = useState<readonly BleLogEntry[]>([]);

  const bleSupported = isBleSupported();

  useEffect(() => {
    const unsubLogs = subscribeBleLogs(setBleLogs);
    return () => {
      unsubLogs();
      void stopSmartNativeBleScan();
    };
  }, []);

  const startNativeScannerForSlot = async (slot: BleZoneSlot) => {
    setScannerSlot(slot);
    setScannedDevices([]);
    setScanning(true);
    setBleError(null);
    try {
      await startSmartNativeBleScan(
        (devices) => setScannedDevices(devices),
        () => setScanning(false),
      );
    } catch (err) {
      setScanning(false);
      setBleError(err instanceof Error ? err.message : 'Erro ao iniciar busca Bluetooth.');
    }
  };

  const handleStopScanner = () => {
    setScanning(false);
    void stopSmartNativeBleScan();
  };

  const handlePairButton = async (slot: BleZoneSlot) => {
    if (isNative) {
      await startNativeScannerForSlot(slot);
      return;
    }

    setConnectingSlot(slot);
    setBleError(null);
    try {
      const info = await connectBleSlot(slot, bleConfig.protocol);
      onUpdateBleConfig({
        protocol: info.protocol,
        ...(slot === 'pool'
          ? { lastPoolDeviceName: info.name, lastPoolDeviceId: info.id }
          : { lastWaterfallDeviceName: info.name, lastWaterfallDeviceId: info.id }),
      });
    } catch (err) {
      setBleError(err instanceof Error ? err.message : 'Falha ao conectar Bluetooth.');
    } finally {
      setConnectingSlot(null);
    }
  };

  const handleConnectScannedDevice = async (
    slot: BleZoneSlot,
    deviceId: string,
    deviceName: string,
  ) => {
    setConnectingSlot(slot);
    setScanning(false);
    setBleError(null);
    try {
      const info = await connectNativeBleById(slot, deviceId, deviceName, bleConfig.protocol);
      setScannerSlot(null);
      onUpdateBleConfig({
        protocol: info.protocol,
        ...(slot === 'pool'
          ? { lastPoolDeviceName: info.name, lastPoolDeviceId: info.id }
          : { lastWaterfallDeviceName: info.name, lastWaterfallDeviceId: info.id }),
      });
    } catch (err) {
      setBleError(err instanceof Error ? err.message : 'Falha ao conectar nesta controladora.');
    } finally {
      setConnectingSlot(null);
    }
  };

  const resolveTestSlots = (): BleZoneSlot[] => {
    if (transportMode === 'mock') return ['pool', 'waterfall'];
    const active = getConnectedBleSlots();
    return active.length > 0 ? active : ['pool'];
  };

  const handleQuickPower = async () => {
    const nextOn = !poolOn;
    onQuickPoolColor({ r: 0, g: 180, b: 255 }, nextOn);
    await sendBlePower({
      slots: resolveTestSlots(),
      on: nextOn,
      protocol: bleConfig.protocol,
      mode: transportMode,
    });
  };

  const handleQuickColor = async (color: RgbColor) => {
    onQuickPoolColor(color, true);
    await sendBleRgb({
      slots: resolveTestSlots(),
      r: color.r,
      g: color.g,
      b: color.b,
      brightness: 100,
      on: true,
      sendPowerFirst: true,
      protocol: bleConfig.protocol,
      mode: transportMode,
    });
  };

  const handleQuickWhiteTest = async () => {
    onQuickWhite(3000);
    await sendBleWhite({
      slots: resolveTestSlots(),
      kelvin: 3000,
      brightness: 100,
      on: true,
      sendPowerFirst: true,
      protocol: bleConfig.protocol,
      mode: transportMode,
    });
  };

  const filteredScanDevices = hideNoise
    ? scannedDevices.filter(
        (d) => d.alreadyConnected || d.isLikelyLed || (d.hasName && !d.isAppleBeacon),
      )
    : scannedDevices;

  const renderControllerPlate = (
    slot: BleZoneSlot,
    title: string,
    subtitle: string,
    lastName: string,
    lastId: string,
  ) => {
    const conn = bleConnections[slot];
    const busy = connectingSlot === slot;

    return (
      <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border"
              style={{
                borderColor: conn ? 'rgba(48, 209, 88, 0.36)' : 'var(--border-hairline)',
                backgroundColor: conn ? 'rgba(48, 209, 88, 0.12)' : 'var(--bg-elevated)',
                color: conn ? 'var(--accent-ok)' : 'var(--ink-secondary)',
              }}
            >
              {conn ? (
                <BluetoothConnected className="h-5 w-5" />
              ) : (
                <Bluetooth className="h-5 w-5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="type-section text-[var(--ink-primary)]">{title}</div>
              <div className="type-meta mt-0.5 truncate text-[var(--ink-secondary)]">
                {conn
                  ? conn.name
                  : lastName
                    ? `${subtitle} · Último: ${lastName}`
                    : subtitle}
              </div>
            </div>
          </div>

          {conn ? (
            <button
              type="button"
              onClick={() => void disconnectBleSlot(slot)}
              className="ios-tap touch-target shrink-0 rounded-[var(--radius-pill)] border border-[rgba(255,69,58,0.35)] bg-[rgba(255,69,58,0.12)] px-3.5 text-[12px] font-medium text-[var(--accent-danger)]"
            >
              Desconectar
            </button>
          ) : (
            <div className="flex shrink-0 items-center gap-1.5">
              {isNative && lastId && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleConnectScannedDevice(
                      slot,
                      lastId,
                      lastName || 'illumiHome BLE',
                    )
                  }
                  className="ios-tap touch-target rounded-[var(--radius-pill)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--ink-primary)] disabled:opacity-45"
                >
                  Reconectar
                </button>
              )}
              <button
                type="button"
                disabled={busy || !bleSupported}
                onClick={() => void handlePairButton(slot)}
                className="ios-tap touch-target rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-control)] px-4 text-[12.5px] font-medium text-[var(--ink-primary)] disabled:opacity-45"
              >
                {busy ? 'Conectando...' : 'Conectar'}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3.5 pb-2">
      {!bleSupported && (
        <div className="rounded-[var(--radius-tile)] border border-[rgba(255,77,0,0.35)] bg-[rgba(255,77,0,0.10)] p-3 text-[12px] text-[var(--ink-primary)]">
          Bluetooth direto requer o <strong>CasaOS.ipa</strong> no iPhone ou navegador com Web Bluetooth.
        </div>
      )}

      {bleError && (
        <div className="rounded-[var(--radius-tile)] border border-[rgba(255,69,58,0.35)] bg-[rgba(255,69,58,0.10)] p-3 text-[12px] text-[var(--accent-danger)]">
          {bleError}
        </div>
      )}

      {/* Controller Plates */}
      {renderControllerPlate(
        'pool',
        'Piscina',
        'Refletores 2×35W',
        bleConfig.lastPoolDeviceName,
        bleConfig.lastPoolDeviceId,
      )}
      {renderControllerPlate(
        'waterfall',
        'Cascata',
        'Fita LED 1m',
        bleConfig.lastWaterfallDeviceName,
        bleConfig.lastWaterfallDeviceId,
      )}

      {/* Smart In-App BLE Scanner (Native iOS) */}
      {isNative && scannerSlot && (
        <section className="rounded-[var(--radius-card)] border border-[var(--border-active)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="type-section text-[var(--ink-primary)]">
                Procurar LED · {scannerSlot === 'pool' ? 'Piscina' : 'Cascata'}
              </div>
              <p className="type-meta mt-0.5 text-[var(--ink-secondary)]">
                Feche o app illumiHome para a controladora aparecer livre.
              </p>
            </div>
            <button
              type="button"
              onClick={
                scanning
                  ? handleStopScanner
                  : () => void startNativeScannerForSlot(scannerSlot)
              }
              className="ios-tap touch-target flex shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-control)] px-3.5 text-[12px] font-medium text-[var(--ink-primary)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
              <span>{scanning ? 'Parar' : 'Buscar'}</span>
            </button>
          </div>

          <div className="mt-3 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setHideNoise((prev) => !prev)}
              className={`ios-tap min-h-[36px] rounded-[var(--radius-pill)] border px-3 text-[11px] font-medium ${
                hideNoise
                  ? 'border-[var(--border-active)] bg-[var(--bg-control)] text-[var(--ink-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--ink-secondary)]'
              }`}
            >
              {hideNoise ? 'Ocultando Unknown' : 'Mostrando todos'}
            </button>
            <button
              type="button"
              onClick={() => {
                handleStopScanner();
                setScannerSlot(null);
              }}
              className="type-mono min-h-[36px] px-2 text-[var(--ink-muted)]"
            >
              Fechar
            </button>
          </div>

          <div className="mt-3 flex max-h-[250px] flex-col gap-2 overflow-y-auto">
            {filteredScanDevices.length === 0 ? (
              <div className="rounded-[12px] border border-dashed border-[var(--border-hairline)] p-3 text-center text-[12px] text-[var(--ink-secondary)]">
                {scanning
                  ? 'Buscando controladoras próximas...'
                  : 'Nenhum LED encontrado. Toque em "Ocultando Unknown" para exibir todos.'}
              </div>
            ) : (
              filteredScanDevices.map((dev) => (
                <div
                  key={dev.deviceId}
                  className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="type-tile truncate text-[var(--ink-primary)]">
                        {dev.name}
                      </span>
                      {dev.alreadyConnected && (
                        <span className="type-mono shrink-0 rounded-[999px] bg-[rgba(0,180,255,0.16)] px-1.5 py-0.5 text-[#00B4FF]">
                          iOS
                        </span>
                      )}
                      {!dev.alreadyConnected && dev.isLikelyLed && (
                        <span className="type-mono shrink-0 rounded-[999px] bg-[rgba(48,209,88,0.16)] px-1.5 py-0.5 text-[#30D158]">
                          LED
                        </span>
                      )}
                    </div>
                    <div className="type-mono mt-0.5 truncate text-[var(--ink-muted)]">
                      {dev.rssi !== null ? `${dev.rssi} dBm` : 'N/D'}
                      {dev.uuids.length > 0 ? ` · ${dev.uuids.map(shortUuid).join(',')}` : ''}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={connectingSlot === scannerSlot}
                    onClick={() =>
                      void handleConnectScannedDevice(scannerSlot, dev.deviceId, dev.name)
                    }
                    className="ios-tap touch-target shrink-0 rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-control)] px-3.5 text-[12px] font-medium text-[var(--ink-primary)]"
                  >
                    Conectar
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* Quick Verification Strip */}
      <section className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="type-mono text-[var(--ink-secondary)]">Teste Rápido</span>
          <span className="type-mono text-[var(--ink-muted)]">
            {BLE_PROTOCOLS.find((p) => p.id === bleConfig.protocol)?.label}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => void handleQuickPower()}
            className="ios-tap touch-target flex items-center justify-center gap-1 rounded-[12px] border border-[var(--border-active)] bg-[var(--bg-control)] px-2 text-[11.5px] font-medium text-[var(--ink-primary)]"
          >
            <Power className="h-3.5 w-3.5" />
            <span>{poolOn ? 'OFF' : 'ON'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleQuickColor({ r: 255, g: 38, b: 38 })}
            className="ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11.5px] font-medium"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-[#FF2626]" />
            <span>Verm</span>
          </button>
          <button
            type="button"
            onClick={() => void handleQuickColor({ r: 0, g: 140, b: 255 })}
            className="ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11.5px] font-medium"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-[#008CFF]" />
            <span>Azul</span>
          </button>
          <button
            type="button"
            onClick={() => void handleQuickWhiteTest()}
            className="ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11.5px] font-medium"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-[#FFD6A6]" />
            <span>3000K</span>
          </button>
        </div>
      </section>

      {/* Collapsible Advanced Section (Protocol, GATT & Frame Log) */}
      <section className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <button
          type="button"
          onClick={() => setAdvancedOpen((prev) => !prev)}
          className="ios-tap touch-target flex w-full items-center justify-between px-4 py-3 text-left"
        >
          <span className="flex items-center gap-2 text-[13px] font-medium text-[var(--ink-secondary)]">
            <SlidersHorizontal className="h-4 w-4" />
            <span>Avançado · Protocolo & Diagnóstico</span>
          </span>
          <ChevronDown
            className="h-4 w-4 text-[var(--ink-muted)] transition-transform"
            style={{ transform: advancedOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}
          />
        </button>

        {advancedOpen && (
          <div className="flex flex-col gap-3 border-t border-[var(--border-hairline)] p-4">
            {/* Transport Mode */}
            <div className="grid grid-cols-2 gap-1.5 rounded-[12px] bg-[var(--bg-base)] p-1">
              <button
                type="button"
                onClick={() => onChangeTransportMode('ble')}
                className={`ios-tap touch-target rounded-[10px] text-[12px] font-medium ${
                  transportMode === 'ble'
                    ? 'border border-[var(--border-active)] bg-[var(--bg-elevated)] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                Bluetooth Real
              </button>
              <button
                type="button"
                onClick={() => onChangeTransportMode('mock')}
                className={`ios-tap touch-target rounded-[10px] text-[12px] font-medium ${
                  transportMode === 'mock'
                    ? 'border border-[var(--border-active)] bg-[var(--bg-elevated)] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                Simulação (Mock)
              </button>
            </div>

            {/* Protocol Switcher */}
            <div>
              <span className="type-mono text-[var(--ink-secondary)]">Protocolo BLE</span>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {BLE_PROTOCOLS.map((proto) => {
                  const active = bleConfig.protocol === proto.id;
                  return (
                    <button
                      key={proto.id}
                      type="button"
                      onClick={() => onUpdateBleConfig({ protocol: proto.id as BleProtocolId })}
                      className={`ios-tap touch-target rounded-[12px] border px-3 py-2 text-left ${
                        active
                          ? 'border-[var(--border-active)] bg-[var(--bg-control)] text-[var(--ink-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      <div className="type-tile">{proto.label}</div>
                      <div className="type-mono mt-0.5 text-[var(--ink-muted)]">
                        {proto.shortHint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Characteristic selectors if connected */}
            {(['pool', 'waterfall'] as const).map((slot) => {
              const conn = bleConnections[slot];
              if (!conn || conn.discoveredChars.length === 0) return null;
              return (
                <div key={slot}>
                  <span className="type-mono text-[var(--ink-secondary)]">
                    GATT · {slot === 'pool' ? 'Piscina' : 'Cascata'} ({conn.name})
                  </span>
                  <select
                    value={`${conn.serviceUuid}::${conn.writeCharUuid}`}
                    onChange={(e) => {
                      const [svc, chr] = e.target.value.split('::');
                      if (svc && chr) selectBleCharacteristic(slot, svc, chr);
                    }}
                    className="mt-1.5 min-h-[40px] w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 font-mono text-[11px] text-[var(--ink-primary)] focus:outline-none"
                  >
                    {conn.discoveredChars.map((ref) => (
                      <option
                        key={`${ref.serviceUuid}::${ref.charUuid}`}
                        value={`${ref.serviceUuid}::${ref.charUuid}`}
                      >
                        {ref.label}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}

            {/* Frame Telemetry Log */}
            {bleLogs.length > 0 && (
              <div className="flex flex-col gap-1 font-mono text-[10.5px]">
                <span className="type-mono mb-0.5 text-[var(--ink-secondary)]">
                  Últimos Frames Enviados
                </span>
                {bleLogs.slice(0, 6).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-base)] px-2.5 py-1.5"
                  >
                    <span className="truncate text-[var(--ink-primary)]">{entry.hexFrame}</span>
                    <span
                      className="shrink-0"
                      style={{ color: entry.ok ? 'var(--accent-ok)' : 'var(--accent-danger)' }}
                    >
                      {entry.ok ? `${entry.latencyMs}ms OK` : entry.note ?? 'ERRO'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
