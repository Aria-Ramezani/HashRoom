import { getSpriteDataUrl } from '../graphics/PixelArtGenerator';

export function formatUsd(amount: number, decimals = 2): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}$${Math.abs(safe).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatNumber(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatHashrate(hashrate: number): string {
  const safe = Number.isFinite(hashrate) ? hashrate : 0;
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(2)} kH/s`;
  }
  return `${safe.toFixed(1)} H/s`;
}

export function formatWatts(watts: number): string {
  const safe = Number.isFinite(watts) ? watts : 0;
  return `${Math.round(safe).toLocaleString('en-US')}W`;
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
          <button class="btn" data-action="cancel">Cancel</button>
          <button class="btn ${options.danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm">
            ${escapeHtml(options.confirmLabel ?? 'Confirm')}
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
