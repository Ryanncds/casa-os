import { useCallback, useEffect, useState } from 'react';
import { Bluetooth, Moon, Power, Sun, Waves } from 'lucide-react';
import type {
  AppTab,
  BleDeviceInfo,
  BleTimerSchedule,
  BleZoneSlot,
  IllumiBleConfig,
  PoolZoneState,
  RgbColor,
  ThemeMode,
  TransportMode,
  ZoneTarget,
} from './types/devices';
import { rgbToHex } from './services/magicHome';
import {
  clearBleTimers,
  DEFAULT_ILLUMI_BLE_CONFIG,
  getBleConnections,
  getConnectedBleSlots,
  kelvinToRgb,
  queueThrottledBleBrightness,
  queueThrottledBleSpeed,
  queueThrottledBleSync,
  queueThrottledBleWhite,
  sanitizeBleProtocol,
  saveBleTimers,
  sendBleEffect,
  sendBlePower,
  subscribeBleConnections,
  syncBleClock,
} from './services/illumiBle';
import {
  hydrateFromPreferences,
  readLocalJson,
  triggerHaptic,
  writeLocalJson,
} from './services/storage';
import { IosTestBench } from './components/IosTestBench';
import { LightStudioView } from './components/LightStudioView';
import { BluetoothView } from './components/BluetoothView';

const DEFAULT_POOL_STATE: PoolZoneState = {
  on: true,
  mode: 'color',
  color: { r: 0, g: 180, b: 255 },
  kelvin: 3000,
  effectId: 0,
  effectSpeed: 65,
  brightness: 88,
};

const DEFAULT_WATERFALL_STATE: PoolZoneState = {
  on: true,
  mode: 'color',
  color: { r: 0, g: 180, b: 255 },
  kelvin: 3000,
  effectId: 0,
  effectSpeed: 65,
  brightness: 88,
};

function readInitialTransportMode(): TransportMode {
  const stored = readLocalJson<string>('transportMode', 'ble');
  return stored === 'mock' ? 'mock' : 'ble';
}

function hydrateZoneState(key: string, fallback: PoolZoneState): PoolZoneState {
  const raw = readLocalJson<Partial<PoolZoneState>>(key, {});
  return {
    ...fallback,
    ...raw,
    mode:
      raw.mode === 'white' || raw.mode === 'effect' || raw.mode === 'color'
        ? raw.mode
        : 'color',
    kelvin: typeof raw.kelvin === 'number' ? raw.kelvin : fallback.kelvin,
    effectId: typeof raw.effectId === 'number' ? raw.effectId : fallback.effectId,
    effectSpeed: typeof raw.effectSpeed === 'number' ? raw.effectSpeed : fallback.effectSpeed,
    brightness: typeof raw.brightness === 'number' ? raw.brightness : fallback.brightness,
  };
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => readLocalJson<ThemeMode>('theme', 'dark'));
  const [activeTab, setActiveTab] = useState<AppTab>('lights');
  const [zoneTarget, setZoneTarget] = useState<ZoneTarget>('all');
  const [transportMode, setTransportMode] = useState<TransportMode>(readInitialTransportMode);
  const [bleConfig, setBleConfig] = useState<IllumiBleConfig>(() => {
    const saved = readLocalJson<Partial<IllumiBleConfig>>('illumiBleConfig', {});
    return {
      ...DEFAULT_ILLUMI_BLE_CONFIG,
      ...saved,
      protocol: sanitizeBleProtocol(saved.protocol),
    };
  });
  const [bleConnections, setBleConnections] = useState<Record<BleZoneSlot, BleDeviceInfo | null>>(
    () => getBleConnections(),
  );
  const [poolState, setPoolState] = useState<PoolZoneState>(() =>
    hydrateZoneState('poolState', DEFAULT_POOL_STATE),
  );
  const [waterfallState, setWaterfallState] = useState<PoolZoneState>(() =>
    hydrateZoneState('waterfallState', DEFAULT_WATERFALL_STATE),
  );
  const [timers, setTimers] = useState<BleTimerSchedule[]>(() =>
    readLocalJson<BleTimerSchedule[]>('bleTimers', []),
  );
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null);
  const [sleepSecondsLeft, setSleepSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    return subscribeBleConnections(setBleConnections);
  }, []);

  useEffect(() => {
    void (async () => {
      const savedBle = await hydrateFromPreferences<Partial<IllumiBleConfig>>('illumiBleConfig');
      if (savedBle) {
        setBleConfig({
          ...DEFAULT_ILLUMI_BLE_CONFIG,
          ...savedBle,
          protocol: sanitizeBleProtocol(savedBle.protocol),
        });
      }
      const savedTheme = await hydrateFromPreferences<ThemeMode>('theme');
      if (savedTheme) setTheme(savedTheme);
      const savedTimers = await hydrateFromPreferences<BleTimerSchedule[]>('bleTimers');
      if (savedTimers) setTimers(savedTimers);
    })();
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    writeLocalJson('theme', theme);
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    const displayRgb =
      poolState.mode === 'white' ? kelvinToRgb(poolState.kelvin) : poolState.color;
    root.style.setProperty('--accent-pool-hex', rgbToHex(displayRgb));
    root.style.setProperty(
      '--accent-pool-rgb',
      `${displayRgb.r}, ${displayRgb.g}, ${displayRgb.b}`,
    );
    writeLocalJson('poolState', poolState);
  }, [poolState]);

  useEffect(() => {
    writeLocalJson('waterfallState', waterfallState);
  }, [waterfallState]);

  useEffect(() => {
    writeLocalJson('transportMode', transportMode);
  }, [transportMode]);

  useEffect(() => {
    writeLocalJson('illumiBleConfig', bleConfig);
  }, [bleConfig]);

  useEffect(() => {
    writeLocalJson('bleTimers', timers);
  }, [timers]);

  const resolveSlotsForTarget = useCallback(
    (target: ZoneTarget): BleZoneSlot[] => {
      if (target === 'pool') return ['pool'];
      if (target === 'waterfall') return ['waterfall'];
      if (transportMode === 'mock') return ['pool', 'waterfall'];
      const connected = getConnectedBleSlots();
      return connected.length > 0 ? connected : ['pool', 'waterfall'];
    },
    [transportMode],
  );

  // In-app sleep countdown timer
  useEffect(() => {
    if (sleepEndAt === null) {
      setSleepSecondsLeft(null);
      return;
    }

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((sleepEndAt - Date.now()) / 1000));
      setSleepSecondsLeft(remaining);
      if (remaining <= 0) {
        setSleepEndAt(null);
        setSleepSecondsLeft(null);
        setPoolState((prev) => ({ ...prev, on: false }));
        setWaterfallState((prev) => ({ ...prev, on: false }));
        void sendBlePower({
          slots: resolveSlotsForTarget('all'),
          on: false,
          protocol: bleConfig.protocol,
          mode: transportMode,
        });
      }
    };

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [bleConfig.protocol, resolveSlotsForTarget, sleepEndAt, transportMode]);

  const updateBleConfig = useCallback((patch: Partial<IllumiBleConfig>) => {
    setBleConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const applyTargetPatch = useCallback(
    (patch: Partial<PoolZoneState>): { prev: PoolZoneState; next: PoolZoneState } => {
      const prev = zoneTarget === 'waterfall' ? waterfallState : poolState;
      const next = { ...prev, ...patch };
      if (zoneTarget === 'all' || zoneTarget === 'pool') {
        setPoolState((p) => ({ ...p, ...patch }));
      }
      if (zoneTarget === 'all' || zoneTarget === 'waterfall') {
        setWaterfallState((w) => ({ ...w, ...patch }));
      }
      return { prev, next };
    },
    [poolState, waterfallState, zoneTarget],
  );

  const handleTogglePower = useCallback(() => {
    triggerHaptic('medium');
    const current = zoneTarget === 'waterfall' ? waterfallState : poolState;
    const nextOn = !current.on;
    applyTargetPatch({ on: nextOn });

    const slots = resolveSlotsForTarget(zoneTarget);
    void sendBlePower({
      slots,
      on: nextOn,
      protocol: bleConfig.protocol,
      mode: transportMode,
    });
  }, [
    applyTargetPatch,
    bleConfig.protocol,
    poolState,
    resolveSlotsForTarget,
    transportMode,
    waterfallState,
    zoneTarget,
  ]);

  const handleChangeColor = useCallback(
    (color: RgbColor) => {
      const { prev, next } = applyTargetPatch({ mode: 'color', color, on: true });
      const slots = resolveSlotsForTarget(zoneTarget);
      queueThrottledBleSync(zoneTarget, {
        slots,
        r: next.color.r,
        g: next.color.g,
        b: next.color.b,
        brightness: next.brightness,
        on: true,
        sendPowerFirst: !prev.on,
        protocol: bleConfig.protocol,
        mode: transportMode,
      });
    },
    [applyTargetPatch, bleConfig.protocol, resolveSlotsForTarget, transportMode, zoneTarget],
  );

  const handleChangeKelvin = useCallback(
    (kelvin: number) => {
      const { prev, next } = applyTargetPatch({ mode: 'white', kelvin, on: true });
      const slots = resolveSlotsForTarget(zoneTarget);
      queueThrottledBleWhite(zoneTarget, {
        slots,
        kelvin: next.kelvin,
        brightness: next.brightness,
        on: true,
        sendPowerFirst: !prev.on,
        protocol: bleConfig.protocol,
        mode: transportMode,
      });
    },
    [applyTargetPatch, bleConfig.protocol, resolveSlotsForTarget, transportMode, zoneTarget],
  );

  const handleChangeBrightness = useCallback(
    (brightness: number) => {
      const { next } = applyTargetPatch({ brightness, on: true });
      const slots = resolveSlotsForTarget(zoneTarget);
      queueThrottledBleBrightness(zoneTarget, {
        slots,
        modeType: next.mode,
        color: next.color,
        kelvin: next.kelvin,
        brightness: next.brightness,
        on: true,
        protocol: bleConfig.protocol,
        mode: transportMode,
      });
    },
    [applyTargetPatch, bleConfig.protocol, resolveSlotsForTarget, transportMode, zoneTarget],
  );

  const handleSelectEffect = useCallback(
    (effectId: number) => {
      triggerHaptic('light');
      const { prev, next } = applyTargetPatch({ mode: 'effect', effectId, on: true });
      const slots = resolveSlotsForTarget(zoneTarget);
      void sendBleEffect({
        slots,
        effectId: next.effectId,
        effectSpeed: next.effectSpeed,
        brightness: next.brightness,
        on: true,
        sendPowerFirst: !prev.on,
        protocol: bleConfig.protocol,
        mode: transportMode,
      });
    },
    [applyTargetPatch, bleConfig.protocol, resolveSlotsForTarget, transportMode, zoneTarget],
  );

  const handleChangeEffectSpeed = useCallback(
    (effectSpeed: number) => {
      const { next } = applyTargetPatch({ mode: 'effect', effectSpeed, on: true });
      const slots = resolveSlotsForTarget(zoneTarget);
      queueThrottledBleSpeed(zoneTarget, {
        slots,
        effectId: next.effectId,
        effectSpeed: next.effectSpeed,
        brightness: next.brightness,
        on: true,
        protocol: bleConfig.protocol,
        mode: transportMode,
      });
    },
    [applyTargetPatch, bleConfig.protocol, resolveSlotsForTarget, transportMode, zoneTarget],
  );

  const handleStartSleepTimer = useCallback((minutes: number) => {
    triggerHaptic('light');
    setSleepEndAt(Date.now() + minutes * 60_000);
  }, []);

  const handleCancelSleepTimer = useCallback(() => {
    setSleepEndAt(null);
    setSleepSecondsLeft(null);
  }, []);

  const handleAddHardwareTimer = useCallback(
    (draft: Omit<BleTimerSchedule, 'id'>) => {
      triggerHaptic('medium');
      const created: BleTimerSchedule = {
        ...draft,
        id: `${Date.now()}`,
      };
      const nextTimers = [...timers, created];
      setTimers(nextTimers);
      void saveBleTimers(resolveSlotsForTarget(zoneTarget), nextTimers, transportMode);
    },
    [resolveSlotsForTarget, timers, transportMode, zoneTarget],
  );

  const handleDeleteHardwareTimer = useCallback(
    (timerId: string) => {
      const nextTimers = timers.filter((t) => t.id !== timerId);
      setTimers(nextTimers);
      void saveBleTimers(resolveSlotsForTarget(zoneTarget), nextTimers, transportMode);
    },
    [resolveSlotsForTarget, timers, transportMode, zoneTarget],
  );

  const handleClearHardwareTimers = useCallback(() => {
    setTimers([]);
    void clearBleTimers(resolveSlotsForTarget(zoneTarget), transportMode);
  }, [resolveSlotsForTarget, transportMode, zoneTarget]);

  const handleSyncClock = useCallback(() => {
    triggerHaptic('light');
    void syncBleClock(resolveSlotsForTarget(zoneTarget), transportMode);
  }, [resolveSlotsForTarget, transportMode, zoneTarget]);

  const handleQuickPoolColor = useCallback((color: RgbColor, on: boolean) => {
    setPoolState((p) => ({ ...p, mode: 'color', color, on }));
    setWaterfallState((w) => ({ ...w, mode: 'color', color, on }));
  }, []);

  const handleQuickWhite = useCallback((kelvin: number) => {
    setPoolState((p) => ({ ...p, mode: 'white', kelvin, on: true }));
    setWaterfallState((w) => ({ ...w, mode: 'white', kelvin, on: true }));
  }, []);

  const handleMasterOff = useCallback(() => {
    triggerHaptic('heavy');
    setPoolState((p) => ({ ...p, on: false }));
    setWaterfallState((w) => ({ ...w, on: false }));
    void sendBlePower({
      slots: resolveSlotsForTarget('all'),
      on: false,
      protocol: bleConfig.protocol,
      mode: transportMode,
    });
  }, [bleConfig.protocol, resolveSlotsForTarget, transportMode]);

  const connectedCount = getConnectedBleSlots().length;

  return (
    <IosTestBench
      transportMode={transportMode}
      onChangeTransportMode={setTransportMode}
      bleConfig={bleConfig}
      onUpdateBleConfig={updateBleConfig}
      bleConnections={bleConnections}
      onQuickPoolColor={handleQuickPoolColor}
      poolOn={poolState.on}
    >
      <div className="flex h-full w-full flex-col bg-[var(--bg-base)] text-[var(--ink-primary)]">
        {/* Aura Industrial Header */}
        <header
          className="flex shrink-0 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-base)] px-4 pb-3"
          style={{ paddingTop: 'calc(var(--sat) + 6px)' }}
        >
          <div>
            <h1 className="type-hero text-[var(--ink-primary)]">CASA · OS</h1>
            <button
              type="button"
              onClick={() => setActiveTab('bluetooth')}
              className="mt-1 flex items-center gap-1.5 text-left"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor:
                    transportMode === 'mock'
                      ? 'var(--accent-signal)'
                      : connectedCount > 0
                        ? 'var(--accent-ok)'
                        : 'var(--ink-muted)',
                }}
              />
              <span className="type-mono text-[var(--ink-secondary)]">
                {transportMode === 'mock'
                  ? 'Simulação · LEDs'
                  : connectedCount > 0
                    ? `${connectedCount} LED Conectado`
                    : 'Bluetooth Desconectado'}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
              }}
              aria-label={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
              className="ios-tap touch-target flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={handleMasterOff}
              aria-label="Desligar tudo"
              className="ios-tap touch-target flex h-11 items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-[12px] font-medium text-[var(--ink-primary)]"
            >
              <Power className="h-3.5 w-3.5 text-[var(--accent-signal)]" />
              <span>Desligar</span>
            </button>
          </div>
        </header>

        {/* Scrollable Screen Body */}
        <main className="scrollbar-none flex-1 overflow-y-auto px-4 pt-3.5 pb-4">
          {activeTab === 'lights' && (
            <LightStudioView
              zoneTarget={zoneTarget}
              onSelectZoneTarget={setZoneTarget}
              pool={poolState}
              waterfall={waterfallState}
              bleConnections={bleConnections}
              transportMode={transportMode}
              sleepSecondsLeft={sleepSecondsLeft}
              timers={timers}
              onTogglePower={handleTogglePower}
              onChangeColor={handleChangeColor}
              onChangeKelvin={handleChangeKelvin}
              onChangeBrightness={handleChangeBrightness}
              onSelectEffect={handleSelectEffect}
              onChangeEffectSpeed={handleChangeEffectSpeed}
              onStartSleepTimer={handleStartSleepTimer}
              onCancelSleepTimer={handleCancelSleepTimer}
              onAddHardwareTimer={handleAddHardwareTimer}
              onDeleteHardwareTimer={handleDeleteHardwareTimer}
              onClearHardwareTimers={handleClearHardwareTimers}
              onSyncClock={handleSyncClock}
              onGoToBluetooth={() => setActiveTab('bluetooth')}
            />
          )}

          {activeTab === 'bluetooth' && (
            <BluetoothView
              transportMode={transportMode}
              onChangeTransportMode={setTransportMode}
              bleConfig={bleConfig}
              onUpdateBleConfig={updateBleConfig}
              bleConnections={bleConnections}
              poolOn={poolState.on}
              onQuickPoolColor={handleQuickPoolColor}
              onQuickWhite={handleQuickWhite}
            />
          )}
        </main>

        {/* Minimal 2-Tab Bottom Bar */}
        <nav
          aria-label="Navegação principal"
          className="grid shrink-0 grid-cols-2 border-t border-[var(--border-hairline)] bg-[var(--scrim-surface)] px-4 backdrop-blur-md"
          style={{
            height: 'calc(56px + var(--sab))',
            paddingBottom: 'var(--sab)',
          }}
        >
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('lights');
            }}
            className="ios-tap touch-target flex flex-col items-center justify-center gap-0.5"
            style={{
              color: activeTab === 'lights' ? 'var(--ink-primary)' : 'var(--ink-muted)',
            }}
          >
            <Waves className="h-5 w-5" />
            <span className="text-[11px] font-medium">Luzes</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('bluetooth');
            }}
            className="ios-tap touch-target flex flex-col items-center justify-center gap-0.5"
            style={{
              color: activeTab === 'bluetooth' ? 'var(--ink-primary)' : 'var(--ink-muted)',
            }}
          >
            <Bluetooth className="h-5 w-5" />
            <span className="text-[11px] font-medium">Bluetooth</span>
          </button>
        </nav>
      </div>
    </IosTestBench>
  );
}

export default App;
