import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Bluetooth,
  BluetoothConnected,
  Maximize2,
  Minimize2,
  Power,
  Trash2,
  WifiOff,
  Zap,
} from 'lucide-react';
import type {
  BleDeviceInfo,
  BleLogEntry,
  BleProtocolId,
  BleZoneSlot,
  IllumiBleConfig,
  RgbColor,
  TransportMode,
} from '../types/devices';
import {
  BLE_PROTOCOLS,
  clearBleLogs,
  connectBleSlot,
  disconnectBleSlot,
  getConnectedBleSlots,
  isBleSupported,
  selectBleCharacteristic,
  sendBlePower,
  sendBleRgb,
  subscribeBleLogs,
} from '../services/illumiBle';

interface IosTestBenchProps {
  children: ReactNode;
  transportMode: TransportMode;
  onChangeTransportMode: (mode: TransportMode) => void;
  bleConfig: IllumiBleConfig;
  onUpdateBleConfig: (patch: Partial<IllumiBleConfig>) => void;
  bleConnections: Record<BleZoneSlot, BleDeviceInfo | null>;
  onQuickPoolColor: (color: RgbColor, on: boolean) => void;
  poolOn: boolean;
}

type BenchViewportMode = 'iphone16pro' | 'fullscreen';

export function IosTestBench({
  children,
  transportMode,
  onChangeTransportMode,
  bleConfig,
  onUpdateBleConfig,
  bleConnections,
  onQuickPoolColor,
  poolOn,
}: IosTestBenchProps) {
  const isNative = Capacitor.isNativePlatform();
  const [windowSize, setWindowSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 393,
    height: typeof window !== 'undefined' ? window.innerHeight : 852,
  }));
  const [viewportMode, setViewportMode] = useState<BenchViewportMode>('iphone16pro');
  const [connectingSlot, setConnectingSlot] = useState<BleZoneSlot | null>(null);
  const [bleError, setBleError] = useState<string | null>(null);
  const [logs, setLogs] = useState<readonly BleLogEntry[]>([]);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  );

  useEffect(() => {
    const onResize = () => {
      setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    return subscribeBleLogs(setLogs);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setClockText(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    }, 15_000);
    return () => clearInterval(timer);
  }, []);

  const showDesktopBench = !isNative && windowSize.width >= 768;

  if (!showDesktopBench) {
    return (
      <div className="relative h-[100svh] w-full overflow-hidden bg-[var(--bg-base)] text-[var(--ink-primary)]">
        {children}
      </div>
    );
  }

  if (viewportMode === 'fullscreen') {
    return (
      <div className="relative h-[100svh] w-full overflow-hidden bg-[var(--bg-base)] text-[var(--ink-primary)]">
        {children}
        <button
          type="button"
          onClick={() => setViewportMode('iphone16pro')}
          className="ios-tap touch-target fixed right-4 bottom-20 z-50 flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--border-active)] bg-[var(--bg-elevated)] px-3.5 py-2 text-[var(--ink-primary)] shadow-lg"
          title="Voltar para iPhone 16 Pro (393×852)"
        >
          <Minimize2 className="h-4 w-4" />
          <span className="type-meta font-medium">iPhone 16 Pro</span>
        </button>
      </div>
    );
  }

  const outerFrameWidth = 393 + 24; // 417px
  const outerFrameHeight = 852 + 24; // 876px
  const availableHeight = Math.max(540, windowSize.height - 32);
  const availableWidth = Math.max(320, windowSize.width - 340 - 72);
  const phoneScale = Math.min(1, availableHeight / outerFrameHeight, availableWidth / outerFrameWidth);

  const phoneVars: CSSProperties = {
    ['--sat' as string]: '59px',
    ['--sab' as string]: '34px',
  };

  const bleSupported = isBleSupported();

  const handlePairSlot = async (slot: BleZoneSlot) => {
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
      setBleError(err instanceof Error ? err.message : 'Falha ao parear dispositivo BLE.');
    } finally {
      setConnectingSlot(null);
    }
  };

  const resolveBenchSlots = (): BleZoneSlot[] => {
    if (transportMode === 'mock') return ['pool', 'waterfall'];
    const active = getConnectedBleSlots();
    return active.length > 0 ? active : ['pool'];
  };

  const handleQuickPower = async (nextOn: boolean) => {
    onQuickPoolColor({ r: 0, g: 180, b: 255 }, nextOn);
    await sendBlePower({
      slots: resolveBenchSlots(),
      on: nextOn,
      protocol: bleConfig.protocol,
      mode: transportMode,
    });
  };

  const handleQuickColor = async (color: RgbColor) => {
    onQuickPoolColor(color, true);
    await sendBleRgb({
      slots: resolveBenchSlots(),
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

  const renderSlotRow = (slot: BleZoneSlot, title: string) => {
    const conn = bleConnections[slot];
    const isBusy = connectingSlot === slot;
    return (
      <div className="rounded-[12px] border border-[rgba(244,241,234,0.08)] bg-[#121418] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="type-mono text-[#9C9A94]">{title}</div>
            <div className="mt-0.5 truncate text-[12px] font-medium text-[#F4F1EA]">
              {conn ? conn.name : 'Não pareado'}
            </div>
          </div>

          {conn ? (
            <button
              type="button"
              onClick={() => void disconnectBleSlot(slot)}
              className="ios-tap min-h-[34px] shrink-0 rounded-[8px] border border-[rgba(255,69,58,0.3)] bg-[rgba(255,69,58,0.12)] px-2.5 text-[11px] font-medium text-[#FF453A]"
            >
              Desconectar
            </button>
          ) : (
            <button
              type="button"
              disabled={isBusy || !bleSupported}
              onClick={() => void handlePairSlot(slot)}
              className="ios-tap min-h-[34px] shrink-0 rounded-[8px] border border-[rgba(244,241,234,0.16)] bg-[#232730] px-2.5 text-[11px] font-medium text-[#F4F1EA] disabled:opacity-45"
            >
              {isBusy ? 'Pareando...' : 'Parear BLE'}
            </button>
          )}
        </div>

        {conn && conn.discoveredChars.length > 0 && (
          <div className="mt-2">
            <select
              value={`${conn.serviceUuid}::${conn.writeCharUuid}`}
              onChange={(e) => {
                const [svc, chr] = e.target.value.split('::');
                if (svc && chr) selectBleCharacteristic(slot, svc, chr);
              }}
              className="w-full rounded-[8px] border border-[rgba(244,241,234,0.10)] bg-[#1A1D23] px-2 py-1 font-mono text-[11px] text-[#9C9A94] focus:outline-none"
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
    <div className="flex min-h-screen w-full items-center justify-center gap-7 overflow-auto bg-[#050608] px-6 py-4 text-[#F4F1EA]">
      {/* Centerpiece iPhone 16 Pro Hardware Frame */}
      <div
        className="flex shrink-0 items-center justify-center"
        style={{
          width: `${Math.round(outerFrameWidth * phoneScale)}px`,
          height: `${Math.round(outerFrameHeight * phoneScale)}px`,
        }}
      >
        <div
          className="relative shrink-0 shadow-[0_28px_70px_rgba(0,0,0,0.75)]"
          style={{
            width: `${outerFrameWidth}px`,
            height: `${outerFrameHeight}px`,
            padding: '12px',
            borderRadius: '56px',
            backgroundColor: '#181A1F',
            border: '1px solid rgba(244, 241, 234, 0.14)',
            transform: `scale(${phoneScale})`,
            transformOrigin: 'center center',
          }}
        >
          {/* Logical 393x852 iOS Viewport */}
          <div
            style={{
              ...phoneVars,
              width: '393px',
              height: '852px',
              borderRadius: '44px',
            }}
            className="relative overflow-hidden bg-[var(--bg-base)] text-[var(--ink-primary)]"
          >
            {/* iOS Status Bar flanking Dynamic Island */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-40 flex h-[54px] items-center justify-between px-7 pt-1 text-[13px] font-semibold tracking-tight text-[var(--ink-primary)]">
              <span className="tabular-nums">{clockText}</span>
              <div className="flex items-center gap-1.5">
                <span className="type-mono text-[10px] opacity-80">
                  {transportMode === 'ble' ? 'BLE' : 'MOCK'}
                </span>
                <div className="h-[11px] w-[22px] rounded-[3.5px] border border-current p-[1.5px] opacity-85">
                  <div className="h-full w-4/5 rounded-[1.5px] bg-current" />
                </div>
              </div>
            </div>

            {/* Dynamic Island */}
            <div
              className="pointer-events-none absolute left-1/2 z-50 -translate-x-1/2 bg-[#000000]"
              style={{
                top: '11px',
                width: '126px',
                height: '37px',
                borderRadius: '999px',
              }}
            />

            {/* App Content */}
            <div className="h-full w-full overflow-hidden">{children}</div>

            {/* Home Indicator */}
            <div
              className="pointer-events-none absolute left-1/2 z-50 -translate-x-1/2 bg-[var(--ink-primary)] opacity-35"
              style={{
                bottom: '8px',
                width: '134px',
                height: '5px',
                borderRadius: '999px',
              }}
            />
          </div>
        </div>
      </div>

      {/* Right-Side Hardware Test Panel (340px wide, outside phone bezel) */}
      <aside
        className="flex h-[852px] max-h-[calc(100vh-32px)] w-[340px] shrink-0 flex-col gap-3 overflow-y-auto rounded-[22px] border border-[rgba(244,241,234,0.08)] bg-[#121418] p-4"
        aria-label="Bancada de Testes Hardware"
      >
        {/* Bench Header + Viewport Toggle */}
        <div className="flex items-center justify-between border-b border-[rgba(244,241,234,0.08)] pb-3">
          <div>
            <p className="type-mono text-[#9C9A94]">iOS Test Bench · 393×852</p>
            <h2 className="type-section mt-0.5 text-[#F4F1EA]">illumiHome · BLE</h2>
          </div>
          <button
            type="button"
            onClick={() => setViewportMode('fullscreen')}
            className="ios-tap touch-target flex items-center gap-1.5 rounded-[999px] border border-[rgba(244,241,234,0.12)] bg-[#1A1D23] px-3 py-1.5 text-[12px] font-medium text-[#F4F1EA] hover:border-[rgba(244,241,234,0.22)]"
            title="Expandir Tela Cheia"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Expandir</span>
          </button>
        </div>

        {/* Transport Mode Switch */}
        <div className="rounded-[18px] border border-[rgba(244,241,234,0.08)] bg-[#1A1D23] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="type-mono text-[#9C9A94]">Modo de Transporte</span>
            <span
              className={`type-mono ${transportMode === 'ble' ? 'text-[#30D158]' : 'text-[#F5A623]'}`}
            >
              {transportMode === 'ble' ? 'Bluetooth GATT' : 'Simulação'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 rounded-[12px] bg-[#090A0C] p-1">
            <button
              type="button"
              onClick={() => onChangeTransportMode('ble')}
              className={`ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[10px] px-2 text-[12px] font-medium ${
                transportMode === 'ble'
                  ? 'border border-[rgba(244,241,234,0.18)] bg-[#232730] text-[#F4F1EA]'
                  : 'text-[#9C9A94]'
              }`}
            >
              {bleConnections.pool || bleConnections.waterfall ? (
                <BluetoothConnected className="h-3.5 w-3.5 text-[#00B4FF]" />
              ) : (
                <Bluetooth className="h-3.5 w-3.5" />
              )}
              <span>Bluetooth BLE</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTransportMode('mock')}
              className={`ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[10px] px-2 text-[12px] font-medium ${
                transportMode === 'mock'
                  ? 'border border-[rgba(244,241,234,0.18)] bg-[#232730] text-[#F4F1EA]'
                  : 'text-[#9C9A94]'
              }`}
            >
              <WifiOff className="h-3.5 w-3.5" />
              <span>Mock</span>
            </button>
          </div>
        </div>

        {/* BLE Pairing + 4-Protocol Detector */}
        <div className="rounded-[18px] border border-[rgba(244,241,234,0.08)] bg-[#1A1D23] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="type-mono text-[#9C9A94]">Pareamento illumiHome</span>
            <Bluetooth className="h-3.5 w-3.5 text-[#00B4FF]" />
          </div>

          {!bleSupported && (
            <p className="mb-2 rounded-[10px] border border-[rgba(245,166,35,0.3)] bg-[rgba(245,166,35,0.1)] p-2 text-[11px] text-[#F5A623]">
              Web Bluetooth indisponível neste navegador. Abra em Opera/Chrome no Windows ou use o CasaOS.ipa no iPhone.
            </p>
          )}

          {bleError && <p className="mb-2 text-[11.5px] text-[#FF453A]">{bleError}</p>}

          <div className="flex flex-col gap-2">
            {renderSlotRow('pool', 'Piscina (2×35W)')}
            {renderSlotRow('waterfall', 'Cascata (1m)')}
          </div>

          <div className="mt-3">
            <div className="type-mono mb-1.5 text-[#9C9A94]">Protocolo de Bytes BLE</div>
            <div className="grid grid-cols-2 gap-1.5">
              {BLE_PROTOCOLS.map((proto) => {
                const active = bleConfig.protocol === proto.id;
                return (
                  <button
                    key={proto.id}
                    type="button"
                    onClick={() => onUpdateBleConfig({ protocol: proto.id as BleProtocolId })}
                    className={`ios-tap min-h-[36px] rounded-[10px] border px-2 py-1 text-left ${
                      active
                        ? 'border-[rgba(244,241,234,0.22)] bg-[#232730] text-[#F4F1EA]'
                        : 'border-[rgba(244,241,234,0.07)] bg-[#121418] text-[#9C9A94]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold">{proto.label}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Quick Bench Actions */}
        <div className="rounded-[18px] border border-[rgba(244,241,234,0.08)] bg-[#1A1D23] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="type-mono text-[#9C9A94]">Ações Rápidas BLE</span>
            <Zap className="h-3.5 w-3.5 text-[#F5A623]" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleQuickPower(!poolOn)}
              className="ios-tap touch-target col-span-2 flex items-center justify-center gap-2 rounded-[12px] border border-[rgba(244,241,234,0.16)] bg-[#232730] px-3 text-[12px] font-semibold text-[#F4F1EA]"
            >
              <Power className="h-3.5 w-3.5" />
              <span>{poolOn ? 'Desligar Piscina (OFF)' : 'Ligar Piscina (ON)'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleQuickColor({ r: 255, g: 38, b: 38 })}
              className="ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[12px] border border-[rgba(244,241,234,0.10)] bg-[#121418] text-[12px] font-medium"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-[#FF2626]" />
              <span>Vermelho</span>
            </button>
            <button
              type="button"
              onClick={() => void handleQuickColor({ r: 0, g: 140, b: 255 })}
              className="ios-tap touch-target flex items-center justify-center gap-1.5 rounded-[12px] border border-[rgba(244,241,234,0.10)] bg-[#121418] text-[12px] font-medium"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-[#008CFF]" />
              <span>Azul</span>
            </button>
            <button
              type="button"
              onClick={() => void handleQuickColor({ r: 0, g: 224, b: 120 })}
              className="ios-tap touch-target col-span-2 flex items-center justify-center gap-1.5 rounded-[12px] border border-[rgba(244,241,234,0.10)] bg-[#121418] text-[12px] font-medium"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-[#00E078]" />
              <span>Verde Esmeralda</span>
            </button>
          </div>
        </div>

        {/* Live BLE GATT Hex & Latency Log */}
        <div className="flex min-h-[170px] flex-1 flex-col rounded-[18px] border border-[rgba(244,241,234,0.08)] bg-[#1A1D23] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="type-mono text-[#9C9A94]">Frames BLE GATT (Últimos 12)</span>
            <button
              type="button"
              onClick={clearBleLogs}
              className="ios-tap flex h-8 w-8 items-center justify-center rounded-[8px] text-[#9C9A94] hover:bg-[#232730] hover:text-[#F4F1EA]"
              title="Limpar log"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5 font-mono text-[11px]">
            {logs.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-[12px] border border-dashed border-[rgba(244,241,234,0.08)] p-4 text-center text-[#63625E]">
                Pareie o controlador illumiHome BLE ou use o modo Mock para inspecionar os frames GATT.
              </div>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-[10px] border border-[rgba(244,241,234,0.07)] bg-[#121418] px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="truncate text-[#9C9A94]">
                      {entry.timestamp} · {entry.target} ({entry.charShort})
                    </span>
                    <span className={entry.ok ? 'text-[#30D158]' : 'text-[#FF453A]'}>
                      {entry.ok ? `${entry.latencyMs}ms OK` : 'FALHA'}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-[#F4F1EA]">
                    {entry.hexFrame}
                  </div>
                  {entry.note && (
                    <div className="mt-0.5 truncate text-[10px] text-[#63625E]">{entry.note}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
