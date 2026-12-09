# Contributing to HASHROOM: Mining Tycoon

Thank you for your interest in contributing to **HASHROOM: Mining Tycoon**!

## Development Setup

1. Ensure **Node.js 20+** and **npm** are installed.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the development server:
   ```bash
   npm run dev
   ```
4. Run typechecking and automated simulation tests:
   ```bash
   npx tsc --noEmit
   npm test
   ```
5. Build for production:
   ```bash
   npm run build
   ```

## Project Conventions

- **Simulation vs. Rendering Separation**: Keep all gameplay formulas, economy calculations, and state mutations inside `src/systems/` and `src/data/` with zero Phaser/DOM dependencies so they remain testable in Node via Vitest.
- **Pixel-Art Consistency**: All in-game sprites use `NEAREST` filtering and `imageSmoothingEnabled = false`. Isometric assets follow the `48×24` (2:1) projection defined in `src/graphics/IsometricSprites.ts`.
- **Centralized Balance**: Place all prices, rates, capacities, and simulation constants in `src/data/`.

## Pull Request Checklist

- [ ] `npx tsc --noEmit` passes with 0 errors.
- [ ] `npm test` passes all unit tests (add tests for new gameplay mechanics).
- [ ] `npm run build` succeeds cleanly.
- [ ] Tested interactively in the browser with no console errors.
