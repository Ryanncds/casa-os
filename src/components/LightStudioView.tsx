import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Palette,
  Plus,
  Power,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  BleDeviceInfo,
  BleTimerRepeat,
  BleTimerSchedule,
  BleZoneSlot,
  LightControlTab,
  PoolZoneState,
  RgbColor,
  TransportMode,
  ZoneTarget,
} from '../types/devices';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '../services/magicHome';
import { ILLUMI_SCENES, kelvinToRgb } from '../services/illumiBle';

interface LightStudioViewProps {
  zoneTarget: ZoneTarget;
  onSelectZoneTarget: (target: ZoneTarget) => void;
  pool: PoolZoneState;
  waterfall: PoolZoneState;
  bleConnections: Record<BleZoneSlot, BleDeviceInfo | null>;
  transportMode: TransportMode;
  sleepSecondsLeft: number | null;
  timers: BleTimerSchedule[];
  onTogglePower: () => void;
  onChangeColor: (color: RgbColor) => void;
  onChangeKelvin: (kelvin: number) => void;
  onChangeBrightness: (brightness: number) => void;
  onSelectEffect: (effectId: number) => void;
  onChangeEffectSpeed: (speed: number) => void;
  onStartSleepTimer: (minutes: number) => void;
  onCancelSleepTimer: () => void;
  onAddHardwareTimer: (timer: Omit<BleTimerSchedule, 'id'>) => void;
  onDeleteHardwareTimer: (timerId: string) => void;
  onClearHardwareTimers: () => void;
  onSyncClock: () => void;
  onGoToBluetooth: () => void;
}

interface ColorSwatch {
  name: string;
  color: RgbColor;
}

const CURATED_COLORS: readonly ColorSwatch[] = [
  { name: 'Capri', color: { r: 0, g: 180, b: 255 } },
  { name: 'Ciano', color: { r: 0, g: 224, b: 196 } },
  { name: 'Cobalto', color: { r: 44, g: 92, b: 255 } },
  { name: 'Esmeralda', color: { r: 16, g: 214, b: 120 } },
  { name: 'Âmbar', color: { r: 255, g: 158, b: 44 } },
  { name: 'Sinal', color: { r: 255, g: 77, b: 0 } },
  { name: 'Rubi', color: { r: 255, g: 38, b: 78 } },
  { name: 'Violeta', color: { r: 156, g: 72, b: 255 } },
];

interface KelvinPreset {
  label: string;
  kelvin: number;
}

const KELVIN_PRESETS: readonly KelvinPreset[] = [
  { label: 'Vela', kelvin: 2000 },
  { label: 'Quente', kelvin: 2700 },
  { label: 'Neutro', kelvin: 4000 },
  { label: 'Dia', kelvin: 5600 },
  { label: 'Frio', kelvin: 9000 },
];

const SLEEP_OPTIONS: readonly { label: string; minutes: number }[] = [
  { label: '15 min', minutes: 15 },
  { label: '30 min', minutes: 30 },
  { label: '1 hora', minutes: 60 },
  { label: '2 horas', minutes: 120 },
];

const REPEAT_LABELS: Record<BleTimerRepeat, string> = {
  daily: 'Todos os dias',
  weekdays: 'Seg–Sex',
  weekends: 'Fim de sem.',
  once: 'Uma vez',
};

function formatCountdown(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function LightStudioView({
  zoneTarget,
  onSelectZoneTarget,
  pool,
  waterfall,
  bleConnections,
  transportMode,
  sleepSecondsLeft,
  timers,
  onTogglePower,
  onChangeColor,
  onChangeKelvin,
  onChangeBrightness,
  onSelectEffect,
  onChangeEffectSpeed,
  onStartSleepTimer,
  onCancelSleepTimer,
  onAddHardwareTimer,
  onDeleteHardwareTimer,
  onClearHardwareTimers,
  onSyncClock,
  onGoToBluetooth,
}: LightStudioViewProps) {
  const currentZone = zoneTarget === 'waterfall' ? waterfall : pool;
  const [controlTab, setControlTab] = useState<LightControlTab>(() => currentZone.mode);
  const [newTime, setNewTime] = useState('19:00');
  const [newAction, setNewAction] = useState<'on' | 'off'>('on');
  const [newRepeat, setNewRepeat] = useState<BleTimerRepeat>('daily');

  const wheelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  // Paint HSB color wheel
  useEffect(() => {
    if (controlTab !== 'color') return;
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const size = 216;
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
  }, [controlTab]);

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
    onChangeColor(hsvToRgb(angle, sat, 1));
  };

  const currentHex = rgbToHex(currentZone.color);
  const hsv = rgbToHsv(currentZone.color);
  const markerAngleRad = (hsv.h * Math.PI) / 180;
  const markerRadiusPct = Math.min(46, hsv.s * 46);
  const markerLeftPct = 50 + Math.cos(markerAngleRad) * markerRadiusPct;
  const markerTopPct = 50 + Math.sin(markerAngleRad) * markerRadiusPct;

  const whitePreviewHex = rgbToHex(kelvinToRgb(currentZone.kelvin));
  const activeScene = ILLUMI_SCENES[currentZone.effectId] ?? ILLUMI_SCENES[0];

  const plateEdgeColor = !currentZone.on
    ? 'var(--border-hairline)'
    : currentZone.mode === 'white'
      ? whitePreviewHex
      : currentZone.mode === 'effect'
        ? 'var(--accent-signal)'
        : currentHex;

  const modeTitle = !currentZone.on
    ? 'Desligada'
    : currentZone.mode === 'white'
      ? `Branco ${currentZone.kelvin}K`
      : currentZone.mode === 'effect'
        ? activeScene.name
        : 'Cor Sólida';

  const modeTelemetry = !currentZone.on
    ? 'Standby'
    : currentZone.mode === 'white'
      ? `${currentZone.kelvin}K · ${currentZone.brightness}%`
      : currentZone.mode === 'effect'
        ? `Cena ${activeScene.code} · Vel ${currentZone.effectSpeed}%`
        : `${currentHex} · ${currentZone.brightness}%`;

  const hasAnyBle = Boolean(bleConnections.pool || bleConnections.waterfall);
  const showConnectBanner = transportMode === 'ble' && !hasAnyBle;

  const handleSaveNewTimer = () => {
    const [hStr, mStr] = newTime.split(':');
    const hour = Number.parseInt(hStr ?? '19', 10);
    const minute = Number.parseInt(mStr ?? '0', 10);
    if (Number.isNaN(hour) || Number.isNaN(minute)) return;
    onAddHardwareTimer({
      hour: Math.max(0, Math.min(23, hour)),
      minute: Math.max(0, Math.min(59, minute)),
      action: newAction,
      repeat: newRepeat,
      enabled: true,
    });
  };

  return (
    <div className="flex flex-col gap-3.5 pb-2">
      {/* Zone Target Selector */}
      <div className="grid grid-cols-3 gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1">
        {(
          [
            { id: 'all', label: 'Todos', active: hasAnyBle },
            { id: 'pool', label: 'Piscina', active: Boolean(bleConnections.pool) },
            { id: 'waterfall', label: 'Cascata', active: Boolean(bleConnections.waterfall) },
          ] as const
        ).map((item) => {
          const selected = zoneTarget === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectZoneTarget(item.id)}
              className={`ios-tap touch-target flex items-center justify-center gap-2 rounded-[var(--radius-pill)] px-3 text-[12.5px] font-medium ${
                selected
                  ? 'bg-[var(--ink-primary)] text-[var(--bg-base)]'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: item.active
                    ? selected
                      ? 'var(--accent-ok)'
                      : '#30D158'
                    : selected
                      ? 'rgba(2,2,3,0.28)'
                      : 'var(--ink-muted)',
                }}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Aura Live Light Instrument Plate */}
      <section
        className="relative overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
        aria-label="Estado atual da iluminação"
      >
        {/* Crisp 3px Optical Light Edge Bar */}
        <div
          className="ios-ambient h-[3px] w-full"
          style={{
            backgroundColor: plateEdgeColor,
            opacity: currentZone.on ? Math.max(0.35, currentZone.brightness / 100) : 0.3,
          }}
        />

        <div className="flex items-center justify-between gap-3 p-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span
              className="ios-ambient h-11 w-11 shrink-0 rounded-[12px] border border-[var(--border-active)]"
              style={{
                backgroundColor: currentZone.on ? plateEdgeColor : 'var(--bg-elevated)',
              }}
            />
            <div className="min-w-0">
              <div className="type-section truncate text-[var(--ink-primary)]">{modeTitle}</div>
              <div className="type-mono mt-1 truncate text-[var(--ink-secondary)]">
                {modeTelemetry}
              </div>
              {sleepSecondsLeft !== null && (
                <div className="type-mono mt-1 text-[var(--accent-signal)]">
                  Desliga em {formatCountdown(sleepSecondsLeft)}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onTogglePower}
            aria-label={currentZone.on ? 'Desligar luzes' : 'Ligar luzes'}
            className="ios-tap touch-target flex h-12 w-12 shrink-0 items-center justify-center rounded-full border"
            style={{
              borderColor: currentZone.on ? plateEdgeColor : 'var(--border-hairline)',
              backgroundColor: currentZone.on ? 'var(--bg-control)' : 'var(--bg-elevated)',
              color: currentZone.on ? 'var(--ink-primary)' : 'var(--ink-muted)',
            }}
          >
            <Power className="h-5 w-5" />
          </button>
        </div>

        {showConnectBanner && (
          <button
            type="button"
            onClick={onGoToBluetooth}
            className="ios-tap flex min-h-[44px] w-full items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 py-2 text-left"
          >
            <span className="type-meta text-[var(--ink-secondary)]">
              Nenhum LED conectado no momento
            </span>
            <span className="type-mono flex items-center gap-1 text-[var(--accent-signal)]">
              <span>Conectar</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </button>
        )}
      </section>

      {/* 4-Mode Segmented Bar: Cor | Branco | Efeitos | Timer */}
      <div
        role="tablist"
        aria-label="Modo de iluminação"
        className="grid grid-cols-4 gap-1 rounded-[var(--radius-tile)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1"
      >
        {(
          [
            { id: 'color', label: 'Cor', Icon: Palette },
            { id: 'white', label: 'Branco', Icon: Sun },
            { id: 'effect', label: 'Efeitos', Icon: Sparkles },
            { id: 'timer', label: 'Timer', Icon: Clock },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = controlTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setControlTab(id)}
              className={`ios-tap touch-target flex flex-col items-center justify-center gap-1 rounded-[10px] py-1.5 text-[11px] font-medium ${
                active
                  ? 'border border-[var(--border-active)] bg-[var(--bg-control)] text-[var(--ink-primary)]'
                  : 'border border-transparent text-[var(--ink-secondary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* MODE 1: COR RGB */}
      {controlTab === 'color' && (
        <div className="flex flex-col gap-3.5">
          <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="type-mono text-[var(--ink-secondary)]">Espectro RGB</span>
              <label className="type-mono flex min-h-[34px] cursor-pointer items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[var(--ink-primary)]">
                <span>{currentHex}</span>
                <input
                  type="color"
                  value={currentHex}
                  onChange={(e) => onChangeColor(hexToRgb(e.target.value))}
                  className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                  aria-label="Escolher cor exata"
                />
              </label>
            </div>

            <div className="flex flex-col items-center py-1">
              <div className="relative h-[216px] w-[216px] touch-none select-none">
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
                  className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_4px_rgba(0,0,0,0.6)]"
                  style={{
                    left: `${markerLeftPct}%`,
                    top: `${markerTopPct}%`,
                    backgroundColor: currentHex,
                  }}
                />
              </div>
            </div>

            {/* 8 Quick Color Swatches */}
            <div className="mt-4 grid grid-cols-4 gap-2">
              {CURATED_COLORS.map((preset) => {
                const hex = rgbToHex(preset.color);
                const selected =
                  hex === currentHex && currentZone.mode === 'color' && currentZone.on;
                return (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => onChangeColor(preset.color)}
                    className="ios-tap touch-target flex items-center gap-2 rounded-[12px] border px-2.5 py-2"
                    style={{
                      borderColor: selected ? 'var(--border-active)' : 'var(--border-hairline)',
                      backgroundColor: selected ? 'var(--bg-control)' : 'var(--bg-elevated)',
                    }}
                  >
                    <span
                      className="h-4 w-4 shrink-0 rounded-full border border-white/20"
                      style={{ backgroundColor: hex }}
                    />
                    <span className="truncate text-[11.5px] font-medium text-[var(--ink-primary)]">
                      {preset.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Brightness Slider */}
          <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
            <div className="mb-1 flex items-center justify-between">
              <span className="type-mono text-[var(--ink-secondary)]">Brilho</span>
              <span className="type-tile text-[var(--ink-primary)]">{currentZone.brightness}%</span>
            </div>
            <input
              type="range"
              min={1}
              max={100}
              step={1}
              value={currentZone.brightness}
              onChange={(e) => onChangeBrightness(Number(e.target.value))}
              className="ios-slider"
              style={{
                backgroundImage: `linear-gradient(to right, rgba(${currentZone.color.r}, ${currentZone.color.g}, ${currentZone.color.b}, 0.2), ${currentHex})`,
                backgroundSize: '100% 6px',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat',
              }}
              aria-label="Brilho"
            />
          </div>
        </div>
      )}

      {/* MODE 2: BRANCO CCT (KELVIN) */}
      {controlTab === 'white' && (
        <div className="flex flex-col gap-3.5">
          <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="type-mono text-[var(--ink-secondary)]">Temperatura de Cor</span>
              <span className="type-tile text-[var(--ink-primary)]">{currentZone.kelvin}K</span>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {KELVIN_PRESETS.map((preset) => {
                const selected =
                  Math.abs(currentZone.kelvin - preset.kelvin) <= 250 &&
                  currentZone.mode === 'white' &&
                  currentZone.on;
                const toneHex = rgbToHex(kelvinToRgb(preset.kelvin));
                return (
                  <button
                    key={preset.kelvin}
                    type="button"
                    onClick={() => onChangeKelvin(preset.kelvin)}
                    className="ios-tap touch-target flex flex-col items-center justify-center gap-1.5 rounded-[12px] border py-2.5"
                    style={{
                      borderColor: selected ? 'var(--border-active)' : 'var(--border-hairline)',
                      backgroundColor: selected ? 'var(--bg-control)' : 'var(--bg-elevated)',
                    }}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-black/20"
                      style={{ backgroundColor: toneHex }}
                    />
                    <span className="text-[11px] font-medium text-[var(--ink-primary)]">
                      {preset.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4">
              <div className="mb-1 flex items-center justify-between">
                <span className="type-mono text-[var(--ink-muted)]">1800K Quente</span>
                <span className="type-mono text-[var(--ink-muted)]">12000K Frio</span>
              </div>
              <input
                type="range"
                min={1800}
                max={12000}
                step={100}
                value={currentZone.kelvin}
                onChange={(e) => onChangeKelvin(Number(e.target.value))}
                className="ios-slider"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, #FF8E3C 0%, #FFD6A6 35%, #FFFFFF 60%, #CBE3FF 100%)',
                  backgroundSize: '100% 6px',
                  backgroundPosition: 'center',
                  backgroundRepeat: 'no-repeat',
                }}
                aria-label="Temperatura Kelvin"
              />
            </div>
          </div>

          <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
            <div className="mb-1 flex items-center justify-between">
              <span className="type-mono text-[var(--ink-secondary)]">Brilho</span>
              <span className="type-tile text-[var(--ink-primary)]">{currentZone.brightness}%</span>
            </div>
            <input
              type="range"
              min={1}
              max={100}
              step={1}
              value={currentZone.brightness}
              onChange={(e) => onChangeBrightness(Number(e.target.value))}
              className="ios-slider"
              style={{
                backgroundImage: `linear-gradient(to right, rgba(255,255,255,0.18), ${whitePreviewHex})`,
                backgroundSize: '100% 6px',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat',
              }}
              aria-label="Brilho branco"
            />
          </div>
        </div>
      )}

      {/* MODE 3: EFEITOS & CENAS (10 CENAS OFICIAIS DMRRBA) */}
      {controlTab === 'effect' && (
        <div className="flex flex-col gap-3.5">
          <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="type-mono text-[var(--ink-secondary)]">Cenas Integradas</span>
              <span className="type-mono text-[var(--ink-muted)]">10 Modos</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {ILLUMI_SCENES.map((scene) => {
                const selected =
                  currentZone.mode === 'effect' &&
                  currentZone.effectId === scene.id &&
                  currentZone.on;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => onSelectEffect(scene.id)}
                    className="ios-tap touch-target flex items-center justify-between gap-2 rounded-[12px] border px-3 py-2.5 text-left"
                    style={{
                      borderColor: selected ? 'var(--border-active)' : 'var(--border-hairline)',
                      backgroundColor: selected ? 'var(--bg-control)' : 'var(--bg-elevated)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="type-tile truncate text-[var(--ink-primary)]">
                        {scene.name}
                      </div>
                      <div className="type-mono mt-0.5 text-[var(--ink-muted)]">
                        {scene.code} · {scene.category}
                      </div>
                    </div>
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor: selected ? 'var(--accent-signal)' : 'var(--border-hairline)',
                      }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
            <div className="mb-1 flex items-center justify-between">
              <span className="type-mono text-[var(--ink-secondary)]">Velocidade do Efeito</span>
              <span className="type-tile text-[var(--ink-primary)]">{currentZone.effectSpeed}%</span>
            </div>
            <input
              type="range"
              min={1}
              max={100}
              step={1}
              value={currentZone.effectSpeed}
              onChange={(e) => onChangeEffectSpeed(Number(e.target.value))}
              className="ios-slider"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(242,242,240,0.16), var(--accent-signal))',
                backgroundSize: '100% 6px',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat',
              }}
              aria-label="Velocidade do efeito"
            />

            <div className="mt-2 border-t border-[var(--border-hairline)] pt-2">
              <div className="mb-1 flex items-center justify-between">
                <span className="type-mono text-[var(--ink-secondary)]">Brilho</span>
                <span className="type-tile text-[var(--ink-primary)]">
                  {currentZone.brightness}%
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={100}
                step={1}
                value={currentZone.brightness}
                onChange={(e) => onChangeBrightness(Number(e.target.value))}
                className="ios-slider"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, rgba(242,242,240,0.14), var(--ink-primary))',
                  backgroundSize: '100% 6px',
                  backgroundPosition: 'center',
                  backgroundRepeat: 'no-repeat',
                }}
                aria-label="Brilho do efeito"
              />
            </div>
          </div>
        </div>
      )}

      {/* MODE 4: TIMER & AGENDAMENTOS */}
      {controlTab === 'timer' && (
        <div className="flex flex-col gap-3.5">
          {/* Quick Sleep Countdown */}
          <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="type-mono text-[var(--ink-secondary)]">Desligar Depois De</span>
              {sleepSecondsLeft !== null && (
                <button
                  type="button"
                  onClick={onCancelSleepTimer}
                  className="type-mono text-[var(--accent-danger)]"
                >
                  Cancelar
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 gap-2">
              {SLEEP_OPTIONS.map((opt) => (
                <button
                  key={opt.minutes}
                  type="button"
                  onClick={() => onStartSleepTimer(opt.minutes)}
                  className="ios-tap touch-target rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[12px] font-medium text-[var(--ink-primary)]"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Hardware Scheduled Timers (Saved in DMRRBA Memory) */}
          <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="type-section text-[var(--ink-primary)]">Horários Programados</div>
                <div className="type-meta text-[var(--ink-secondary)]">
                  Gravados direto na controladora
                </div>
              </div>
              <button
                type="button"
                onClick={onSyncClock}
                className="ios-tap touch-target rounded-[var(--radius-pill)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[11px] font-medium text-[var(--ink-primary)]"
              >
                Ajustar Hora
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="min-h-[44px] rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-[13px] text-[var(--ink-primary)] focus:border-[var(--border-active)] focus:outline-none"
                aria-label="Horário"
              />
              <select
                value={newAction}
                onChange={(e) => setNewAction(e.target.value === 'off' ? 'off' : 'on')}
                className="min-h-[44px] rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[12.5px] text-[var(--ink-primary)] focus:outline-none"
                aria-label="Ação"
              >
                <option value="on">Ligar</option>
                <option value="off">Desligar</option>
              </select>
              <select
                value={newRepeat}
                onChange={(e) => setNewRepeat(e.target.value as BleTimerRepeat)}
                className="min-h-[44px] rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--ink-primary)] focus:outline-none"
                aria-label="Repetição"
              >
                <option value="daily">Todo dia</option>
                <option value="weekdays">Seg–Sex</option>
                <option value="weekends">Sáb–Dom</option>
                <option value="once">1 vez</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleSaveNewTimer}
              className="ios-tap touch-target mt-2.5 flex w-full items-center justify-center gap-2 rounded-[12px] border border-[var(--border-active)] bg-[var(--bg-control)] text-[13px] font-medium text-[var(--ink-primary)]"
            >
              <Plus className="h-4 w-4" />
              <span>Adicionar e Gravar na Fita</span>
            </button>

            {timers.length > 0 && (
              <div className="mt-3 flex flex-col gap-2 border-t border-[var(--border-hairline)] pt-3">
                {timers.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2"
                  >
                    <div>
                      <div className="type-tile text-[var(--ink-primary)]">
                        {String(item.hour).padStart(2, '0')}:
                        {String(item.minute).padStart(2, '0')} ·{' '}
                        {item.action === 'on' ? 'Ligar' : 'Desligar'}
                      </div>
                      <div className="type-mono mt-0.5 text-[var(--ink-secondary)]">
                        {REPEAT_LABELS[item.repeat]}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteHardwareTimer(item.id)}
                      className="ios-tap touch-target flex items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:text-[var(--accent-danger)]"
                      aria-label="Remover horário"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={onClearHardwareTimers}
                  className="type-mono mt-1 self-end text-[var(--ink-muted)] hover:text-[var(--accent-danger)]"
                >
                  Limpar Todos
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
