import { CRYPTO_IDS, CRYPTO_MAP } from '../data/cryptocurrencies';
import { MACHINE_MAP } from '../data/machines';
import { RACK_MAP } from '../data/racks';
import { eventBus } from '../game/EventBus';
import { t, tItem } from '../i18n';
import {
  getMachineAlgorithmHashrate,
  isCoinSupportedByMachine,
  repairMachine,
  setMachineCoin,
  toggleMachine,
} from '../systems/MiningSystem';
import { pushNotification } from '../systems/NotificationSystem';
import {
  installMachineInRack,
  removeMachineFromRack,
  removePlacedToInventory,
} from '../systems/PlacementSystem';
import type { CryptoId, GameState } from '../types/game';
import {
  createSpriteImg,
  escapeHtml,
  formatHashrate,
  formatNumber,
  formatUsd,
  formatWatts,
} from './utils';

export class RackModal {
  private backdrop: HTMLElement | null = null;
  private selection: { floorId: string; rackInstanceId: string } | null = null;
  private stateRef: GameState | null = null;
  private selectedInstallBySlot: Record<number, string> = {};

  public isOpen(): boolean {
    return this.selection !== null;
  }

  public open(
    state: GameState,
    selection: { floorId: string; rackInstanceId: string } | null,
  ): void {
    this.stateRef = state;
    this.selection = selection;
    if (!selection) {
      this.close();
      return;
    }

    if (!this.backdrop) {
      this.backdrop = document.createElement('div');
      this.backdrop.className = 'modal-backdrop';
      this.backdrop.addEventListener('click', this.handleClick);
      this.backdrop.addEventListener('change', this.handleChange);
      document.body.appendChild(this.backdrop);
      eventBus.emit('sound:play', { key: 'modal_open' });
    }

    this.render(state);
  }

  public close(): void {
    if (this.backdrop) {
      this.backdrop.removeEventListener('click', this.handleClick);
      this.backdrop.removeEventListener('change', this.handleChange);
      this.backdrop.remove();
      this.backdrop = null;
      eventBus.emit('sound:play', { key: 'modal_close' });
    }
    this.selection = null;
    this.selectedInstallBySlot = {};
  }

  private handleChange = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const target = e.target as HTMLElement;

    const installSelect = target.closest<HTMLSelectElement>('[data-rack-install-slot]');
    if (installSelect) {
      const slotIdx = Number(installSelect.dataset.rackInstallSlot);
      if (!Number.isNaN(slotIdx)) {
        this.selectedInstallBySlot[slotIdx] = installSelect.value;
      }
      return;
    }

    const select = target.closest<HTMLSelectElement>('[data-coin-select]');
    if (!select) return;
    const machineId = select.dataset.coinSelect!;
    setMachineCoin(state, machineId, select.value as CryptoId);
    eventBus.emit('state:changed', state);
  };

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    const sel = this.selection;
    if (!state || !sel) return;
    const target = e.target as HTMLElement;

    if (target === this.backdrop || target.closest('[data-modal-close]')) {
      this.close();
      return;
    }

    const btn = target.closest<HTMLButtonElement>('[data-rack-action]');
    if (!btn) return;
    const action = btn.dataset.rackAction;

    if (action === 'install') {
      const slotIndex = Number(btn.dataset.slotIndex);
      const selectEl = this.backdrop?.querySelector<HTMLSelectElement>(
        `#rack-install-select-${slotIndex}`,
      );
      const machineId = selectEl?.value ?? this.selectedInstallBySlot[slotIndex];
      if (!machineId) return;
      const res = installMachineInRack(
        state,
        sel.floorId,
        sel.rackInstanceId,
        slotIndex,
        machineId,
      );
      if (res.ok) {
        delete this.selectedInstallBySlot[slotIndex];
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(
          state,
          t('rackModal.installFailedTitle'),
          res.error ?? t('inventory.actionFailed'),
          'danger',
          { titleKey: 'rackModal.installFailedTitle' },
        );
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'remove-machine') {
      const slotIndex = Number(btn.dataset.slotIndex);
      const res = removeMachineFromRack(state, sel.floorId, sel.rackInstanceId, slotIndex);
      if (!res.ok) {
        pushNotification(
          state,
          t('rackModal.removeFailedTitle'),
          res.error ?? t('inventory.actionFailed'),
          'danger',
          { titleKey: 'rackModal.removeFailedTitle' },
        );
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'toggle-machine') {
      const machineId = btn.dataset.machineId!;
      toggleMachine(state, machineId);
      eventBus.emit('state:changed', state);
    } else if (action === 'repair-machine') {
      const machineId = btn.dataset.machineId!;
      const res = repairMachine(state, machineId);
      if (res.ok) {
        pushNotification(
          state,
          t('notif.machineRepairedTitle'),
          t('mining.repairedMsg', { cost: formatUsd(res.cost ?? 0, 0) }),
          'success',
          {
            titleKey: 'notif.machineRepairedTitle',
            messageKey: 'mining.repairedMsg',
            messageVars: { cost: formatUsd(res.cost ?? 0, 0) },
          },
        );
      } else {
        pushNotification(
          state,
          t('notif.repairFailedTitle'),
          res.error ?? t('inventory.actionFailed'),
          'danger',
          { titleKey: 'notif.repairFailedTitle' },
        );
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'return-rack') {
      const res = removePlacedToInventory(state, sel.floorId, sel.rackInstanceId);
      if (res.ok) {
        pushNotification(
          state,
          t('rackModal.rackStoredTitle'),
          t('rackModal.rackStoredMsg'),
          'info',
          { titleKey: 'rackModal.rackStoredTitle', messageKey: 'rackModal.rackStoredMsg' },
        );
        this.close();
        eventBus.emit('state:changed', state);
      }
    } else if (action === 'move-rack') {
      const floor = state.floors.find((f) => f.instanceId === sel.floorId);
      const rack = floor?.objects.find((o) => o.instanceId === sel.rackInstanceId);
      if (!rack) return;
      const defId = rack.definitionId;
      const instId = rack.instanceId;
      const res = removePlacedToInventory(state, sel.floorId, instId);
      if (res.ok) {
        this.close();
        eventBus.emit('state:changed', state);
        eventBus.emit('placement:start', {
          instanceId: instId,
          definitionId: defId,
          category: 'rack',
        });
      }
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.backdrop || !this.selection) return;

    const floor = state.floors.find((f) => f.instanceId === this.selection!.floorId);
    const rack = floor?.objects.find(
      (o) => o.instanceId === this.selection!.rackInstanceId && o.category === 'rack',
    );
    if (!floor || !rack || !rack.slots) {
      this.close();
      return;
    }

    const rackDef = RACK_MAP[rack.definitionId];
    const uninstalled = state.inventory.machines;

    const slotsHtml = rack.slots
      .map((machineId, idx) => {
        if (!machineId) {
          const savedId = this.selectedInstallBySlot[idx];
          const optionsHtml = uninstalled
            .map((m) => {
              const mDef = MACHINE_MAP[m.definitionId];
              const mName = mDef ? tItem('machines', mDef.id, 'name', mDef.name) : m.definitionId;
              const selectedAttr = savedId === m.instanceId ? 'selected' : '';
              return `<option value="${m.instanceId}" ${selectedAttr}>${escapeHtml(mName)} (${formatNumber(Math.round(m.durability), 0)}%)</option>`;
            })
            .join('');

          return `
            <div class="pixel-card item-card" style="border-style:dashed;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span class="item-title" style="color:var(--text-muted);">${escapeHtml(t('rackModal.emptySlot', { num: idx + 1 }))}</span>
                <span class="badge badge-cyan">${escapeHtml(t('rackModal.available'))}</span>
              </div>
              ${
                uninstalled.length === 0
                  ? `<p class="item-desc">${escapeHtml(t('rackModal.noUninstalled'))}</p>`
                  : `<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                      <select id="rack-install-select-${idx}" data-rack-install-slot="${idx}" class="pixel-select" style="flex:1; min-width:160px;">
                        ${optionsHtml}
                      </select>
                      <button class="btn btn-primary btn-sm" data-rack-action="install" data-slot-index="${idx}">${escapeHtml(t('rackModal.install'))}</button>
                    </div>`
              }
            </div>
          `;
        }

        const machine = state.machinesById[machineId];
        const mDef = machine ? MACHINE_MAP[machine.definitionId] : undefined;
        if (!machine || !mDef) {
          return `<div class="pixel-card item-card">${escapeHtml(t('rackModal.missing'))}</div>`;
        }

        const durPct = Math.max(0, Math.min(100, Math.round(machine.durability)));
        const mLabel = tItem('machines', mDef.id, 'name', mDef.name);
        return `
          <div class="pixel-card item-card">
            <div class="item-card-top">
              <div class="sprite-frame">${createSpriteImg(mDef.spriteKey, mLabel)}</div>
              <div style="flex:1;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <span class="item-title">${escapeHtml(t('rackModal.slotLabel', { num: idx + 1, name: mLabel }))}</span>
                  <span class="badge ${machine.enabled ? 'badge-green' : 'badge-red'}">${escapeHtml(machine.enabled ? t('common.enabled') : t('common.disabled'))}</span>
                </div>
                <div class="stat-pills" style="margin-top:4px;">
                  <span class="stat-pill ltr-num">⚡ ${formatHashrate(mDef.hashrate)}</span>
                  <span class="stat-pill ltr-num">🔌 ${formatWatts(mDef.powerWatts)}</span>
                  <span class="stat-pill ltr-num">❤ ${formatNumber(durPct, 0)}%</span>
                </div>
              </div>
            </div>
            <div class="item-card-footer">
              <select class="pixel-select" data-coin-select="${machine.instanceId}" style="padding:4px 8px; font-size:12px;">
                ${CRYPTO_IDS.map((c) => {
                  const crypto = CRYPTO_MAP[c];
                  const supported = isCoinSupportedByMachine(mDef, c);
                  const hr = getMachineAlgorithmHashrate(mDef, c);
                  return `<option value="${c}" ${machine.targetCoin === c ? 'selected' : ''} ${supported ? '' : 'disabled'}>${crypto.symbol} (${crypto.algorithm}${supported ? ` • ${hr}` : ' • N/A'})</option>`;
                }).join('')}
              </select>
              <div class="card-btn-row">
                <button class="btn btn-sm ${machine.enabled ? 'btn-amber' : 'btn-success'}"
                  data-rack-action="toggle-machine" data-machine-id="${machine.instanceId}">
                  ${escapeHtml(machine.enabled ? t('mining.turnOff') : t('mining.turnOn'))}
                </button>
                <button class="btn btn-sm btn-primary"
                  data-rack-action="repair-machine" data-machine-id="${machine.instanceId}"
                  ${machine.durability < mDef.maxDurability - 0.1 ? '' : 'disabled'}>
                  ${escapeHtml(t('rackModal.repair'))}
                </button>
                <button class="btn btn-sm btn-danger"
                  data-rack-action="remove-machine" data-slot-index="${idx}">
                  ${escapeHtml(t('rackModal.remove'))}
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    const rName = tItem('racks', rack.definitionId, 'name', rackDef?.name ?? t('inventory.tabs.racks'));
    const floorDisplayName = tItem('floors', floor.definitionId, 'name', floor.name);
    this.backdrop.innerHTML = `
      <div class="modal-box">
        <div class="panel-header">
          <div class="panel-title">
            ${escapeHtml(t('rackModal.title', { name: rName, used: rack.slots.filter(Boolean).length, total: rack.slots.length }))}
          </div>
          <button class="panel-close-btn" data-modal-close="true">X</button>
        </div>
        <div class="panel-body">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <span class="item-desc">${escapeHtml(t('rackModal.gridPos', { x: rack.gridX, y: rack.gridY, floor: floorDisplayName }))}</span>
            <div class="card-btn-row">
              <button class="btn btn-sm btn-amber" data-rack-action="move-rack">${escapeHtml(t('rackModal.moveRack'))}</button>
              <button class="btn btn-sm btn-danger" data-rack-action="return-rack">${escapeHtml(t('rackModal.returnRack'))}</button>
            </div>
          </div>
          <div style="display:flex; flex-direction:column; gap:10px;">
            ${slotsHtml}
          </div>
        </div>
      </div>
    `;
  }
}
