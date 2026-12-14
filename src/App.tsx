import { useCallback, useEffect, useState } from 'react';
import { Home, Moon, Power, SlidersHorizontal, Sun, Waves } from 'lucide-react';
import type {
  AppTab,
  BleDeviceInfo,
  BleTimerSchedule,
  BleZoneSlot,
  GateStatus,
  HouseRoom,
  HouseSwitchDevice,
  IllumiBleConfig,
  PoolZoneState,
  PpaConfig,
  RgbColor,
  ThemeMode,
  TransportMode,
  TuyaConfig,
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
  DEFAULT_HOUSE_SWITCHES,
  DEFAULT_TUYA_CONFIG,
  fetchEkazaSwitchState,
  sendEkazaSwitchCommand,
} from './services/ekazaTuya';
import {
  DEFAULT_PPA_CONFIG,
  fetchPpaGateStatus,
  PPA_PULSE_DURATION_MS,
  triggerPpaGatePulse,
} from './services/ppaContatto';
import {
  hydrateFromPreferences,
  readLocalJson,
  triggerHaptic,
  writeLocalJson,
} from './services/storage';
import { BrandMark } from './components/BrandMark';
import { SplashOverlay } from './components/SplashOverlay';
import { IosTestBench } from './components/IosTestBench';
import { HomeView } from './components/HomeView';
import { LightStudioView } from './components/LightStudioView';
import { DevicesView } from './components/DevicesView';

const DEFAULT_POOL_STATE: PoolZoneState = {
  on: true,
  mode: 'color',
  color: { r: 14, g: 165, b: 233 },
  kelvin: 3000,
  effectId: 0,
  effectSpeed: 65,
  brightness: 88,
};

const DEFAULT_WATERFALL_STATE: PoolZoneState = {
  on: true,
  mode: 'color',
  color: { r: 14, g: 165, b: 233 },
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

function hydrateSwitches(): HouseSwitchDevice[] {
  const saved = readLocalJson<HouseSwitchDevice[]>('switches', []);
  if (!Array.isArray(saved) || saved.length === 0) return DEFAULT_HOUSE_SWITCHES;
  return DEFAULT_HOUSE_SWITCHES.map((def) => {
    const prev = saved.find((s) => s.id === def.id);
    if (!prev) return def;
    return {
      ...def,
      on: Boolean(prev.on),
      tuyaDeviceId: prev.tuyaDeviceId ?? def.tuyaDeviceId,
      dpCode: prev.dpCode ?? def.dpCode,
    };
  });
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => readLocalJson<ThemeMode>('theme', 'dark'));
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [selectedRoom, setSelectedRoom] = useState<HouseRoom>('Tudo');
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
  const [tuyaConfig, setTuyaConfig] = useState<TuyaConfig>(() =>
    readLocalJson<TuyaConfig>('tuyaConfig', DEFAULT_TUYA_CONFIG),
  );
  const [ppaConfig, setPpaConfig] = useState<PpaConfig>(() =>
    readLocalJson<PpaConfig>('ppaConfig', DEFAULT_PPA_CONFIG),
  );
  const [poolState, setPoolState] = useState<PoolZoneState>(() =>
    hydrateZoneState('poolState', DEFAULT_POOL_STATE),
  );
  const [waterfallState, setWaterfallState] = useState<PoolZoneState>(() =>
    hydrateZoneState('waterfallState', DEFAULT_WATERFALL_STATE),
  );
  const [switches, setSwitches] = useState<HouseSwitchDevice[]>(hydrateSwitches);
  const [gateStatus, setGateStatus] = useState<GateStatus>('closed');
  const [timers, setTimers] = useState<BleTimerSchedule[]>(() =>
    readLocalJson<BleTimerSchedule[]>('bleTimers', []),
  );
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null);
  const [sleepSecondsLeft, setSleepSecondsLeft] = useState<number | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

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
      const savedTuya = await hydrateFromPreferences<TuyaConfig>('tuyaConfig');
      if (savedTuya) setTuyaConfig(savedTuya);
      const savedPpa = await hydrateFromPreferences<PpaConfig>('ppaConfig');
      if (savedPpa) setPpaConfig(savedPpa);
      const savedTheme = await hydrateFromPreferences<ThemeMode>('theme');
      if (savedTheme) setTheme(savedTheme);
      const savedTimers = await hydrateFromPreferences<BleTimerSchedule[]>('bleTimers');
      if (savedTimers) setTimers(savedTimers);
    })();
  }, []);

  // Sync live PPA gate state and configured Ekaza switch states on launch
  const refreshGateStatus = useCallback(() => {
    void fetchPpaGateStatus(ppaConfig, transportMode).then((status) => {
      if (status) setGateStatus(status);
    });
  }, [ppaConfig, transportMode]);

  useEffect(() => {
    refreshGateStatus();
  }, [refreshGateStatus]);

  useEffect(() => {
    if (transportMode === 'mock' || !tuyaConfig.clientId.trim() || !tuyaConfig.clientSecret.trim()) {
      return;
    }
    const configured = switches.filter((s) => s.tuyaDeviceId.trim().length > 0);
    if (configured.length === 0) return;

    void Promise.all(
      configured.map(async (dev) => {
        const liveOn = await fetchEkazaSwitchState(dev, tuyaConfig);
        if (liveOn !== null) {
          setSwitches((prev) =>
            prev.map((item) => (item.id === dev.id ? { ...item, on: liveOn } : item)),
          );
        }
      }),
    );
    // Only sync on mount / credentials update
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tuyaConfig.clientId, tuyaConfig.clientSecret, transportMode]);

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
    writeLocalJson('tuyaConfig', tuyaConfig);
  }, [tuyaConfig]);

  useEffect(() => {
    writeLocalJson('ppaConfig', ppaConfig);
  }, [ppaConfig]);

  useEffect(() => {
    writeLocalJson('switches', switches);
  }, [switches]);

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

  // Sleep countdown timer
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

  const updateTuyaConfig = useCallback((patch: Partial<TuyaConfig>) => {
    setTuyaConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const updatePpaConfig = useCallback((patch: Partial<PpaConfig>) => {
    setPpaConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const applyTargetPatch = useCallback(
    (
      target: ZoneTarget,
      patch: Partial<PoolZoneState>,
    ): { prev: PoolZoneState; next: PoolZoneState } => {
      const prev = target === 'waterfall' ? waterfallState : poolState;
      const next = { ...prev, ...patch };
      if (target === 'all' || target === 'pool') {
        setPoolState((p) => ({ ...p, ...patch }));
      }
      if (target === 'all' || target === 'waterfall') {
        setWaterfallState((w) => ({ ...w, ...patch }));
      }
      return { prev, next };
    },
    [poolState, waterfallState],
  );

  const handleTogglePower = useCallback(
    (explicitTarget?: ZoneTarget) => {
      triggerHaptic('medium');
      const target = explicitTarget ?? zoneTarget;
      const current = target === 'waterfall' ? waterfallState : poolState;
      const nextOn = !current.on;
      applyTargetPatch(target, { on: nextOn });

      void sendBlePower({
        slots: resolveSlotsForTarget(target),
        on: nextOn,
        protocol: bleConfig.protocol,
        mode: transportMode,
      });
    },
    [
      applyTargetPatch,
      bleConfig.protocol,
      poolState,
      resolveSlotsForTarget,
      transportMode,
      waterfallState,
      zoneTarget,
    ],
  );

  const handleChangeColor = useCallback(
    (color: RgbColor) => {
      const { prev, next } = applyTargetPatch(zoneTarget, { mode: 'color', color, on: true });
      queueThrottledBleSync(zoneTarget, {
        slots: resolveSlotsForTarget(zoneTarget),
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
      const { prev, next } = applyTargetPatch(zoneTarget, { mode: 'white', kelvin, on: true });
      queueThrottledBleWhite(zoneTarget, {
        slots: resolveSlotsForTarget(zoneTarget),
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
    (brightness: number, explicitTarget?: ZoneTarget) => {
      const target = explicitTarget ?? zoneTarget;
      const { next } = applyTargetPatch(target, { brightness, on: true });
      queueThrottledBleBrightness(target, {
        slots: resolveSlotsForTarget(target),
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
      const { prev, next } = applyTargetPatch(zoneTarget, {
        mode: 'effect',
        effectId,
        on: true,
      });
      void sendBleEffect({
        slots: resolveSlotsForTarget(zoneTarget),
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
      const { next } = applyTargetPatch(zoneTarget, {
        mode: 'effect',
        effectSpeed,
        on: true,
      });
      queueThrottledBleSpeed(zoneTarget, {
        slots: resolveSlotsForTarget(zoneTarget),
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
      const created: BleTimerSchedule = { ...draft, id: `${Date.now()}` };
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

  const handleToggleSwitch = useCallback(
    async (deviceId: string) => {
      triggerHaptic('light');
      const target = switches.find((item) => item.id === deviceId);
      if (!target) return;

      const nextOn = !target.on;
      setSwitches((prev) =>
        prev.map((item) => (item.id === deviceId ? { ...item, on: nextOn } : item)),
      );

      const res = await sendEkazaSwitchCommand({
        device: target,
        nextOn,
        config: tuyaConfig,
        mode: transportMode,
      });

      if (!res.ok) {
        setBannerError(res.error ?? `Falha ao acionar ${target.name}.`);
      } else {
        setBannerError(null);
      }
    },
    [switches, transportMode, tuyaConfig],
  );

  const handleTriggerGatePulse = useCallback(async () => {
    if (gateStatus === 'pulsing') return;
    triggerHaptic('medium');
    setBannerError(null);

    const previousState = gateStatus;
    setGateStatus('pulsing');

    const result = await triggerPpaGatePulse(ppaConfig, transportMode);
    if (!result.ok) {
      setGateStatus(previousState);
      setBannerError(result.error ?? 'Falha ao acionar o portão.');
      return;
    }

    setTimeout(() => {
      setGateStatus(previousState === 'open' ? 'closed' : 'open');
      if (!result.simulated) {
        setTimeout(() => refreshGateStatus(), 3000);
      }
    }, PPA_PULSE_DURATION_MS);
  }, [gateStatus, ppaConfig, refreshGateStatus, transportMode]);

  const handleMasterOff = useCallback(async () => {
    triggerHaptic('heavy');
    setBannerError(null);
    setPoolState((p) => ({ ...p, on: false }));
    setWaterfallState((w) => ({ ...w, on: false }));

    void sendBlePower({
      slots: resolveSlotsForTarget('all'),
      on: false,
      protocol: bleConfig.protocol,
      mode: transportMode,
    });

    const activeSwitches = switches.filter((item) => item.on);
    setSwitches((prev) => prev.map((item) => ({ ...item, on: false })));

    await Promise.allSettled(
      activeSwitches.map((device) =>
        sendEkazaSwitchCommand({
          device,
          nextOn: false,
          config: tuyaConfig,
          mode: transportMode,
        }),
      ),
    );
  }, [bleConfig.protocol, resolveSlotsForTarget, switches, transportMode, tuyaConfig]);

  const handleAssignSwitchDevice = useCallback(
    (switchId: string, tuyaDeviceId: string, dpCode?: string) => {
      setSwitches((prev) =>
        prev.map((item) =>
          item.id === switchId
            ? { ...item, tuyaDeviceId, ...(dpCode ? { dpCode } : {}) }
            : item,
        ),
      );
    },
    [],
  );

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
      <div className="relative flex h-full w-full flex-col bg-[var(--bg-base)] text-[var(--ink-primary)]">
        <SplashOverlay />

        {/* Architectural Header */}
        <header
          className="flex shrink-0 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-base)] px-4 pb-3"
          style={{ paddingTop: 'calc(var(--sat) + 6px)' }}
        >
          <div className="flex items-center gap-2.5">
            <BrandMark size={30} />
            <span className="type-hero tracking-[0.06em] text-[var(--ink-primary)]">CASA</span>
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
              onClick={() => void handleMasterOff()}
              aria-label="Desligar tudo"
              className="ios-tap touch-target flex h-11 items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-[12px] font-medium text-[var(--ink-primary)]"
            >
              <Power className="h-3.5 w-3.5 text-[var(--accent-signal)]" />
              <span>Tudo Off</span>
            </button>
          </div>
        </header>

        {/* Scrollable Body */}
        <main className="scrollbar-none flex-1 overflow-y-auto px-4 pt-3.5 pb-4">
          {bannerError && (
            <div className="mb-3 flex items-center justify-between rounded-[14px] border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.12)] px-3.5 py-2.5 text-[12px] text-[var(--ink-primary)]">
              <span className="pr-2">{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="type-meta shrink-0 text-[var(--ink-secondary)]"
              >
                OK
              </button>
            </div>
          )}

          {activeTab === 'home' && (
            <HomeView
              pool={poolState}
              waterfall={waterfallState}
              bleConnections={bleConnections}
              switches={switches}
              selectedRoom={selectedRoom}
              onSelectRoom={setSelectedRoom}
              onToggleSwitch={(id) => void handleToggleSwitch(id)}
              onTogglePoolPower={() => handleTogglePower('all')}
              onChangePoolBrightness={(b) => handleChangeBrightness(b, 'all')}
              onOpenLightsTab={() => {
                triggerHaptic('light');
                setActiveTab('lights');
              }}
              gateStatus={gateStatus}
              onTriggerGatePulse={() => void handleTriggerGatePulse()}
            />
          )}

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
              onTogglePower={() => handleTogglePower()}
              onChangeColor={handleChangeColor}
              onChangeKelvin={handleChangeKelvin}
              onChangeBrightness={(b) => handleChangeBrightness(b)}
              onSelectEffect={handleSelectEffect}
              onChangeEffectSpeed={handleChangeEffectSpeed}
              onStartSleepTimer={handleStartSleepTimer}
              onCancelSleepTimer={handleCancelSleepTimer}
              onAddHardwareTimer={handleAddHardwareTimer}
              onDeleteHardwareTimer={handleDeleteHardwareTimer}
              onClearHardwareTimers={handleClearHardwareTimers}
              onSyncClock={handleSyncClock}
              onGoToDevices={() => setActiveTab('devices')}
            />
          )}

          {activeTab === 'devices' && (
            <DevicesView
              transportMode={transportMode}
              onChangeTransportMode={setTransportMode}
              bleConfig={bleConfig}
              onUpdateBleConfig={updateBleConfig}
              bleConnections={bleConnections}
              ppaConfig={ppaConfig}
              onUpdatePpaConfig={updatePpaConfig}
              onRefreshGateStatus={refreshGateStatus}
              tuyaConfig={tuyaConfig}
              onUpdateTuyaConfig={updateTuyaConfig}
              switches={switches}
              onAssignSwitchDevice={handleAssignSwitchDevice}
            />
          )}
        </main>

        {/* Bottom 3-Tab Bar */}
        <nav
          aria-label="Navegação principal"
          className="grid shrink-0 grid-cols-3 border-t border-[var(--border-hairline)] bg-[var(--scrim-surface)] px-2 backdrop-blur-md"
          style={{
            height: 'calc(56px + var(--sab))',
            paddingBottom: 'var(--sab)',
          }}
        >
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('home');
            }}
            className="ios-tap touch-target flex flex-col items-center justify-center gap-0.5"
            style={{
              color: activeTab === 'home' ? 'var(--ink-primary)' : 'var(--ink-muted)',
            }}
          >
            <Home className="h-5 w-5" />
            <span className="text-[11px] font-medium">Início</span>
          </button>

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
              setActiveTab('devices');
            }}
            className="ios-tap touch-target flex flex-col items-center justify-center gap-0.5"
            style={{
              color: activeTab === 'devices' ? 'var(--ink-primary)' : 'var(--ink-muted)',
            }}
          >
            <SlidersHorizontal className="h-5 w-5" />
            <span className="text-[11px] font-medium">Dispositivos</span>
          </button>
        </nav>
      </div>
    </IosTestBench>
  );
}

export default App;
