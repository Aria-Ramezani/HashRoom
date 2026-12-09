# Architecture Overview

HASHROOM: Mining Tycoon separates **headless simulation** (`src/data/`, `src/game/`, `src/systems/`) and **SQLite persistence** (`src/database/`) from **Phaser 3 rendering** (`src/graphics/`, `src/scenes/`), **procedural audio** (`src/audio/`), and the **responsive DOM game-world UI** (`src/ui/`).

## Module Layers

1. **Types & Centralized Data (`src/types/`, `src/data/`)**:
   - `src/types/game.ts` defines all shared TypeScript interfaces (`GameState`, `CryptoId`, `MiningAlgorithm`, `FloorInstance`, `MachineInstance`, `ElectricityBill`, `PortfolioPosition`, `NavSection`, etc.).
   - `src/data/*.ts` stores all configurable balancing constants, 7 machine definitions (`machines.ts`), 5 cryptocurrency definitions (`cryptocurrencies.ts`), racks, cooling, decorations, foods, floors, and achievements.

2. **Core State & Event Bus (`src/game/`)**:
   - `EventBus.ts`: Lightweight typed pub/sub bus with zero Phaser dependencies so all systems run in Node/Vitest.
   - `GameClock.ts`: Centralized 10-minute tick calendar (`Day/Month/Year`, `0x/1x/2x/4x`).
   - `GameState.ts`: Initial state factory, unique ID generator, and `validateAndMigrateState` (including legacy `'HASH'` → `'BYTE'` migration and 5-coin backfilling).
   - `GameController.ts`: Coordinates simulation stepping, autosave, and audio playback.

3. **SQLite WASM Persistence (`src/database/`, `src/systems/SaveSystem.ts`)**:
   - `DatabaseWorker.ts`: Dedicated Web Worker running `@sqlite.org/sqlite-wasm` with `opfs-sahpool` VFS primary storage (compatible with GitHub Pages without COOP/COEP headers) and IndexedDB / `:memory:` fallbacks.
   - `DatabaseService.ts` & `FallbackSqliteEngine.ts`: Async database facade with a pure-TS relational fallback for Node/Vitest.
   - `migrations/001_initial.ts`: Normalized 15-table schema (`schema_migrations`, `game_saves`, `players`, `game_clock`, `floors`, `placed_objects`, `machine_instances`, `wallets`, `trading_transactions`, `electricity_bills`, `casino_wallets`, `casino_transactions`, `casino_rounds`, `achievements`, `notifications`).
   - `repositories/`: `GameSaveRepository`, `TransactionRepository`, and `CasinoRepository` with atomic transactions, multi-slot/backup/restore, and JSON export/import.
   - `SaveSystem.ts`: Non-blocking sync/async bridge with serialized save queue and automatic legacy `localStorage` migration.

4. **Simulation & Casino Systems (`src/systems/`)**:
   - `SimulationEngine.ts` advances `GameClock` and orchestrates `ElectricitySystem`, `TemperatureSystem`, `MiningSystem` (multi-algorithm compatibility, pool fees, thermal throttling/shutdown), `BillingSystem`, `HungerSystem`, `MarketSystem` (logarithmic returns, slippage, realized/unrealized PnL, 9 expiring events), and `AchievementSystem`.
   - `PlacementSystem.ts`, `InventorySystem.ts`, `PropertySystem.ts`, and `NotificationSystem.ts` handle player actions and notifications.
   - `casino/CasinoEngine.ts` & `casino/CasinoDbBridge.ts`: Fictional chip exchange, cryptographic RNG (`crypto.getRandomValues()`), `BlackjackEngine` (6-deck shoe, S17/H17, Hit/Stand/Double/Split), `RouletteEngine` (European single-zero `0–36`), and atomic `roundId`-keyed settlement preventing double payouts.

5. **Isometric Rendering & Audio (`src/graphics/`, `src/scenes/`, `src/audio/`)**:
   - `PixelArtGenerator.ts` & `IsometricSprites.ts`: Procedural `NEAREST`-filtered pixel-art sprites and 2:1 isometric (`48×24`) equipment/tile assets for all 7 machines, 5 coins, cooling units, racks, decorations, and floor themes.
   - `MiningRoomScene.ts`: Interactive 2:1 isometric room diorama with cutaway slab, walls, lighting, dust motes, depth sorting, mouse/touch drag-and-drop, pinch-to-zoom, and two-finger pan.
   - `AudioManager.ts`: Procedural Web Audio API chiptune music and retro SFX (mining, UI, and casino).

6. **Responsive Game-World UI (`src/ui/`)**:
   - `UIManager.ts` coordinates the responsive top `HUD`, `CameraControls`, `QuickInventoryBar`, `NavBar` (bottom dock with `Room`, `Shop`, `Market`, `Mining`, `Power`, `Property`, `Survival`, `Casino`, `Settings`), `RackModal`, `TutorialOverlay`, `NotificationToast`, and all management panels (`CasinoPanel.ts`, `MarketPanel.ts`, `MiningPanel.ts`, etc.).
