# HASHROOM: Mining Tycoon — Technical Audit

> **Audit Scope:** Full inspection of `src/`, `tests/`, `docs/`, `package.json`, `vite.config.ts`, `.github/workflows/deploy.yml`, and dependency verification of `@sqlite.org/sqlite-wasm` (`3.55.0-build1`).

---

## 1. Existing Architecture

HASHROOM: Mining Tycoon is a TypeScript + Phaser 3 + Vite web application that cleanly separates headless simulation logic from Phaser rendering, procedural Web Audio, and a DOM-based overlay UI.

### Layer Breakdown
| Layer | Location | Responsibility |
| --- | --- | --- |
| **Types & Data** | `src/types/game.ts`, `src/data/*.ts` | Shared interfaces (`GameState`, `FloorInstance`, `MachineInstance`, `ElectricityBill`, etc.) and static balancing/catalog definitions (`balance.ts`, `cryptocurrencies.ts`, `machines.ts`, `racks.ts`, `cooling.ts`, `decorations.ts`, `floors.ts`, `foods.ts`, `achievements.ts`). |
| **Core State & Clock** | `src/game/` | `EventBus.ts` (typed pub/sub with zero Phaser dependencies), `GameClock.ts` (10-minute discrete steps, 30-day months, 12-month years, `0x/1x/2x/4x` speed), `GameState.ts` (`createInitialGameState`, `generateId`, `validateAndMigrateState`), `GameController.ts` (lifecycle, `stepSimulation` loop, 25s autosave timer). |
| **Simulation Systems** | `src/systems/` | `SimulationEngine.ts` orchestrates `ElectricitySystem`, `TemperatureSystem`, `MiningSystem`, `BillingSystem`, `HungerSystem`, `MarketSystem`, and `AchievementSystem`. Player actions live in `PlacementSystem`, `InventorySystem`, `PropertySystem`, `NotificationSystem`, and `SaveSystem`. |
| **Rendering & Audio** | `src/graphics/`, `src/scenes/`, `src/audio/` | Procedural pixel-art (`PixelArtGenerator.ts`) and 2:1 isometric `48×24` sprites (`IsometricSprites.ts`), Phaser scenes (`BootScene`, `PreloadScene`, `MainMenuScene`, `MiningRoomScene`), and Web Audio API chiptune/SFX (`AudioManager.ts`). |
| **DOM UI** | `src/ui/` | `UIManager.ts` coordinates `HUD`, `NavBar`, `CameraControls`, `QuickInventoryBar`, `RackModal`, `NotificationToast`, `TutorialOverlay`, and 8 management panels (`ShopPanel`, `MiningPanel`, `MarketPanel`, `ElectricityPanel`, `InventoryPanel`, `PropertyPanel`, `SurvivalPanel`, `SettingsPanel`), styled via `src/ui/styles.css`. |
| **Build & CI/CD** | `package.json`, `vite.config.ts`, `.github/workflows/deploy.yml` | Vite 6 (`base: './'`, `outDir: 'dist'`), TypeScript 5.7 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`), Vitest 2.1, GitHub Pages deploy on `main` (`tsc --noEmit`, `npm test`, `npm run build`). |

---

## 2. Current Gameplay Systems

- **Time & Simulation Loop (`GameClock.ts`, `SimulationEngine.ts`):**
  - 1 real second = 10 in-game minutes at `1x` speed (`0x` paused, `1x`, `2x`, `4x`).
  - Uses a `WeakMap<GameState, number>` accumulator so multiple independent `GameState` instances can be stepped in tests without cross-contamination.
- **Mining & Hardware (`MiningSystem.ts`, `machines.ts`, `racks.ts`):**
  - Currently 5 machines (`minihash_100`, `byteminer_s1`, `hashpro_x4`, `titanminer_9000`, `quantumhash_z`) mounted in placed rack slots (`slots: (string | null)[]`).
  - Effective hashrate scales by `def.hashrate * def.efficiency * tempEff * (0.4 + 0.6 * (durability / 100))`.
  - Durability degrades per hour scaled by thermal wear and `(1.2 - def.reliability)`. Machines shut down at `0%` durability and can be repaired for cash.
- **Electricity & Billing (`ElectricitySystem.ts`, `BillingSystem.ts`):**
  - Sums enabled machine wattage (modified by `upgrade_wiring` floor bonus, floored at `0.5x`) and enabled cooling unit wattage.
  - Exceeding contract `capacityWatts` trips the breaker (`OVERLOADED`), halting mining and cooling until demand is reduced or contract upgraded and breaker reset.
  - Monthly bills generate on month rollover (`$0.14/kWh` + contract fixed fee) with a 5-day due window; overdue bills disconnect power (`DISCONNECTED`) and require paying all overdue bills plus a `$150` reconnection fee.
- **Thermal Model (`TemperatureSystem.ts`):**
  - Floor temperature approaches `ambient + max(0, totalHeat - totalCooling) * 0.75` (capped at `90°C`), factoring in `insulation` and `ventilation` room upgrades.
  - Efficiency drops linearly above `45°C` down to `0.55x` at `90°C`; durability wear rises linearly above `55°C` up to `2.5x` at `90°C`.
- **Market (`MarketSystem.ts`):**
  - Currently 3 coins (`PIXEL`, `HASH`, `NOVA`) using a simple additive linear random walk (`currentPrice * (1 + pctChange)`) with mean reversion and 6 basic market event templates.
  - Fixed `1.5%` transaction fee on buy/sell; caps stored transaction history at 100 entries.
- **Survival & Property (`HungerSystem.ts`, `PropertySystem.ts`, `PlacementSystem.ts`):**
  - Hunger decays at `1.25/hr`; starvation (`0` hunger) drains health at `4.0/hr`; well-fed (`>50` hunger) regenerates health at `1.0/hr`. Health `0` triggers emergency recovery (`$200` fee, restores `60` hunger / `50` health).
  - Multi-floor expansion and room upgrades (`insulation`, `wiring`, `ventilation`) with grid collision checks (`canPlaceObject`) protecting door and electrical panel tiles.
- **Persistence (`SaveSystem.ts`):**
  - Currently stores a single JSON blob in `localStorage` under `hashroom_save_v1` plus JSON export/import.

---

## 3. Identified Bugs & Edge Cases

1. **Legacy `HASH` Coin Coupling & Migration Gap:**
   - `CryptoId` and `GameState` hardcode `'PIXEL' | 'HASH' | 'NOVA'` across `GameState.ts`, `MarketSystem.ts`, `MiningSystem.ts`, `AchievementSystem.ts`, `MiningPanel.ts`, `SurvivalPanel.ts`, and `tests/simulation.test.ts`. Any rename (e.g. `HASH` → `BYTE`) breaks existing saves unless `validateAndMigrateState` maps `'HASH'` → `'BYTE'` in `wallets`, `market`, `machinesById[*].targetCoin`, `transactions`, `activeMarketEvents`, and `stats`.
2. **Market Price & Portfolio Integrity:**
   - `MarketSystem.ts` uses linear percentage updates `currentPrice * (1 + pctChange)` which can produce asymmetric drift and lacks log-normal returns, slippage/price impact on large orders, supply/demand pressure, and realized/unrealized PnL tracking.
   - `transactions` is truncated to `MAX_TRANSACTIONS = 100` in memory, losing historical financial auditability.
3. **Unique ID Collisions Under Fast Loops:**
   - `generateId` in `GameState.ts` uses `Date.now().toString(36)` + module-level `idCounter` + `Math.random()`. While safe in-session, `idCounter` resets on reload and `Math.random()` is not cryptographically strong for financial/casino round commitments.
4. **Synchronous `localStorage` Persistence Limits:**
   - `SaveSystem.ts` relies solely on `localStorage` (5–10 MB quota, synchronous main-thread JSON serialization, single save slot, no atomic multi-table transactions, no crash-safe ledger for trades/bills/casino).
5. **No Algorithm Compatibility Enforcement:**
   - `MiningSystem.setMachineCoin` allows any machine to mine any coin without checking hashing algorithm compatibility (`SHA-256`, `Scrypt`, `Equihash`, `RandomX`, GPU memory-hard).
6. **Desktop-Only Camera & UI Input:**
   - `styles.css` has zero `@media` breakpoints and no `touch-action` rules; `MiningRoomScene.ts` uses mouse-centric pointer events without pinch-to-zoom or two-finger pan, causing accidental page scrolling/zooming on mobile browsers.

---

## 4. Missing Systems

1. **Browser SQLite WASM Persistence (`src/database/`):**
   - Missing `@sqlite.org/sqlite-wasm` worker, OPFS/IndexedDB persistence, normalized relational schema, migrations, atomic transaction repositories, multi-slot save/backup, and SQLite-backed `SaveSystem`.
2. **5 Cryptocurrencies & Hashing Algorithms:**
   - Need 5 distinct fictional cryptocurrencies with `algorithm`, `marketCap`, `circulatingSupply`, `maxSupply`, `volume`, `blockReward`, `blockInterval`, and `networkHashrate`:
     - `PIXEL` (`PXL`, Scrypt)
     - `BYTE` (`BYT`, SHA-256 — migrating legacy `HASH`)
     - `NOVA` (`NVA`, GPU memory-hard)
     - `FLUX` (`FLX`, Equihash)
     - `LUMA` (`LMA`, RandomX)
3. **7+ Distinct Mining Machines:**
   - Need 7+ machines spanning CPU, GPU, ASIC, and multi-algo hybrid tiers (`MiniHash 100`, `LumaBox C2`, `ByteMiner S1`, `PixelForge G4`, `HashPro X4`, `TitanMiner 9000`, `QuantumHash Z`), with per-algorithm hashrate maps, thermal limits, and mining pool fee support.
4. **Logarithmic Market Engine:**
   - Logarithmic return model (`NewPrice = PrevPrice * exp(Return)`) driven by trend, momentum, supply/demand pressure, NPC trading, mining supply, sentiment, volatility, slippage/price impact, realized & unrealized PnL, and 9 expiring market events.
5. **In-Game Casino (Blackjack & European Roulette):**
   - Missing `src/systems/casino/CasinoEngine.ts` and `src/ui/CasinoPanel.ts`:
     - Fictional chip exchange (cash ↔ chips), `crypto.getRandomValues()` RNG only, atomic round commitment/settlement with unique `roundId` (preventing double-payout on reload).
     - **Blackjack:** 6-deck shoe, dealer stands on soft 17, Hit/Stand/Double Down/Split, 3:2 natural Blackjack, Push.
     - **European Roulette:** Single-zero (`0–36`) wheel, Red/Black, Odd/Even, Low/High, Dozens, Columns, Single Number (`35:1`), committed RNG outcome before wheel animation.
6. **Mobile Touch & Responsive UI:**
   - Responsive layouts across `1920x1080`, `1440x900`, `1024x768`, `768x1024`, `430x932`, `390x844`, `375x812` (portrait & landscape), zero horizontal overflow, touch-friendly tap targets, pinch-to-zoom, and two-finger pan.

---

## 5. Technical Debt

- **Hardcoded Coin Enumerations:** Several files (`MiningSystem.ts`, `MarketSystem.ts`, `AchievementSystem.ts`, `MiningPanel.ts`, `SurvivalPanel.ts`) manually enumerate coin keys instead of iterating over `CRYPTOCURRENCIES` or `Object.keys(state.wallets)`.
- **Large Monolithic Scene & Stylesheet:** `MiningRoomScene.ts` (2,010 lines) and `styles.css` (1,100+ lines) mix concerns (camera math, input handling, sprite animation, placement ghosting, and UI banners in one scene class).
- **Direct DOM InnerHTML Re-renders:** Panels rebuild large HTML strings on state ticks (`lastTickRenderMs` throttling in `UIManager.ts`), which can reset input focus or scroll positions if not carefully guarded.
- **Test Coverage:** `tests/simulation.test.ts` covers 22 unit tests for the original 3-coin/5-machine simulation, but lacks tests for SQLite persistence, casino RNG/payouts/idempotency, multi-algo mining, and logarithmic market slippage/PnL.

---

## 6. Rendering Notes

- **Phaser Configuration (`src/main.ts`):** `Phaser.AUTO`, `pixelArt: true`, `roundPixels: true`, `antialias: false`, `Phaser.Scale.RESIZE`.
- **Isometric Projection (`IsometricSprites.ts`, `MiningRoomScene.ts`):**
  - 2:1 isometric tiles (`ISO_TILE_W = 48`, `ISO_TILE_H = 24`), `SLAB_THICKNESS = 14`, `WALL_HEIGHT = 76`.
  - Procedural canvas textures (`imageSmoothingEnabled = false`) registered in `PreloadScene` via `PixelArtGenerator.ts` and `IsometricSprites.ts`.
- **New Sprite Requirements:**
  - Procedural pixel-art + isometric sprites for new machines (`LumaBox C2`, `PixelForge G4`), 5 crypto coin icons (`PXL`, `BYT`, `NVA`, `FLX`, `LMA`), and any new casino/UI icons.
  - Touch input in `MiningRoomScene.ts` should set `touch-action: none` on `#game-container` / canvas and distinguish single-finger tap/drag from two-finger pinch/pan.

---

## 7. Database Requirements & `@sqlite.org/sqlite-wasm` Vite Compatibility

### Package Installation & Verification
- Installed **`@sqlite.org/sqlite-wasm@3.55.0-build1`** in `package.json`.
- Package exports ESM entrypoint (`./dist/index.mjs`), Node entrypoint (`./dist/node.mjs`), WASM binary (`./sqlite3.wasm`), and worker helpers (`./dist/sqlite3-worker1.mjs`, `./dist/sqlite3-opfs-async-proxy.js`).

### Vite 6 & GitHub Pages Compatibility Findings
1. **`vite.config.ts` Configuration:**
   - Must exclude `@sqlite.org/sqlite-wasm` from Vite dependency pre-bundling (`optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] }`) so Vite does not break internal `new URL(..., import.meta.url)` resolution for `sqlite3.wasm` and `sqlite3-opfs-async-proxy.js`.
   - Set `worker: { format: 'es' }` for ES module Web Workers.
2. **OPFS & Static Hosting (GitHub Pages):**
   - Standard `opfs` VFS requires `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` headers, which GitHub Pages does not natively serve.
   - **`opfs-sahpool` VFS** works inside a dedicated Web Worker **without COOP/COEP headers**, making it the preferred persistent VFS on GitHub Pages.
   - **Fallback Chain:** `DatabaseWorker.ts` should try `opfs-sahpool` first, and if unavailable (e.g., private browsing, unsupported browser, or Node/Vitest), fall back cleanly to an IndexedDB-persisted SQLite byte snapshot + in-memory `:memory:` SQLite (or a pure JS/Node fallback in Vitest).
3. **Normalized Schema Requirements (`src/database/migrations/001_initial.ts`):**
   - Tables: `schema_migrations`, `players`, `game_saves`, `game_clock`, `floors`, `placed_objects`, `machine_instances`, `wallets`, `trading_transactions`, `electricity_bills`, `casino_wallets`, `casino_transactions`, `casino_rounds`, `achievements`, `notifications`.
   - All financial/trading/casino mutations must execute inside SQLite `BEGIN IMMEDIATE ... COMMIT` transactions with `UNIQUE` constraints on `round_id` / `tx_id` to guarantee idempotency and prevent double-payouts.

---

## 8. Recommended Structure

```text
src/
├── database/
│   ├── DatabaseWorker.ts          # Dedicated Web Worker (@sqlite.org/sqlite-wasm + opfs-sahpool / IDB fallback)
│   ├── DatabaseService.ts         # Async main-thread client + Node/Vitest fallback
│   ├── migrations/
│   │   └── 001_initial.ts         # Normalized SQLite schema & versioned migrations
│   └── repositories/              # Save, Market, Billing, Casino atomic repositories
├── systems/
│   ├── casino/
│   │   └── CasinoEngine.ts        # Chip exchange, CSPRNG, BlackjackEngine, RouletteEngine
│   └── ...                        # Existing simulation systems (multi-algo Mining, log-return Market)
├── ui/
│   ├── CasinoPanel.ts             # Casino lobby, Blackjack table, European Roulette wheel & felt
│   └── ...                        # Responsive panels + styles.css media queries
tests/
├── simulation.test.ts             # Core simulation, 5-crypto market, 7-machine multi-algo mining
├── database.test.ts               # Schema, migrations, atomic transactions, save/load roundtrip
└── casino.test.ts                 # CSPRNG bounds, Blackjack/Roulette payouts, double-payout prevention
```
