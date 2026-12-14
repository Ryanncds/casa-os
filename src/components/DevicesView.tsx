import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Bluetooth,
  BluetoothConnected,
  ChevronDown,
  DoorOpen,
  Download,
  Lightbulb,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  BleDeviceInfo,
  BleLogEntry,
  BleProtocolId,
  BleScannedDevice,
  BleZoneSlot,
  HouseSwitchDevice,
  IllumiBleConfig,
  PpaConfig,
  PpaDeviceSummary,
  TransportMode,
  TuyaConfig,
  TuyaDiscoveredDevice,
} from '../types/devices';
import {
  BLE_PROTOCOLS,
  connectBleSlot,
  connectNativeBleById,
  disconnectBleSlot,
  isBleSupported,
  selectBleCharacteristic,
  shortUuid,
  startSmartNativeBleScan,
  stopSmartNativeBleScan,
  subscribeBleLogs,
} from '../services/illumiBle';
import { listPpaDevices } from '../services/ppaContatto';
import { listTuyaCloudDevices } from '../services/ekazaTuya';

interface DevicesViewProps {
  transportMode: TransportMode;
  onChangeTransportMode: (mode: TransportMode) => void;
  bleConfig: IllumiBleConfig;
  onUpdateBleConfig: (patch: Partial<IllumiBleConfig>) => void;
  bleConnections: Record<BleZoneSlot, BleDeviceInfo | null>;
  ppaConfig: PpaConfig;
  onUpdatePpaConfig: (patch: Partial<PpaConfig>) => void;
  onRefreshGateStatus: () => void;
  tuyaConfig: TuyaConfig;
  onUpdateTuyaConfig: (patch: Partial<TuyaConfig>) => void;
  switches: HouseSwitchDevice[];
  onAssignSwitchDevice: (switchId: string, tuyaDeviceId: string, dpCode?: string) => void;
}

const TUYA_REGIONS: readonly { label: string; url: string }[] = [
  { label: 'América (Brasil)', url: 'https://openapi.tuyaus.com' },
  { label: 'Europa', url: 'https://openapi.tuyaeu.com' },
  { label: 'China', url: 'https://openapi.tuyacn.com' },
];

export function DevicesView({
  transportMode,
  onChangeTransportMode,
  bleConfig,
  onUpdateBleConfig,
  bleConnections,
  ppaConfig,
  onUpdatePpaConfig,
  onRefreshGateStatus,
  tuyaConfig,
  onUpdateTuyaConfig,
  switches,
  onAssignSwitchDevice,
}: DevicesViewProps) {
  const isNative = Capacitor.isNativePlatform();
  const [connectingSlot, setConnectingSlot] = useState<BleZoneSlot | null>(null);
  const [scannerSlot, setScannerSlot] = useState<BleZoneSlot | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scannedDevices, setScannedDevices] = useState<BleScannedDevice[]>([]);
  const [hideNoise, setHideNoise] = useState(true);
  const [bleError, setBleError] = useState<string | null>(null);

  const [ppaLoading, setPpaLoading] = useState(false);
  const [ppaDevices, setPpaDevices] = useState<PpaDeviceSummary[]>([]);
  const [ppaFeedback, setPpaFeedback] = useState<string | null>(null);

  const [tuyaLoading, setTuyaLoading] = useState(false);
  const [tuyaImported, setTuyaImported] = useState<TuyaDiscoveredDevice[]>([]);
  const [tuyaFeedback, setTuyaFeedback] = useState<string | null>(null);

  const [diagnosticOpen, setDiagnosticOpen] = useState(false);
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
      setBleError(err instanceof Error ? err.message : 'Erro ao buscar Bluetooth.');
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
      setBleError(err instanceof Error ? err.message : 'Falha ao conectar.');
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
      setBleError(err instanceof Error ? err.message : 'Falha ao conectar.');
    } finally {
      setConnectingSlot(null);
    }
  };

  const handleConnectPpa = async () => {
    setPpaLoading(true);
    setPpaFeedback(null);
    try {
      const found = await listPpaDevices(ppaConfig);
      setPpaDevices(found);
      if (found.length > 0 && !ppaConfig.serial.trim()) {
        onUpdatePpaConfig({ serial: found[0].serial });
      }
      setPpaFeedback(
        found.length > 0
          ? `${found.length} portão encontrado e vinculado.`
          : 'Conta conectada, nenhum portão encontrado.',
      );
      onRefreshGateStatus();
    } catch (err) {
      setPpaFeedback(err instanceof Error ? err.message : 'Erro ao conectar conta PPA.');
    } finally {
      setPpaLoading(false);
    }
  };

  const handleImportTuya = async () => {
    setTuyaLoading(true);
    setTuyaFeedback(null);
    try {
      const devices = await listTuyaCloudDevices(tuyaConfig);
      setTuyaImported(devices);
      setTuyaFeedback(
        devices.length > 0
          ? `${devices.length} interruptores encontrados. Escolha cada um abaixo.`
          : 'Nenhum dispositivo encontrado neste projeto.',
      );
    } catch (err) {
      setTuyaFeedback(err instanceof Error ? err.message : 'Erro ao importar dispositivos.');
    } finally {
      setTuyaLoading(false);
    }
  };

  const filteredScanDevices = hideNoise
    ? scannedDevices.filter(
        (d) => d.alreadyConnected || d.isLikelyLed || (d.hasName && !d.isAppleBeacon),
      )
    : scannedDevices;

  const renderBleRow = (
    slot: BleZoneSlot,
    title: string,
    subtitle: string,
    lastName: string,
    lastId: string,
  ) => {
    const conn = bleConnections[slot];
    const busy = connectingSlot === slot;

    return (
      <div className="flex items-center justify-between gap-3 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            style={{
              backgroundColor: conn ? 'rgba(34, 197, 94, 0.16)' : 'var(--bg-control)',
              color: conn ? 'var(--accent-ok)' : 'var(--ink-secondary)',
            }}
          >
            {conn ? <BluetoothConnected className="h-4 w-4" /> : <Bluetooth className="h-4 w-4" />}
          </span>
          <div className="min-w-0">
            <div className="type-tile text-[var(--ink-primary)]">{title}</div>
            <div className="type-meta truncate text-[var(--ink-secondary)]">
              {conn ? conn.name : lastName ? `Último: ${lastName}` : subtitle}
            </div>
          </div>
        </div>

        {conn ? (
          <button
            type="button"
            onClick={() => void disconnectBleSlot(slot)}
            className="ios-tap touch-target shrink-0 rounded-[var(--radius-pill)] border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.10)] px-3.5 text-[12px] font-medium text-[var(--accent-danger)]"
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
                  void handleConnectScannedDevice(slot, lastId, lastName || 'illumiHome BLE')
                }
                className="ios-tap touch-target rounded-[var(--radius-pill)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--ink-primary)] disabled:opacity-45"
              >
                Reconectar
              </button>
            )}
            <button
              type="button"
              disabled={busy || !bleSupported}
              onClick={() => void handlePairButton(slot)}
              className="ios-tap touch-target rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-control)] px-3.5 text-[12px] font-medium text-[var(--ink-primary)] disabled:opacity-45"
            >
              {busy ? 'Conectando...' : 'Conectar'}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4 pb-2">
      {/* 1. LEDs Bluetooth */}
      <section className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3">
          <h2 className="type-section text-[var(--ink-primary)]">Iluminação da Piscina</h2>
          <p className="type-meta mt-0.5 text-[var(--ink-secondary)]">
            Conexão direta por Bluetooth
          </p>
        </div>

        {bleError && <p className="type-meta mb-3 text-[var(--accent-danger)]">{bleError}</p>}

        <div className="flex flex-col gap-2.5">
          {renderBleRow(
            'pool',
            'Piscina',
            'Não conectado',
            bleConfig.lastPoolDeviceName,
            bleConfig.lastPoolDeviceId,
          )}
          {renderBleRow(
            'waterfall',
            'Cascata',
            'Não conectado',
            bleConfig.lastWaterfallDeviceName,
            bleConfig.lastWaterfallDeviceId,
          )}
        </div>

        {/* Smart iOS BLE Scanner */}
        {isNative && scannerSlot && (
          <div className="mt-3 rounded-[16px] border border-[var(--border-active)] bg-[var(--bg-base)] p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="type-tile text-[var(--ink-primary)]">
                  Selecionar {scannerSlot === 'pool' ? 'Piscina' : 'Cascata'}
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
                className="ios-tap touch-target flex shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--ink-primary)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
                <span>{scanning ? 'Parar' : 'Buscar'}</span>
              </button>
            </div>

            <div className="mt-2.5 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setHideNoise((prev) => !prev)}
                className={`ios-tap min-h-[34px] rounded-[var(--radius-pill)] border px-3 text-[11.5px] font-medium ${
                  hideNoise
                    ? 'border-[var(--border-active)] bg-[var(--bg-control)] text-[var(--ink-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                }`}
              >
                {hideNoise ? 'Ocultando aparelhos sem nome' : 'Mostrando todos'}
              </button>
              <button
                type="button"
                onClick={() => {
                  handleStopScanner();
                  setScannerSlot(null);
                }}
                className="type-meta min-h-[34px] px-2 text-[var(--ink-muted)]"
              >
                Fechar
              </button>
            </div>

            <div className="mt-2.5 flex max-h-[220px] flex-col gap-2 overflow-y-auto">
              {filteredScanDevices.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-[var(--border-hairline)] p-3 text-center text-[12px] text-[var(--ink-secondary)]">
                  {scanning ? 'Buscando controladoras próximas...' : 'Nenhum dispositivo encontrado.'}
                </div>
              ) : (
                filteredScanDevices.map((dev) => (
                  <div
                    key={dev.deviceId}
                    className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="type-tile truncate text-[var(--ink-primary)]">
                          {dev.name}
                        </span>
                        {dev.isLikelyLed && (
                          <span className="rounded-full bg-[rgba(34,197,94,0.16)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent-ok)]">
                            LED
                          </span>
                        )}
                      </div>
                      <div className="type-meta mt-0.5 text-[var(--ink-muted)]">
                        {dev.rssi !== null ? `Sinal ${dev.rssi} dBm` : 'Sinal disponível'}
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
          </div>
        )}
      </section>

      {/* 2. Portão da Garagem (PPA Contatto) */}
      <section className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <DoorOpen className="h-4 w-4 text-[var(--ink-secondary)]" />
            <h2 className="type-section text-[var(--ink-primary)]">Portão PPA Contatto</h2>
          </div>
          <button
            type="button"
            onClick={() => void handleConnectPpa()}
            disabled={ppaLoading}
            className="ios-tap touch-target rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-control)] px-3.5 text-[12px] font-medium text-[var(--ink-primary)] disabled:opacity-50"
          >
            {ppaLoading ? 'Conectando...' : 'Buscar portão'}
          </button>
        </div>

        <div className="flex flex-col gap-2.5">
          <input
            type="email"
            placeholder="E-mail da conta PPA"
            value={ppaConfig.email}
            onChange={(e) => onUpdatePpaConfig({ email: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[13px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
          />
          <input
            type="password"
            placeholder="Senha"
            value={ppaConfig.password}
            onChange={(e) => onUpdatePpaConfig({ password: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[13px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
          />

          {ppaDevices.length > 0 ? (
            <select
              value={ppaConfig.serial}
              onChange={(e) => onUpdatePpaConfig({ serial: e.target.value })}
              className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[13px] text-[var(--ink-primary)] focus:outline-none"
            >
              {ppaDevices.map((d) => (
                <option key={d.serial} value={d.serial}>
                  {d.name} ({d.serial})
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              placeholder="Serial do portão (preenchido ao buscar)"
              value={ppaConfig.serial}
              onChange={(e) => onUpdatePpaConfig({ serial: e.target.value })}
              className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-[12.5px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
            />
          )}
        </div>

        {ppaFeedback && (
          <p className="type-meta mt-2.5 text-[var(--ink-secondary)]">{ppaFeedback}</p>
        )}
      </section>

      {/* 3. Interruptores Ekaza / Tuya */}
      <section className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Lightbulb className="h-4 w-4 text-[var(--accent-amber)]" />
            <h2 className="type-section text-[var(--ink-primary)]">Interruptores Ekaza</h2>
          </div>
          <button
            type="button"
            onClick={() => void handleImportTuya()}
            disabled={tuyaLoading}
            className="ios-tap touch-target flex shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-control)] px-3.5 text-[12px] font-medium text-[var(--ink-primary)] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{tuyaLoading ? 'Importando...' : 'Importar'}</span>
          </button>
        </div>

        <div className="flex flex-col gap-2.5">
          <select
            value={tuyaConfig.apiBase}
            onChange={(e) => onUpdateTuyaConfig({ apiBase: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[13px] text-[var(--ink-primary)] focus:outline-none"
            aria-label="Região da conta Ekaza"
          >
            {TUYA_REGIONS.map((region) => (
              <option key={region.url} value={region.url}>
                {region.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Client ID"
            value={tuyaConfig.clientId}
            onChange={(e) => onUpdateTuyaConfig({ clientId: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-[12px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
          />
          <input
            type="password"
            placeholder="Client Secret"
            value={tuyaConfig.clientSecret}
            onChange={(e) => onUpdateTuyaConfig({ clientSecret: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-[12px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
          />
        </div>

        {tuyaFeedback && (
          <p className="type-meta mt-2.5 text-[var(--ink-secondary)]">{tuyaFeedback}</p>
        )}

        <div className="mt-3 flex flex-col gap-2 border-t border-[var(--border-hairline)] pt-3">
          {switches.map((item) => (
            <div key={item.id} className="flex items-center gap-2">
              <span className="type-meta w-28 shrink-0 truncate text-[var(--ink-secondary)]">
                {item.name}
              </span>
              {tuyaImported.length > 0 ? (
                <select
                  value={item.tuyaDeviceId}
                  onChange={(e) => onAssignSwitchDevice(item.id, e.target.value)}
                  className="min-h-[40px] flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--ink-primary)] focus:outline-none"
                >
                  <option value="">Não vinculado</option>
                  {tuyaImported.map((dev) => (
                    <option key={dev.id} value={dev.id}>
                      {dev.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  placeholder="ID do dispositivo"
                  value={item.tuyaDeviceId}
                  onChange={(e) => onAssignSwitchDevice(item.id, e.target.value)}
                  className="min-h-[40px] flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 font-mono text-[11px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
                />
              )}
            </div>
          ))}
        </div>
      </section>

      {/* 4. Diagnóstico (Recolhido por padrão) */}
      <section className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <button
          type="button"
          onClick={() => setDiagnosticOpen((prev) => !prev)}
          className="ios-tap touch-target flex w-full items-center justify-between px-4 py-3 text-left"
        >
          <span className="flex items-center gap-2 text-[13px] font-medium text-[var(--ink-secondary)]">
            <SlidersHorizontal className="h-4 w-4" />
            <span>Diagnóstico</span>
          </span>
          <ChevronDown
            className="h-4 w-4 text-[var(--ink-muted)] transition-transform"
            style={{ transform: diagnosticOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}
          />
        </button>

        {diagnosticOpen && (
          <div className="flex flex-col gap-3 border-t border-[var(--border-hairline)] p-4">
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
                Modo Real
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
                Simulação
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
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
                    <div className="type-meta mt-0.5 text-[var(--ink-muted)]">{proto.shortHint}</div>
                  </button>
                );
              })}
            </div>

            {(['pool', 'waterfall'] as const).map((slot) => {
              const conn = bleConnections[slot];
              if (!conn || conn.discoveredChars.length === 0) return null;
              return (
                <div key={slot}>
                  <div className="type-meta mb-1 text-[var(--ink-secondary)]">
                    GATT · {slot === 'pool' ? 'Piscina' : 'Cascata'} ({conn.name})
                  </div>
                  <select
                    value={`${conn.serviceUuid}::${conn.writeCharUuid}`}
                    onChange={(e) => {
                      const [svc, chr] = e.target.value.split('::');
                      if (svc && chr) selectBleCharacteristic(slot, svc, chr);
                    }}
                    className="min-h-[40px] w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 font-mono text-[11px] text-[var(--ink-primary)] focus:outline-none"
                  >
                    {conn.discoveredChars.map((ref) => (
                      <option
                        key={`${ref.serviceUuid}::${ref.charUuid}`}
                        value={`${ref.serviceUuid}::${ref.charUuid}`}
                      >
                        {shortUuid(ref.serviceUuid)} → {shortUuid(ref.charUuid)}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}

            {bleLogs.length > 0 && (
              <div className="flex flex-col gap-1 font-mono text-[10.5px]">
                {bleLogs.slice(0, 5).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-base)] px-2.5 py-1.5"
                  >
                    <span className="truncate text-[var(--ink-primary)]">{entry.hexFrame}</span>
                    <span
                      className="shrink-0"
                      style={{ color: entry.ok ? 'var(--accent-ok)' : 'var(--accent-danger)' }}
                    >
                      {entry.ok ? `${entry.latencyMs}ms` : entry.note ?? 'Erro'}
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
