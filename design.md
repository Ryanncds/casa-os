# CASA · OS — Architecture & Design System

## 1. System Overview
**CASA · OS** is a local-first residential control application built with React 19, TypeScript (strict), Vite 6, Tailwind CSS v4, and Capacitor 7 for iOS `.ipa` packaging without requiring a local Mac. Pool and waterfall LEDs connect directly over **Bluetooth Low Energy (BLE)** for **illumiHome** controllers, while house switches and the garage gate integrate with Ekaza/Tuya and PPA Contatto.

### Repository Layout
```text
.
├── .github/workflows/build-ipa.yml   # macos-latest unsigned CasaOS.ipa CI pipeline
├── server/magicHomePlugin.ts         # Optional Vite LAN helper (UDP/TCP)
├── src/
│   ├── styles/tokens.css             # Atomic Day/Night CSS variables & Apple HIG motion physics
│   ├── types/devices.ts              # Strict TypeScript domain models (BLE, Tuya, PPA)
│   ├── services/
│   │   ├── storage.ts                # Capacitor Preferences + localStorage + Haptics wrapper
│   │   ├── magicHome.ts              # Pure color space (RGB/HEX/HSV) & checksum math
│   │   ├── illumiBle.ts              # Dual-runtime BLE GATT engine (Web Bluetooth + Capacitor BLE)
│   │   ├── ekazaTuya.ts              # Tuya OpenAPI v2.0 HMAC-SHA256 client via Web Crypto + CapacitorHttp
│   │   └── ppaContatto.ts            # PPA Contatto REST client (1000ms relay pulse)
│   └── components/
│       ├── IosTestBench.tsx          # Desktop 393×852 iPhone 16 Pro frame + BLE Test Strip
│       ├── PoolPhotoStage.tsx        # Real-photo optical RGB pool/waterfall stage (/pool-real.jpg)
│       ├── RgbControllerSheet.tsx    # Sync/Independent RGB wheel, 7 swatches, 10–100% slider
│       ├── HouseSwitchesGrid.tsx     # PPA Contatto Gate card + room pills + 7 Ekaza tiles
│       └── ConnectionsView.tsx       # BLE pairing, protocol selector, Ekaza & PPA config
├── capacitor.config.ts               # Capacitor 7 config (br.com.casaos.app, CapacitorHttp)
├── ios-info-plist-patch.xml          # CoreBluetooth + Local Network Info.plist keys
└── public/pool-real.jpg              # Place real residence pool photo here (optional fallback active)
```

---

## 2. Design Token Table (`src/styles/tokens.css`)

| Token | Dark (`Warm Nocturne`) | Light (`Editorial Paper`) | Role |
| --- | --- | --- | --- |
| `--bg-base` | `#090A0C` | `#F4F1EA` | Root viewport background |
| `--bg-surface` | `#121418` | `#FFFFFF` | Primary cards & device tiles |
| `--bg-elevated` | `#1A1D23` | `#ECE8DF` | Active tiles & input surfaces |
| `--bg-control` | `#232730` | `#E2DDD2` | Interactive pills & icon wells |
| `--border-hairline` | `rgba(244,241,234,0.08)` | `rgba(22,21,19,0.08)` | 1px structural hairline border |
| `--border-active` | `rgba(244,241,234,0.18)` | `rgba(22,21,19,0.18)` | Active/selected border |
| `--ink-primary` | `#F4F1EA` | `#161513` | Primary typography |
| `--ink-secondary` | `#9C9A94` | `#5E5B55` | Subtitles & metadata |
| `--ink-muted` | `#63625E` | `#8C887F` | Inactive icons & labels |
| `--accent-filament` | `#F5A623` | `#F5A623` | 2400K pergola & exterior lighting |
| `--accent-pool-hex` | Dynamic (`#00B4FF`) | Dynamic (`#00B4FF`) | Live pool RGB state |
| `--ease-ios` | `cubic-bezier(0.22, 1, 0.36, 1)` | `cubic-bezier(0.22, 1, 0.36, 1)` | Damped ease-out physics (180/260/420ms) |

### Real-Photo Optical Blending (`src/components/PoolPhotoStage.tsx`)
- Container: `aspect-ratio: 16 / 10`, loads `/pool-real.jpg` with an architectural grid fallback if absent.
- Pool Water Polygon Mask: `clip-path: polygon(32.5% 74.5%, 89.0% 72.8%, 86.2% 100%, 0% 100%, 0% 91.2%)`.
- Layers: `mix-blend-mode: color` for water tint + `mix-blend-mode: screen` for underwater projector scatter + `mix-blend-mode: screen` waterfall curtain + `mix-blend-mode: soft-light` (`#F5A623`) for pergola filament lighting.

---

## 3. illumiHome Bluetooth LE (BLE) Engine (`src/services/illumiBle.ts`)

### Dual-Runtime Transport & Smart iOS Scanner
- **Desktop Web (Opera / Chrome / Edge on Windows)**: Uses `navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices })`, discovers all writable GATT characteristics, and sends frames via `writeValueWithoutResponse` (falling back to `writeValueWithResponse`).
- **Native iOS (`.ipa` via `@capacitor-community/bluetooth-le@7.3.2`)**:
  - Uses an inline Smart BLE Scanner (`BleClient.getConnectedDevices` + `BleClient.requestLEScan`) instead of the raw system picker, surfacing `localName`, `rssi` (dBm), advertised service UUIDs, and peripherals already connected to iOS while filtering out unnamed Apple (`0x004C`) beacons by default.
  - Remembers `lastPoolDeviceId` / `lastWaterfallDeviceId` for 1-tap reconnect, plus CoreBluetooth permissions (`NSBluetoothAlwaysUsageDescription`, `NSBluetoothPeripheralUsageDescription`).

### Known GATT Services & Writable Characteristics
- Services requested: `6e400001-b5a3-f393-e0a9-e50e24dcca9e` (Nordic UART / `DMRRBA-007`), `0xFFF0`, `0xAE30`, `0xFFE5`, `0xFFE0`, `0xFFD5`, `0xFFFF`.
- Write characteristic priority: `6e400002`, `FFF3`, `AE01`, `FFE9`, `FFD9`, `FF01`, `FFE1` (user-selectable in UI if multiple writable characteristics exist).

### Supported BLE Byte Protocols
| Protocol ID | Power ON / OFF | Mode / Brightness | Set RGB |
| --- | --- | --- | --- |
| `dmrrba-5a` | `5A 01 02 01` / `5A 01 02 00` | Mode: `5A 02 01 02` · Bright: `5A 03 01 <u16 LE 0..4095>` | `5A 07 01 RR GG BB` |
| `hilighting-55` | `55 01 02 01` / `55 01 02 00` | Bright: `55 03 01 FF <01..0F>` | `55 07 01 RR GG BB` |
| `elk-bledom` | `7E 04 04 F0 00 01 FF 00 EF` / `7E 04 04 00 00 00 FF 00 EF` | Scaled RGB | `7E 07 05 03 RR GG BB 10 EF` |
| `triones` | `CC 23 33` / `CC 24 33` | Scaled RGB | `56 RR GG BB 00 F0 AA` |

**Serialized 85ms GATT Queue**: `queueThrottledBleSync` enforces a minimum **`85ms`** interval (`trailing: true`) with payload deduplication and a per-slot in-flight write queue (`inFlight` + `latestBytes`) so continuous slider/wheel drags never trigger `GATT operation already in progress`.

---

## 4. Ekaza / Tuya & PPA Contatto
- **Ekaza / Tuya OpenAPI v2.0 (`src/services/ekazaTuya.ts`)**: `GET /v1.0/token?grant_type=1` and `POST /v1.0/iot-03/devices/{deviceId}/commands` signed with Web Crypto `SHA-256` + `HMAC-SHA256`.
- **PPA Contatto (`src/services/ppaContatto.ts`)**: `POST https://auth.ppacontatto.com.br/login/password`, `GET https://api.ppacontatto.com.br/devices`, `POST https://api.ppacontatto.com.br/device/hardware/{serial}` (`1000ms` momentary pulse).

---

## 5. iOS Packaging (No Mac Required)
- `capacitor.config.ts` (`br.com.casaos.app` / `CASA OS`) enables `CapacitorHttp`.
- `.github/workflows/build-ipa.yml` runs on `macos-latest` via `workflow_dispatch`, patches `Info.plist` with CoreBluetooth + Local Network keys, builds `App.app` with `CODE_SIGNING_ALLOWED=NO`, packs `Payload/App.app` into `CasaOS.ipa`, and uploads it as an artifact.
