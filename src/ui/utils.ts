import { getSpriteDataUrl } from '../graphics/PixelArtGenerator';
import { t } from '../i18n';
import {
  formatCompactNumber,
  formatCompactUsd,
  formatExactUsd,
  formatHashrate,
  formatNumber,
  formatUsd,
  formatWatts,
} from '../utils/numberFormat';

export {
  formatCompactNumber,
  formatCompactUsd,
  formatExactUsd,
  formatHashrate,
  formatNumber,
  formatUsd,
  formatWatts,
};

export function formatUsdTooltip(
  amount: number,
  decimals = 2,
  className = 'num-fixed num-fixed-md ltr-num',
): string {
  const clsAttr = className ? ` class="${escapeHtml(className)}"` : '';
  return `<span${clsAttr} title="${escapeHtml(formatExactUsd(amount, decimals))}">${escapeHtml(formatUsd(amount, decimals))}</span>`;
}

export function ltrNumSpan(text: string, extraClass = ''): string {
  const cls = extraClass ? `num-fixed ltr-num ${extraClass}` : 'num-fixed ltr-num';
  return `<span class="${escapeHtml(cls)}">${escapeHtml(text)}</span>`;
}

export function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function createSpriteImg(
  spriteKey: string,
  alt: string,
  className = 'pixel-img',
): string {
  const url = getSpriteDataUrl(spriteKey);
  if (!url) {
    return `<span class="badge badge-cyan">${escapeHtml(alt.slice(0, 3))}</span>`;
  }
  return `<img src="${url}" alt="${escapeHtml(alt)}" class="${className}" />`;
}

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

export function showConfirmDialog(options: ConfirmDialogOptions): void {
  const existing = document.getElementById('hashroom-confirm-modal');
  if (existing) existing.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'hashroom-confirm-modal';
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-box modal-box-sm">
      <div class="panel-header">
        <div class="panel-title">${escapeHtml(options.title)}</div>
        <button class="panel-close-btn" data-action="cancel">X</button>
      </div>
      <div class="panel-body">
        <p class="item-desc" style="font-size:13px; color:var(--text-main);">${escapeHtml(options.message)}</p>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">
          <button class="btn" data-action="cancel">${escapeHtml(options.cancelLabel ?? t('common.cancel'))}</button>
          <button class="btn ${options.danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm">
            ${escapeHtml(options.confirmLabel ?? t('common.confirm'))}
          </button>
        </div>
      </div>
    </div>
  `;

  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
    if (target === backdrop || action === 'cancel') {
      close();
    } else if (action === 'confirm') {
      close();
      options.onConfirm();
    }
  });

  document.body.appendChild(backdrop);
}
