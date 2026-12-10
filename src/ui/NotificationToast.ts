import { getLanguage } from '../i18n';
import type { GameNotification } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';
import { escapeHtml } from './utils';

const FA_NOTIFICATION_TITLES: Record<string, string> = {
  'Asset Sold': 'فروش دارایی',
  'Purchase Failed': 'خرید ناموفق',
  'Insufficient Cash': 'نقدینگی ناکافی',
  'Payroll Paid': 'حقوق پرداخت شد',
  'Unpaid Wages Recorded': 'حقوق معوق ثبت شد',
  'Employee Hired': 'استخدام جدید',
  'Employee Dismissed': 'پایان همکاری کارمند',
  'Trader Hired': 'تریدر استخدام شد',
  'Capital Allocated': 'سرمایه تخصیص یافت',
  'Capital Withdrawn': 'برداشت سرمایه',
  'Candidates Refreshed': 'کاندیداهای جدید تریدر',
  'Machine Repaired': 'دستگاه تعمیر شد',
  'Generator Serviced': 'سرویس ژنراتور',
  'Power Overloaded!': 'اضافه‌بار برق!',
  'Breaker Reset': 'فیوز وصل شد',
  'Electricity Disconnected!': 'برق قطع شد!',
  'Power Reconnected': 'برق دوباره وصل شد',
  'Property Purchased!': 'ملک جدید خریداری شد!',
  'Property Switched': 'تغییر ملک فعال',
  'Floor Expanded!': 'طبقه جدید ساخته شد!',
  'Vehicle Purchased!': 'خرید خودرو/بالگرد!',
  'Vehicle Sold': 'فروش وسیله نقلیه',
  'Refreshed!': 'تازه نفس!',
  'Cannot Eat': 'امکان مصرف نیست',
  'Ate Food': 'مصرف غذا',
  'Repaired': 'تعمیر شد',
  'Rack Stored': 'قفسه در انبار ذخیره شد',
  'Chips Purchased': 'ژتون خریداری شد',
  'Chips Cashed Out': 'ژتون نقد شد',
  'Blackjack Win!': 'برد در بلک‌جک!',
  'Blackjack Push': 'مساوی در بلک‌جک',
  'Game Saved': 'بازی ذخیره شد',
  'Monthly Bill Due': 'قبض برق ماهانه',
  'Bill Paid': 'قبض پرداخت شد',
  'Trade Settled': 'معامله انجام شد',
};

function formatNotificationText(title: string, message: string): { title: string; message: string } {
  if (getLanguage() !== 'fa') return { title, message };
  const faTitle = FA_NOTIFICATION_TITLES[title] ?? title;
  return {
    title: localizeDigits(faTitle, 'fa'),
    message: localizeDigits(message, 'fa'),
  };
}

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
    const localized = formatNotificationText(notification.title, notification.message);
    const toast = document.createElement('div');
    toast.className = `toast-item toast-${notification.severity}`;
    toast.innerHTML = `
      <div class="toast-title">${escapeHtml(localized.title)}</div>
      <div class="toast-msg">${escapeHtml(localized.message)}</div>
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
