import { DoorOpen, Droplets, LampCeiling, Lightbulb, Power, Waves } from 'lucide-react';
import type { GateStatus, HouseRoom, HouseSwitchDevice } from '../types/devices';

interface HouseSwitchesGridProps {
  switches: HouseSwitchDevice[];
  selectedRoom: HouseRoom;
  onSelectRoom: (room: HouseRoom) => void;
  onToggleSwitch: (deviceId: string) => void;
  gateStatus: GateStatus;
  gateConfigured: boolean;
  onTriggerGatePulse: () => void;
}

const ROOM_FILTERS: readonly HouseRoom[] = [
  'Todos',
  'Piscina',
  'Cozinha',
  'Garagem',
  'Luminárias',
];

function SwitchIcon({ device }: { device: HouseSwitchDevice }) {
  if (device.id === 'motor-cascata') return <Waves className="h-4 w-4" />;
  if (device.id === 'bomba-piscina') return <Droplets className="h-4 w-4" />;
  if (device.id === 'pendentes-pergolado') return <LampCeiling className="h-4 w-4" />;
  return <Lightbulb className="h-4 w-4" />;
}

export function HouseSwitchesGrid({
  switches,
  selectedRoom,
  onSelectRoom,
  onToggleSwitch,
  gateStatus,
  gateConfigured,
  onTriggerGatePulse,
}: HouseSwitchesGridProps) {
  const visibleSwitches =
    selectedRoom === 'Todos'
      ? switches
      : switches.filter((item) => item.room === selectedRoom);

  const gateLabel =
    gateStatus === 'pulsing'
      ? 'Pulso 1000ms ativo'
      : gateStatus === 'open'
        ? 'Aberto'
        : 'Fechado';

  return (
    <div className="flex flex-col gap-4">
      {/* PPA Contatto Gate Card */}
      <section
        className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
        aria-label="Controle do portão PPA Contatto"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border"
            style={{
              borderColor:
                gateStatus === 'pulsing'
                  ? 'var(--accent-filament)'
                  : gateStatus === 'open'
                    ? 'rgba(48, 209, 88, 0.4)'
                    : 'var(--border-hairline)',
              backgroundColor:
                gateStatus === 'pulsing'
                  ? 'rgba(245, 166, 35, 0.14)'
                  : gateStatus === 'open'
                    ? 'rgba(48, 209, 88, 0.14)'
                    : 'var(--bg-elevated)',
              color:
                gateStatus === 'pulsing'
                  ? 'var(--accent-filament)'
                  : gateStatus === 'open'
                    ? 'var(--accent-ok)'
                    : 'var(--ink-secondary)',
            }}
          >
            <DoorOpen className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="type-tile truncate text-[var(--ink-primary)]">Portão Garagem</h3>
              <span className="type-mono rounded-[var(--radius-pill)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[var(--ink-secondary)]">
                PPA
              </span>
            </div>
            <p className="type-meta mt-0.5 truncate text-[var(--ink-secondary)]">
              {gateLabel}
              {!gateConfigured ? ' · Modo local' : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onTriggerGatePulse}
          disabled={gateStatus === 'pulsing'}
          className="ios-tap touch-target shrink-0 rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-control)] px-4 py-2 text-[13px] font-semibold text-[var(--ink-primary)] disabled:opacity-60"
        >
          {gateStatus === 'pulsing' ? 'Acionando...' : 'Abrir / Fechar'}
        </button>
      </section>

      {/* Room Filter Pills */}
      <div className="scrollbar-none -mx-1 flex items-center gap-2 overflow-x-auto px-1">
        {ROOM_FILTERS.map((room) => {
          const active = selectedRoom === room;
          return (
            <button
              key={room}
              type="button"
              onClick={() => onSelectRoom(room)}
              className={`ios-tap touch-target shrink-0 rounded-[var(--radius-pill)] border px-4 py-2 text-[13px] font-medium ${
                active
                  ? 'border-[var(--border-active)] bg-[var(--ink-primary)] text-[var(--bg-base)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
              }`}
            >
              {room}
            </button>
          );
        })}
      </div>

      {/* 2-Column Ekaza Switches Grid */}
      <div className="grid grid-cols-2 gap-3">
        {visibleSwitches.map((device) => {
          const isMotor = device.kind === 'motor';
          const activeColor = isMotor ? 'var(--accent-pool-hex)' : 'var(--accent-filament)';
          const activeBg = isMotor
            ? 'rgba(var(--accent-pool-rgb), 0.14)'
            : 'rgba(245, 166, 35, 0.14)';
          const activeBorder = isMotor
            ? 'rgba(var(--accent-pool-rgb), 0.34)'
            : 'rgba(245, 166, 35, 0.34)';

          return (
            <button
              key={device.id}
              type="button"
              onClick={() => onToggleSwitch(device.id)}
              aria-pressed={device.on}
              className="ios-tap touch-target flex min-h-[112px] flex-col justify-between rounded-[var(--radius-tile)] border p-3.5 text-left"
              style={{
                backgroundColor: device.on ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                borderColor: device.on ? activeBorder : 'var(--border-hairline)',
              }}
            >
              <div className="flex w-full items-center justify-between">
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-[12px] border"
                  style={{
                    backgroundColor: device.on ? activeBg : 'var(--bg-control)',
                    borderColor: device.on ? activeBorder : 'var(--border-hairline)',
                    color: device.on ? activeColor : 'var(--ink-muted)',
                  }}
                >
                  <SwitchIcon device={device} />
                </span>
                <Power
                  className="h-3.5 w-3.5"
                  style={{ color: device.on ? activeColor : 'var(--ink-muted)' }}
                />
              </div>

              <div className="mt-3">
                <div className="type-tile text-[var(--ink-primary)]">{device.name}</div>
                <div className="type-meta mt-0.5 flex items-center justify-between text-[var(--ink-secondary)]">
                  <span className="truncate">{device.subtitle}</span>
                  <span
                    className="type-mono ml-1 shrink-0"
                    style={{ color: device.on ? activeColor : 'var(--ink-muted)' }}
                  >
                    {device.on ? 'ON' : 'OFF'}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
