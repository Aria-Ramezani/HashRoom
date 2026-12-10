import { MINING_CONFIG } from '../data/balance';
import { CRYPTOCURRENCIES, CRYPTO_IDS, CRYPTO_MAP } from '../data/cryptocurrencies';
import { MACHINE_MAP } from '../data/machines';
import { eventBus } from '../game/EventBus';
import { getEstimatedDailyCost } from '../systems/ElectricitySystem';
import {
  getMachineAlgorithmHashrate,
  getMiningSummary,
  isCoinSupportedByMachine,
  repairMachine,
  setMachineCoin,
  setMachinePoolFee,
  toggleMachine,
} from '../systems/MiningSystem';
import { pushNotification } from '../systems/NotificationSystem';
import { quoteMachineResale, sellMachine } from '../systems/SellingSystem';
import { getTemperatureEfficiencyMultiplier } from '../systems/TemperatureSystem';
import { t } from '../i18n';
import type { CryptoId, FloorInstance, GameState } from '../types/game';
import {
  createSpriteImg,
  escapeHtml,
  formatHashrate,
  formatNumber,
  formatUsd,
  formatWatts,
  showConfirmDialog,
} from './utils';

export class MiningPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;

  public mount(parent: HTMLElement, state: GameState): void {
    this.container = parent;
    this.stateRef = state;
    this.render(state);
    parent.addEventListener('click', this.handleClick);
    parent.addEventListener('change', this.handleChange);
  }

  public unmount(): void {
    this.container?.removeEventListener('click', this.handleClick);
    this.container?.removeEventListener('change', this.handleChange);
    this.container = null;
    this.stateRef = null;
  }

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
    if (!btn) return;

    const action = btn.dataset.action;
    const machineId = btn.dataset.machineId;
    if (!machineId) return;

    if (action === 'toggle') {
      const ok = toggleMachine(state, machineId);
      if (!ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Cannot Enable', 'Repair this machine first.', 'warning');
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'repair') {
      const res = repairMachine(state, machineId);
      if (res.ok) {
        pushNotification(
          state,
          'Machine Repaired',
          `Restored durability for ${formatUsd(res.cost ?? 0, 0)}.`,
          'success',
        );
        eventBus.emit('state:changed', state);
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Repair Failed', res.error ?? 'Unable to repair.', 'danger');
      }
    } else if (action === 'sell') {
      const m = state.machinesById[machineId];
      const def = m ? MACHINE_MAP[m.definitionId] : undefined;
      const quote = quoteMachineResale(state, machineId);
      if (!quote) return;
      showConfirmDialog({
        title: t('selling.confirmSellTitle'),
        message: `${t('selling.confirmSellMsg', {
          name: def?.name ?? 'Machine',
          price: formatUsd(quote.salePrice),
          discount: Math.round(quote.depreciationRate * 100),
        })} (${t('selling.condition')}: ${Math.round(quote.conditionPct)}%, ${t('selling.operatingHours')}: ${quote.operatingHours.toFixed(1)}h, ${t('selling.repairsCount')}: ${quote.repairsCount})`,
        confirmLabel: `${t('common.sell')} (${formatUsd(quote.salePrice)})`,
        danger: true,
        onConfirm: () => {
          sellMachine(state, machineId);
          eventBus.emit('state:changed', state);
        },
      });
    }
  };

  private handleChange = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const target = e.target as HTMLElement;
    const select = target.closest<HTMLSelectElement>('[data-coin-select]');
    if (select) {
      const machineId = select.dataset.coinSelect!;
      const coin = select.value as CryptoId;
      const ok = setMachineCoin(state, machineId, coin);
      if (!ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Incompatible Coin', 'This machine does not support that algorithm.', 'warning');
      }
      eventBus.emit('state:changed', state);
      return;
    }

    const poolSelect = target.closest<HTMLSelectElement>('[data-pool-fee]');
    if (poolSelect) {
      const machineId = poolSelect.dataset.poolFee!;
      const fee = Number(poolSelect.value);
      setMachinePoolFee(state, machineId, fee);
      eventBus.emit('sound:play', { key: 'click' });
      eventBus.emit('state:changed', state);
    }
  };

  private findMachineLocation(
    state: GameState,
    machineId: string,
  ): { floor: FloorInstance | null; label: string } {
    for (const floor of state.floors) {
      for (const obj of floor.objects) {
        if (obj.category === 'rack' && obj.slots?.includes(machineId)) {
          return { floor, label: `Installed • ${floor.name}` };
        }
      }
    }
    return { floor: null, label: 'In Inventory (Not Mining)' };
  }

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const summary = getMiningSummary(state);
    const dailyPowerCost = getEstimatedDailyCost(state);
    const allMachines = Object.values(state.machinesById);

    const summaryHtml = `
      <div class="grid-summary">
        <div class="summary-card">
          <div class="summary-label">Total Active Hashrate</div>
          <div class="summary-value" style="color:var(--accent-cyan);">${formatHashrate(summary.totalHashrate)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Machines (Active / Off)</div>
          <div class="summary-value">${summary.activeMachines} / ${summary.disabledMachines}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Production / Hour</div>
          <div class="summary-value" style="font-size:13px; line-height:1.35;">
            ${CRYPTOCURRENCIES.map((c) => `${c.symbol} ${formatNumber(summary.productionPerHour[c.id] ?? 0, 3)}`).join(' • ')}
          </div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Production / Day</div>
          <div class="summary-value" style="font-size:13px; line-height:1.35;">
            ${CRYPTOCURRENCIES.map((c) => `${c.symbol} ${formatNumber((summary.productionPerHour[c.id] ?? 0) * 24, 2)}`).join(' • ')}
          </div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Avg Pool Fee</div>
          <div class="summary-value" style="color:var(--accent-amber);">${(summary.averagePoolFeeRate * 100).toFixed(1)}%</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Est. Daily Revenue</div>
          <div class="summary-value" style="color:var(--accent-green);">+${formatUsd(summary.estimatedDailyRevenueUsd)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Est. Daily Power Cost</div>
          <div class="summary-value" style="color:var(--accent-red);">-${formatUsd(dailyPowerCost)}</div>
        </div>
      </div>
    `;

    const networkHtml = `
      <div class="pixel-card item-card" style="padding:10px 12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
          <span class="item-title" style="font-size:13px;">Network Algorithms & Difficulty</span>
          <span class="item-desc">Rewards scale inversely with network difficulty & hashrate</span>
        </div>
        <div class="stat-pills">
          ${CRYPTOCURRENCIES.map((c) => {
            const mkt = state.market[c.id];
            const netHr = mkt?.networkHashrate ?? c.networkHashrate;
            const diff = (c.difficulty * (mkt?.difficultyMultiplier ?? 1)).toFixed(2);
            return `<span class="stat-pill" style="border-color:${c.color};">${c.symbol} (${c.algorithm}) • Net ${formatHashrate(netHr)} • Diff ${diff}x</span>`;
          }).join('')}
        </div>
      </div>
    `;

    if (allMachines.length === 0) {
      this.container.innerHTML = `
        ${summaryHtml}
        ${networkHtml}
        <div class="pixel-card item-card" style="text-align:center; padding:28px;">
          <div class="item-title">No Mining Machines Owned</div>
          <p class="item-desc">Visit the Shop to buy a Mining Rack and your first Mining Machine!</p>
        </div>
      `;
      return;
    }

    const listHtml = allMachines
      .map((m) => {
        const def = MACHINE_MAP[m.definitionId];
        if (!def) return '';
        const loc = this.findMachineLocation(state, m.instanceId);
        const tempEff = loc.floor
          ? getTemperatureEfficiencyMultiplier(loc.floor.temperature)
          : 1;
        const algoHashrate = getMachineAlgorithmHashrate(def, m.targetCoin);
        const effectiveHashrate = algoHashrate * def.efficiency * tempEff;
        const poolFee = m.poolFeeRate ?? MINING_CONFIG.defaultPoolFeeRate;
        const durPct = Math.max(0, Math.min(100, Math.round(m.durability)));
        const durColor =
          durPct <= 25
            ? 'var(--accent-red)'
            : durPct <= 60
              ? 'var(--accent-amber)'
              : 'var(--accent-green)';
        const needsRepair = m.durability < def.maxDurability - 0.1;
        const targetCrypto = CRYPTO_MAP[m.targetCoin];

        return `
          <div class="pixel-card item-card">
            <div class="item-card-top">
              <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
              <div style="flex:1; min-width:0;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
                  <span class="item-title">${escapeHtml(def.name)}</span>
                  <div style="display:flex; gap:4px; align-items:center;">
                    <span class="badge badge-cyan">${def.category}</span>
                    ${m.overheated ? '<span class="badge badge-red">OVERHEAT</span>' : ''}
                    <span class="badge ${m.enabled ? 'badge-green' : 'badge-red'}">${m.enabled ? 'ON' : 'OFF'}</span>
                  </div>
                </div>
                <div class="item-desc">${escapeHtml(loc.label)} • Max ${def.tempLimit}°C</div>
              </div>
            </div>

            <div class="stat-pills">
              <span class="stat-pill">⚡ ${formatHashrate(effectiveHashrate)}</span>
              <span class="stat-pill">🔌 ${formatWatts(def.powerWatts)}</span>
              <span class="stat-pill">🌡 ${(tempEff * 100).toFixed(0)}% Temp</span>
              <span class="stat-pill">⛏ ${formatNumber(m.totalMined, 3)} ${targetCrypto?.symbol ?? m.targetCoin}</span>
              <span class="stat-pill">⚙ ${def.supportedAlgorithms.join(', ')}</span>
            </div>

            <div>
              <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:4px;">
                <span>Durability</span>
                <span>${durPct}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width:${durPct}%; background:${durColor};"></div>
              </div>
            </div>

            <div class="item-card-footer">
              <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                <select class="pixel-select" data-coin-select="${m.instanceId}" style="padding:4px 8px; font-size:12px;">
                  ${CRYPTO_IDS.map((cId) => {
                    const c = CRYPTO_MAP[cId];
                    const supported = isCoinSupportedByMachine(def, cId);
                    const hr = getMachineAlgorithmHashrate(def, cId);
                    return `<option value="${cId}" ${m.targetCoin === cId ? 'selected' : ''} ${supported ? '' : 'disabled'}>${c.symbol} (${c.algorithm}${supported ? ` • ${hr} H/s` : ' • N/A'})</option>`;
                  }).join('')}
                </select>
                <select class="pixel-select" data-pool-fee="${m.instanceId}" title="Mining Pool Fee" style="padding:4px 6px; font-size:12px;">
                  ${[0, 0.01, 0.02, 0.05]
                    .map((r) => `<option value="${r}" ${Math.abs(poolFee - r) < 0.001 ? 'selected' : ''}>Pool ${(r * 100).toFixed(0)}%</option>`)
                    .join('')}
                </select>
              </div>
              <div style="display:flex; gap:6px;">
                <button class="btn btn-sm ${m.enabled ? 'btn-amber' : 'btn-success'}" data-action="toggle" data-machine-id="${m.instanceId}">
                  ${m.enabled ? 'Turn Off' : 'Turn On'}
                </button>
                <button class="btn btn-sm btn-primary" data-action="repair" data-machine-id="${m.instanceId}" ${needsRepair ? '' : 'disabled'}>
                  Repair
                </button>
                <button class="btn btn-sm btn-danger" data-action="sell" data-machine-id="${m.instanceId}">
                  ${t('common.sell')}
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    this.container.innerHTML = `
      ${summaryHtml}
      ${networkHtml}
      <div class="grid-cards">${listHtml}</div>
    `;
  }
}
