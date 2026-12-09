import type { GameNotification } from '../types/game';
import { escapeHtml } from './utils';

export class NotificationToast {
  private container: HTMLElement;

  constructor() {
    this.container = document.createElement('div');
    this.container.className = 'toast-container';
  }

  public getElement(): HTMLElement {
    return this.container;
  }

  public push(notification: GameNotification): void {
    const toast = document.createElement('div');
    toast.className = `toast-item toast-${notification.severity}`;
    toast.innerHTML = `
      <div class="toast-title">${escapeHtml(notification.title)}</div>
      <div class="toast-msg">${escapeHtml(notification.message)}</div>
    `;

    this.container.appendChild(toast);

    // Keep max 4 visible toasts
    while (this.container.children.length > 4) {
      this.container.firstElementChild?.remove();
    }

    window.setTimeout(() => {
      toast.remove();
    }, 4500);
  }
}
