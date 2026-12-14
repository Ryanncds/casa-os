# CASA · OS — Architecture & Design System

## 1. System Overview
**CASA · OS** is a complete residential control iOS app (React 19 + TypeScript strict + Vite 6 + Tailwind CSS v4 + Capacitor 7) combining:
- **illumiHome (`DMRRBA-007`) Bluetooth LE Lighting**: Cor RGB, Branco CCT (`1800K–12000K`), 10 Cenas + Velocidade, Brilho nativo (`0..4095`), Relógio + Timers internos.
- **PPA Contatto Garage Gate**: Auth (`/login/password` + `/token/renew`), `/devices` discovery, `{ hardware: "gate" }` trigger (`POST /device/hardware/{serial}`), and `/device/{serial}/reports` status sync.
- **Ekaza / Tuya OpenAPI v2.0 Switches**: HMAC-SHA256 auth, `/v2.0/cloud/thing/device?page_size=20` auto-import, live state sync, and 7 room switches (`Pergolado`, `Balizadores`, `Motor Cascata`, `Bomba Piscina`, `Cozinha`, `Garagem`, `Luminárias`).

### Repository Layout
```text
.
├── .github/workflows/build-ipa.yml   # macos-latest AppIcon patch + Info.plist + CasaOS.ipa
├── scripts/generate-app-icon.mjs     # Zero-dependency 1024×1024 CASA iOS AppIcon generator
├── public/app-icon.png               # 1024×1024 Obsidian + Alabaster + Amber monogram
├── src/
│   ├── styles/tokens.css             # Inverted Contrast Obsidian + Gallery tokens
│   ├── types/devices.ts              # Strict TypeScript domain models
│   ├── services/
│   │   ├── storage.ts                # Capacitor Preferences + localStorage + Haptics
│   │   ├── magicHome.ts              # Color space (RGB/HEX/HSV) & checksum math
│   │   ├── illumiBle.ts              # BLE GATT engine (0x5A, 0x55, 0x7E, 0x56 + smart iOS scan)
│   │   ├── ekazaTuya.ts              # Tuya OpenAPI v2.0 HMAC-SHA256 client + device import
│   │   └── ppaContatto.ts            # PPA Contatto REST client (token renew + gate + reports)
│   └── components/
│       ├── BrandMark.tsx             # Architectural CASA monogram SVG
│       ├── SplashOverlay.tsx         # 680ms reveal launch overlay
│       ├── HomeView.tsx              # Pool plate/photo + PPA Gate + Room pills + Inverted tiles
│       ├── LightStudioView.tsx       # Cor / Branco CCT / 10 Efeitos + Velocidade / Timer
│       ├── DevicesView.tsx           # BLE pairing + PPA auto-discover + Ekaza import + Diagnostics
│       └── IosTestBench.tsx          # Desktop 393×852 iPhone 16 Pro simulator bench
```

---

## 2. Color System (`ha-fusion` + Apple Home Inverted Contrast)

| Token | Dark (`Obsidian`) | Light (`Gallery`) | Role |
| --- | --- | --- | --- |
| `--bg-base` | `#070709` | `#F2F1ED` | Root background |
| `--bg-surface` | `#121215` | `#FFFFFF` | Quiet OFF tiles & cards |
| `--bg-elevated` | `#1A1A1F` | `#E7E5DF` | Nested inputs & wells |
| `--tile-on-bg` | `#F5F4F0` | `#121215` | Active switch tile (high-contrast inversion) |
| `--tile-on-ink` | `#0B0B0D` | `#F5F4F0` | Active switch label |
| `--accent-amber` | `#F59E0B` | `#F59E0B` | Warm lighting icon disc & brand hearth dot |
| `--accent-water` | `#0EA5E9` | `#0EA5E9` | Pool & waterfall motor icon disc |
| `--accent-signal` | `#FF5500` | `#FF5500` | Effect speed & master off indicator |

Self-hosted offline typography: **Sora Variable** (display & UI) and **IBM Plex Mono** (numeric values only: Kelvin, `%`, time, `dBm`).
