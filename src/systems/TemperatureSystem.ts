import { TEMPERATURE_CONFIG } from '../data/balance';
import { COOLING_MAP } from '../data/cooling';
import { FLOOR_MAP, ROOM_UPGRADE_MAP } from '../data/floors';
import { MACHINE_MAP } from '../data/machines';
import type { GameState } from '../types/game';
import { getAllOwnedFloors } from './PropertySystem';

/**
 * Simulated outdoor temperature (°C) varying smoothly by time of day.
 */
export function getSimulatedOutdoorTemp(hour: number, minute: number): number {
  const h = hour + minute / 60;
  return 21 + 5 * Math.sin(((h - 8) / 24) * Math.PI * 2);
}

/**
 * Updates each floor's temperature smoothly toward its thermal equilibrium
 * based on active machines, active cooling units, room size, outdoor temp, ambient temp, and room upgrades.
 */
export function tickTemperature(state: GameState, hoursElapsed: number): void {
  const powerOnline = state.electricity.status === 'ONLINE';
  const outdoorTemp = getSimulatedOutdoorTemp(state.time.hour, state.time.minute);

  for (const floor of getAllOwnedFloors(state)) {
    const floorDef = FLOOR_MAP[floor.definitionId];
    const baseAmbient = floorDef
      ? floorDef.ambientTemp
      : TEMPERATURE_CONFIG.ambientBase;

    let insulationBonus = 0;
    let ventilationBonus = 0;
    for (const upgradeId of floor.upgrades) {
      const upgrade = ROOM_UPGRADE_MAP[upgradeId];
      if (!upgrade) continue;
      if (upgrade.effectType === 'insulation') {
        insulationBonus += upgrade.effectValue;
      } else if (upgrade.effectType === 'ventilation') {
        ventilationBonus += upgrade.effectValue;
      }
    }

    // Outdoor temp nudges ambient slightly (mitigated by insulation)
    const outdoorInfluence = (outdoorTemp - baseAmbient) * Math.max(0.05, 0.25 - insulationBonus * 0.04);
    const ambient = Math.max(10, baseAmbient + outdoorInfluence - insulationBonus);

    let totalHeat = 0;
    let totalCooling = ventilationBonus;

    if (powerOnline) {
      for (const obj of floor.objects) {
        if (obj.category === 'rack' && obj.slots) {
          for (const machineId of obj.slots) {
            if (!machineId) continue;
            const machine = state.machinesById[machineId];
            if (!machine || !machine.enabled || machine.durability <= 0) continue;
            const def = MACHINE_MAP[machine.definitionId];
            if (def) {
              totalHeat += def.heatOutput;
            }
          }
        } else if (obj.category === 'cooling' && obj.enabled !== false) {
          const def = COOLING_MAP[obj.definitionId];
          if (def) {
            totalCooling += def.coolingPower;
          }
        }
      }
    }

    // Larger rooms disperse heat better than cramped rooms (baseline 96 tiles = 12x8)
    const roomArea = Math.max(24, floor.width * floor.height);
    const sizeDissipationFactor = Math.max(0.65, Math.min(1.2, Math.sqrt(96 / roomArea)));

    const netHeat = Math.max(0, totalHeat - totalCooling);
    const equilibriumTemp = Math.min(
      TEMPERATURE_CONFIG.maxRoomTemp,
      Math.max(ambient, ambient + netHeat * 0.75 * sizeDissipationFactor),
    );

    const alpha = Math.min(
      1,
      TEMPERATURE_CONFIG.naturalDissipationRate * 2 * hoursElapsed,
    );
    const nextTemp =
      floor.temperature + (equilibriumTemp - floor.temperature) * alpha;

    floor.temperature = Math.min(
      TEMPERATURE_CONFIG.maxRoomTemp,
      Math.max(ambient, nextTemp),
    );
  }
}

/**
 * Returns hashrate efficiency multiplier: 1.0 up to optimalMaxTemp (45°C),
 * linearly dropping to 0.55 at maxRoomTemp (90°C).
 */
export function getTemperatureEfficiencyMultiplier(temp: number): number {
  if (temp <= TEMPERATURE_CONFIG.optimalMaxTemp) {
    return 1.0;
  }
  if (temp >= TEMPERATURE_CONFIG.maxRoomTemp) {
    return 0.55;
  }
  const ratio =
    (temp - TEMPERATURE_CONFIG.optimalMaxTemp) /
    (TEMPERATURE_CONFIG.maxRoomTemp - TEMPERATURE_CONFIG.optimalMaxTemp);
  return 1.0 - ratio * (1.0 - 0.55);
}

/**
 * Returns durability wear multiplier: 1.0 up to warningTemp (55°C),
 * linearly increasing up to 2.5x at maxRoomTemp (90°C).
 */
export function getTemperatureWearMultiplier(temp: number): number {
  if (temp <= TEMPERATURE_CONFIG.warningTemp) {
    return 1.0;
  }
  if (temp >= TEMPERATURE_CONFIG.maxRoomTemp) {
    return 2.5;
  }
  const ratio =
    (temp - TEMPERATURE_CONFIG.warningTemp) /
    (TEMPERATURE_CONFIG.maxRoomTemp - TEMPERATURE_CONFIG.warningTemp);
  return 1.0 + ratio * (2.5 - 1.0);
}
