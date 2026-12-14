import { useCallback, useEffect, useState } from 'react';
import { Home, Moon, Power, Settings2, Sun, Waves } from 'lucide-react';
import type {
  AppTab,
  BleDeviceInfo,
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
} from './types/devices';
import { rgbToHex } from './services/magicHome';
import {
  DEFAULT_ILLUMI_BLE_CONFIG,
  getBleConnections,
  queueThrottledBleSync,
  sanitizeBleProtocol,
  sendBlePower,
  subscribeBleConnections,
} from './services/illumiBle';
import {
  DEFAULT_HOUSE_SWITCHES,
  DEFAULT_TUYA_CONFIG,
  sendEkazaSwitchCommand,
} from './services/ekazaTuya';
import {
  DEFAULT_PPA_CONFIG,
  PPA_PULSE_DURATION_MS,
  triggerPpaGatePulse,
} from './services/ppaContatto';
import {
  hydrateFromPreferences,
  readLocalJson,
  triggerHaptic,
  writeLocalJson,
} from './services/storage';
import { IosTestBench } from './components/IosTestBench';
import { PoolPhotoStage } from './components/PoolPhotoStage';
import { HouseSwitchesGrid } from './components/HouseSwitchesGrid';
import { RgbControllerSheet } from './components/RgbControllerSheet';
import { ConnectionsView } from './components/ConnectionsView';

const DEFAULT_POOL_STATE: PoolZoneState = {
  on: true,
  color: { r: 0, g: 180, b: 255 },
  brightness: 88,
};

const DEFAULT_WATERFALL_STATE: PoolZoneState = {
  on: true,
  color: { r: 0, g: 180, b: 255 },
  brightness: 88,
};

function readInitialTransportMode(): TransportMode {
  const stored = readLocalJson<string>('transportMode', 'ble');
  return stored === 'mock' ? 'mock' : 'ble';
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => readLocalJson<ThemeMode>('theme', 'dark'));
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [selectedRoom, setSelectedRoom] = useState<HouseRoom>('Todos');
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
    readLocalJson<PoolZoneState>('poolState', DEFAULT_POOL_STATE),
  );
  const [waterfallState, setWaterfallState] = useState<PoolZoneState>(() =>
    readLocalJson<PoolZoneState>('waterfallState', DEFAULT_WATERFALL_STATE),
  );
  const [switches, setSwitches] = useState<HouseSwitchDevice[]>(() =>
    readLocalJson<HouseSwitchDevice[]>('switches', DEFAULT_HOUSE_SWITCHES),
  );
  const [gateStatus, setGateStatus] = useState<GateStatus>('closed');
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
    })();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    writeLocalJson('theme', theme);
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    const hex = rgbToHex(poolState.color);
    root.style.setProperty('--accent-pool-hex', hex);
    root.style.setProperty(
      '--accent-pool-rgb',
      `${poolState.color.r}, ${poolState.color.g}, ${poolState.color.b}`,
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

  const updateBleConfig = useCallback((patch: Partial<IllumiBleConfig>) => {
    setBleConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateTuyaConfig = useCallback((patch: Partial<TuyaConfig>) => {
    setTuyaConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const updatePpaConfig = useCallback((patch: Partial<PpaConfig>) => {
    setPpaConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const dispatchPoolHardware = useCallback(
    (
      target: 'sync' | 'pool' | 'waterfall',
      nextState: PoolZoneState,
      sendPowerFirst: boolean,
      brightnessOnly: boolean,
    ) => {
      const slots: BleZoneSlot[] =
        target === 'sync'
          ? ['pool', 'waterfall']
          : target === 'pool'
            ? ['pool']
            : ['waterfall'];

      queueThrottledBleSync(target, {
        slots,
        r: nextState.color.r,
        g: nextState.color.g,
        b: nextState.color.b,
        brightness: nextState.brightness,
        brightnessOnly,
        on: nextState.on,
        sendPowerFirst,
        protocol: bleConfig.protocol,
        mode: transportMode,
      });
    },
    [bleConfig.protocol, transportMode],
  );

  const handleChangeZoneState = useCallback(
    (target: 'sync' | 'pool' | 'waterfall', patch: Partial<PoolZoneState>) => {
      if (patch.on !== undefined) triggerHaptic('light');

      const isBrightnessOnly =
        patch.brightness !== undefined && patch.color === undefined && patch.on === undefined;

      if (target === 'sync') {
        const nextPool = { ...poolState, ...patch };
        const powerToggledOn = !poolState.on && nextPool.on;
        setPoolState(nextPool);
        setWaterfallState(nextPool);
        dispatchPoolHardware('sync', nextPool, powerToggledOn, isBrightnessOnly && poolState.on);
        return;
      }

      if (target === 'pool') {
        const nextPool = { ...poolState, ...patch };
        const powerToggledOn = !poolState.on && nextPool.on;
        setPoolState(nextPool);
        dispatchPoolHardware('pool', nextPool, powerToggledOn, isBrightnessOnly && poolState.on);
        return;
      }

      const nextWaterfall = { ...waterfallState, ...patch };
      const powerToggledOn = !waterfallState.on && nextWaterfall.on;
      setWaterfallState(nextWaterfall);
      dispatchPoolHardware(
        'waterfall',
        nextWaterfall,
        powerToggledOn,
        isBrightnessOnly && waterfallState.on,
      );
    },
    [dispatchPoolHardware, poolState, waterfallState],
  );

  const handleQuickPoolColor = useCallback(
    (color: RgbColor, on: boolean) => {
      const next: PoolZoneState = {
        ...poolState,
        color,
        on,
      };
      setPoolState(next);
      setWaterfallState(next);
    },
    [poolState],
  );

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
      setBannerError(result.error ?? 'Falha ao acionar o portão PPA.');
      return;
    }

    setTimeout(() => {
      setGateStatus(previousState === 'open' ? 'closed' : 'open');
    }, PPA_PULSE_DURATION_MS);
  }, [gateStatus, ppaConfig, transportMode]);

  const handleMasterOff = useCallback(async () => {
    triggerHaptic('heavy');
    setBannerError(null);

    const nextPoolOff: PoolZoneState = { ...poolState, on: false };
    const nextWaterfallOff: PoolZoneState = { ...waterfallState, on: false };
    setPoolState(nextPoolOff);
    setWaterfallState(nextWaterfallOff);

    void sendBlePower({
      slots: ['pool', 'waterfall'],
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
  }, [bleConfig.protocol, poolState, switches, transportMode, tuyaConfig, waterfallState]);

  const handleUpdateSwitchDeviceId = useCallback((switchId: string, tuyaDeviceId: string) => {
    setSwitches((prev) =>
      prev.map((item) => (item.id === switchId ? { ...item, tuyaDeviceId } : item)),
    );
  }, []);

  const pergolaOn = switches.some((item) => item.id === 'pendentes-pergolado' && item.on);
  const ppaConfigured = Boolean(
    ppaConfig.email.trim() && ppaConfig.password.trim() && ppaConfig.serial.trim(),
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
      <div className="flex h-full w-full flex-col bg-[var(--bg-base)] text-[var(--ink-primary)]">
        {/* Compact Architectural Header */}
        <header
          className="flex shrink-0 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-base)] px-4 pb-3"
          style={{ paddingTop: 'calc(var(--sat) + 6px)' }}
        >
          <div>
            <h1 className="type-hero text-[var(--ink-primary)]">CASA · OS</h1>
            <p className="type-mono mt-0.5 text-[var(--ink-secondary)]">
              {activeTab === 'home'
                ? 'Residência · Controle Local'
                : activeTab === 'pool'
                  ? 'Piscina & Cascata · illumiHome BLE'
                  : 'Conexões & Bluetooth'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
              }}
              aria-label={theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
              className="ios-tap touch-target flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => void handleMasterOff()}
              aria-label="Desligar tudo"
              className="ios-tap touch-target flex h-11 items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-[12px] font-semibold text-[var(--ink-primary)]"
            >
              <Power className="h-3.5 w-3.5 text-[var(--accent-danger)]" />
              <span>Tudo Off</span>
            </button>
          </div>
        </header>

        {/* Scrollable Screen Body */}
        <main className="scrollbar-none flex-1 overflow-y-auto px-4 pt-4 pb-4">
          {bannerError && (
            <div className="mb-3 flex items-center justify-between rounded-[14px] border border-[rgba(255,69,58,0.35)] bg-[rgba(255,69,58,0.12)] px-3.5 py-2.5 text-[12px] text-[var(--ink-primary)]">
              <span className="pr-2">{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="type-mono shrink-0 text-[var(--ink-secondary)]"
              >
                OK
              </button>
            </div>
          )}

          {activeTab === 'home' && (
            <div className="flex flex-col gap-4">
              <PoolPhotoStage
                pool={poolState}
                waterfall={waterfallState}
                pergolaOn={pergolaOn}
                onTogglePoolPower={() =>
                  handleChangeZoneState(bleConfig.syncZones ? 'sync' : 'pool', {
                    on: !poolState.on,
                  })
                }
                onOpenRgbSheet={() => {
                  triggerHaptic('light');
                  setActiveTab('pool');
                }}
              />

              <HouseSwitchesGrid
                switches={switches}
                selectedRoom={selectedRoom}
                onSelectRoom={setSelectedRoom}
                onToggleSwitch={(id) => void handleToggleSwitch(id)}
                gateStatus={gateStatus}
                gateConfigured={ppaConfigured}
                onTriggerGatePulse={() => void handleTriggerGatePulse()}
              />
            </div>
          )}

          {activeTab === 'pool' && (
            <RgbControllerSheet
              pool={poolState}
              waterfall={waterfallState}
              config={bleConfig}
              bleConnections={bleConnections}
              transportMode={transportMode}
              onUpdateConfig={updateBleConfig}
              onChangeZoneState={handleChangeZoneState}
            />
          )}

          {activeTab === 'connections' && (
            <ConnectionsView
              transportMode={transportMode}
              onChangeTransportMode={setTransportMode}
              bleConfig={bleConfig}
              onUpdateBleConfig={updateBleConfig}
              bleConnections={bleConnections}
              poolOn={poolState.on}
              onQuickPoolColor={handleQuickPoolColor}
              tuyaConfig={tuyaConfig}
              onUpdateTuyaConfig={updateTuyaConfig}
              ppaConfig={ppaConfig}
              onUpdatePpaConfig={updatePpaConfig}
              switches={switches}
              onUpdateSwitchDeviceId={handleUpdateSwitchDeviceId}
            />
          )}
        </main>

        {/* Bottom iOS Tab Bar */}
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
            <span className="text-[11px] font-medium">Casa</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('pool');
            }}
            className="ios-tap touch-target flex flex-col items-center justify-center gap-0.5"
            style={{
              color: activeTab === 'pool' ? 'var(--accent-pool-hex)' : 'var(--ink-muted)',
            }}
          >
            <Waves className="h-5 w-5" />
            <span className="text-[11px] font-medium">Piscina</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('connections');
            }}
            className="ios-tap touch-target flex flex-col items-center justify-center gap-0.5"
            style={{
              color: activeTab === 'connections' ? 'var(--ink-primary)' : 'var(--ink-muted)',
            }}
          >
            <Settings2 className="h-5 w-5" />
            <span className="text-[11px] font-medium">Conexões</span>
          </button>
        </nav>
      </div>
    </IosTestBench>
  );
}

export default App;
