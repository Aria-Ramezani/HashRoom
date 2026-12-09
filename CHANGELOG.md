# Changelog

All notable changes to **HASHROOM: Mining Tycoon** will be documented in this file.

## [2.0.0] - 2026-12-09

### Added
- **Browser SQLite WASM Persistence (`src/database/`)**:
  - Dedicated Web Worker running `@sqlite.org/sqlite-wasm` with `opfs-sahpool` VFS primary storage (no COOP/COEP headers required) and IndexedDB / `:memory:` fallbacks, plus a pure-TypeScript fallback engine for Node/Vitest.
  - Normalized 15-table schema (`schema_migrations`, `game_saves`, `players`, `game_clock`, `floors`, `placed_objects`, `machine_instances`, `wallets`, `trading_transactions`, `electricity_bills`, `casino_wallets`, `casino_transactions`, `casino_rounds`, `achievements`, `notifications`).
  - Multi-slot saves, backup/restore, atomic transactions, JSON export/import envelopes, and automatic migration of legacy `localStorage` saves.
- **5-Coin Multi-Algorithm Economy & Logarithmic Market**:
  - Expanded cryptocurrencies to 5 coins: `PIXEL` (PXL, Scrypt), `BYTE` (BYT, SHA-256, migrating legacy `HASH`), `NOVA` (NVA, GPU-MemHard), `FLUX` (FLX, Equihash), and `LUMA` (LMA, RandomX).
  - Upgraded `MarketSystem` to logarithmic returns (`NewPrice = PrevPrice * exp(Return)`), trend/momentum/order-flow/NPC/mining-supply/sentiment drivers, slippage/price impact estimation, realized & unrealized PnL tracking, and 9 expiring market events.
  - Expanded mining hardware to 7 machines (`MiniHash 100`, `LumaBox C2`, `ByteMiner S1`, `PixelForge G4`, `HashPro X4`, `TitanMiner 9000`, `QuantumHash Z`) with per-algorithm compatibility, pool fees, and thermal throttling/shutdown limits.
- **Fictional In-Game Casino (`src/systems/casino/`, `src/ui/CasinoPanel.ts`)**:
  - 1:1 fictional chip exchange (`buyChips`, `cashOutChips`), cryptographic RNG (`crypto.getRandomValues()` only), and atomic `roundId`-keyed settlement preventing double payouts.
  - **Blackjack**: 6-deck shoe, S17/H17 rules, Hit, Stand, Double Down, Split (up to 4 hands), and 3:2 natural Blackjack payouts.
  - **European Roulette**: Single-zero (`0–36`) animated SVG wheel with Straight (35:1), Dozens/Columns (2:1), and Red/Black/Even/Odd/Low/High (1:1) bets.
- **Mobile Touch Controls & Responsive UI**:
  - Pinch-to-zoom, two-finger pan, touch placement `ROTATE`/`CANCEL` buttons, and responsive layouts across desktop, tablet, and mobile portrait/landscape viewports.
  - Added casino & mining SFX (`chip_bet`, `card_deal`, `roulette_spin`, `roulette_tick`, `win`, `win_jackpot`, `lose`, `lose_bust`, `rig_boot`, `fan_hum`, `block_found`).
- **Expanded Automated Test Suite**:
  - 38 Vitest unit tests across `tests/simulation.test.ts`, `tests/casino.test.ts`, and `tests/database.test.ts`.

## [1.0.0] - 2026-12-09

### Added
- **2:1 Isometric Pixel-Art Mining Room**: Cutaway diorama with extruded floor slab, textured walls, night window moonlight, door, animated electrical breaker panel, ambient dust motes, lighting pools, and zoom/pan camera controls.
- **Procedural Pixel-Art & Web Audio**: Crisp `NEAREST`-filtered isometric sprites for 3 racks, 5 mining machines, 4 cooling units, 7 decorations, 8 food items, 3 crypto coins, and procedural lo-fi chiptune BGM + retro SFX.
- **Core Simulation Systems**:
  - Mining production with hashrate, efficiency, durability, and temperature curves.
  - Multi-floor electricity demand, contract capacity, breaker overload tripping, monthly billing, overdue disconnection, and reconnection.
  - Player hunger & health survival system with grocery store and emergency recovery.
  - Fictional cryptocurrency market (`PIXEL`, `HASH`, `NOVA`) with dynamic random-walk + market events, `24H`/`7D`/`30D` canvas charts, fees, portfolio, and transaction history.
  - Multi-floor property expansion (`Starter`, `Small`, `Medium`, `Large`) and room upgrades.
  - Achievements, career statistics, interactive 8-step tutorial, LocalStorage autosave, and JSON save export/import.
- **Game-World UI**: Responsive pixel-beveled top HUD, floating camera controls, quick equipment inventory tray, bottom toolbar dock, rack slot inspector modal, and terminal-style management panels.
- **Automated Tests & CI**: 22 Vitest unit tests covering all simulation systems and GitHub Actions workflow for GitHub Pages deployment.
