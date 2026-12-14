import { useState } from 'react';
import { Power, SlidersHorizontal } from 'lucide-react';
import type { PoolZoneState } from '../types/devices';
import { rgbToHex } from '../services/magicHome';

interface PoolPhotoStageProps {
  pool: PoolZoneState;
  waterfall: PoolZoneState;
  pergolaOn: boolean;
  onTogglePoolPower: () => void;
  onOpenRgbSheet: () => void;
}

const POOL_WATER_CLIP_PATH =
  'polygon(32.5% 74.5%, 89.0% 72.8%, 86.2% 100%, 0% 100%, 0% 91.2%)';

export function PoolPhotoStage({
  pool,
  waterfall,
  pergolaOn,
  onTogglePoolPower,
  onOpenRgbSheet,
}: PoolPhotoStageProps) {
  const [photoLoaded, setPhotoLoaded] = useState(true);
  const poolHex = rgbToHex(pool.color);
  const waterfallHex = rgbToHex(waterfall.color);
  const poolAlpha = pool.on ? Math.max(0.28, pool.brightness / 100) : 0;
  const waterfallAlpha = waterfall.on ? Math.max(0.24, waterfall.brightness / 100) : 0;

  return (
    <section
      className="relative w-full overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[#0E1116]"
      style={{ aspectRatio: '16 / 10' }}
      aria-label="Monitor óptico da piscina e cascata"
    >
      {/* Real House Photograph */}
      {photoLoaded ? (
        <img
          src="/pool-real.jpg"
          alt="Área externa da piscina com cascata e pergolado"
          onError={() => setPhotoLoaded(false)}
          className="ios-ambient h-full w-full object-cover"
          style={{
            filter: pool.on || pergolaOn ? 'brightness(0.92) contrast(1.04)' : 'brightness(0.58) contrast(1.06)',
          }}
        />
      ) : (
        /* Graceful architectural dark fallback if public/pool-real.jpg is not yet placed */
        <div
          className="ios-ambient relative flex h-full w-full flex-col justify-between p-4"
          style={{
            backgroundColor: '#0D1015',
            backgroundImage:
              'linear-gradient(to right, rgba(244,241,234,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(244,241,234,0.03) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        >
          <div className="flex items-center justify-between">
            <span className="type-mono text-[var(--ink-secondary)]">PISCINA · FOTO REAL</span>
            <span className="type-mono text-[var(--ink-muted)]">/public/pool-real.jpg</span>
          </div>
        </div>
      )}

      {/* Subtle 2400K Pergola Filament Wash */}
      <div
        className="ios-ambient pointer-events-none absolute inset-0"
        style={{
          backgroundColor: '#F5A623',
          mixBlendMode: 'soft-light',
          opacity: pergolaOn ? 0.24 : 0,
        }}
      />

      {/* Pool Water Optical RGB Tint Layer (Exact polygon mask) */}
      <div
        className="ios-ambient pointer-events-none absolute inset-0"
        style={{
          clipPath: POOL_WATER_CLIP_PATH,
          backgroundColor: poolHex,
          mixBlendMode: 'color',
          opacity: pool.on ? Math.min(0.92, poolAlpha * 0.95) : 0,
        }}
      />

      {/* Pool Specular Reflector Screen Layer (2x35W underwater projectors) */}
      <div
        className="ios-ambient pointer-events-none absolute inset-0"
        style={{
          clipPath: POOL_WATER_CLIP_PATH,
          backgroundImage: `linear-gradient(15deg, rgba(${pool.color.r}, ${pool.color.g}, ${pool.color.b}, 0.58) 0%, rgba(${pool.color.r}, ${pool.color.g}, ${pool.color.b}, 0.14) 68%, transparent 100%)`,
          mixBlendMode: 'screen',
          opacity: pool.on ? poolAlpha : 0,
        }}
      />

      {/* Waterfall Curtain Optical Layer (1m independent LED strip) */}
      <div
        className="ios-ambient pointer-events-none absolute"
        style={{
          left: '48%',
          top: '56%',
          width: '22%',
          height: '21%',
          borderRadius: '4px',
          backgroundImage: `linear-gradient(to bottom, ${waterfallHex}, rgba(${waterfall.color.r}, ${waterfall.color.g}, ${waterfall.color.b}, 0.15))`,
          mixBlendMode: 'screen',
          opacity: waterfall.on ? waterfallAlpha * 0.78 : 0,
        }}
      />

      {/* Bottom Hairline Overlay Controls (Zero clutter) */}
      <div
        className="absolute inset-x-0 bottom-0 flex items-end justify-between p-3"
        style={{
          backgroundImage: 'linear-gradient(to top, rgba(9, 10, 12, 0.86) 0%, rgba(9, 10, 12, 0.36) 65%, transparent 100%)',
        }}
      >
        <button
          type="button"
          onClick={onOpenRgbSheet}
          className="ios-tap touch-target flex items-center gap-2.5 rounded-[var(--radius-pill)] border border-[rgba(244,241,234,0.14)] bg-[rgba(18,20,24,0.78)] px-3 py-1.5 backdrop-blur-md"
        >
          <span
            className="h-3 w-3 shrink-0 rounded-full border border-white/30"
            style={{
              backgroundColor: pool.on ? poolHex : '#63625E',
            }}
          />
          <div className="text-left">
            <div className="type-tile leading-none text-[#F4F1EA]">Piscina & Cascata</div>
            <div className="type-mono mt-1 text-[#9C9A94]">
              {pool.on ? `${poolHex} · ${pool.brightness}%` : 'Desligada'}
            </div>
          </div>
          <SlidersHorizontal className="ml-1 h-3.5 w-3.5 text-[#9C9A94]" />
        </button>

        <button
          type="button"
          onClick={onTogglePoolPower}
          aria-label={pool.on ? 'Desligar LED da piscina' : 'Ligar LED da piscina'}
          className="ios-tap touch-target flex h-11 w-11 items-center justify-center rounded-full border backdrop-blur-md"
          style={{
            borderColor: pool.on ? `rgba(${pool.color.r}, ${pool.color.g}, ${pool.color.b}, 0.65)` : 'rgba(244,241,234,0.16)',
            backgroundColor: pool.on ? `rgba(${pool.color.r}, ${pool.color.g}, ${pool.color.b}, 0.24)` : 'rgba(18,20,24,0.78)',
            color: '#F4F1EA',
          }}
        >
          <Power className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
