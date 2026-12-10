# Changelog

All notable changes to **HASHROOM: Mining Tycoon** will be documented in this file.

## [3.1.0] - 2026-12-11

### Added
- **SpriteCook Character Art & Technician Animations (`src/assets/generated/spritecook/characters/`, `spritecook-assets.json`, `src/graphics/CharacterSprites.ts`)**:
  - **Maintenance Technician (`technician`)**: Extracted official IT Technician pose (`technician_base.png`, `technician_back.png`) and generated 8-frame isometric SpriteCook animations (`technician_walk.png` — 20 credits, `technician_repair.png` — 14 credits, `pixel-engine-v1.1` with Basic background removal).
  - **Business Manager (`manager`)**: Added dedicated `'manager'` employee role (`hireManager`, `getManagerCandidates`, StaffPanel integration, localized UI strings), plus SpriteCook static isometric sprite (`manager.png`, 6 credits, `pixel-engine-image-v1`) and portrait (`manager_portrait.png`).
  - **Cryptocurrency Trader (`trader`)**: Extracted static isometric pose (`trader.png`, 0 credits) from the official Cap-Wearing Character sheet and locked traders to `cap_worker` cleanly.
  - **Renderer & State Integration (`src/scenes/MiningRoomScene.ts`, `src/systems/EmployeeSystem.ts`, `src/systems/TraderSystem.ts`)**: Enforced consistent `~56px` world scaling & bottom-center foot anchors across all 3 character roles, stationary desk behavior for Business Manager & Trader, and full `walk` -> `repair` -> `return` state-machine animation sync for the Maintenance Technician.
  - **Automated Regression Test**: Added Test 8 in `tests/expansion.test.ts` verifying stationary Manager & Trader desk behavior alongside Technician walking & repair loop (51/51 tests passing).

## [3.0.0] - 2026-12-10

### Added
- **Persian Language & Complete RTL Localization (`src/i18n/`, `src/locales/en.json`, `src/locales/fa.json`)**:
  - Full English (`en`) & Persian (`fa`) translations across menus, HUD, Shop, Market, Mining, Staff, Traders, Payroll, Casino, Power, Build, Property, Vehicles, Survival, Rack Modal, Tutorial, Notifications, Settings, and item catalogs.
  - Locally bundled `Vazirmatn` font (`src/assets/fonts/`), dynamic `<html dir="rtl" lang="fa">` UI layout without mirroring the Phaser world canvas (`#game-container` stays `dir="ltr"`), and localized digits.
- **Outdoor Yard & Infrastructure Electricity Redesign (`src/systems/YardSystem.ts`, `src/systems/ElectricitySystem.ts`, `src/scenes/YardRenderer.ts`)**:
  - Configurable starter utility base supply (`~2 kW`), plus physical Solar Panels, Wind Turbines, Diesel Generators, Micro Gas Turbines, Micro-Reactor Cells, and Battery Storage placed in each property's outdoor yard.
  - Net utility grid import billing accounting for internal solar/wind/diesel generation and battery charge/discharge (without double-counting stored energy).
- **5-Tier Property Progression (`src/data/properties.ts`, `src/systems/PropertySystem.ts`)**:
  - 5 distinct tiers (`starter_house` capped at 3 floors, `large_house`, `commercial_office`, `industrial_warehouse` with helipad, `corporate_campus` with helipad) preserving each owned property's floors, yard, equipment, and parked vehicles, plus fee-based equipment transfer.
- **Workforce, Workstations & Official Reference Character Sprites (`src/systems/EmployeeSystem.ts`, `src/graphics/CharacterSprites.ts`)**:
  - Multi-frame transparent sprite atlases (`it_tech`, `cap_worker`, `trader_suit`) + portraits extracted from official character sheets with 4-direction `idle`, `walk`, `sit`, `work`, `trade`, and `repair` animations.
  - Grid BFS pathfinding around obstacles, automatic machine repair tasks, strict 1-employee-per-desk enforcement (`ws_office_desk`, `ws_tech_workbench`, `ws_trader_desk`, `ws_advanced_trader_desk`), and monthly payroll (`src/systems/PayrollSystem.ts`) with unpaid wage/morale handling.
- **Autonomous Traders & Floating PnL Feedback (`src/systems/TraderSystem.ts`, `src/ui/TradersPanel.ts`)**:
  - Active-gameplay 5-minute candidate refresh generating 4 distinct trader résumés, capital allocation/withdrawal, Automatic & Approval modes, commissions strictly on net positive realized profits, and world-space green/red floating PnL popups.
- **Equipment Selling, Wall Customization, Split AC & Vehicles (`src/systems/SellingSystem.ts`, `src/data/styles.ts`, `src/data/vehicles.ts`)**:
  - Resale valuation with 20%–50% clamped depreciation (50%–80% resale), wall-mounted coordinates for posters/clocks/signs/shelves/sconces/telemetry/Wall AC, 7 floor styles, 8 wallpapers, `Ctrl+Z`/`Ctrl+Y` building undo/redo, 6 original isometric cars, and 2 helicopters restricted to tier 4–5 helipads.
- **Upgraded Main Menu, 5 Isolated Save Slots & DB Schema v2 (`src/database/migrations/002_expansion.ts`)**:
  - 5 independent save slots (`slot_1`–`slot_5`) with create/continue/load/rename/delete confirmation and schema migration v2.

### Fixed
- **Trading Precision & Large Number Display (`src/utils/numberFormat.ts`, `src/systems/MarketSystem.ts`)**: Fixed Max Buy/Sell fee/slippage overshoot, added trade idempotency locking, and centralized `K/M/B/T/Q+` formatting up to $1e24+$ without scientific notation.
- **Isometric Sprite Clipping & Depth Ordering (`src/graphics/IsometricSprites.ts`, `src/scenes/MiningRoomScene.ts`)**: Updated `createFootprintCanvas` with vertical Z-headroom (`maxZ`) to prevent top-corner clipping on racks/AC units, enhanced chair geometry, and enforced deterministic container depth sorting.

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
