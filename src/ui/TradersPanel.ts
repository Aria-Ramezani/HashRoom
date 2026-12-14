import { CRYPTO_MAP } from '../data/cryptocurrencies';
import { eventBus } from '../game/EventBus';
import { getCharacterPortraitUrl } from '../graphics/CharacterSprites';
import { getLanguage, t } from '../i18n';
import { getFreeCompatibleWorkstations } from '../systems/EmployeeSystem';
import { pushNotification } from '../systems/NotificationSystem';
import {
  allocateTraderCapital,
  approveTraderOrder,
  ensureTraderCandidatesInitialized,
  getTraderEquityUsd,
  hireTraderCandidate,
  rejectTraderOrder,
  setTraderMode,
  setTraderRiskProfile,
  toggleTraderPause,
  withdrawTraderCapital,
} from '../systems/TraderSystem';
import type { GameState, TraderRiskProfile } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';
import { escapeHtml, formatUsd, showConfirmDialog } from './utils';

function formatCountdown(secs: number): string {
  const s = Math.max(0, Math.ceil(secs));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export class TradersPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;

  public mount(parent: HTMLElement, state: GameState): void {
    this.container = parent;
    this.stateRef = state;
    ensureTraderCandidatesInitialized(state);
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

  private handleChange = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('[data-trader-risk]');
    if (!sel) return;
    const empId = sel.dataset.traderRisk!;
    setTraderRiskProfile(state, empId, sel.value as TraderRiskProfile);
    eventBus.emit('state:changed', state);
  };

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-trader-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.traderAction;

    if (action === 'hire-cand') {
      const candId = btn.dataset.candId!;
      const cand = state.traderRecruitment.candidates.find((c) => c.id === candId);
      if (!cand) return;
      showConfirmDialog({
        title: t('traders.hireTrader'),
        message: t('traders.confirmHire', {
          name: cand.name,
          strategy: cand.strategy,
          capital: formatUsd(cand.minCapital, 0),
          comm: (cand.commissionRate * 100).toFixed(1),
        }),
        confirmLabel: t('traders.hireTrader'),
        onConfirm: () => {
          const res = hireTraderCandidate(state, candId);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Hire Failed', res.error ?? 'Cannot hire trader.', 'danger', {
              titleKey: 'notif.hireFailedTitle',
            });
          }
          eventBus.emit('state:changed', state);
        },
      });
    } else if (action === 'alloc') {
      const empId = btn.dataset.empId!;
      const amt = Number(btn.dataset.amount ?? '500');
      const res = allocateTraderCapital(state, empId, amt);
      if (!res.ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Capital Allocation Failed', res.error ?? 'Cannot allocate capital.', 'danger', {
          titleKey: 'notif.allocFailedTitle',
        });
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'withdraw') {
      const empId = btn.dataset.empId!;
      const amt = Number(btn.dataset.amount ?? '500');
      const res = withdrawTraderCapital(state, empId, amt);
      if (!res.ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Withdrawal Failed', res.error ?? 'Cannot withdraw capital.', 'danger', {
          titleKey: 'notif.withdrawFailedTitle',
        });
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'toggle-pause') {
      toggleTraderPause(state, btn.dataset.empId!);
      eventBus.emit('state:changed', state);
    } else if (action === 'toggle-mode') {
      const empId = btn.dataset.empId!;
      const tr = state.traders[empId];
      if (tr) {
        setTraderMode(state, empId, tr.mode === 'auto' ? 'approval' : 'auto');
        eventBus.emit('state:changed', state);
      }
    } else if (action === 'approve-order') {
      const res = approveTraderOrder(state, btn.dataset.empId!, btn.dataset.appId!);
      if (!res.ok) {
        pushNotification(state, 'Order Failed', res.error ?? 'Failed.', 'danger', {
          titleKey: 'notif.orderFailedTitle',
        });
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'reject-order') {
      rejectTraderOrder(state, btn.dataset.empId!, btn.dataset.appId!);
      eventBus.emit('state:changed', state);
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    ensureTraderCandidatesInitialized(state);
    const lang = getLanguage();
    const freeTraderDesks = getFreeCompatibleWorkstations(state, 'trader');
    const countdown =
      state.time.speed === 0
        ? t('traders.refreshTimerPaused')
        : localizeDigits(formatCountdown(state.traderRecruitment.remainingSeconds), lang);

    const activeTraders = state.employees.filter((e) => e.role === 'trader');

    const activeHtml =
      activeTraders.length === 0
        ? `<p class="item-desc">${t('traders.noActive')}</p>`
        : `<div class="grid-cards">
            ${activeTraders
              .map((emp) => {
                const tr = state.traders[emp.instanceId];
                if (!tr) return '';
                const equity = getTraderEquityUsd(state, tr);
                const winRateActual =
                  tr.tradesCount > 0 ? Math.round((tr.winsCount / tr.tradesCount) * 100) : 0;

                const approvalsHtml =
                  tr.pendingApprovals.length > 0
                    ? `<div style="display:flex; flex-direction:column; gap:6px; margin-top:4px;">
                        <strong style="font-size:11px; color:var(--accent-amber);">${t('traders.pendingApprovals')}</strong>
                        ${tr.pendingApprovals
                          .map(
                            (ap) => `
                          <div style="background:rgba(245,158,11,0.1); border:1px solid var(--accent-amber); padding:6px; font-size:11px; display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
                            <div>
                              <strong>${ap.side === 'BUY' ? 'LONG' : 'CLOSE'} ${ap.coin}</strong> (<span class="ltr-num">${formatUsd(ap.estimatedCostUsd)}</span>)<br/>
                              <span class="item-desc">${escapeHtml(ap.reason)}</span>
                            </div>
                            <div class="card-btn-row">
                              <button class="btn btn-success btn-sm" data-trader-action="approve-order" data-emp-id="${emp.instanceId}" data-app-id="${ap.id}">${t('traders.approve')}</button>
                              <button class="btn btn-danger btn-sm" data-trader-action="reject-order" data-emp-id="${emp.instanceId}" data-app-id="${ap.id}">${t('traders.reject')}</button>
                            </div>
                          </div>
                        `,
                          )
                          .join('')}
                      </div>`
                    : '';

                // Completed closed trades ONLY: concise result format (long {cryptoname} - {profit})
                const closedLogs = tr.tradeLog.filter((lg) => lg.side === 'SELL').slice(0, 5);
                const logHtml = closedLogs
                  .map((lg) => {
                    const cDef = CRYPTO_MAP[lg.coin];
                    const cryptoName = cDef?.name ?? lg.coin;
                    const profitSign = lg.realizedPnl >= 0 ? '+' : '-';
                    const profitText = `${profitSign}${formatUsd(Math.abs(lg.realizedPnl))}`;
                    return `
                      <div style="font-size:11.5px; display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(148,163,184,0.12); padding:3px 0; gap:8px;">
                        <span class="ltr-num" style="color:var(--text-main);">long ${escapeHtml(cryptoName)}</span>
                        <span class="ltr-num" style="font-weight:700; color:${lg.realizedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'};">
                          ${profitText}
                        </span>
                      </div>`;
                  })
                  .join('');

                return `
                  <div class="pixel-card item-card">
                    <div class="item-card-top">
                      <img src="${getCharacterPortraitUrl(emp.spriteVariant)}" class="pixel-img" style="width:48px; height:48px; border:2px solid var(--border-bright);" alt="${escapeHtml(emp.name)}" />
                      <div style="flex:1; min-width:0;">
                        <div class="item-title">${escapeHtml(emp.name)}</div>
                        <span class="badge ${tr.paused ? 'badge-amber' : 'badge-green'}">${tr.paused ? t('traders.pausedBadge') : tr.mode === 'auto' ? t('traders.autoMode') : t('traders.approvalMode')}</span>
                      </div>
                    </div>
                    <div class="stat-pills">
                      <span class="stat-pill">💼 ${t('traders.equity')}: <span class="ltr-num">${formatUsd(equity)}</span></span>
                      <span class="stat-pill">💵 ${t('traders.freeCash')}: <span class="ltr-num">${formatUsd(tr.allocatedCash)}</span></span>
                      <span class="stat-pill">📈 ${t('traders.realizedPnl')}: <span class="ltr-num" style="color:${tr.realizedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'};">${tr.realizedPnl >= 0 ? '+' : '-'}${formatUsd(Math.abs(tr.realizedPnl))}</span></span>
                      <span class="stat-pill">🧾 ${t('traders.commShort')}: <span class="ltr-num">${formatUsd(tr.totalCommissionsPaid)}</span></span>
                      <span class="stat-pill">🎯 ${t('traders.tradesStat')}: <span class="ltr-num">${localizeDigits(String(tr.tradesCount), lang)} (${localizeDigits(String(winRateActual), lang)}% ${t('traders.winShort')})</span></span>
                    </div>
                    <div class="card-btn-row">
                      <button class="btn btn-primary btn-sm" data-trader-action="alloc" data-emp-id="${emp.instanceId}" data-amount="500" ${state.cash >= 500 ? '' : 'disabled'}>+$500</button>
                      <button class="btn btn-sm" data-trader-action="withdraw" data-emp-id="${emp.instanceId}" data-amount="500" ${tr.allocatedCash >= 500 ? '' : 'disabled'}>-$500</button>
                      <button class="btn btn-sm" data-trader-action="toggle-mode" data-emp-id="${emp.instanceId}">${tr.mode === 'auto' ? t('traders.switchApproval') : t('traders.switchAuto')}</button>
                      <button class="btn btn-sm ${tr.paused ? 'btn-success' : 'btn-amber'}" data-trader-action="toggle-pause" data-emp-id="${emp.instanceId}">${tr.paused ? t('traders.resumeTrading') : t('traders.pauseTrading')}</button>
                      <select class="pixel-select" data-trader-risk="${emp.instanceId}" style="flex:0 1 auto; min-width:110px; padding:4px 8px; font-size:12px;">
                        ${(['conservative', 'moderate', 'balanced', 'aggressive'] as TraderRiskProfile[])
                          .map((rp) => `<option value="${rp}" ${tr.riskProfile === rp ? 'selected' : ''}>${t(`traders.risk.${rp}`)}</option>`)
                          .join('')}
                      </select>
                    </div>
                    ${approvalsHtml}
                    ${logHtml ? `<div style="margin-top:4px; border-top:1px solid var(--border-pixel); padding-top:4px;"><div style="font-size:11px; color:var(--text-muted); margin-bottom:2px;">${t('traders.tradeLog')}</div>${logHtml}</div>` : ''}
                  </div>
                `;
              })
              .join('')}
          </div>`;

    const candsHtml = state.traderRecruitment.candidates
      .map((c) => {
        const canHire = freeTraderDesks.length > 0 && state.cash >= c.minCapital;
        return `
          <div class="pixel-card item-card">
            <div class="item-card-top">
              <img src="${getCharacterPortraitUrl(c.spriteVariant)}" class="pixel-img" style="width:48px; height:48px; border:2px solid var(--border-bright);" alt="${escapeHtml(c.name)}" />
              <div style="min-width:0;">
                <div class="item-title">${escapeHtml(c.name)}</div>
                <span class="badge badge-purple">${escapeHtml(c.strategy)} • ${t(`traders.risk.${c.riskProfile}`)}</span>
              </div>
            </div>
            <div class="stat-pills">
              <span class="stat-pill">🎯 ${t('traders.winRate')}: <span class="ltr-num">${localizeDigits(String(c.winRate), lang)}%</span></span>
              <span class="stat-pill">💼 ${t('traders.commission')}: <span class="ltr-num">${localizeDigits((c.commissionRate * 100).toFixed(1), lang)}%</span></span>
              <span class="stat-pill">💵 ${t('traders.minCapital')}: <span class="ltr-num">${formatUsd(c.minCapital, 0)}</span></span>
              <span class="stat-pill">📉 ${t('traders.drawdown')}: <span class="ltr-num">${localizeDigits(String(c.maxDrawdownPct), lang)}%</span></span>
              <span class="stat-pill">🪙 ${c.preferredCoins.join(', ')}</span>
            </div>
            <div class="item-card-footer">
              <span class="price-tag">${formatUsd(c.minCapital, 0)}</span>
              <button class="btn btn-primary btn-sm"
                data-trader-action="hire-cand" data-cand-id="${c.id}"
                ${canHire ? '' : 'disabled'}>
                ${freeTraderDesks.length === 0 ? t('traders.needDesk') : canHire ? t('traders.hireTrader') : t('common.needCash')}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    this.container.innerHTML = `
      <div>
        <strong style="display:block; margin-bottom:8px;">${t('traders.activeTraders')} (${localizeDigits(String(activeTraders.length), lang)})</strong>
        ${activeHtml}
      </div>

      <div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:8px;">
          <strong>${t('traders.candidatesTitle')} (${localizeDigits(String(state.traderRecruitment.candidates.length), lang)})</strong>
          <span class="badge badge-cyan">${t('traders.nextRefresh')}: ${countdown}</span>
        </div>
        <div class="grid-cards">${candsHtml}</div>
      </div>
    `;
  }
}
