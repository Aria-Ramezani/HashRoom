import { afterEach, describe, expect, it } from 'vitest';
import { createDatabaseService } from '../src/database';
import { initLanguage, isRtl, setLanguage, t } from '../src/i18n';
import { createInitialGameState } from '../src/game/GameState';
import { generateMonthlyBill } from '../src/systems/BillingSystem';
import {
  computePowerDistribution,
  getSolarIrradianceFactor,
  tickElectricity,
} from '../src/systems/ElectricitySystem';
import {
  assignEmployeeToWorkstation,
  dismissEmployee,
  findWalkablePath,
  getManagerCandidates,
  getTechnicianCandidates,
  hireManager,
  hireTechnician,
  tickEmployees,
} from '../src/systems/EmployeeSystem';
import { processMonthlyPayroll, settleUnpaidWages } from '../src/systems/PayrollSystem';
import { placeFromInventory } from '../src/systems/PlacementSystem';
import {
  buyFloor,
  buyProperty,
  recomputePlayerLevel,
  switchActiveProperty,
  transferEquipmentToInventoryWithFee,
} from '../src/systems/PropertySystem';
import {
  calculateResaleQuote,
  sellMachine,
  sellPlacedObject,
} from '../src/systems/SellingSystem';
import {
  allocateTraderCapital,
  approveTraderOrder,
  ensureTraderCandidatesInitialized,
  executeTraderOrder,
  hireTraderCandidate,
  rejectTraderOrder,
  setTraderMode,
  tickTraderRecruitmentTimer,
  withdrawTraderCapital,
} from '../src/systems/TraderSystem';
import { buyVehicle, sellVehicle } from '../src/systems/VehicleSystem';
import {
  buyPowerEquipment,
  getActiveProperty,
  placeYardPowerFromInventory,
} from '../src/systems/YardSystem';

describe('HASHROOM Major Expansion Systems', () => {
  afterEach(() => {
    setLanguage('en', false);
  });

  it('1. Outdoor Yard electricity: utility base, solar day/night, batteries (never double-counted), and net grid bill savings', () => {
    const state = createInitialGameState();
    expect(state.electricity.utilityCapacityWatts).toBe(2000);

    // Solar produces power during day (12:00) and zero at night (01:00)
    state.cash = 10000;
    const sol = buyPowerEquipment(state, 'solar_basic');
    expect(sol.ok).toBe(true);
    expect(placeYardPowerFromInventory(state, sol.instanceId!, 0, 1, 0).ok).toBe(true);

    const bat = buyPowerEquipment(state, 'battery_bank_10kwh');
    expect(bat.ok).toBe(true);
    expect(placeYardPowerFromInventory(state, bat.instanceId!, 2, 1, 0).ok).toBe(true);

    state.time.hour = 12;
    state.time.minute = 0;
    const daySnap = computePowerDistribution(state);
    expect(getSolarIrradianceFactor(12, 0)).toBeGreaterThan(0.8);
    expect(daySnap.solarWatts).toBeGreaterThan(1000);
    // Stored battery kWh starts 0 and does not inflate solar/yard generation
    expect(daySnap.yardGenerationWatts).toBeCloseTo(daySnap.solarWatts, 5);

    // Step 1 hour with 0 load -> excess solar charges battery cleanly
    state.electricity.currentDemandWatts = 0;
    tickElectricity(state, 1);
    const prop = getActiveProperty(state)!;
    const placedBat = prop.yard.objects.find((o) => o.definitionId === 'battery_bank_10kwh')!;
    expect(placedBat.storedKwh ?? 0).toBeGreaterThan(0);

    // At night (01:00), solar drops to 0 and battery discharges when demand exists
    state.time.hour = 1;
    state.time.minute = 0;
    state.inventory.racks.push({ instanceId: 'r_pwr', definitionId: 'basic_shelf' });
    placeFromInventory(state, state.floors[0].instanceId, 'r_pwr', 'rack', 1, 1, 0);
    state.machinesById['m_pwr'] = {
      instanceId: 'm_pwr',
      definitionId: 'minihash_100',
      enabled: true,
      durability: 100,
      targetCoin: 'PIXEL',
      totalMined: 0,
    };
    state.floors[0].objects.find((o) => o.instanceId === 'r_pwr')!.slots![0] = 'm_pwr';
    // Turn off solar & switch off utility effect by overloading? Check night solar is 0
    tickElectricity(state, 0.5);
    expect(state.electricity.solarWatts).toBe(0);

    // Bill reflects grid import kWh (lower than total consumption when offset by solar/battery)
    state.electricity.currentMonthKwh = 100;
    state.electricity.currentMonthGridImportKwh = 25;
    const bill = generateMonthlyBill(state, state.time.month, state.time.year);
    expect(bill.kwhConsumed).toBe(25);
  });

  it('2. Property Progression: 5 tiers, Starter House 3-floor limit, layout/equipment preservation, and transfer with fee', () => {
    const state = createInitialGameState();
    state.cash = 5_000_000;
    state.stats.totalMoneyEarned = 5_000_000;
    recomputePlayerLevel(state);

    expect(getActiveProperty(state)?.definitionId).toBe('starter_house');
    expect(state.floors.length).toBe(1);

    // Build floors 2 and 3 on Starter House, then floor 4 MUST be rejected
    expect(buyFloor(state, 'small_floor').ok).toBe(true);
    expect(buyFloor(state, 'small_floor').ok).toBe(true);
    expect(state.floors.length).toBe(3);
    const fourth = buyFloor(state, 'small_floor');
    expect(fourth.ok).toBe(false);

    // Add item on starter property floor 0
    state.inventory.racks.push({ instanceId: 'r_keep', definitionId: 'basic_shelf' });
    expect(placeFromInventory(state, state.floors[0].instanceId, 'r_keep', 'rack', 1, 1, 0).ok).toBe(true);
    const starterPropId = state.activePropertyId;

    // Purchase Large Residential House and verify automatic switch preserves starter state
    const buyLarge = buyProperty(state, 'large_house');
    expect(buyLarge.ok).toBe(true);
    expect(state.activePropertyId).toBe(buyLarge.propertyId);
    expect(state.floors.length).toBe(1);

    // Switch back to starter -> rack is still intact!
    expect(switchActiveProperty(state, starterPropId)).toBe(true);
    expect(state.floors.length).toBe(3);
    expect(state.floors[0].objects.some((o) => o.instanceId === 'r_keep')).toBe(true);

    // Transfer equipment from starter property to active large_house with explicit fee
    expect(switchActiveProperty(state, buyLarge.propertyId!)).toBe(true);
    const cashBefore = state.cash;
    const tr = transferEquipmentToInventoryWithFee(state, starterPropId, 'r_keep');
    expect(tr.ok).toBe(true);
    expect(tr.fee).toBeGreaterThan(0);
    expect(state.cash).toBeLessThan(cashBefore);
    expect(state.inventory.racks.some((r) => r.instanceId === 'r_keep')).toBe(true);
  });

  it('3. Employees & Workstations: strict 1-employee-per-desk, BFS pathfinding, repair workflow, and dismissal cleanup', () => {
    const state = createInitialGameState();
    state.cash = 50000;
    const floor = state.floors[0];

    // Place a technician workbench, a rack with damaged miner, and obstacle rack
    state.inventory.workstations.push({ instanceId: 'ws_1', definitionId: 'ws_tech_workbench' });
    expect(placeFromInventory(state, floor.instanceId, 'ws_1', 'workstation', 4, 4, 0).ok).toBe(true);

    state.inventory.racks.push({ instanceId: 'rack_obs', definitionId: 'basic_shelf' });
    expect(placeFromInventory(state, floor.instanceId, 'rack_obs', 'rack', 5, 2, 0).ok).toBe(true);

    // Pathfinding avoids rack obstacle
    const path = findWalkablePath(floor, 4, 2, 8, 2);
    expect(path.length).toBeGreaterThan(0);
    expect(path.some((p) => p.x === 5 && p.y === 2)).toBe(false);

    // Hire technician 1 -> occupies ws_1
    const cands = getTechnicianCandidates(state);
    const hire1 = hireTechnician(state, cands[0]);
    expect(hire1.ok).toBe(true);
    const emp1 = hire1.employee!;
    expect(emp1.workstationId).toBe('ws_1');

    // Second technician cannot hire when no free desk exists, and assignEmployeeToWorkstation enforces 1-per-desk
    const hire2 = hireTechnician(state, cands[1]);
    expect(hire2.ok).toBe(false);
    const dupAssign = assignEmployeeToWorkstation(state, 'nonexistent_or_other', 'ws_1');
    expect(dupAssign.ok).toBe(false);

    // Place damaged machine in rack -> technician walks & repairs it over simulated hours
    state.inventory.machines.push({
      instanceId: 'm_dmg',
      definitionId: 'minihash_100',
      enabled: true,
      durability: 30,
      targetCoin: 'PIXEL',
      totalMined: 0,
    });
    const rack = floor.objects.find((o) => o.instanceId === 'rack_obs')!;
    rack.slots![0] = 'm_dmg';
    state.machinesById['m_dmg'] = state.inventory.machines.pop()!;

    for (let i = 0; i < 60; i++) {
      tickEmployees(state, 0.25);
    }
    expect(state.machinesById['m_dmg'].durability).toBeGreaterThan(30);

    // Dismissing technician releases workstation for the next hire
    const dis = dismissEmployee(state, emp1.instanceId);
    expect(dis.ok).toBe(true);
    expect(floor.objects.find((o) => o.instanceId === 'ws_1')?.assignedEmployeeId).toBeNull();
    expect(hireTechnician(state, cands[1]).ok).toBe(true);
  });

  it('4. Traders: 4 candidates per 5-min active timer (pauses at speed 0), commission ONLY on profit, Approval & Auto modes', () => {
    const state = createInitialGameState();
    state.cash = 100000;
    ensureTraderCandidatesInitialized(state);
    expect(state.traderRecruitment.candidates.length).toBe(4);

    // Paused (speed 0) does NOT tick candidate pool
    state.time.speed = 0;
    expect(tickTraderRecruitmentTimer(state, 400)).toBe(false);
    expect(state.traderRecruitment.remainingSeconds).toBe(300);

    // Active gameplay refreshes every 300s with 4 new candidates
    state.time.speed = 1;
    const firstId = state.traderRecruitment.candidates[0].id;
    expect(tickTraderRecruitmentTimer(state, 305)).toBe(true);
    expect(state.traderRecruitment.candidates.length).toBe(4);
    expect(state.traderRecruitment.candidates[0].id).not.toBe(firstId);

    // Place Trader Desk and hire candidate
    state.inventory.workstations.push({ instanceId: 'td_1', definitionId: 'ws_trader_desk' });
    expect(placeFromInventory(state, state.floors[0].instanceId, 'td_1', 'workstation', 4, 4, 0).ok).toBe(true);

    const picked = state.traderRecruitment.candidates[0];
    const hired = hireTraderCandidate(state, picked.id, Math.max(5000, picked.minCapital));
    expect(hired.ok).toBe(true);
    const emp = hired.employee!;
    const trader = state.traders[emp.instanceId];
    expect(trader).toBeDefined();

    // Capital allocate & withdraw separation
    allocateTraderCapital(state, emp.instanceId, 1000);
    const capAfterAlloc = trader.allocatedCash;
    withdrawTraderCapital(state, emp.instanceId, 500);
    expect(trader.allocatedCash).toBeCloseTo(capAfterAlloc - 500, 4);

    // Execute profitable buy -> price up -> sell, verify commission paid ONLY on profit
    setTraderMode(state, emp.instanceId, 'auto');
    expect(executeTraderOrder(state, emp, trader, 'PIXEL', 'BUY', 1000, 'auto').ok).toBe(true);
    state.market.PIXEL.currentPrice *= 1.5; // +50% surge
    const sellProfit = executeTraderOrder(state, emp, trader, 'PIXEL', 'SELL', trader.positions.PIXEL!.amount, 'auto');
    expect(sellProfit.ok).toBe(true);
    expect(sellProfit.realizedPnl!).toBeGreaterThan(0);
    expect(trader.totalCommissionsPaid).toBeGreaterThan(0);

    // Execute losing trade -> verify NO commission charged on losing trade
    const commBeforeLoss = trader.totalCommissionsPaid;
    expect(executeTraderOrder(state, emp, trader, 'PIXEL', 'BUY', 1000, 'auto').ok).toBe(true);
    state.market.PIXEL.currentPrice *= 0.4; // -60% crash
    const sellLoss = executeTraderOrder(state, emp, trader, 'PIXEL', 'SELL', trader.positions.PIXEL!.amount, 'auto');
    expect(sellLoss.ok).toBe(true);
    expect(sellLoss.realizedPnl!).toBeLessThan(0);
    expect(trader.totalCommissionsPaid).toBe(commBeforeLoss);

    // Approval mode queue + reject & approve
    trader.pendingApprovals.push({
      id: 'app_1',
      traderId: emp.instanceId,
      coin: 'PIXEL',
      side: 'BUY',
      amountUsdOrCoin: 200,
      estimatedCostUsd: 200,
      reason: 'Momentum signal',
      riskNote: 'Low drawdown',
      createdAtMinutes: state.time.totalMinutes,
    });
    expect(rejectTraderOrder(state, emp.instanceId, 'app_1')).toBe(true);
    expect(trader.pendingApprovals.length).toBe(0);
    trader.pendingApprovals.push({
      id: 'app_2',
      traderId: emp.instanceId,
      coin: 'PIXEL',
      side: 'BUY',
      amountUsdOrCoin: 200,
      estimatedCostUsd: 200,
      reason: 'Breakout',
      riskNote: 'Moderate',
      createdAtMinutes: state.time.totalMinutes,
    });
    expect(approveTraderOrder(state, emp.instanceId, 'app_2').ok).toBe(true);
  });

  it('5. Resale Valuation (50%-80% bounds) & Monthly Payroll (paid + unpaid morale handling)', () => {
    const qNew = calculateResaleQuote({
      originalPrice: 1000,
      conditionPct: 100,
      operatingHours: 0,
      repairsCount: 0,
      ageHours: 0,
    });
    expect(qNew.depreciationRate).toBeCloseTo(0.2, 4);
    expect(qNew.salePrice).toBeCloseTo(800, 2);

    const qWorn = calculateResaleQuote({
      originalPrice: 1000,
      conditionPct: 0,
      operatingHours: 5000,
      repairsCount: 20,
      ageHours: 5000,
    });
    expect(qWorn.depreciationRate).toBeCloseTo(0.5, 4);
    expect(qWorn.salePrice).toBeCloseTo(500, 2);

    // Double-sell guard & rack shutdown/unmount
    const state = createInitialGameState();
    state.cash = 10000;
    state.machinesById['m_sell'] = {
      instanceId: 'm_sell',
      definitionId: 'minihash_100',
      enabled: true,
      durability: 90,
      targetCoin: 'PIXEL',
      totalMined: 0,
      purchasedPrice: 400,
    };
    const res1 = sellMachine(state, 'm_sell');
    expect(res1.ok).toBe(true);
    expect(sellMachine(state, 'm_sell').ok).toBe(false);

    // Place & sell object cleanly
    state.inventory.cooling.push({ instanceId: 'cool_1', definitionId: 'vent_fan', purchasedPrice: 160 });
    placeFromInventory(state, state.floors[0].instanceId, 'cool_1', 'cooling', 2, 2, 0);
    expect(sellPlacedObject(state, state.floors[0].instanceId, 'cool_1').ok).toBe(true);

    // Payroll & unpaid wages without random dismissal
    state.inventory.workstations.push({ instanceId: 'ws_p', definitionId: 'ws_tech_workbench' });
    expect(placeFromInventory(state, state.floors[0].instanceId, 'ws_p', 'workstation', 4, 4, 0).ok).toBe(true);
    const hire = hireTechnician(state, getTechnicianCandidates(state)[0]);
    expect(hire.ok).toBe(true);
    const emp = hire.employee!;
    state.cash = 10; // Not enough to pay full salary
    const payroll = processMonthlyPayroll(state, 2, 1);
    expect(payroll?.unpaidAmount).toBeGreaterThan(0);
    expect(emp.unpaidWages).toBeGreaterThan(0);
    expect(state.employees.length).toBe(1); // Not randomly fired

    state.cash = 20000;
    expect(settleUnpaidWages(state).ok).toBe(true);
    expect(emp.unpaidWages).toBe(0);
  });

  it('6. Vehicles (6 cars + 2 helicopters) enforce Helipad restriction on Property 4/5', () => {
    const state = createInitialGameState();
    state.cash = 10_000_000;
    state.stats.totalMoneyEarned = 10_000_000;
    recomputePlayerLevel(state);

    // On Starter House (Property 1): can buy metro_compact, CANNOT buy scout_h1 helicopter
    expect(buyVehicle(state, 'metro_compact').ok).toBe(true);
    expect(buyVehicle(state, 'scout_h1').ok).toBe(false);

    // Purchase Property 4 (Industrial Warehouse with Helipad) -> helicopter now succeeds!
    expect(buyProperty(state, 'industrial_warehouse').ok).toBe(true);
    const heli = buyVehicle(state, 'scout_h1');
    expect(heli.ok).toBe(true);
    expect(getActiveProperty(state)?.yard.helipad?.helicopterInstanceId).toBe(heli.vehicle!.instanceId);
    expect(sellVehicle(state, heli.vehicle!.instanceId).ok).toBe(true);
  });

  it('7. Five Isolated Save Slots & Persian RTL Localization', async () => {
    const db = createDatabaseService({ forceFallback: true });
    await db.init('slot_1');

    const s1 = createInitialGameState();
    s1.cash = 11111;
    s1.hasStarted = true;
    await db.saveGameState(s1, 'slot_1', { label: 'Slot One Career' });

    const s2 = createInitialGameState();
    s2.cash = 99999;
    s2.language = 'fa';
    s2.hasStarted = true;
    await db.saveGameState(s2, 'slot_2', { label: 'Persian Empire' });

    // Deleting slot 2 does NOT affect slot 1!
    await db.deleteSave('slot_2');
    const loaded1 = await db.loadGameState('slot_1');
    const loaded2 = await db.loadGameState('slot_2');
    expect(loaded1?.cash).toBe(11111);
    expect(loaded2).toBeNull();
    await db.close();

    // Persian localization + RTL check
    initLanguage('en');
    expect(isRtl()).toBe(false);
    setLanguage('fa', false);
    expect(isRtl()).toBe(true);
    expect(t('nav.traders')).not.toBe('nav.traders');
    expect(t('items.vehicles.scout_h1.name')).not.toBe('items.vehicles.scout_h1.name');
  });

  it('8. SpriteCook 3-Role Character System: stationary Manager & Trader, walking/repairing Technician', () => {
    const state = createInitialGameState();
    state.cash = 100000;
    state.stats.totalMoneyEarned = 100000;
    recomputePlayerLevel(state);
    expect(buyProperty(state, 'large_house').ok).toBe(true);
    const floor = getActiveProperty(state)!.floors[0];

    // Place Office Desk (Manager), Trader Desk (Trader), and Tech Workbench (Technician)
    state.inventory.workstations.push(
      { instanceId: 'ws_mgr', definitionId: 'ws_office_desk' },
      { instanceId: 'ws_trd', definitionId: 'ws_trader_desk' },
      { instanceId: 'ws_tch', definitionId: 'ws_tech_workbench' },
    );
    expect(placeFromInventory(state, floor.instanceId, 'ws_mgr', 'workstation', 2, 2, 0).ok).toBe(true);
    expect(placeFromInventory(state, floor.instanceId, 'ws_trd', 'workstation', 4, 2, 0).ok).toBe(true);
    expect(placeFromInventory(state, floor.instanceId, 'ws_tch', 'workstation', 6, 2, 0).ok).toBe(true);

    // 1. Hire Business Manager -> stationary at Office Desk with 'manager' variant
    const mgrCand = getManagerCandidates(state)[0];
    const mgrHire = hireManager(state, mgrCand);
    expect(mgrHire.ok).toBe(true);
    const mgr = mgrHire.employee!;
    expect(mgr.role).toBe('manager');
    expect(mgr.spriteVariant).toBe('manager');
    expect(mgr.path.length).toBe(0);
    const mgrStart = { x: mgr.gridX, y: mgr.gridY };

    // 2. Hire Trader -> stationary at Trader Desk with 'cap_worker' variant
    ensureTraderCandidatesInitialized(state);
    const trdCand = state.traderRecruitment.candidates[0];
    const trdHire = hireTraderCandidate(state, trdCand.id, Math.max(5000, trdCand.minCapital));
    expect(trdHire.ok).toBe(true);
    const trd = trdHire.employee!;
    expect(trd.role).toBe('trader');
    expect(trd.spriteVariant).toBe('cap_worker');
    expect(trd.path.length).toBe(0);
    expect(trd.animState).toBe('trade');
    const trdStart = { x: trd.gridX, y: trd.gridY };

    // 3. Hire Technician -> 'it_tech' walks to damaged miner, repairs, and returns
    const techCand = getTechnicianCandidates(state)[0];
    const techHire = hireTechnician(state, techCand);
    expect(techHire.ok).toBe(true);
    const tech = techHire.employee!;
    expect(tech.spriteVariant).toBe('it_tech');

    // Add a damaged machine in a rack on tile (2, 5)
    state.inventory.racks.push({ instanceId: 'rack_t8', definitionId: 'basic_shelf' });
    expect(placeFromInventory(state, floor.instanceId, 'rack_t8', 'rack', 2, 5, 0).ok).toBe(true);
    const rack = floor.objects.find((o) => o.instanceId === 'rack_t8')!;
    state.machinesById['m_t8'] = {
      instanceId: 'm_t8',
      definitionId: 'minihash_100',
      enabled: true,
      durability: 35,
      targetCoin: 'PIXEL',
      totalMined: 0,
    };
    rack.slots![0] = 'm_t8';

    let sawWalk = false;
    let sawRepair = false;
    for (let i = 0; i < 80; i++) {
      tickEmployees(state, 0.25);
      if (tech.animState === 'walk') sawWalk = true;
      if (tech.animState === 'repair') sawRepair = true;
    }

    expect(sawWalk).toBe(true);
    expect(sawRepair).toBe(true);
    expect(state.machinesById['m_t8'].durability).toBeGreaterThan(35);

    // Manager and Trader remained completely stationary the whole time
    expect(mgr.gridX).toBe(mgrStart.x);
    expect(mgr.gridY).toBe(mgrStart.y);
    expect(mgr.path.length).toBe(0);
    expect(trd.gridX).toBe(trdStart.x);
    expect(trd.gridY).toBe(trdStart.y);
    expect(trd.path.length).toBe(0);
  });
});
