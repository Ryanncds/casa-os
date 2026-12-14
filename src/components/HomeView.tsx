import { useState } from 'react';
import {
  ChevronRight,
  DoorOpen,
  Droplets,
  LampCeiling,
  Lightbulb,
  Power,
  Waves,
} from 'lucide-react';
import type {
  BleDeviceInfo,
  BleZoneSlot,
  GateStatus,
  HouseRoom,
  HouseSwitchDevice,
  PoolZoneState,
} from '../types/devices';
import { rgbToHex } from '../services/magicHome';
import { ILLUMI_SCENES, kelvinToRgb } from '../services/illumiBle';

interface HomeViewProps {
  pool: PoolZoneState;
  waterfall: PoolZoneState;
  bleConnections: Record<BleZoneSlot, BleDeviceInfo | null>;
  switches: HouseSwitchDevice[];
  selectedRoom: HouseRoom;
  onSelectRoom: (room: HouseRoom) => void;
  onToggleSwitch: (deviceId: string) => void;
  onTogglePoolPower: () => void;
  onChangePoolBrightness: (brightness: number) => void;
  onOpenLightsTab: () => void;
  gateStatus: GateStatus;
  onTriggerGatePulse: () => void;
}

const ROOM_FILTERS: readonly HouseRoom[] = [
  'Tudo',
  'Piscina',
  'Cozinha',
  'Garagem',
  'Externo',
];

const POOL_WATER_CLIP_PATH =
  'polygon(32.5% 74.5%, 89.0% 72.8%, 86.2% 100%, 0% 100%, 0% 91.2%)';

function SwitchIcon({ device }: { device: HouseSwitchDevice }) {
  if (device.id === 'motor-cascata') return <Waves className="h-[18px] w-[18px]" />;
  if (device.id === 'bomba-piscina') return <Droplets className="h-[18px] w-[18px]" />;
  if (device.id === 'pendentes-pergolado') return <LampCeiling className="h-[18px] w-[18px]" />;
  return <Lightbulb className="h-[18px] w-[18px]" />;
}

export function HomeView({
  pool,
  waterfall,
  bleConnections,
  switches,
  selectedRoom,
  onSelectRoom,
  onToggleSwitch,
  onTogglePoolPower,
  onChangePoolBrightness,
  onOpenLightsTab,
  gateStatus,
  onTriggerGatePulse,
}: HomeViewProps) {
  const [hasRealPhoto, setHasRealPhoto] = useState(true);

  const visibleSwitches =
    selectedRoom === 'Tudo'
      ? switches
      : switches.filter((item) => item.room === selectedRoom);

  const pergolaOn = switches.some((item) => item.id === 'pendentes-pergolado' && item.on);

  const displayRgb = pool.mode === 'white' ? kelvinToRgb(pool.kelvin) : pool.color;
  const displayHex = rgbToHex(displayRgb);
  const waterfallRgb =
    waterfall.mode === 'white' ? kelvinToRgb(waterfall.kelvin) : waterfall.color;
  const waterfallHex = rgbToHex(waterfallRgb);

  const activeScene = ILLUMI_SCENES[pool.effectId] ?? ILLUMI_SCENES[0];
  const poolSubtext = !pool.on
    ? 'Desligada'
    : pool.mode === 'white'
      ? `Branco ${pool.kelvin}K · ${pool.brightness}%`
      : pool.mode === 'effect'
        ? `${activeScene.name} · ${pool.brightness}%`
        : `${pool.brightness}%`;

  const bleOnlineCount = Number(Boolean(bleConnections.pool)) + Number(Boolean(bleConnections.waterfall));
  const gateStateText =
    gateStatus === 'pulsing'
      ? 'Acionando...'
      : gateStatus === 'open'
        ? 'Aberto'
        : 'Fechado';

  return (
    <div className="flex flex-col gap-3.5 pb-2">
      {/* Piscina & Cascata Hero Card */}
      <section
        className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
        aria-label="Iluminação da piscina e cascata"
      >
        {hasRealPhoto ? (
          <div className="relative w-full overflow-hidden bg-[#09090B]" style={{ aspectRatio: '16 / 10' }}>
            <img
              src="/pool-real.jpg"
              alt="Piscina e cascata"
              onError={() => setHasRealPhoto(false)}
              className="ios-ambient h-full w-full object-cover"
              style={{
                filter:
                  pool.on || pergolaOn
                    ? 'brightness(0.92) contrast(1.04)'
                    : 'brightness(0.56) contrast(1.06)',
              }}
            />

            {/* 2400K Pergola Warm Wash */}
            <div
              className="ios-ambient pointer-events-none absolute inset-0"
              style={{
                backgroundColor: '#F59E0B',
                mixBlendMode: 'soft-light',
                opacity: pergolaOn ? 0.24 : 0,
              }}
            />

            {/* Pool Optical RGB Layer */}
            <div
              className="ios-ambient pointer-events-none absolute inset-0"
              style={{
                clipPath: POOL_WATER_CLIP_PATH,
                backgroundColor: displayHex,
                mixBlendMode: 'color',
                opacity: pool.on ? Math.min(0.92, Math.max(0.28, pool.brightness / 100)) : 0,
              }}
            />

            {/* Underwater Specular Layer */}
            <div
              className="ios-ambient pointer-events-none absolute inset-0"
              style={{
                clipPath: POOL_WATER_CLIP_PATH,
                backgroundImage: `linear-gradient(15deg, rgba(${displayRgb.r}, ${displayRgb.g}, ${displayRgb.b}, 0.56) 0%, rgba(${displayRgb.r}, ${displayRgb.g}, ${displayRgb.b}, 0.14) 68%, transparent 100%)`,
                mixBlendMode: 'screen',
                opacity: pool.on ? Math.max(0.25, pool.brightness / 100) : 0,
              }}
            />

            {/* Waterfall Optical Layer */}
            <div
              className="ios-ambient pointer-events-none absolute"
              style={{
                left: '48%',
                top: '56%',
                width: '22%',
                height: '21%',
                borderRadius: '4px',
                backgroundImage: `linear-gradient(to bottom, ${waterfallHex}, rgba(${waterfallRgb.r}, ${waterfallRgb.g}, ${waterfallRgb.b}, 0.15))`,
                mixBlendMode: 'screen',
                opacity: waterfall.on ? Math.max(0.24, waterfall.brightness / 100) * 0.78 : 0,
              }}
            />

            <div
              className="absolute inset-x-0 bottom-0 flex items-end justify-between p-3.5"
              style={{
                backgroundImage:
                  'linear-gradient(to top, rgba(7, 7, 9, 0.88) 0%, rgba(7, 7, 9, 0.35) 65%, transparent 100%)',
              }}
            >
              <button
                type="button"
                onClick={onOpenLightsTab}
                className="ios-tap touch-target flex items-center gap-2.5 rounded-[var(--radius-pill)] border border-white/15 bg-[#121215]/85 px-3.5 py-2 backdrop-blur-md"
              >
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: pool.on ? displayHex : 'rgba(245,244,240,0.3)' }}
                />
                <div className="text-left">
                  <div className="type-tile text-[#F5F4F0]">Piscina e Cascata</div>
                  <div className="type-meta text-white/65">{poolSubtext}</div>
                </div>
                <ChevronRight className="h-4 w-4 text-white/55" />
              </button>

              <button
                type="button"
                onClick={onTogglePoolPower}
                aria-label={pool.on ? 'Desligar piscina' : 'Ligar piscina'}
                className="ios-tap touch-target flex h-11 w-11 items-center justify-center rounded-full border backdrop-blur-md"
                style={{
                  borderColor: pool.on ? displayHex : 'rgba(245,244,240,0.18)',
                  backgroundColor: pool.on
                    ? `rgba(${displayRgb.r}, ${displayRgb.g}, ${displayRgb.b}, 0.24)`
                    : 'rgba(18, 18, 21, 0.82)',
                  color: '#F5F4F0',
                }}
              >
                <Power className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : (
          /* Sleek Architectural Light Plate when no photo is placed yet */
          <div>
            <div
              className="ios-ambient h-[3px] w-full"
              style={{
                backgroundColor: pool.on ? displayHex : 'var(--border-hairline)',
                opacity: pool.on ? Math.max(0.35, pool.brightness / 100) : 0.3,
              }}
            />

            <div className="p-4">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={onOpenLightsTab}
                  className="ios-tap flex min-w-0 flex-1 items-center gap-3.5 text-left"
                >
                  <span
                    className="ios-ambient flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[var(--border-active)]"
                    style={{
                      backgroundColor: pool.on ? displayHex : 'var(--bg-elevated)',
                    }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="type-section truncate text-[var(--ink-primary)]">
                        Piscina e Cascata
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                    </div>
                    <div className="type-meta mt-0.5 truncate text-[var(--ink-secondary)]">
                      {poolSubtext}
                      {bleOnlineCount > 0 ? ` · ${bleOnlineCount} conectada` : ''}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={onTogglePoolPower}
                  aria-label={pool.on ? 'Desligar piscina' : 'Ligar piscina'}
                  className="ios-tap touch-target flex h-12 w-12 shrink-0 items-center justify-center rounded-full border"
                  style={{
                    borderColor: pool.on ? displayHex : 'var(--border-hairline)',
                    backgroundColor: pool.on ? 'var(--bg-control)' : 'var(--bg-elevated)',
                    color: pool.on ? 'var(--ink-primary)' : 'var(--ink-muted)',
                  }}
                >
                  <Power className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-2 pt-1">
                <input
                  type="range"
                  min={1}
                  max={100}
                  step={1}
                  value={pool.brightness}
                  onChange={(e) => onChangePoolBrightness(Number(e.target.value))}
                  className="ios-slider"
                  style={{
                    backgroundImage: `linear-gradient(to right, rgba(${displayRgb.r}, ${displayRgb.g}, ${displayRgb.b}, 0.2), ${displayHex})`,
                    backgroundSize: '100% 6px',
                    backgroundPosition: 'center',
                    backgroundRepeat: 'no-repeat',
                  }}
                  aria-label="Brilho da piscina e cascata"
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Portão da Garagem (PPA Contatto) */}
      <section
        className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
        aria-label="Portão da Garagem"
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px]"
            style={{
              backgroundColor:
                gateStatus === 'pulsing'
                  ? 'rgba(245, 158, 11, 0.16)'
                  : gateStatus === 'open'
                    ? 'rgba(34, 197, 94, 0.16)'
                    : 'var(--bg-elevated)',
              color:
                gateStatus === 'pulsing'
                  ? 'var(--accent-amber)'
                  : gateStatus === 'open'
                    ? 'var(--accent-ok)'
                    : 'var(--ink-secondary)',
            }}
          >
            <DoorOpen className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="type-tile truncate text-[var(--ink-primary)]">Portão da Garagem</div>
            <div className="type-meta mt-0.5 truncate text-[var(--ink-secondary)]">
              {gateStateText}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onTriggerGatePulse}
          disabled={gateStatus === 'pulsing'}
          className="ios-tap touch-target shrink-0 rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-control)] px-4 text-[13px] font-medium text-[var(--ink-primary)] disabled:opacity-55"
        >
          {gateStatus === 'pulsing' ? 'Aguarde' : gateStatus === 'open' ? 'Fechar' : 'Abrir'}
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
              className={`ios-tap touch-target shrink-0 rounded-[var(--radius-pill)] border px-4 text-[13px] font-medium ${
                active
                  ? 'border-transparent bg-[var(--tile-on-bg)] text-[var(--tile-on-ink)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
              }`}
            >
              {room}
            </button>
          );
        })}
      </div>

      {/* 2-Column Switches Grid (Apple Home / ha-fusion Inverted Contrast) */}
      <div className="grid grid-cols-2 gap-3">
        {visibleSwitches.map((device) => {
          const isMotor = device.kind === 'motor';
          const discColor = isMotor ? 'var(--accent-water)' : 'var(--accent-amber)';

          return (
            <button
              key={device.id}
              type="button"
              onClick={() => onToggleSwitch(device.id)}
              aria-pressed={device.on}
              className="ios-tap touch-target flex min-h-[106px] flex-col justify-between rounded-[var(--radius-tile)] border p-3.5 text-left"
              style={{
                backgroundColor: device.on ? 'var(--tile-on-bg)' : 'var(--bg-surface)',
                borderColor: device.on ? 'transparent' : 'var(--border-hairline)',
              }}
            >
              <div className="flex w-full items-center justify-between">
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: device.on ? discColor : 'var(--bg-elevated)',
                    color: device.on ? '#FFFFFF' : 'var(--ink-muted)',
                  }}
                >
                  <SwitchIcon device={device} />
                </span>
              </div>

              <div className="mt-3">
                <div
                  className="type-tile truncate"
                  style={{
                    color: device.on ? 'var(--tile-on-ink)' : 'var(--ink-primary)',
                  }}
                >
                  {device.name}
                </div>
                <div
                  className="type-meta mt-0.5"
                  style={{
                    color: device.on ? 'var(--tile-on-muted)' : 'var(--ink-muted)',
                  }}
                >
                  {device.on ? 'Ligado' : 'Desligado'}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
