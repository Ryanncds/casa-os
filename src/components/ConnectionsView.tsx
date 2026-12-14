import { useState } from 'react';
import { Bluetooth, CheckCircle2, ShieldCheck } from 'lucide-react';
import type {
  BleDeviceInfo,
  BleProtocolId,
  BleZoneSlot,
  HouseSwitchDevice,
  IllumiBleConfig,
  PpaConfig,
  TransportMode,
  TuyaConfig,
} from '../types/devices';
import {
  BLE_PROTOCOLS,
  connectBleSlot,
  disconnectBleSlot,
  isBleSupported,
  selectBleCharacteristic,
} from '../services/illumiBle';
import { listPpaDevices } from '../services/ppaContatto';

interface ConnectionsViewProps {
  transportMode: TransportMode;
  onChangeTransportMode: (mode: TransportMode) => void;
  bleConfig: IllumiBleConfig;
  onUpdateBleConfig: (patch: Partial<IllumiBleConfig>) => void;
  bleConnections: Record<BleZoneSlot, BleDeviceInfo | null>;
  tuyaConfig: TuyaConfig;
  onUpdateTuyaConfig: (patch: Partial<TuyaConfig>) => void;
  ppaConfig: PpaConfig;
  onUpdatePpaConfig: (patch: Partial<PpaConfig>) => void;
  switches: HouseSwitchDevice[];
  onUpdateSwitchDeviceId: (switchId: string, tuyaDeviceId: string) => void;
}

export function ConnectionsView({
  transportMode,
  onChangeTransportMode,
  bleConfig,
  onUpdateBleConfig,
  bleConnections,
  tuyaConfig,
  onUpdateTuyaConfig,
  ppaConfig,
  onUpdatePpaConfig,
  switches,
  onUpdateSwitchDeviceId,
}: ConnectionsViewProps) {
  const [connectingSlot, setConnectingSlot] = useState<BleZoneSlot | null>(null);
  const [bleError, setBleError] = useState<string | null>(null);
  const [ppaStatusText, setPpaStatusText] = useState<string | null>(null);
  const [testingPpa, setTestingPpa] = useState(false);

  const tuyaReady = Boolean(tuyaConfig.clientId.trim() && tuyaConfig.clientSecret.trim());
  const ppaReady = Boolean(ppaConfig.email.trim() && ppaConfig.password.trim() && ppaConfig.serial.trim());
  const bleReady = Boolean(bleConnections.pool || bleConnections.waterfall);
  const bleSupported = isBleSupported();

  const handleConnectSlot = async (slot: BleZoneSlot) => {
    setConnectingSlot(slot);
    setBleError(null);
    try {
      const info = await connectBleSlot(slot, bleConfig.protocol);
      onUpdateBleConfig({
        protocol: info.protocol,
        ...(slot === 'pool'
          ? { lastPoolDeviceName: info.name }
          : { lastWaterfallDeviceName: info.name }),
      });
    } catch (err) {
      setBleError(err instanceof Error ? err.message : 'Falha ao parear controlador BLE.');
    } finally {
      setConnectingSlot(null);
    }
  };

  const handleTestPpa = async () => {
    setTestingPpa(true);
    setPpaStatusText(null);
    try {
      const devices = await listPpaDevices(ppaConfig);
      if (devices.length > 0 && !ppaConfig.serial.trim()) {
        onUpdatePpaConfig({ serial: devices[0].serial });
      }
      setPpaStatusText(`${devices.length} controlador(es) encontrado(s).`);
    } catch (err) {
      setPpaStatusText(err instanceof Error ? err.message : 'Falha na autenticação PPA.');
    } finally {
      setTestingPpa(false);
    }
  };

  const renderBleSlotCard = (slot: BleZoneSlot, title: string, lastHint: string) => {
    const conn = bleConnections[slot];
    const busy = connectingSlot === slot;

    return (
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="type-tile text-[var(--ink-primary)]">{title}</div>
            <div className="type-meta mt-0.5 truncate text-[var(--ink-secondary)]">
              {conn ? conn.name : lastHint ? `Último: ${lastHint}` : 'Não pareado'}
            </div>
          </div>

          {conn ? (
            <button
              type="button"
              onClick={() => void disconnectBleSlot(slot)}
              className="ios-tap touch-target shrink-0 rounded-[var(--radius-pill)] border border-[rgba(255,69,58,0.35)] bg-[rgba(255,69,58,0.12)] px-3 text-[12px] font-medium text-[var(--accent-danger)]"
            >
              Desconectar
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || !bleSupported}
              onClick={() => void handleConnectSlot(slot)}
              className="ios-tap touch-target shrink-0 rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-control)] px-3.5 text-[12px] font-medium text-[var(--ink-primary)] disabled:opacity-45"
            >
              {busy ? 'Pareando...' : 'Parear'}
            </button>
          )}
        </div>

        {conn && conn.discoveredChars.length > 0 && (
          <div className="mt-2.5">
            <select
              value={`${conn.serviceUuid}::${conn.writeCharUuid}`}
              onChange={(e) => {
                const [svc, chr] = e.target.value.split('::');
                if (svc && chr) selectBleCharacteristic(slot, svc, chr);
              }}
              className="min-h-[38px] w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 font-mono text-[11px] text-[var(--ink-secondary)] focus:outline-none"
              aria-label={`Característica GATT ${title}`}
            >
              {conn.discoveredChars.map((ref) => (
                <option
                  key={`${ref.serviceUuid}::${ref.charUuid}`}
                  value={`${ref.serviceUuid}::${ref.charUuid}`}
                >
                  GATT {ref.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4 pb-2">
      {/* Status Overview */}
      <section className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="type-mono text-[var(--ink-secondary)]">Estado das Integrações</span>
          <ShieldCheck className="h-4 w-4 text-[var(--ink-secondary)]" />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2.5">
            <div className="type-mono text-[var(--ink-muted)]">illumiHome</div>
            <div
              className="type-meta mt-1 font-medium"
              style={{ color: bleReady ? 'var(--accent-ok)' : 'var(--accent-filament)' }}
            >
              {bleReady ? 'BLE Ativo' : 'Parear BLE'}
            </div>
          </div>
          <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2.5">
            <div className="type-mono text-[var(--ink-muted)]">Ekaza / Tuya</div>
            <div
              className="type-meta mt-1 font-medium"
              style={{ color: tuyaReady ? 'var(--accent-ok)' : 'var(--ink-secondary)' }}
            >
              {tuyaReady ? 'Credenciais OK' : 'Local'}
            </div>
          </div>
          <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2.5">
            <div className="type-mono text-[var(--ink-muted)]">PPA Contatto</div>
            <div
              className="type-meta mt-1 font-medium"
              style={{ color: ppaReady ? 'var(--accent-ok)' : 'var(--ink-secondary)' }}
            >
              {ppaReady ? 'Vinculado' : 'Local'}
            </div>
          </div>
        </div>
      </section>

      {/* illumiHome Bluetooth LE */}
      <section className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="type-section text-[var(--ink-primary)]">illumiHome Bluetooth (BLE)</h3>
            <p className="type-meta text-[var(--ink-secondary)]">
              Conexão direta GATT · 85ms throttle
            </p>
          </div>
          <Bluetooth className="h-4 w-4 text-[var(--accent-pool-hex)]" />
        </div>

        <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-[12px] bg-[var(--bg-base)] p-1">
          <button
            type="button"
            onClick={() => onChangeTransportMode('ble')}
            className={`ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[10px] text-[12px] font-medium ${
              transportMode === 'ble'
                ? 'border border-[var(--border-active)] bg-[var(--bg-elevated)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            <Bluetooth className="h-3.5 w-3.5" />
            <span>Bluetooth BLE</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTransportMode('mock')}
            className={`ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[10px] text-[12px] font-medium ${
              transportMode === 'mock'
                ? 'border border-[var(--border-active)] bg-[var(--bg-elevated)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Mock</span>
          </button>
        </div>

        {!bleSupported && (
          <p className="type-meta mb-3 rounded-[12px] border border-[rgba(245,166,35,0.3)] bg-[rgba(245,166,35,0.1)] p-2.5 text-[var(--accent-filament)]">
            Bluetooth Web indisponível neste navegador. Use Opera/Chrome no Windows ou o CasaOS.ipa no iPhone.
          </p>
        )}

        {bleError && <p className="type-meta mb-3 text-[var(--accent-danger)]">{bleError}</p>}

        <div className="flex flex-col gap-2.5">
          {renderBleSlotCard('pool', 'Piscina (2×35W)', bleConfig.lastPoolDeviceName)}
          {renderBleSlotCard('waterfall', 'Cascata (1m)', bleConfig.lastWaterfallDeviceName)}
        </div>

        <div className="mt-3">
          <span className="type-mono text-[var(--ink-secondary)]">Protocolo BLE illumiHome</span>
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
                  <div className="type-mono mt-0.5 text-[var(--ink-muted)]">{proto.shortHint}</div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* PPA Contatto Credentials */}
      <section className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="type-section text-[var(--ink-primary)]">PPA Contatto (Portão)</h3>
            <p className="type-meta text-[var(--ink-secondary)]">Pulso 1000ms · Armazenado localmente</p>
          </div>
          <button
            type="button"
            onClick={() => void handleTestPpa()}
            disabled={testingPpa}
            className="ios-tap touch-target rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-control)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-primary)]"
          >
            {testingPpa ? 'Validando...' : 'Testar'}
          </button>
        </div>

        <div className="flex flex-col gap-2.5">
          <input
            type="email"
            placeholder="E-mail PPA Contatto"
            value={ppaConfig.email}
            onChange={(e) => onUpdatePpaConfig({ email: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[13px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
          />
          <input
            type="password"
            placeholder="Senha PPA Contatto"
            value={ppaConfig.password}
            onChange={(e) => onUpdatePpaConfig({ password: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[13px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
          />
          <input
            type="text"
            placeholder="Serial do Hardware PPA"
            value={ppaConfig.serial}
            onChange={(e) => onUpdatePpaConfig({ serial: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-[13px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
          />
        </div>
        {ppaStatusText && (
          <p className="type-meta mt-2 text-[var(--ink-secondary)]">{ppaStatusText}</p>
        )}
      </section>

      {/* Ekaza / Tuya OpenAPI v2.0 */}
      <section className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <h3 className="type-section text-[var(--ink-primary)]">Ekaza / Tuya OpenAPI v2.0</h3>
        <p className="type-meta mb-3 text-[var(--ink-secondary)]">
          HMAC-SHA256 · Credenciais salvas apenas no aparelho
        </p>

        <div className="flex flex-col gap-2.5">
          <input
            type="url"
            placeholder="https://openapi.tuyaus.com"
            value={tuyaConfig.apiBase}
            onChange={(e) => onUpdateTuyaConfig({ apiBase: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-[12px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
          />
          <input
            type="text"
            placeholder="Tuya Client ID"
            value={tuyaConfig.clientId}
            onChange={(e) => onUpdateTuyaConfig({ clientId: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-[12px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
          />
          <input
            type="password"
            placeholder="Tuya Client Secret"
            value={tuyaConfig.clientSecret}
            onChange={(e) => onUpdateTuyaConfig({ clientSecret: e.target.value })}
            className="min-h-[44px] w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-[12px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
          />
        </div>

        <div className="mt-3 border-t border-[var(--border-hairline)] pt-3">
          <span className="type-mono text-[var(--ink-secondary)]">IDs dos Interruptores</span>
          <div className="mt-2 flex flex-col gap-2">
            {switches.map((item) => (
              <div key={item.id} className="flex items-center gap-2">
                <span className="type-meta w-36 shrink-0 truncate text-[var(--ink-secondary)]">
                  {item.name}
                </span>
                <input
                  type="text"
                  placeholder="tuya_device_id"
                  value={item.tuyaDeviceId}
                  onChange={(e) => onUpdateSwitchDeviceId(item.id, e.target.value)}
                  className="min-h-[38px] flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 font-mono text-[11px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
