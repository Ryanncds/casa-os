# CASA · OS — Architecture & Design System

## 1. System Overview
**CASA · OS** is a focused, Aura-crafted iOS Bluetooth LE lighting controller for **illumiHome (`DMRRBA-007`)** pool and waterfall LEDs, built with React 19, TypeScript (strict), Vite 6, Tailwind CSS v4, and Capacitor 7.

Phase 1 prioritizes clear, reliable LED control (`Luzes` + `Bluetooth`). Ekaza/Tuya (`src/services/ekazaTuya.ts`) and PPA Contatto (`src/services/ppaContatto.ts`) remain wired on disk for Phase 2 once all LED zones are paired and verified.

### Repository Layout
```text
.
├── .github/workflows/build-ipa.yml   # macos-latest unsigned CasaOS.ipa CI pipeline
├── src/
│   ├── styles/tokens.css             # AuraV2 obsidian/gallery tokens + Sora & IBM Plex Mono
│   ├── types/devices.ts              # Strict TypeScript domain models (Cor, Branco, Efeitos, Timer)
│   ├── services/
│   │   ├── storage.ts                # Capacitor Preferences + localStorage + Haptics wrapper
│   │   ├── magicHome.ts              # Pure color space (RGB/HEX/HSV) & checksum math
│   │   ├── illumiBle.ts              # Complete BLE GATT engine (0x5A, 0x55, 0x7E, 0x56 + smart scan)
│   │   ├── ekazaTuya.ts              # Phase 2: Tuya OpenAPI v2.0 HMAC-SHA256 client
│   │   └── ppaContatto.ts            # Phase 2: PPA Contatto REST client
│   └── components/
│       ├── IosTestBench.tsx          # Desktop 393×852 iPhone 16 Pro frame + GATT telemetry bench
│       ├── LightStudioView.tsx       # Zone selector, live instrument plate, Cor / Branco / Efeitos / Timer
│       └── BluetoothView.tsx         # Clean controller cards, Smart iOS Scanner, Quick Test, Advanced drawer
├── capacitor.config.ts               # Capacitor 7 config (br.com.casaos.app)
└── ios-info-plist-patch.xml          # CoreBluetooth + Local Network Info.plist keys
```

---

## 2. Design Token Table (AuraV2 Craft — `src/styles/tokens.css`)

| Token | Dark (`Obsidian Studio`) | Light (`Gallery Paper`) | Role |
| --- | --- | --- | --- |
| `--bg-base` | `#020203` | `#EFEFEF` | Root viewport background |
| `--bg-surface` | `#0B0B0D` | `#FFFFFF` | Primary instrument plates |
| `--bg-elevated` | `#141417` | `#E5E6E8` | Tiles & nested surfaces |
| `--bg-control` | `#1C1C21` | `#DCDDE0` | Active segmented & pill controls |
| `--border-hairline` | `rgba(242,242,240,0.09)` | `rgba(10,10,11,0.10)` | 1px hairline structure |
| `--border-active` | `rgba(242,242,240,0.22)` | `rgba(10,10,11,0.24)` | Active/selected border |
| `--ink-primary` | `#F2F2F0` | `#0A0A0B` | Primary display & UI typography (`Sora Variable`) |
| `--ink-secondary` | `rgba(242,242,240,0.58)` | `rgba(10,10,11,0.60)` | Secondary labels |
| `--accent-signal` | `#FF4D00` | `#FF4D00` | Surgical signal & active scene/timer indicator |
| `--font-mono` | `IBM Plex Mono` | `IBM Plex Mono` | Hardware telemetry (`K`, `%`, `dBm`, hex bytes) |

---

## 3. Complete illumiHome BLE Protocol (`src/services/illumiBle.ts`)

### Smart iOS Discovery & Connection
- Uses `BleClient.getConnectedDevices` + `BleClient.requestLEScan` with RSSI (`dBm`), service UUID inspection (`6E400001`), and Apple (`0x004C`) noise filtering.
- Automatically selects Nordic UART RX (`6E400002-B5A3-F393-E0A9-E50E24DCCA9E`) and protocol `dmrrba-5a` for `DMRRBA-*` hardware.
- Serialized per-slot queue with `45ms` multi-frame pacing and `85ms` drag throttling.

### Supported Lighting & Timer Frames (`dmrrba-5a`)
| Feature | Command Frame (Hex) | Notes |
| --- | --- | --- |
| Power ON / OFF | `5A 01 02 01` / `5A 01 02 00` | Resets active mode cache on OFF |
| Mode: White / Color / Effect | `5A 02 01 01` / `5A 02 01 02` / `5A 02 01 05` | Sent automatically on mode switch |
| Solid RGB Color | `5A 07 01 RR GG BB` | Full-range RGB |
| White CCT (Kelvin) | `5A 06 01 <k_lo> <k_hi>` | `1800K–12000K` little-endian `uint16` |
| Native Brightness | `5A 03 01 <l_lo> <l_hi>` | `0..4095` little-endian `uint16` |
| Built-in Scenes (01–10) | `5A 04 01 <00..09>` | Automático, Flash, Transição 3/7, Salto 3/7, Respiração, Tempestade, Vela, Emergência |
| Effect Speed | `5A 04 04 <00..FF>` | `1%–100%` mapped to `0..255` |
| Clock Sync | `5A 0A 01 <yr_lo> <yr_hi> <mo> <dy> <hr> <mi> <se> <wd>` | Syncs phone wall clock to controller |
| Hardware Timers | `5A 0A 04 FF` (clear), `5A 0A 03 01 <flags> <days> 01 <hr> <mi> 00` | Committed with `5A 0A 05 0C...` & `0D...` |

Also supports `hilighting-55` (`55 ...`), `elk-bledom` (`7E ...`), and `triones` (`56 ...`).
