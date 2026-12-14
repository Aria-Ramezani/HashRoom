import { afterEach, describe, expect, it } from 'vitest';
import { ACHIEVEMENT_MAP } from '../src/data/achievements';
import { MACHINE_MAP } from '../src/data/machines';
import { PROPERTY_MAP } from '../src/data/properties';
import {
  VALID_AVATAR_IDS,
  createInitialGameState,
  validateAndMigrateState,
} from '../src/game/GameState';
import { setLanguage, t, tItem } from '../src/i18n';
import { checkAchievements } from '../src/systems/AchievementSystem';
import { generateMonthlyBill } from '../src/systems/BillingSystem';
import {
  evaluatePowerStatus,
  getSimulatedWindFactor,
  getSolarIrradianceFactor,
  tickElectricity,
} from '../src/systems/ElectricitySystem';
import {
  getAccountantCandidates,
  getManagerCandidates,
  getTechnicianCandidates,
  hireAccountant,
  hireManager,
  hireTechnician,
  tickAccountants,
  tickEmployees,
} from '../src/systems/EmployeeSystem';
import { buyDecoration, buyMachine, buyRack, buyWorkstation } from '../src/systems/InventorySystem';
import { buyCrypto, sellCrypto } from '../src/systems/MarketSystem';
import { setAllMachinesEnabled } from '../src/systems/MiningSystem';
import { formatNotificationText } from '../src/systems/NotificationFormatter';
import { pushNotification } from '../src/systems/NotificationSystem';
import { installMachineInRack, placeFromInventory } from '../src/systems/PlacementSystem';
import { createPreviewPropertyInstance } from '../src/systems/PropertySystem';
import { ensureStatsBreakdowns } from '../src/systems/StatsHelper';
import {
  ensureTraderCandidatesInitialized,
  executeTraderOrder,
  hireTraderCandidate,
} from '../src/systems/TraderSystem';
import { buyPowerEquipment, placeYardPowerFromInventory } from '../src/systems/YardSystem';

afterEach(() => {
  setLanguage('en');
});

describe('Power Stability & Auto-Backup Dispatch', () => {
  it('keeps wind generation within smooth bounds [0.65, 1.0] and solar monotonic around noon', () => {
    for (let m = 0; m < 1440; m += 15) {
      const wf = getSimulatedWindFactor(m);
      expect(wf).toBeGreaterThanOrEqual(0.65);
      expect(wf).toBeLessThanOrEqual(1.0);
    }
    expect(getSolarIrradianceFactor(1, 0)).toBe(0);
    expect(getSolarIrradianceFactor(12, 0)).toBeGreaterThan(0.9);
  });

  it('auto-dispatches standby generators to prevent sudden breaker trips', () => {
    const state = createInitialGameState();
    state.cash = 50000;
    const floor = state.floors[0];

    expect(buyRack(state, 'standard_rack').ok).toBe(true);
    const rackId = state.inventory.racks[state.inventory.racks.length - 1].instanceId;
    expect(placeFromInventory(state, floor.instanceId, rackId, 'rack', 4, 3, 0).ok).toBe(true);
    for (let i = 0; i < 2; i++) {
      expect(buyMachine(state, 'pixelforge_g4').ok).toBe(true);
      const m = state.inventory.machines[state.inventory.machines.length - 1];
      expect(installMachineInRack(state, floor.instanceId, rackId, i, m.instanceId).ok).toBe(true);
    }

    expect(buyPowerEquipment(state, 'diesel_gen_3kw').ok).toBe(true);
    const yardObjId = state.inventory.yardPower[0].instanceId;
    expect(placeYardPowerFromInventory(state, yardObjId, 1, 1, 0).ok).toBe(true);
    const placedGen = state.properties[0].yard.objects.find((o) => o.instanceId === yardObjId)!;
    placedGen.enabled = false;

    tickElectricity(state, 0.25);

    expect(placedGen.enabled).toBe(true);
    expect(state.electricity.breakerTripped).toBe(false);
    expect(state.electricity.status).toBe('ONLINE');
  });
});

describe('Unrestricted Hiring & Accountant Automation', () => {
  it('allows hiring beyond starter property employeeCapacity as long as desks exist', () => {
    const state = createInitialGameState();
    state.cash = 100000;
    expect(PROPERTY_MAP.starter_house.employeeCapacity).toBe(2);

    const floorId = state.floors[0].instanceId;
    for (let i = 0; i < 5; i++) {
      expect(buyWorkstation(state, 'ws_office_desk').ok).toBe(true);
      const ws = state.inventory.workstations[state.inventory.workstations.length - 1];
      const col = 1 + (i % 4) * 2;
      const row = 2 + Math.floor(i / 4) * 3;
      expect(placeFromInventory(state, floorId, ws.instanceId, 'workstation', col, row, 0).ok).toBe(true);
    }

    expect(hireManager(state, getManagerCandidates(state)[0]).ok).toBe(true);
    expect(hireAccountant(state, getAccountantCandidates(state)[0]).ok).toBe(true);
    expect(hireAccountant(state, getAccountantCandidates(state)[1]).ok).toBe(true);
    expect(hireTechnician(state, getTechnicianCandidates(state)[0]).ok).toBe(true);

    expect(state.employees.length).toBeGreaterThanOrEqual(4);
  });

  it('accountant automatically sweeps trader realized profit while keeping minCapital and pays overdue bills', () => {
    const state = createInitialGameState();
    state.cash = 50000;
    const floorId = state.floors[0].instanceId;

    expect(buyWorkstation(state, 'ws_office_desk').ok).toBe(true);
    const deskId = state.inventory.workstations[0].instanceId;
    expect(placeFromInventory(state, floorId, deskId, 'workstation', 2, 2, 0).ok).toBe(true);

    expect(buyWorkstation(state, 'ws_trader_desk').ok).toBe(true);
    const tDeskId = state.inventory.workstations[0].instanceId;
    expect(placeFromInventory(state, floorId, tDeskId, 'workstation', 5, 2, 0).ok).toBe(true);

    const acctRes = hireAccountant(state, getAccountantCandidates(state)[0]);
    expect(acctRes.ok).toBe(true);

    ensureTraderCandidatesInitialized(state);
    const cand = state.traderRecruitment.candidates[0];
    const trHire = hireTraderCandidate(state, cand.id);
    expect(trHire.ok).toBe(true);

    const emp = trHire.employee!;
    const trader = state.traders[emp.instanceId]!;

    const buyRes = executeTraderOrder(state, emp, trader, 'PIXEL', 'BUY', 500, 'auto');
    expect(buyRes.ok).toBe(true);
    state.market.PIXEL.currentPrice *= 2;
    const qty = trader.positions.PIXEL.amount;
    const sellRes = executeTraderOrder(state, emp, trader, 'PIXEL', 'SELL', qty, 'auto');
    expect(sellRes.ok).toBe(true);
    expect(trader.realizedPnl).toBeGreaterThan(0);

    state.electricity.currentMonthGridImportKwh = 100;
    const bill = generateMonthlyBill(state, 1, 1);
    bill.overdue = true;
    state.electricity.disconnectedForUnpaidBill = true;

    const cashBeforeSweep = state.cash;
    tickAccountants(state);

    expect(trader.collectedProfit ?? 0).toBeGreaterThan(0);
    expect(trader.allocatedCash).toBeGreaterThanOrEqual(trader.minCapital - 1e-6);
    expect(bill.paid).toBe(true);
    expect(state.electricity.disconnectedForUnpaidBill).toBe(false);
    expect(state.cash).not.toBe(cashBeforeSweep);
  });
});

describe('Fleet Switch, Wall Placement, Career Breakdown & 150-Rig 0W Reward', () => {
  it('toggles all intact machines on/off with setAllMachinesEnabled', () => {
    const state = createInitialGameState();
    state.cash = 10000;
    const starterEnabledCount = Object.values(state.machinesById).filter((m) => m.enabled).length;
    buyMachine(state, 'minihash_100');
    buyMachine(state, 'minihash_100');
    const allMachines = Object.values(state.machinesById);
    const m1 = allMachines[allMachines.length - 2];
    const m2 = allMachines[allMachines.length - 1];
    m1.enabled = true;
    m2.enabled = true;

    const offRes = setAllMachinesEnabled(state, false);
    expect(offRes.changed).toBe(starterEnabledCount + 2);
    expect(m1.enabled).toBe(false);
    expect(m2.enabled).toBe(false);

    m2.durability = 0;
    const onRes = setAllMachinesEnabled(state, true);
    expect(onRes.changed).toBe(starterEnabledCount + 1);
    expect(m1.enabled).toBe(true);
    expect(m2.enabled).toBe(false);
  });

  it('places wall-mounted decorations onto both left and right walls', () => {
    const state = createInitialGameState();
    state.cash = 2000;
    const floorId = state.floors[0].instanceId;

    expect(buyDecoration(state, 'wall_poster').ok).toBe(true);
    const idLeft = state.inventory.wallDecor[0].instanceId;
    expect(
      placeFromInventory(state, floorId, idLeft, 'wall_decor', 0, 6, 0, {
        wallSide: 'left',
        wallU: 6,
      }).ok,
    ).toBe(true);

    expect(buyDecoration(state, 'wall_clock').ok).toBe(true);
    const idRight = state.inventory.wallDecor[0].instanceId;
    expect(
      placeFromInventory(state, floorId, idRight, 'wall_decor', 5, 0, 0, {
        wallSide: 'right',
        wallU: 5,
      }).ok,
    ).toBe(true);

    const objs = state.floors[0].objects;
    expect(objs.find((o) => o.instanceId === idLeft)?.wallSide).toBe('left');
    expect(objs.find((o) => o.instanceId === idRight)?.wallSide).toBe('right');
  });

  it('tracks separate mining vs manual trading revenue & category expenses, and migrates old saves safely', () => {
    const state = createInitialGameState();
    state.cash = 5000;
    state.wallets.PIXEL = 5;
    const { revenueBySource, expensesByCategory } = ensureStatsBreakdowns(state);
    expect(revenueBySource.mining).toBe(0);

    expect(buyMachine(state, 'minihash_100').ok).toBe(true);
    expect(expensesByCategory.hardware).toBe(MACHINE_MAP.minihash_100.price);

    expect(sellCrypto(state, 'PIXEL', 5).ok).toBe(true);
    expect(revenueBySource.mining).toBeGreaterThan(0);

    expect(buyCrypto(state, 'BYTE', 500).ok).toBe(true);
    state.market.BYTE.currentPrice *= 1.5;
    expect(sellCrypto(state, 'BYTE', state.wallets.BYTE).ok).toBe(true);
    expect(revenueBySource.manualTrading).toBeGreaterThan(0);

    const legacy = JSON.parse(JSON.stringify(state));
    delete legacy.profile;
    delete legacy.stats.revenueBySource;
    delete legacy.stats.expensesByCategory;
    const migrated = validateAndMigrateState(legacy);
    expect(migrated).not.toBeNull();
    expect(VALID_AVATAR_IDS).toContain(migrated!.profile.avatarId);
    expect(migrated!.stats.revenueBySource?.mining).toBe(0);
    expect(migrated!.stats.expensesByCategory?.hardware).toBe(0);
  });

  it('awards 0W Aether ZeroCore Z0 when reaching 150 machines achievement', () => {
    const state = createInitialGameState();
    state.cash = 10000;
    state.stats.totalMachinesPurchased = 150;
    const unlocked = checkAchievements(state);
    expect(unlocked).toContain('machines_150_legend');

    const rewardDef = MACHINE_MAP.quantum_zero;
    expect(rewardDef.powerWatts).toBe(0);
    expect(rewardDef.rewardOnly).toBe(true);
    expect(ACHIEVEMENT_MAP.machines_150_legend.rewardMachineDefId).toBe('quantum_zero');
    expect(
      state.inventory.machines.some((m) => m.definitionId === 'quantum_zero'),
    ).toBe(true);
  });

  it('creates property previews without mutating live player state', () => {
    const state = createInitialGameState();
    const cashBefore = state.cash;
    const propsCountBefore = state.properties.length;

    const preview = createPreviewPropertyInstance('corporate_campus');
    expect(preview).not.toBeNull();
    expect(preview!.floors.length).toBeGreaterThan(0);
    expect(preview!.yard.helipad).not.toBeNull();
    expect(state.properties.length).toBe(propsCountBefore);
    expect(state.cash).toBe(cashBefore);
  });

  it('resolves Persian Career/Storage labels and i18n notifications accurately', () => {
    setLanguage('fa');
    expect(t('nav.inventory')).toBe('انبار');
    expect(t('nav.survival')).toBe('کریر');
    expect(tItem('machines', 'quantum_zero', 'name', '')).toContain('صفر وات');

    const state = createInitialGameState();
    pushNotification(
      state,
      'Accountant Collected Profits',
      'Fallback',
      'success',
      {
        titleKey: 'notif.acctSweptTitle',
        messageKey: 'notif.acctSweptMsg',
        messageVars: { name: 'آرش', amount: '250.00' },
      },
    );
    const localized = formatNotificationText(state.notifications[0]);
    expect(localized.title).toContain('حسابدار');
    expect(localized.message).toContain('۲۵۰');
  });
});

describe('Technician Power Equipment Repair & Stable Breaker Reset', () => {
  it('technician automatically repairs worn yard power equipment back to 100%', () => {
    const state = createInitialGameState();
    state.cash = 50000;
    const floorId = state.floors[0].instanceId;

    expect(buyWorkstation(state, 'ws_tech_workbench').ok).toBe(true);
    const benchId = state.inventory.workstations[0].instanceId;
    expect(placeFromInventory(state, floorId, benchId, 'workstation', 5, 3, 0).ok).toBe(true);

    const hire = hireTechnician(state, getTechnicianCandidates(state)[0]);
    expect(hire.ok).toBe(true);

    expect(buyPowerEquipment(state, 'diesel_gen_3kw').ok).toBe(true);
    const genId = state.inventory.yardPower[0].instanceId;
    expect(placeYardPowerFromInventory(state, genId, 1, 1, 0).ok).toBe(true);
    const placedGen = state.properties[0].yard.objects.find((o) => o.instanceId === genId)!;
    placedGen.condition = 25;
    evaluatePowerStatus(state);

    for (let i = 0; i < 30; i++) {
      tickEmployees(state, 0.25);
    }

    expect(placedGen.condition).toBe(100);
    expect(placedGen.repairsCount).toBe(1);
    expect(ensureStatsBreakdowns(state).expensesByCategory.repairs).toBeGreaterThan(0);

    setLanguage('fa');
    const powerNotif = state.notifications.find((n) => n.titleKey === 'notif.techRepairedPowerTitle');
    expect(powerNotif).toBeDefined();
    expect(formatNotificationText(powerNotif!).title).toContain('برق');
  });

  it('technician resets a tripped circuit breaker once electricity is restored and stable (not while overloaded)', () => {
    const state = createInitialGameState();
    state.cash = 50000;
    const floorId = state.floors[0].instanceId;

    expect(buyWorkstation(state, 'ws_tech_workbench').ok).toBe(true);
    const benchId = state.inventory.workstations[0].instanceId;
    expect(placeFromInventory(state, floorId, benchId, 'workstation', 5, 3, 0).ok).toBe(true);
    expect(hireTechnician(state, getTechnicianCandidates(state)[0]).ok).toBe(true);

    // Overload starter 2000W utility with TitanMiner 9000 (3200W)
    expect(buyMachine(state, 'titanminer_9000').ok).toBe(true);
    const rack = state.floors[0].objects.find((o) => o.category === 'rack')!;
    const titanId = state.inventory.machines[0].instanceId;
    expect(installMachineInRack(state, floorId, rack.instanceId, 1, titanId).ok).toBe(true);
    expect(state.electricity.breakerTripped).toBe(true);

    // While still overloaded (demand > available), technician must NOT reset the breaker
    for (let i = 0; i < 10; i++) {
      tickEmployees(state, 0.25);
    }
    expect(state.electricity.breakerTripped).toBe(true);
    expect(state.electricity.status).toBe('OVERLOADED');

    // Add a broken diesel generator (condition 0 -> not providing power yet until repaired!)
    expect(buyPowerEquipment(state, 'diesel_gen_3kw').ok).toBe(true);
    const genId = state.inventory.yardPower[0].instanceId;
    expect(placeYardPowerFromInventory(state, genId, 2, 2, 0).ok).toBe(true);
    const gen = state.properties[0].yard.objects.find((o) => o.instanceId === genId)!;
    gen.condition = 0;
    evaluatePowerStatus(state);

    // Technician repairs the dead 3kW generator (+3000W -> 5000W total > 3650W demand) -> resets breaker
    for (let i = 0; i < 40; i++) {
      tickEmployees(state, 0.25);
    }

    expect(gen.condition).toBe(100);
    expect(state.electricity.breakerTripped).toBe(false);
    expect(state.electricity.status).toBe('ONLINE');

    const breakerNotif = state.notifications.find((n) => n.titleKey === 'notif.techResetBreakerTitle');
    expect(breakerNotif).toBeDefined();
  });
});
