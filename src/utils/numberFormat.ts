export type SupportedLocale = 'en' | 'fa';

let currentLocale: SupportedLocale = 'en';

export function setFormattingLocale(locale: SupportedLocale): void {
  currentLocale = locale;
}

export function getFormattingLocale(): SupportedLocale {
  return currentLocale;
}

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;

export function toPersianDigits(input: string): string {
  return input.replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export function localizeDigits(input: string, locale: SupportedLocale = currentLocale): string {
  return locale === 'fa' ? toPersianDigits(input) : input;
}

/**
 * Floors a non-negative number to the specified decimal places without ever rounding upward.
 * Adds a tiny epsilon (1e-12) only to counteract binary float representation like 0.29999999999999999 -> 0.3,
 * while strictly guaranteeing result <= value when value has more precision.
 */
export function floorToDecimals(value: number, decimals: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const factor = 10 ** decimals;
  const floored = Math.floor(value * factor + 1e-11) / factor;
  return Math.min(value, floored);
}

/**
 * Converts USD float to integer cents safely.
 */
export function toCents(usd: number): number {
  if (!Number.isFinite(usd)) return 0;
  return Math.round(usd * 100);
}

/**
 * Converts integer cents back to USD.
 */
export function fromCents(cents: number): number {
  if (!Number.isFinite(cents)) return 0;
  return Math.round(cents) / 100;
}

/**
 * Rounds USD cleanly to 2 decimal places (cents).
 */
export function roundUsd(usd: number): number {
  if (!Number.isFinite(usd)) return 0;
  return Math.round((usd + Number.EPSILON) * 100) / 100;
}

/**
 * Rounds coin quantities to 8 decimal places (satoshi-level precision).
 */
export function roundCoin(amount: number, decimals = 8): number {
  if (!Number.isFinite(amount)) return 0;
  const factor = 10 ** decimals;
  return Math.round((amount + Number.EPSILON) * factor) / factor;
}

const COMPACT_TIERS_EN = [
  { threshold: 1e33, suffix: 'Dc' },
  { threshold: 1e30, suffix: 'No' },
  { threshold: 1e27, suffix: 'Oc' },
  { threshold: 1e24, suffix: 'Sp' },
  { threshold: 1e21, suffix: 'Sx' },
  { threshold: 1e18, suffix: 'Qi' },
  { threshold: 1e15, suffix: 'Q' },
  { threshold: 1e12, suffix: 'T' },
  { threshold: 1e9, suffix: 'B' },
  { threshold: 1e6, suffix: 'M' },
  { threshold: 1e3, suffix: 'K' },
] as const;

const COMPACT_TIERS_FA = [
  { threshold: 1e33, suffix: ' دسیلیون' },
  { threshold: 1e30, suffix: ' نونیلیون' },
  { threshold: 1e27, suffix: ' اکتیلیون' },
  { threshold: 1e24, suffix: ' سپتیلیون' },
  { threshold: 1e21, suffix: ' سکستیلیون' },
  { threshold: 1e18, suffix: ' کوینتیلیون' },
  { threshold: 1e15, suffix: ' کادریلیون' },
  { threshold: 1e12, suffix: ' تریلیون' },
  { threshold: 1e9, suffix: ' میلیارد' },
  { threshold: 1e6, suffix: ' میلیون' },
  { threshold: 1e3, suffix: ' هزار' },
] as const;

/**
 * Formats arbitrarily large numbers into grouped decimal strings without scientific notation.
 */
function formatLargeGroupedInteger(absVal: number): string {
  const rounded = Math.round(absVal);
  if (rounded < 1e20) {
    return rounded.toLocaleString('en-US');
  }
  const exp = rounded.toExponential();
  const match = exp.match(/^(\d+)(?:\.(\d+))?e\+(\d+)$/i);
  if (!match) {
    return rounded.toLocaleString('en-US');
  }
  const intPart = match[1];
  const fracPart = match[2] ?? '';
  const power = Number(match[3]);
  const digits = intPart + fracPart;
  const zerosNeeded = power - fracPart.length;
  const fullDigits =
    zerosNeeded >= 0
      ? digits + '0'.repeat(zerosNeeded)
      : digits.slice(0, digits.length + zerosNeeded);
  return fullDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats an exact USD amount with grouping and no scientific notation.
 */
export function formatExactUsd(
  amount: number,
  decimals = 2,
  locale: SupportedLocale = currentLocale,
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);

  let numStr: string;
  if (abs >= 1e20) {
    numStr = formatLargeGroupedInteger(abs);
  } else {
    numStr = abs.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  const out = locale === 'fa' ? `${sign}$${numStr}` : `${sign}$${numStr}`;
  return localizeDigits(out, locale);
}

/**
 * Formats USD in a readable compact representation for large values ($125K, $2.5M, $18.7B, $3.2T, $125Q...)
 * while keeping smaller values exact ($1,250.00 or $1,250).
 */
export function formatCompactUsd(
  amount: number,
  decimals = 2,
  locale: SupportedLocale = currentLocale,
  compactThreshold = 100_000,
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);

  if (abs < compactThreshold) {
    return formatExactUsd(safe, decimals, locale);
  }

  const tiers = locale === 'fa' ? COMPACT_TIERS_FA : COMPACT_TIERS_EN;
  for (const tier of tiers) {
    if (abs >= tier.threshold) {
      const scaled = abs / tier.threshold;
      const fixed =
        scaled >= 100 ? scaled.toFixed(0) : scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
      const trimmed = fixed.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
      const out = `${sign}$${trimmed}${tier.suffix}`;
      return localizeDigits(out, locale);
    }
  }

  return formatExactUsd(safe, decimals, locale);
}

/**
 * Formats a standard USD amount: exact for normal values, compact for >= 100K unless exact requested.
 */
export function formatUsd(
  amount: number,
  decimals = 2,
  locale: SupportedLocale = currentLocale,
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (Math.abs(safe) >= 1_000_000) {
    return formatCompactUsd(safe, decimals, locale, 1_000_000);
  }
  return formatExactUsd(safe, decimals, locale);
}

/**
 * Formats a numeric quantity cleanly without scientific notation.
 */
export function formatNumber(
  value: number,
  decimals = 2,
  locale: SupportedLocale = currentLocale,
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);

  let formatted: string;
  if (abs >= 1e20) {
    formatted = formatLargeGroupedInteger(abs);
  } else if (abs > 0 && abs < 10 ** -decimals && decimals > 0) {
    formatted = abs.toFixed(Math.min(8, Math.max(decimals, 6))).replace(/0+$/, '').replace(/\.$/, '');
  } else {
    formatted = abs.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  return localizeDigits(`${sign}${formatted}`, locale);
}

/**
 * Formats compact numbers (e.g. 125K, 2.5M) without currency symbol.
 */
export function formatCompactNumber(
  value: number,
  decimals = 2,
  locale: SupportedLocale = currentLocale,
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);

  if (abs < 100_000) {
    return formatNumber(safe, decimals, locale);
  }

  const tiers = locale === 'fa' ? COMPACT_TIERS_FA : COMPACT_TIERS_EN;
  for (const tier of tiers) {
    if (abs >= tier.threshold) {
      const scaled = abs / tier.threshold;
      const fixed =
        scaled >= 100 ? scaled.toFixed(0) : scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
      const trimmed = fixed.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
      return localizeDigits(`${sign}${trimmed}${tier.suffix}`, locale);
    }
  }
  return formatNumber(safe, decimals, locale);
}

export function formatHashrate(
  hashrate: number,
  locale: SupportedLocale = currentLocale,
): string {
  const safe = Number.isFinite(hashrate) ? hashrate : 0;
  if (safe >= 1_000_000) {
    return localizeDigits(`${(safe / 1_000_000).toFixed(2)} MH/s`, locale);
  }
  if (safe >= 1000) {
    return localizeDigits(`${(safe / 1000).toFixed(2)} kH/s`, locale);
  }
  return localizeDigits(`${safe.toFixed(1)} H/s`, locale);
}

export function formatWatts(
  watts: number,
  locale: SupportedLocale = currentLocale,
): string {
  const safe = Number.isFinite(watts) ? watts : 0;
  if (Math.abs(safe) >= 1000) {
    const kw = (safe / 1000).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
    return localizeDigits(
      locale === 'fa' ? `${kw} کیلووات` : `${kw} kW`,
      locale,
    );
  }
  return localizeDigits(
    locale === 'fa'
      ? `${Math.round(safe).toLocaleString('en-US')} وات`
      : `${Math.round(safe).toLocaleString('en-US')}W`,
    locale,
  );
}
