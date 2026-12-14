import { useEffect, useRef, useState } from 'react';
import { Link2, Power, Unlink } from 'lucide-react';
import type {
  BleDeviceInfo,
  BleZoneSlot,
  IllumiBleConfig,
  PoolZoneState,
  RgbColor,
  TransportMode,
} from '../types/devices';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '../services/magicHome';
import { BLE_PROTOCOLS } from '../services/illumiBle';

interface RgbControllerSheetProps {
  pool: PoolZoneState;
  waterfall: PoolZoneState;
  config: IllumiBleConfig;
  bleConnections: Record<BleZoneSlot, BleDeviceInfo | null>;
  transportMode: TransportMode;
  onUpdateConfig: (patch: Partial<IllumiBleConfig>) => void;
  onChangeZoneState: (
    target: 'sync' | 'pool' | 'waterfall',
    patch: Partial<PoolZoneState>,
  ) => void;
}

interface SwatchPreset {
  name: string;
  color: RgbColor;
}

const ARCHITECTURAL_SWATCHES: readonly SwatchPreset[] = [
  { name: 'Azul Capri', color: { r: 0, g: 180, b: 255 } },
  { name: 'Turquesa', color: { r: 0, g: 224, b: 196 } },
  { name: 'Branco Frio', color: { r: 225, g: 242, b: 255 } },
  { name: 'Âmbar 2400K', color: { r: 255, g: 162, b: 48 } },
  { name: 'Esmeralda', color: { r: 16, g: 214, b: 120 } },
  { name: 'Cobalto', color: { r: 44, g: 92, b: 255 } },
  { name: 'Rubi', color: { r: 255, g: 42, b: 78 } },
];

export function RgbControllerSheet({
  pool,
  waterfall,
  config,
  bleConnections,
  transportMode,
  onUpdateConfig,
  onChangeZoneState,
}: RgbControllerSheetProps) {
  const [independentTarget, setIndependentTarget] = useState<'pool' | 'waterfall'>('pool');
  const wheelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  const activeTarget: 'sync' | 'pool' | 'waterfall' = config.syncZones
    ? 'sync'
    : independentTarget;
  const currentZone = activeTarget === 'waterfall' ? waterfall : pool;
  const currentHex = rgbToHex(currentZone.color);
  const hsv = rgbToHsv(currentZone.color);

  useEffect(() => {
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const size = 200;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const radius = size / 2;
    const image = ctx.createImageData(size, size);
    const data = image.data;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - radius;
        const dy = y - radius;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * size + x) * 4;

        if (dist <= radius) {
          const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
          const sat = Math.min(1, dist / radius);
          const rgb = hsvToRgb(angle, sat, 1);
          data[idx] = rgb.r;
          data[idx + 1] = rgb.g;
          data[idx + 2] = rgb.b;
          data[idx + 3] = 255;
        } else {
          data[idx + 3] = 0;
        }
      }
    }

    ctx.putImageData(image, 0, 0);
  }, []);

  const pickColorAtPointer = (clientX: number, clientY: number) => {
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const radius = rect.width / 2;
    const dist = Math.min(radius, Math.sqrt(dx * dx + dy * dy));
    const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const sat = Math.min(1, dist / radius);
    const nextColor = hsvToRgb(angle, sat, 1);
    onChangeZoneState(activeTarget, { color: nextColor, on: true });
  };

  const markerAngleRad = (hsv.h * Math.PI) / 180;
  const markerRadiusPct = Math.min(46, hsv.s * 46);
  const markerLeftPct = 50 + Math.cos(markerAngleRad) * markerRadiusPct;
  const markerTopPct = 50 + Math.sin(markerAngleRad) * markerRadiusPct;

  const protocolLabel =
    BLE_PROTOCOLS.find((p) => p.id === config.protocol)?.label ?? config.protocol;

  const targetNames =
    activeTarget === 'sync'
      ? [bleConnections.pool?.name, bleConnections.waterfall?.name].filter(Boolean).join(' + ')
      : activeTarget === 'pool'
        ? bleConnections.pool?.name
        : bleConnections.waterfall?.name;

  return (
    <div className="flex flex-col gap-4 pb-2">
      {/* Sync Mode Segmented Toggle */}
      <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
        <div className="grid grid-cols-2 gap-1.5 rounded-[14px] bg-[var(--bg-base)] p-1">
          <button
            type="button"
            onClick={() => onUpdateConfig({ syncZones: true })}
            className={`ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[11px] px-2 text-[12px] font-medium ${
              config.syncZones
                ? 'border border-[var(--border-active)] bg-[var(--bg-elevated)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>Piscina + Cascata</span>
          </button>
          <button
            type="button"
            onClick={() => onUpdateConfig({ syncZones: false })}
            className={`ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[11px] px-2 text-[12px] font-medium ${
              !config.syncZones
                ? 'border border-[var(--border-active)] bg-[var(--bg-elevated)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            <Unlink className="h-3.5 w-3.5" />
            <span>Independente</span>
          </button>
        </div>

        {!config.syncZones && (
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setIndependentTarget('pool')}
              className={`ios-tap touch-target rounded-[12px] border px-3 text-[12px] font-medium ${
                independentTarget === 'pool'
                  ? 'border-[var(--border-active)] bg-[var(--bg-control)] text-[var(--ink-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--ink-secondary)]'
              }`}
            >
              Piscina (2×35W)
            </button>
            <button
              type="button"
              onClick={() => setIndependentTarget('waterfall')}
              className={`ios-tap touch-target rounded-[12px] border px-3 text-[12px] font-medium ${
                independentTarget === 'waterfall'
                  ? 'border-[var(--border-active)] bg-[var(--bg-control)] text-[var(--ink-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--ink-secondary)]'
              }`}
            >
              Cascata (1m)
            </button>
          </div>
        )}
      </div>

      {/* Power + Live Readout Card */}
      <div className="flex items-center justify-between rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center gap-3">
          <span
            className="h-10 w-10 rounded-[12px] border border-[var(--border-active)]"
            style={{
              backgroundColor: currentZone.on ? currentHex : 'var(--bg-control)',
            }}
          />
          <div>
            <div className="type-section text-[var(--ink-primary)]">
              {activeTarget === 'sync'
                ? 'Piscina + Cascata'
                : activeTarget === 'pool'
                  ? 'Refletores Piscina'
                  : 'Fita LED Cascata'}
            </div>
            <div className="type-mono mt-0.5 text-[var(--ink-secondary)]">
              {currentZone.on
                ? `${currentHex} · RGB(${currentZone.color.r}, ${currentZone.color.g}, ${currentZone.color.b})`
                : 'Desligado'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onChangeZoneState(activeTarget, { on: !currentZone.on })}
          aria-label="Alternar energia do LED"
          className="ios-tap touch-target flex h-11 w-11 items-center justify-center rounded-full border"
          style={{
            borderColor: currentZone.on ? currentHex : 'var(--border-hairline)',
            backgroundColor: currentZone.on
              ? `rgba(${currentZone.color.r}, ${currentZone.color.g}, ${currentZone.color.b}, 0.18)`
              : 'var(--bg-control)',
            color: currentZone.on ? 'var(--ink-primary)' : 'var(--ink-muted)',
          }}
        >
          <Power className="h-4 w-4" />
        </button>
      </div>

      {/* 7 Architectural Swatches */}
      <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="type-mono text-[var(--ink-secondary)]">Paleta Arquitetônica</span>
          <label className="type-mono flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[var(--ink-primary)]">
            <span>HEX</span>
            <input
              type="color"
              value={currentHex}
              onChange={(e) =>
                onChangeZoneState(activeTarget, { color: hexToRgb(e.target.value), on: true })
              }
              className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
              aria-label="Seletor de cor nativo"
            />
          </label>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {ARCHITECTURAL_SWATCHES.map((preset) => {
            const hex = rgbToHex(preset.color);
            const selected = hex === currentHex && currentZone.on;
            return (
              <button
                key={preset.name}
                type="button"
                title={preset.name}
                aria-label={preset.name}
                onClick={() => onChangeZoneState(activeTarget, { color: preset.color, on: true })}
                className="ios-tap touch-target flex items-center justify-center rounded-[12px] border"
                style={{
                  borderColor: selected ? 'var(--ink-primary)' : 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-elevated)',
                }}
              >
                <span
                  className="h-6 w-6 rounded-full border border-white/20"
                  style={{ backgroundColor: hex }}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Full-Spectrum HSB Touch Wheel + Brightness Slider */}
      <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-col items-center">
          <div className="relative h-[200px] w-[200px] touch-none select-none">
            <canvas
              ref={wheelCanvasRef}
              onPointerDown={(e) => {
                draggingRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                pickColorAtPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (!draggingRef.current) return;
                pickColorAtPointer(e.clientX, e.clientY);
              }}
              onPointerUp={() => {
                draggingRef.current = false;
              }}
              onPointerCancel={() => {
                draggingRef.current = false;
              }}
              className="h-full w-full cursor-crosshair rounded-full border border-[var(--border-hairline)]"
            />
            <span
              className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_5px_rgba(0,0,0,0.65)]"
              style={{
                left: `${markerLeftPct}%`,
                top: `${markerTopPct}%`,
                backgroundColor: currentHex,
              }}
            />
          </div>
        </div>

        {/* Brightness Slider (10% - 100%) */}
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between">
            <span className="type-mono text-[var(--ink-secondary)]">Intensidade Luminosa</span>
            <span className="type-tile text-[var(--ink-primary)]">{currentZone.brightness}%</span>
          </div>
          <input
            type="range"
            min={10}
            max={100}
            step={1}
            value={currentZone.brightness}
            onChange={(e) =>
              onChangeZoneState(activeTarget, {
                brightness: Number(e.target.value),
                on: true,
              })
            }
            className="ios-slider"
            style={{
              backgroundImage: `linear-gradient(to right, rgba(${currentZone.color.r}, ${currentZone.color.g}, ${currentZone.color.b}, 0.25), ${currentHex})`,
              backgroundSize: '100% 8px',
              backgroundPosition: 'center',
              backgroundRepeat: 'no-repeat',
            }}
            aria-label="Intensidade luminosa"
          />
        </div>
      </div>

      {/* Hardware Target Telemetry Strip */}
      <div className="flex items-center justify-between rounded-[var(--radius-tile)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
        <span className="type-mono text-[var(--ink-secondary)]">
          illumiHome BLE · {protocolLabel} · 85ms
        </span>
        <span className="type-meta truncate text-[var(--ink-primary)]">
          {transportMode === 'mock' ? 'Simulação' : targetNames || 'Não pareado'}
        </span>
      </div>
    </div>
  );
}
