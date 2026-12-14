import { getLanguage, t, tItem } from '../i18n';
import type { GameNotification } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';

const FA_NOTIFICATION_TITLES: Record<string, string> = {
  'Asset Sold': 'فروش دارایی',
  'Purchase Failed': 'خرید ناموفق',
  'Insufficient Cash': 'نقدینگی ناکافی',
  'Payroll Paid': 'پرداخت حقوق',
  'Payroll Processed': 'پرداخت حقوق ماهانه',
  'Unpaid Wages Recorded': 'ثبت حقوق معوق',
  'Unpaid Payroll Warning': 'هشدار حقوق معوق',
  'Back Wages Paid': 'تسویه حقوق معوق',
  'Employee Hired': 'استخدام همکار جدید',
  'Technician Hired': 'تکنیسین استخدام شد',
  'Business Manager Hired': 'مدیر کسب‌وکار استخدام شد',
  'Accountant Hired': 'حسابدار استخدام شد',
  'Employee Dismissed': 'پایان همکاری',
  'Trader Hired': 'تریدر جدید استخدام شد',
  'New Trader Candidates': 'متقاضیان جدید ترید',
  'Trader Risk Stop Triggered': 'توقف حفاظتی تریدر',
  'Accountant Collected Profits': 'جمع‌آوری سود توسط حسابدار',
  'Accountant Paid Bills': 'پرداخت قبض توسط حسابدار',
  'Capital Allocated': 'شارژ حساب تریدر',
  'Capital Withdrawn': 'برداشت از حساب تریدر',
  'Candidates Refreshed': 'لیست کاندیداها به‌روزرسانی شد',
  'Machine Repaired': 'تعمیر دستگاه',
  'Generator Serviced': 'سرویس ژنراتور',
  'Power Overloaded!': 'اضافه‌بار شبکه برق!',
  'Power Shortage / Breaker Tripped!': 'کمبود برق و پریدن فیوز!',
  'Breaker Reset': 'فیوز وصل شد',
  'Electricity Disconnected!': 'برق قطع شد!',
  'Power Disconnected!': 'قطع برق به‌علت قبض معوق!',
  'Power Reconnected': 'برق دوباره وصل شد',
  'Property Purchased!': 'ملک جدید خریداری شد!',
  'Property Acquired!': 'ملک جدید خریداری شد!',
  'Property Switched': 'تغییر ملک فعال',
  'Floor Expanded!': 'طبقه جدید اضافه شد!',
  'New Floor Purchased': 'طبقه جدید خریداری شد',
  'Room Upgraded': 'ارتقای اتاق',
  'Vehicle Purchased!': 'خرید خودرو/بالگرد!',
  'Vehicle Sold': 'فروش وسیله نقلیه',
  'Refreshed!': 'انرژی بازیابی شد!',
  'Cannot Eat': 'امکان مصرف نیست',
  'Ate Food': 'مصرف خوراکی',
  'Low Hunger': 'هشدار گرسنگی!',
  'Emergency Recovery': 'انتقال اورژانسی!',
  'Thermal Shutdown!': 'توقف اضطراری به‌علت داغ شدن!',
  'Machine Broken': 'خرابی دستگاه استخراج',
  'Repaired': 'تعمیر شد',
  'Rack Stored': 'قفسه به انبار منتقل شد',
  'Chips Purchased': 'ژتون خریداری شد',
  'Chips Cashed Out': 'ژتون نقد شد',
  'Blackjack Win!': 'برد در بلک‌جک!',
  'Blackjack Push': 'مساوی در بلک‌جک',
  'Game Saved': 'بازی ذخیره شد',
  'Monthly Bill Due': 'قبض برق ماهانه',
  'Monthly Electricity Bill': 'قبض برق ماهانه',
  'Bill Paid': 'قبض پرداخت شد',
  'Trade Settled': 'معامله ثبت شد',
  'Buy Failed': 'خرید ناموفق',
  'Sell Failed': 'فروش ناموفق',
  'Order Failed': 'سفارش ناموفق',
  'Hire Failed': 'استخدام ناموفق',
  'Assignment Failed': 'تخصیص میز ناموفق',
  'Workstation Assigned': 'میز کار اختصاص داده شد',
  'Cannot Enable': 'امکان روشن کردن نیست',
  'Repair Failed': 'تعمیر ناموفق',
  'Incompatible Coin': 'ارز ناسازگار',
  'Upgrade Failed': 'ارتقا ناموفق',
  'Floor Applied': 'کف‌پوش اعمال شد',
  'Wallpaper Applied': 'کاغذدیواری اعمال شد',
  'Applied': 'اعمال شد',
  'Failed': 'عملیات ناموفق',
  'Service Failed': 'سرویس ناموفق',
  'Reset Failed': 'وصل مجدد ناموفق',
  'Reconnect Failed': 'وصل برق ناموفق',
  'All Machines Enabled': 'همه دستگاه‌ها روشن شدند',
  'All Machines Disabled': 'همه دستگاه‌ها خاموش شدند',
};

function resolveNotificationVar(raw: string | number): string {
  const s = String(raw);
  if (s.startsWith('@t:')) return t(s.slice(3));
  if (s.startsWith('@item:')) {
    const [, cat, ...rest] = s.split(':');
    const id = rest.join(':');
    return tItem(cat, id, 'name', id);
  }
  if (s.startsWith('ach.')) return t(`items.achievements.${s.slice(4)}.name`);
  if (s.startsWith('achDesc.')) return t(`items.achievements.${s.slice(8)}.desc`);
  if (s.startsWith('mach.')) return tItem('machines', s.slice(5), 'name', s.slice(5));
  if (s.startsWith('prop.')) return tItem('properties', s.slice(5), 'name', s.slice(5));
  if (s.startsWith('flr.')) return tItem('floors', s.slice(4), 'name', s.slice(4));
  if (s.startsWith('upg.')) return tItem('roomUpgrades', s.slice(4), 'name', s.slice(4));
  if (s.startsWith('pwr.')) return tItem('power', s.slice(4), 'name', s.slice(4));
  if (s.startsWith('veh.')) return tItem('vehicles', s.slice(4), 'name', s.slice(4));
  if (s.includes('.')) {
    const translated = t(s);
    if (translated !== s) return translated;
  }
  return s;
}

function resolveNotificationVars(
  vars?: Record<string, string | number>,
): Record<string, string | number> | undefined {
  if (!vars) return undefined;
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(vars)) {
    out[k] = resolveNotificationVar(v);
  }
  return out;
}

/**
 * Resolves a GameNotification into localized title and message strings without UI dependencies.
 */
export function formatNotificationText(notification: GameNotification): {
  title: string;
  message: string;
} {
  const lang = getLanguage();
  let title = notification.titleKey
    ? t(notification.titleKey, resolveNotificationVars(notification.titleVars), lang)
    : notification.title;
  let message = notification.messageKey
    ? t(notification.messageKey, resolveNotificationVars(notification.messageVars), lang)
    : notification.message;

  if (lang === 'fa') {
    if (!notification.titleKey) {
      if (title.startsWith('Achievement: ')) {
        title = `دستاورد جدید: ${title.slice('Achievement: '.length)}`;
      } else if (title.startsWith('Market Event: ')) {
        title = `رویداد بازار: ${title.slice('Market Event: '.length)}`;
      } else {
        title = FA_NOTIFICATION_TITLES[title] ?? title;
      }
    }
    title = localizeDigits(title, 'fa');
    message = localizeDigits(message, 'fa');
  }
  return { title, message };
}
