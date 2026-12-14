import { EMPLOYEE_CONFIG, MINING_CONFIG } from '../data/balance';
import { MACHINE_MAP } from '../data/machines';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { formatDateLabel } from '../game/GameClock';
import { generateId } from '../game/GameState';
import type {
  CharacterDirection,
  CharacterSpriteVariant,
  EmployeeInstance,
  EmployeeRole,
  FloorInstance,
  GameState,
  PlacedObject,
  PropertyInstance,
  YardPlacedObject,
} from '../types/game';
import {
  evaluatePowerStatus,
  isPowerStableForBreakerReset,
  recalculatePowerDemand,
  resetBreaker,
} from './ElectricitySystem';
import { pushNotification } from './NotificationSystem';
import { getObjectFootprint } from './PlacementSystem';
import { getAllOwnedFloors } from './PropertySystem';
import { payBill, reconnectPower } from './BillingSystem';
import { recordExpense } from './StatsHelper';

export interface TechnicianCandidate {
  id: string;
  name: string;
  spriteVariant: CharacterSpriteVariant;
  skill: number;
  repairSpeed: number;
  moveSpeed: number;
  efficiency: number;
  salaryMonthly: number;
  hireFee: number;
}

const TECH_NAMES = [
  'Aria Rostami',
  'Sina Moradi',
  'Kian Tehrani',
  'Nima Farhadi',
  'Liam Vance',
  'Noah Mercer',
  'Mina Karimi',
  'Dara Shirazi',
];

export interface ManagerCandidate {
  id: string;
  name: string;
  spriteVariant: CharacterSpriteVariant;
  skill: number;
  efficiency: number;
  salaryMonthly: number;
  hireFee: number;
}

const MANAGER_NAMES = ['Daniel Arman', 'Kourosh Parsa', 'Ethan Brooks', 'Farbod Rad'];

export interface AccountantCandidate {
  id: string;
  name: string;
  spriteVariant: CharacterSpriteVariant;
  skill: number;
  efficiency: number;
  salaryMonthly: number;
  hireFee: number;
}

const ACCOUNTANT_NAMES = [
  'Sara Naderi',
  'Reza Kamali',
  'Claire Bennett',
  'Darius Hayes',
];

export function getTechnicianCandidates(state: GameState): TechnicianCandidate[] {
  const seed = Math.floor(state.time.totalMinutes / 360) + (state.playerLevel ?? 1) * 3;
  const list: TechnicianCandidate[] = [];
  for (let i = 0; i < 4; i++) {
    const idx = (seed + i * 3) % TECH_NAMES.length;
    const skill = Math.min(10, 2 + ((seed + i * 2) % 7));
    const repairSpeed = 14 + skill * 3.5;
    const efficiency = Number((0.9 + skill * 0.05).toFixed(2));
    const salaryMonthly = 380 + skill * 75;
    list.push({
      id: `tech_cand_${seed}_${i}`,
      name: TECH_NAMES[idx],
      spriteVariant: 'it_tech',
      skill,
      repairSpeed,
      moveSpeed: 2.2 + (skill % 3) * 0.25,
      efficiency,
      salaryMonthly,
      hireFee: 120 + skill * 25,
    });
  }
  return list;
}

export function getManagerCandidates(state: GameState): ManagerCandidate[] {
  const seed = Math.floor(state.time.totalMinutes / 360) + (state.playerLevel ?? 1);
  return [0, 1].map((i) => {
    const skill = Math.min(10, 3 + ((seed + i * 2) % 6));
    return {
      id: `mgr_cand_${seed}_${i}`,
      name: MANAGER_NAMES[(seed + i) % MANAGER_NAMES.length],
      spriteVariant: 'manager',
      skill,
      efficiency: Number((1.05 + skill * 0.03).toFixed(2)),
      salaryMonthly: 550 + skill * 85,
      hireFee: 240 + skill * 35,
    };
  });
}

export function getAccountantCandidates(state: GameState): AccountantCandidate[] {
  const seed = Math.floor(state.time.totalMinutes / 360) + (state.playerLevel ?? 1) + 7;
  return [0, 1, 2].map((i) => {
    const skill = Math.min(10, 3 + ((seed + i * 2) % 6));
    return {
      id: `acct_cand_${seed}_${i}`,
      name: ACCOUNTANT_NAMES[(seed + i) % ACCOUNTANT_NAMES.length],
      spriteVariant: 'accountant',
      skill,
      efficiency: Number((1.05 + skill * 0.04).toFixed(2)),
      salaryMonthly: 520 + skill * 75,
      hireFee: 200 + skill * 30,
    };
  });
}

/**
 * Finds all placed workstations across the specified property (or active property)
 * that are compatible with `role` and currently unoccupied (1-employee-per-desk).
 */
export function getFreeCompatibleWorkstations(
  state: GameState,
  role: EmployeeRole,
  propertyId = state.activePropertyId,
): { floor: FloorInstance; workstation: PlacedObject }[] {
  const prop = state.properties.find((p) => p.instanceId === propertyId);
  const floors = prop ? prop.floors : state.floors;
  const results: { floor: FloorInstance; workstation: PlacedObject }[] = [];

  for (const floor of floors) {
    for (const obj of floor.objects) {
      if (obj.category !== 'workstation') continue;
      if (obj.assignedEmployeeId) continue; // strict 1-employee-per-desk check
      const def = WORKSTATION_MAP[obj.definitionId];
      if (!def) continue;
      if (def.compatibleRole === 'any' || def.compatibleRole === role) {
        results.push({ floor, workstation: obj });
      }
    }
  }
  return results;
}

/**
 * Releases any workstation currently occupied by `employeeId`.
 */
export function releaseEmployeeWorkstation(state: GameState, employeeId: string): void {
  for (const floor of getAllOwnedFloors(state)) {
    for (const obj of floor.objects) {
      if (obj.category === 'workstation' && obj.assignedEmployeeId === employeeId) {
        obj.assignedEmployeeId = null;
      }
    }
  }
  const emp = state.employees.find((e) => e.instanceId === employeeId);
  if (emp) {
    emp.workstationId = null;
  }
}

/**
 * Assigns an employee to a specific workstation, enforcing the 1-employee-per-desk rule
 * in authoritative game state.
 */
export function assignEmployeeToWorkstation(
  state: GameState,
  employeeId: string,
  workstationId: string,
): { ok: boolean; error?: string } {
  const emp = state.employees.find((e) => e.instanceId === employeeId);
  if (!emp) return { ok: false, error: 'Employee not found.' };

  let targetFloor: FloorInstance | undefined;
  let targetWs: PlacedObject | undefined;
  let targetPropId = emp.propertyId;

  for (const prop of state.properties) {
    for (const floor of prop.floors) {
      const found = floor.objects.find(
        (o) => o.instanceId === workstationId && o.category === 'workstation',
      );
      if (found) {
        targetFloor = floor;
        targetWs = found;
        targetPropId = prop.instanceId;
        break;
      }
    }
    if (targetWs) break;
  }

  if (!targetFloor || !targetWs) {
    return { ok: false, error: 'Workstation not found.' };
  }

  if (targetWs.assignedEmployeeId && targetWs.assignedEmployeeId !== employeeId) {
    return { ok: false, error: 'Workstation is already occupied by another employee.' };
  }

  const wsDef = WORKSTATION_MAP[targetWs.definitionId];
  if (wsDef && wsDef.compatibleRole !== 'any' && wsDef.compatibleRole !== emp.role) {
    return { ok: false, error: `This workstation requires a ${wsDef.compatibleRole}.` };
  }

  releaseEmployeeWorkstation(state, employeeId);
  targetWs.assignedEmployeeId = employeeId;
  emp.workstationId = targetWs.instanceId;
  emp.floorId = targetFloor.instanceId;
  emp.propertyId = targetPropId;

  const seat = getWorkstationSeatTile(targetFloor, targetWs);
  emp.targetX = seat.x;
  emp.targetY = seat.y;
  if (emp.role === 'technician') {
    emp.targetMachineId = null;
    emp.targetRackId = null;
    emp.targetYardPowerId = null;
    emp.repairProgress = 0;
    emp.path = findWalkablePath(
      targetFloor,
      Math.round(emp.gridX),
      Math.round(emp.gridY),
      seat.x,
      seat.y,
    );
    emp.taskType = emp.path.length > 0 ? 'walking_to_desk' : 'working_at_desk';
    emp.animState = emp.path.length > 0 ? 'walk' : 'sit';
  } else {
    // Business Manager and Crypto Trader remain strictly stationary at their desk
    emp.gridX = seat.x;
    emp.gridY = seat.y;
    emp.path = [];
    emp.facing = directionTowardObject(seat.x, seat.y, targetWs);
    emp.taskType = emp.role === 'trader' ? 'trading' : 'working_at_desk';
    emp.animState = emp.role === 'trader' ? 'trade' : 'sit';
  }

  return { ok: true };
}

/**
 * Hires a stationary Business Manager and places them directly at an assigned Office Desk.
 */
export function hireManager(
  state: GameState,
  candidate: ManagerCandidate,
): { ok: boolean; employee?: EmployeeInstance; error?: string } {
  const prop =
    state.properties.find((p) => p.instanceId === state.activePropertyId) ??
    state.properties[0];

  const freeDesks = getFreeCompatibleWorkstations(state, 'manager');
  if (freeDesks.length === 0) {
    return {
      ok: false,
      error: 'No free Standard Office Desk placed. Place an Office Desk first.',
    };
  }

  if (state.cash < candidate.hireFee) {
    return { ok: false, error: 'Insufficient cash for hiring fee.' };
  }

  state.cash = Math.max(0, Number((state.cash - candidate.hireFee).toFixed(8)));
  recordExpense(state, 'payroll', candidate.hireFee);
  state.stats.totalSalariesPaid = (state.stats.totalSalariesPaid ?? 0) + candidate.hireFee;
  const assigned = freeDesks[0];
  const empId = generateId('emp');
  const seat = getWorkstationSeatTile(assigned.floor, assigned.workstation);
  const facing = directionTowardObject(seat.x, seat.y, assigned.workstation);

  const emp: EmployeeInstance = {
    instanceId: empId,
    name: candidate.name,
    role: 'manager',
    spriteVariant: 'manager',
    propertyId: prop?.instanceId ?? state.activePropertyId,
    floorId: assigned.floor.instanceId,
    workstationId: assigned.workstation.instanceId,
    gridX: seat.x,
    gridY: seat.y,
    targetX: seat.x,
    targetY: seat.y,
    path: [],
    facing,
    animState: 'sit',
    taskType: 'working_at_desk',
    targetMachineId: null,
    targetRackId: null,
    targetYardPowerId: null,
    repairProgress: 0,
    skill: candidate.skill,
    repairSpeed: 0,
    moveSpeed: 0,
    efficiency: candidate.efficiency,
    experience: 0,
    morale: 100,
    salaryMonthly: candidate.salaryMonthly,
    totalPaid: candidate.hireFee,
    unpaidWages: 0,
    hiredAtMinutes: state.time.totalMinutes,
    history: [
      {
        timestampMinutes: state.time.totalMinutes,
        dateLabel: formatDateLabel(state.time),
        summary: `Hired as Business Manager ($${candidate.salaryMonthly}/mo).`,
      },
    ],
  };

  assigned.workstation.assignedEmployeeId = empId;
  state.employees.push(emp);

  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'Business Manager Hired',
    `${emp.name} is now managing operations at ${assigned.floor.name}.`,
    'success',
    {
      titleKey: 'notif.mgrHiredTitle',
      messageKey: 'notif.mgrHiredMsg',
      messageVars: { name: emp.name, floor: assigned.floor.name },
    },
  );
  return { ok: true, employee: emp };
}

/**
 * Hires a stationary Certified Accountant who automatically collects trader profits
 * and pays unpaid utility bills on schedule.
 */
export function hireAccountant(
  state: GameState,
  candidate: AccountantCandidate,
): { ok: boolean; employee?: EmployeeInstance; error?: string } {
  const prop =
    state.properties.find((p) => p.instanceId === state.activePropertyId) ??
    state.properties[0];

  const freeDesks = getFreeCompatibleWorkstations(state, 'accountant');
  if (freeDesks.length === 0) {
    return {
      ok: false,
      error: 'No free Standard Office Desk placed. Place an Office Desk first.',
    };
  }

  if (state.cash < candidate.hireFee) {
    return { ok: false, error: 'Insufficient cash for hiring fee.' };
  }

  state.cash = Math.max(0, Number((state.cash - candidate.hireFee).toFixed(8)));
  recordExpense(state, 'payroll', candidate.hireFee);
  state.stats.totalSalariesPaid = (state.stats.totalSalariesPaid ?? 0) + candidate.hireFee;
  const assigned = freeDesks[0];
  const empId = generateId('emp');
  const seat = getWorkstationSeatTile(assigned.floor, assigned.workstation);
  const facing = directionTowardObject(seat.x, seat.y, assigned.workstation);

  const emp: EmployeeInstance = {
    instanceId: empId,
    name: candidate.name,
    role: 'accountant',
    spriteVariant: 'accountant',
    propertyId: prop?.instanceId ?? state.activePropertyId,
    floorId: assigned.floor.instanceId,
    workstationId: assigned.workstation.instanceId,
    gridX: seat.x,
    gridY: seat.y,
    targetX: seat.x,
    targetY: seat.y,
    path: [],
    facing,
    animState: 'sit',
    taskType: 'working_at_desk',
    targetMachineId: null,
    targetRackId: null,
    targetYardPowerId: null,
    repairProgress: 0,
    skill: candidate.skill,
    repairSpeed: 0,
    moveSpeed: 0,
    efficiency: candidate.efficiency,
    experience: 0,
    morale: 100,
    salaryMonthly: candidate.salaryMonthly,
    totalPaid: candidate.hireFee,
    unpaidWages: 0,
    hiredAtMinutes: state.time.totalMinutes,
    history: [
      {
        timestampMinutes: state.time.totalMinutes,
        dateLabel: formatDateLabel(state.time),
        summary: `Hired as Accountant ($${candidate.salaryMonthly}/mo).`,
      },
    ],
  };

  assigned.workstation.assignedEmployeeId = empId;
  state.employees.push(emp);

  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'Accountant Hired',
    `${emp.name} is now sweeping trader profits and auto-paying bills from ${assigned.floor.name}.`,
    'success',
    {
      titleKey: 'notif.acctHiredTitle',
      messageKey: 'notif.acctHiredMsg',
      messageVars: { name: emp.name, floor: assigned.floor.name },
    },
  );
  return { ok: true, employee: emp };
}

/**
 * Hires a Maintenance Technician and assigns them to a compatible free workstation.
 */
export function hireTechnician(
  state: GameState,
  candidate: TechnicianCandidate,
): { ok: boolean; employee?: EmployeeInstance; error?: string } {
  const prop =
    state.properties.find((p) => p.instanceId === state.activePropertyId) ??
    state.properties[0];

  const freeDesks = getFreeCompatibleWorkstations(state, 'technician');
  if (freeDesks.length === 0) {
    return {
      ok: false,
      error: 'No free Technician Workbench or Office Desk placed. Place a compatible desk first.',
    };
  }

  if (state.cash < candidate.hireFee) {
    return { ok: false, error: 'Insufficient cash for hiring fee.' };
  }

  state.cash = Math.max(0, Number((state.cash - candidate.hireFee).toFixed(8)));
  recordExpense(state, 'payroll', candidate.hireFee);
  state.stats.totalSalariesPaid = (state.stats.totalSalariesPaid ?? 0) + candidate.hireFee;
  const assigned = freeDesks[0];
  const empId = generateId('emp');
  const seat = getWorkstationSeatTile(assigned.floor, assigned.workstation);
  const startX = assigned.floor.doorX;
  const startY = assigned.floor.doorY;
  const path = findWalkablePath(assigned.floor, startX, startY, seat.x, seat.y);

  const emp: EmployeeInstance = {
    instanceId: empId,
    name: candidate.name,
    role: 'technician',
    spriteVariant: candidate.spriteVariant,
    propertyId: prop?.instanceId ?? state.activePropertyId,
    floorId: assigned.floor.instanceId,
    workstationId: assigned.workstation.instanceId,
    gridX: startX,
    gridY: startY,
    targetX: seat.x,
    targetY: seat.y,
    path,
    facing: 'front',
    animState: path.length > 0 ? 'walk' : 'sit',
    taskType: path.length > 0 ? 'walking_to_desk' : 'working_at_desk',
    targetMachineId: null,
    targetRackId: null,
    targetYardPowerId: null,
    repairProgress: 0,
    skill: candidate.skill,
    repairSpeed: candidate.repairSpeed,
    moveSpeed: candidate.moveSpeed,
    efficiency: candidate.efficiency,
    experience: 0,
    morale: 100,
    salaryMonthly: candidate.salaryMonthly,
    totalPaid: candidate.hireFee,
    unpaidWages: 0,
    hiredAtMinutes: state.time.totalMinutes,
    history: [
      {
        timestampMinutes: state.time.totalMinutes,
        dateLabel: formatDateLabel(state.time),
        summary: `Hired as Maintenance Technician ($${candidate.salaryMonthly}/mo).`,
      },
    ],
  };

  assigned.workstation.assignedEmployeeId = empId;
  state.employees.push(emp);

  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'Technician Hired',
    `${emp.name} joined your facility and is heading to their workbench.`,
    'success',
    {
      titleKey: 'notif.techHiredTitle',
      messageKey: 'notif.techHiredMsg',
      messageVars: { name: emp.name },
    },
  );
  return { ok: true, employee: emp };
}

/**
 * Dismisses an employee, releasing their workstation and charging severance pay.
 */
export function dismissEmployee(
  state: GameState,
  employeeId: string,
): { ok: boolean; severancePaid: number; error?: string } {
  const idx = state.employees.findIndex((e) => e.instanceId === employeeId);
  if (idx < 0) return { ok: false, severancePaid: 0, error: 'Employee not found.' };

  const emp = state.employees[idx];
  const severance = Math.min(
    state.cash,
    Math.round(emp.salaryMonthly * EMPLOYEE_CONFIG.severanceRatio),
  );
  state.cash = Math.max(0, Number((state.cash - severance).toFixed(8)));
  recordExpense(state, 'payroll', severance);

  releaseEmployeeWorkstation(state, employeeId);
  state.employees.splice(idx, 1);

  if (emp.role === 'trader' && state.traders[employeeId]) {
    const trader = state.traders[employeeId];
    // Return trader's remaining allocated cash back to company cash cleanly
    state.cash = Number((state.cash + Math.max(0, trader.allocatedCash)).toFixed(8));
    // Move any unsold trader coin positions into main player wallets
    for (const [coin, pos] of Object.entries(trader.positions ?? {})) {
      if (pos && pos.amount > 0) {
        state.wallets[coin as keyof typeof state.wallets] += pos.amount;
      }
    }
    delete state.traders[employeeId];
  }

  eventBus.emit('sound:play', { key: 'click' });
  pushNotification(
    state,
    'Employee Dismissed',
    `${emp.name} has been dismissed (severance: $${severance}). Workstation freed.`,
    'info',
  );
  return { ok: true, severancePaid: severance };
}

/**
 * Computes walkability grid (true = walkable, false = blocked by furniture/racks/cooling).
 */
export function buildWalkableGrid(floor: FloorInstance): boolean[][] {
  const grid: boolean[][] = Array.from({ length: floor.height }, () =>
    Array<boolean>(floor.width).fill(true),
  );

  for (const obj of floor.objects) {
    if (obj.wallSide) continue; // wall-mounted items do not block floor tiles
    // Floor rugs don't block walking
    if (obj.definitionId === 'server_poster') continue;

    const fp = getObjectFootprint(obj.definitionId, obj.category, obj.rotation);
    for (let dy = 0; dy < fp.height; dy++) {
      for (let dx = 0; dx < fp.width; dx++) {
        const gx = obj.gridX + dx;
        const gy = obj.gridY + dy;
        if (gx >= 0 && gx < floor.width && gy >= 0 && gy < floor.height) {
          grid[gy][gx] = false;
        }
      }
    }
  }
  return grid;
}

/**
 * Returns the standing/sitting tile adjacent to a workstation.
 */
export function getWorkstationSeatTile(
  floor: FloorInstance,
  ws: PlacedObject,
): { x: number; y: number } {
  const fp = getObjectFootprint(ws.definitionId, ws.category, ws.rotation);
  const grid = buildWalkableGrid(floor);

  const candidates = [
    { x: ws.gridX, y: ws.gridY + fp.height },
    { x: ws.gridX + Math.floor(fp.width / 2), y: ws.gridY + fp.height },
    { x: ws.gridX + fp.width, y: ws.gridY },
    { x: ws.gridX - 1, y: ws.gridY },
    { x: ws.gridX, y: ws.gridY - 1 },
  ];

  for (const c of candidates) {
    if (c.x >= 0 && c.x < floor.width && c.y >= 0 && c.y < floor.height && grid[c.y][c.x]) {
      return c;
    }
  }
  return {
    x: Math.max(0, Math.min(floor.width - 1, ws.gridX)),
    y: Math.max(0, Math.min(floor.height - 1, ws.gridY + fp.height - 1)),
  };
}

/**
 * Returns an adjacent walkable tile next to a placed object (e.g. a mining rack).
 */
export function getAdjacentInteractionTile(
  floor: FloorInstance,
  obj: PlacedObject,
): { x: number; y: number } {
  const fp = getObjectFootprint(obj.definitionId, obj.category, obj.rotation);
  const grid = buildWalkableGrid(floor);
  const candidates: { x: number; y: number }[] = [];

  for (let dx = 0; dx < fp.width; dx++) {
    candidates.push({ x: obj.gridX + dx, y: obj.gridY + fp.height });
    candidates.push({ x: obj.gridX + dx, y: obj.gridY - 1 });
  }
  for (let dy = 0; dy < fp.height; dy++) {
    candidates.push({ x: obj.gridX + fp.width, y: obj.gridY + dy });
    candidates.push({ x: obj.gridX - 1, y: obj.gridY + dy });
  }

  for (const c of candidates) {
    if (c.x >= 0 && c.x < floor.width && c.y >= 0 && c.y < floor.height && grid[c.y][c.x]) {
      return c;
    }
  }
  return { x: floor.doorX, y: floor.doorY };
}

/**
 * Returns the nearest walkable floor tile at or around a wall/grid target such as the electrical panel or doorway.
 */
function getNearestWalkableTile(
  floor: FloorInstance,
  rawX: number,
  rawY: number,
): { x: number; y: number } {
  const grid = buildWalkableGrid(floor);
  const cx = Math.max(0, Math.min(floor.width - 1, Math.round(rawX)));
  const cy = Math.max(0, Math.min(floor.height - 1, Math.round(rawY)));

  for (let radius = 0; radius <= 3; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx >= 0 && tx < floor.width && ty >= 0 && ty < floor.height && grid[ty][tx]) {
          return { x: tx, y: ty };
        }
      }
    }
  }
  return { x: cx, y: cy };
}

function getTechnicianWorkstationBonus(floor: FloorInstance, emp: EmployeeInstance): number {
  const wsObj = emp.workstationId
    ? floor.objects.find((o) => o.instanceId === emp.workstationId)
    : undefined;
  return wsObj ? (WORKSTATION_MAP[wsObj.definitionId]?.efficiencyBonus ?? 1) : 1;
}

function findYardPowerById(
  state: GameState,
  yardPowerId: string,
): { prop: PropertyInstance; obj: YardPlacedObject } | null {
  for (const prop of state.properties ?? []) {
    const obj = prop.yard.objects.find(
      (o) => o.instanceId === yardPowerId && o.category === 'yard_power',
    );
    if (obj) return { prop, obj };
  }
  return null;
}

function findBestWornYardPower(
  state: GameState,
  emp: EmployeeInstance,
  claimedYardPowerIds: Set<string>,
): { prop: PropertyInstance; obj: YardPlacedObject } | null {
  const props = state.properties ?? [];
  const orderedProps = [
    ...props.filter((p) => p.instanceId === emp.propertyId),
    ...props.filter((p) => p.instanceId !== emp.propertyId),
  ];

  let best: { prop: PropertyInstance; obj: YardPlacedObject } | null = null;
  for (const prop of orderedProps) {
    for (const obj of prop.yard.objects) {
      if (obj.category !== 'yard_power' || claimedYardPowerIds.has(obj.instanceId)) continue;
      if (obj.condition < EMPLOYEE_CONFIG.repairTriggerDurability) {
        if (!best || obj.condition < best.obj.condition) {
          best = { prop, obj };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * BFS shortest path on walkable floor tiles avoiding racks, walls, and furniture.
 */
export function findWalkablePath(
  floor: FloorInstance,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
): { x: number; y: number }[] {
  const sx = Math.max(0, Math.min(floor.width - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(floor.height - 1, Math.round(startY)));
  const gx = Math.max(0, Math.min(floor.width - 1, Math.round(goalX)));
  const gy = Math.max(0, Math.min(floor.height - 1, Math.round(goalY)));

  if (sx === gx && sy === gy) return [];

  const grid = buildWalkableGrid(floor);
  grid[sy][sx] = true; // allow exiting current tile if placed tightly
  grid[gy][gx] = true;

  const key = (x: number, y: number) => `${x},${y}`;
  const queue: { x: number; y: number }[] = [{ x: sx, y: sy }];
  const parent = new Map<string, { x: number; y: number } | null>();
  parent.set(key(sx, sy), null);

  const dirs = [
    { dx: 1, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: 0, dy: -1 },
  ];

  let found = false;
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.x === gx && curr.y === gy) {
      found = true;
      break;
    }
    for (const d of dirs) {
      const nx = curr.x + d.dx;
      const ny = curr.y + d.dy;
      if (nx < 0 || nx >= floor.width || ny < 0 || ny >= floor.height) continue;
      if (!grid[ny][nx]) continue;
      const k = key(nx, ny);
      if (parent.has(k)) continue;
      parent.set(k, curr);
      queue.push({ x: nx, y: ny });
    }
  }

  if (!found) return [];

  const path: { x: number; y: number }[] = [];
  let cur: { x: number; y: number } | null = { x: gx, y: gy };
  while (cur && !(cur.x === sx && cur.y === sy)) {
    path.unshift(cur);
    cur = parent.get(key(cur.x, cur.y)) ?? null;
  }
  return path;
}

function directionFromDelta(dx: number, dy: number): CharacterDirection {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'front' : 'back';
}

function directionTowardObject(
  empX: number,
  empY: number,
  obj: PlacedObject,
): CharacterDirection {
  const fp = getObjectFootprint(obj.definitionId, obj.category, obj.rotation);
  const cx = obj.gridX + fp.width / 2;
  const cy = obj.gridY + fp.height / 2;
  return directionFromDelta(cx - empX, cy - empY);
}

/**
 * Advances all employee AI, movement along paths, technician repair tasks, and animations.
 */
export function tickEmployees(state: GameState, hoursElapsed: number): void {
  if (!state.employees || state.employees.length === 0 || hoursElapsed <= 0) return;

  const realSecApprox = hoursElapsed * 6; // 1 real sec = 1/6 hr at 1x
  const allFloors = getAllOwnedFloors(state);
  const claimedMachineIds = new Set<string>(
    state.employees
      .map((e) => e.targetMachineId)
      .filter((id): id is string => Boolean(id)),
  );
  const claimedYardPowerIds = new Set<string>(
    state.employees
      .map((e) => e.targetYardPowerId)
      .filter((id): id is string => Boolean(id)),
  );
  let breakerResetInProgress = state.employees.some(
    (e) =>
      e.role === 'technician' &&
      (e.taskType === 'walking_to_panel' || e.taskType === 'resetting_breaker'),
  );

  for (const emp of state.employees) {
    const floor = allFloors.find((f) => f.instanceId === emp.floorId);
    if (!floor) continue;

    const moraleMult =
      emp.morale < 60 ? EMPLOYEE_CONFIG.lowMoraleEfficiencyFloor : 0.8 + (emp.morale / 100) * 0.25;

    // 1. Only Technicians walk along paths in the room; Managers, Accountants & Traders stay strictly stationary
    if (emp.role === 'technician' && emp.path.length > 0) {
      let remainingDist = emp.moveSpeed * Math.max(0.5, realSecApprox) * moraleMult;
      while (emp.path.length > 0 && remainingDist > 0) {
        const next = emp.path[0];
        const dx = next.x - emp.gridX;
        const dy = next.y - emp.gridY;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.001) {
          emp.facing = directionFromDelta(dx, dy);
        }
        if (dist <= remainingDist) {
          emp.gridX = next.x;
          emp.gridY = next.y;
          remainingDist -= dist;
          emp.path.shift();
        } else {
          emp.gridX += (dx / dist) * remainingDist;
          emp.gridY += (dy / dist) * remainingDist;
          remainingDist = 0;
        }
      }
      emp.animState = 'walk';
      if (emp.path.length > 0) continue;

      // Arrived at destination
      if (emp.taskType === 'walking_to_machine' || emp.taskType === 'approaching_machine') {
        emp.taskType = 'repairing';
        emp.animState = 'repair';
        emp.repairProgress = 0;
      } else if (emp.taskType === 'walking_to_power_equipment') {
        emp.taskType = 'repairing_power';
        emp.animState = 'repair';
        emp.repairProgress = 0;
      } else if (emp.taskType === 'walking_to_panel') {
        if (state.electricity.breakerTripped && isPowerStableForBreakerReset(state)) {
          emp.taskType = 'resetting_breaker';
          emp.animState = 'repair';
          emp.repairProgress = 0;
        } else {
          breakerResetInProgress = false;
          emp.taskType = 'idle';
          emp.animState = 'idle';
          emp.repairProgress = 0;
        }
      } else if (emp.taskType === 'walking_to_desk' || emp.taskType === 'returning_to_workstation') {
        emp.taskType = 'working_at_desk';
        emp.animState = 'sit';
        emp.facing = 'front';
      }
    } else if (emp.role !== 'technician') {
      emp.path = [];
    }

    // 2a. Handle active circuit breaker inspection & reset once power is stable
    if (emp.role === 'technician' && emp.taskType === 'resetting_breaker') {
      if (!state.electricity.breakerTripped || !isPowerStableForBreakerReset(state)) {
        breakerResetInProgress = false;
        emp.repairProgress = 0;
        emp.taskType = 'idle';
        emp.animState = 'idle';
      } else {
        emp.facing = directionFromDelta(floor.panelX - emp.gridX, floor.panelY - emp.gridY);
        emp.animState = 'repair';
        emp.repairProgress = Math.min(1, emp.repairProgress + Math.max(0.5, hoursElapsed * 3));

        if (emp.repairProgress >= 1) {
          const res = resetBreaker(state);
          if (res.ok) {
            emp.experience += 5;
            emp.history.unshift({
              timestampMinutes: state.time.totalMinutes,
              dateLabel: formatDateLabel(state.time),
              summary: 'Reset tripped circuit breaker once power stabilized.',
            });
            if (emp.history.length > 30) emp.history.length = 30;
            pushNotification(
              state,
              'Breaker Reconnected by Technician',
              `${emp.name} verified stable power and reset the tripped circuit breaker.`,
              'success',
              {
                titleKey: 'notif.techResetBreakerTitle',
                messageKey: 'notif.techResetBreakerMsg',
                messageVars: { name: emp.name },
              },
            );
          }
          breakerResetInProgress = false;
          emp.repairProgress = 0;
          emp.taskType = 'idle';
          emp.animState = 'idle';
        } else {
          continue;
        }
      }
    }

    // 2b. Handle active yard power equipment repair
    if (emp.role === 'technician' && emp.taskType === 'repairing_power' && emp.targetYardPowerId) {
      const found = findYardPowerById(state, emp.targetYardPowerId);
      if (!found) {
        emp.taskType = 'idle';
        emp.targetYardPowerId = null;
        emp.repairProgress = 0;
      } else {
        const { obj } = found;
        const def = POWER_EQUIPMENT_MAP[obj.definitionId];
        const wsBonus = getTechnicianWorkstationBonus(floor, emp);
        emp.animState = 'repair';
        const missingBefore = Math.max(0, 100 - obj.condition);

        if (missingBefore > 0.01) {
          const pointsRepaired = Math.min(
            missingBefore,
            emp.repairSpeed * emp.efficiency * wsBonus * moraleMult * hoursElapsed,
          );
          const perPointCost =
            (((def?.price ?? 500) * 0.18) / 100) *
            (1 - EMPLOYEE_CONFIG.technicianRepairCostDiscount);
          const repairCost = pointsRepaired * perPointCost;

          if (state.cash >= repairCost) {
            state.cash = Math.max(0, Number((state.cash - repairCost).toFixed(8)));
            recordExpense(state, 'repairs', repairCost);
            obj.condition = Math.min(100, obj.condition + pointsRepaired);
            emp.repairProgress = Math.min(1, obj.condition / 100);
            evaluatePowerStatus(state);
          }
        }

        if (obj.condition >= 99.95) {
          obj.condition = 100;
          obj.repairsCount = (obj.repairsCount ?? 0) + 1;
          evaluatePowerStatus(state);
          emp.experience += 10;
          emp.history.unshift({
            timestampMinutes: state.time.totalMinutes,
            dateLabel: formatDateLabel(state.time),
            summary: `Serviced ${def?.name ?? 'Power Equipment'} to 100%.`,
          });
          if (emp.history.length > 30) emp.history.length = 30;
          pushNotification(
            state,
            'Power Equipment Repaired',
            `${emp.name} serviced ${def?.name ?? 'power equipment'} back to 100% condition.`,
            'success',
            {
              titleKey: 'notif.techRepairedPowerTitle',
              messageKey: 'notif.techRepairedPowerMsg',
              messageVars: {
                name: emp.name,
                item: def ? `pwr.${def.id}` : '@t:common.unknown',
              },
            },
          );

          emp.targetYardPowerId = null;
          emp.repairProgress = 0;
          emp.taskType = 'idle';
          emp.animState = 'idle';
        } else {
          continue;
        }
      }
    }

    // 2c. Handle active mining machine repair task
    if (emp.role === 'technician' && emp.taskType === 'repairing' && emp.targetMachineId) {
      const machine = state.machinesById[emp.targetMachineId];
      const rack = floor.objects.find((o) => o.instanceId === emp.targetRackId);
      if (!machine || !rack) {
        emp.taskType = 'idle';
        emp.targetMachineId = null;
        emp.targetRackId = null;
        emp.repairProgress = 0;
        continue;
      }

      emp.facing = directionTowardObject(emp.gridX, emp.gridY, rack);
      emp.animState = 'repair';

      const wsBonus = getTechnicianWorkstationBonus(floor, emp);

      const def = MACHINE_MAP[machine.definitionId];
      const maxDur = def ? def.maxDurability : 100;
      const missingBefore = Math.max(0, maxDur - machine.durability);

      if (missingBefore > 0.01) {
        const pointsRepaired = Math.min(
          missingBefore,
          emp.repairSpeed * emp.efficiency * wsBonus * moraleMult * hoursElapsed,
        );
        const repairCost =
          pointsRepaired *
          MINING_CONFIG.repairCostPerPoint *
          (1 - EMPLOYEE_CONFIG.technicianRepairCostDiscount);

        if (state.cash >= repairCost) {
          state.cash = Math.max(0, Number((state.cash - repairCost).toFixed(8)));
          recordExpense(state, 'repairs', repairCost);
          machine.durability = Math.min(maxDur, machine.durability + pointsRepaired);
          emp.repairProgress = Math.min(1, machine.durability / maxDur);
        }
      }

      if (machine.durability >= maxDur - 0.05) {
        machine.durability = maxDur;
        if (!machine.enabled) {
          machine.enabled = true;
          recalculatePowerDemand(state);
          evaluatePowerStatus(state);
        }
        machine.repairsCount = (machine.repairsCount ?? 0) + 1;
        state.stats.totalRepairsCompleted = (state.stats.totalRepairsCompleted ?? 0) + 1;
        emp.experience += 10;
        emp.history.unshift({
          timestampMinutes: state.time.totalMinutes,
          dateLabel: formatDateLabel(state.time),
          summary: `Repaired ${def?.name ?? 'Machine'} to 100%.`,
        });
        if (emp.history.length > 30) emp.history.length = 30;

        emp.targetMachineId = null;
        emp.targetRackId = null;
        emp.repairProgress = 0;
        emp.taskType = 'idle';
      } else {
        continue;
      }
    }

    // 3. Look for next technician task (Breaker Reset when stable -> Power Equipment / Machine Repair)
    if (
      emp.role === 'technician' &&
      (emp.taskType === 'idle' || emp.taskType === 'working_at_desk')
    ) {
      if (
        state.electricity.breakerTripped &&
        !breakerResetInProgress &&
        isPowerStableForBreakerReset(state)
      ) {
        breakerResetInProgress = true;
        const panelTile = getNearestWalkableTile(floor, floor.panelX, floor.panelY);
        emp.targetMachineId = null;
        emp.targetRackId = null;
        emp.targetYardPowerId = null;
        emp.repairProgress = 0;
        emp.targetX = panelTile.x;
        emp.targetY = panelTile.y;
        emp.path = findWalkablePath(
          floor,
          Math.round(emp.gridX),
          Math.round(emp.gridY),
          panelTile.x,
          panelTile.y,
        );
        emp.taskType = emp.path.length > 0 ? 'walking_to_panel' : 'resetting_breaker';
        emp.animState = emp.path.length > 0 ? 'walk' : 'repair';
        continue;
      }

      const prop = state.properties.find((p) => p.instanceId === emp.propertyId);
      const propFloors = prop ? prop.floors : state.floors;
      let bestMachineTarget: {
        floor: FloorInstance;
        rack: PlacedObject;
        machineId: string;
        durability: number;
      } | null = null;

      for (const fl of propFloors) {
        for (const obj of fl.objects) {
          if (obj.category !== 'rack' || !obj.slots) continue;
          for (const mId of obj.slots) {
            if (!mId || claimedMachineIds.has(mId)) continue;
            const m = state.machinesById[mId];
            if (!m) continue;
            if (m.durability < EMPLOYEE_CONFIG.repairTriggerDurability) {
              if (!bestMachineTarget || m.durability < bestMachineTarget.durability) {
                bestMachineTarget = { floor: fl, rack: obj, machineId: mId, durability: m.durability };
              }
            }
          }
        }
      }

      const bestPowerTarget = findBestWornYardPower(state, emp, claimedYardPowerIds);
      const prioritizePower =
        bestPowerTarget !== null &&
        (bestMachineTarget === null ||
          state.electricity.status !== 'ONLINE' ||
          bestPowerTarget.obj.condition <= 0 ||
          bestPowerTarget.obj.condition <= bestMachineTarget.durability);

      if (prioritizePower && bestPowerTarget) {
        claimedYardPowerIds.add(bestPowerTarget.obj.instanceId);
        emp.targetMachineId = null;
        emp.targetRackId = null;
        emp.targetYardPowerId = bestPowerTarget.obj.instanceId;
        emp.repairProgress = Math.max(0, bestPowerTarget.obj.condition / 100);
        const doorTile = getNearestWalkableTile(floor, floor.doorX, floor.doorY);
        emp.targetX = doorTile.x;
        emp.targetY = doorTile.y;
        emp.path = findWalkablePath(
          floor,
          Math.round(emp.gridX),
          Math.round(emp.gridY),
          doorTile.x,
          doorTile.y,
        );
        emp.taskType = emp.path.length > 0 ? 'walking_to_power_equipment' : 'repairing_power';
        emp.animState = emp.path.length > 0 ? 'walk' : 'repair';
        continue;
      }

      if (bestMachineTarget) {
        claimedMachineIds.add(bestMachineTarget.machineId);
        // Move to target floor if multi-floor
        if (bestMachineTarget.floor.instanceId !== emp.floorId) {
          emp.floorId = bestMachineTarget.floor.instanceId;
          emp.gridX = bestMachineTarget.floor.doorX;
          emp.gridY = bestMachineTarget.floor.doorY;
        }
        const adj = getAdjacentInteractionTile(bestMachineTarget.floor, bestMachineTarget.rack);
        emp.targetYardPowerId = null;
        emp.targetMachineId = bestMachineTarget.machineId;
        emp.targetRackId = bestMachineTarget.rack.instanceId;
        emp.targetX = adj.x;
        emp.targetY = adj.y;
        emp.path = findWalkablePath(
          bestMachineTarget.floor,
          Math.round(emp.gridX),
          Math.round(emp.gridY),
          adj.x,
          adj.y,
        );
        emp.taskType = emp.path.length > 0 ? 'walking_to_machine' : 'repairing';
        emp.animState = emp.path.length > 0 ? 'walk' : 'repair';
        continue;
      }

      // Otherwise return to assigned workstation if not already seated there
      if (emp.workstationId) {
        let wsFloor: FloorInstance | undefined;
        let wsObj: PlacedObject | undefined;
        for (const fl of propFloors) {
          const f = fl.objects.find((o) => o.instanceId === emp.workstationId);
          if (f) {
            wsFloor = fl;
            wsObj = f;
            break;
          }
        }
        if (wsFloor && wsObj) {
          if (wsFloor.instanceId !== emp.floorId) {
            emp.floorId = wsFloor.instanceId;
            emp.gridX = wsFloor.doorX;
            emp.gridY = wsFloor.doorY;
          }
          const seat = getWorkstationSeatTile(wsFloor, wsObj);
          const distToSeat = Math.hypot(emp.gridX - seat.x, emp.gridY - seat.y);
          if (distToSeat > 0.35) {
            emp.targetX = seat.x;
            emp.targetY = seat.y;
            emp.path = findWalkablePath(
              wsFloor,
              Math.round(emp.gridX),
              Math.round(emp.gridY),
              seat.x,
              seat.y,
            );
            emp.taskType = 'returning_to_workstation';
            emp.animState = 'walk';
          } else {
            emp.gridX = seat.x;
            emp.gridY = seat.y;
            emp.taskType = 'working_at_desk';
            emp.animState = 'sit';
            emp.facing = directionTowardObject(emp.gridX, emp.gridY, wsObj);
          }
        }
      }
    }

    // 4. Business Managers & Accountants stay stationary at their assigned office workstation
    if (emp.role === 'manager' || emp.role === 'accountant') {
      emp.path = [];
      if (emp.workstationId) {
        const wsObj = floor.objects.find((o) => o.instanceId === emp.workstationId);
        if (wsObj) {
          const seat = getWorkstationSeatTile(floor, wsObj);
          emp.gridX = seat.x;
          emp.gridY = seat.y;
          emp.facing = directionTowardObject(seat.x, seat.y, wsObj);
        }
      }
      emp.taskType = 'working_at_desk';
      emp.animState = 'sit';
    }

    // 5. Traders stay stationary at their trading desk and never walk
    if (emp.role === 'trader') {
      emp.path = [];
      const trader = state.traders[emp.instanceId];
      if (emp.workstationId) {
        const wsObj = floor.objects.find((o) => o.instanceId === emp.workstationId);
        if (wsObj) {
          const seat = getWorkstationSeatTile(floor, wsObj);
          emp.gridX = seat.x;
          emp.gridY = seat.y;
          emp.facing = directionTowardObject(seat.x, seat.y, wsObj);
        }
      }
      emp.taskType = trader && !trader.paused ? 'trading' : 'working_at_desk';
      emp.animState = trader && !trader.paused ? 'trade' : 'sit';
    }
  }

  // 6. Accountant automation: sweep realized trader profits & auto-pay unpaid electricity bills
  tickAccountants(state);
}

/**
 * Executes Accountant duties when at least one accountant is on staff:
 * 1) Sweeps realized net profits from trader accounts to company cash (preserving minCapital)
 * 2) Automatically pays all unpaid utility bills (overdue first) and reconnects power if affordable
 */
export function tickAccountants(state: GameState): void {
  const accountants = state.employees.filter((e) => e.role === 'accountant');
  if (accountants.length === 0) return;

  const primaryAcct = accountants[0];
  let totalSwept = 0;

  for (const trader of Object.values(state.traders ?? {})) {
    const collected = trader.collectedProfit ?? 0;
    const uncollectedProfit = Number((trader.realizedPnl - collected).toFixed(4));
    const excessAboveMin = Math.max(0, Number((trader.allocatedCash - trader.minCapital).toFixed(4)));
    if (uncollectedProfit >= 1 && excessAboveMin >= 1) {
      const sweep = Math.min(uncollectedProfit, excessAboveMin);
      trader.allocatedCash = Math.max(0, Number((trader.allocatedCash - sweep).toFixed(8)));
      trader.collectedProfit = Number((collected + sweep).toFixed(4));
      state.cash = Number((state.cash + sweep).toFixed(8));
      totalSwept += sweep;
    }
  }

  if (totalSwept > 0) {
    primaryAcct.experience += 1;
    primaryAcct.history.unshift({
      timestampMinutes: state.time.totalMinutes,
      dateLabel: formatDateLabel(state.time),
      summary: `Collected $${totalSwept.toFixed(2)} realized profit from traders.`,
    });
    if (primaryAcct.history.length > 30) primaryAcct.history.length = 30;

    if (totalSwept >= 10) {
      pushNotification(
        state,
        'Accountant Collected Profits',
        `${primaryAcct.name} transferred $${totalSwept.toFixed(2)} in trader profits to company cash.`,
        'success',
        {
          titleKey: 'notif.acctSweptTitle',
          messageKey: 'notif.acctSweptMsg',
          messageVars: { name: primaryAcct.name, amount: totalSwept.toFixed(2) },
        },
      );
    }
  }

  // Pay unpaid electricity bills (overdue bills prioritized)
  const unpaidBills = (state.bills ?? [])
    .filter((b) => !b.paid)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue));

  let paidBillsCount = 0;
  let paidBillsTotal = 0;
  for (const bill of unpaidBills) {
    if (state.cash < bill.totalAmount) continue;
    const res = payBill(state, bill.id);
    if (res.ok) {
      paidBillsCount += 1;
      paidBillsTotal += bill.totalAmount;
    }
  }

  if (paidBillsCount > 0) {
    primaryAcct.experience += paidBillsCount * 2;
    primaryAcct.history.unshift({
      timestampMinutes: state.time.totalMinutes,
      dateLabel: formatDateLabel(state.time),
      summary: `Auto-paid ${paidBillsCount} electricity bill(s) ($${paidBillsTotal.toFixed(2)}).`,
    });
    if (primaryAcct.history.length > 30) primaryAcct.history.length = 30;

    pushNotification(
      state,
      'Accountant Paid Bills',
      `${primaryAcct.name} paid ${paidBillsCount} electricity bill(s) totaling $${paidBillsTotal.toFixed(2)}.`,
      'info',
      {
        titleKey: 'notif.acctPaidBillsTitle',
        messageKey: 'notif.acctPaidBillsMsg',
        messageVars: {
          name: primaryAcct.name,
          count: paidBillsCount,
          amount: paidBillsTotal.toFixed(2),
        },
      },
    );
  }

  if (
    state.electricity.disconnectedForUnpaidBill &&
    state.cash >= state.electricity.reconnectionFeeDue &&
    !state.bills.some((b) => !b.paid && b.overdue)
  ) {
    reconnectPower(state);
  }
}
