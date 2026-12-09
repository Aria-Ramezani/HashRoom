import { TIME_CONFIG } from '../data/balance';
import type { GameTimeState } from '../types/game';

export interface CalendarDate {
  day: number;
  month: number;
  year: number;
}

export interface TimeAdvanceResult {
  time: GameTimeState;
  hourChanged: boolean;
  dayChanged: boolean;
  monthChanged: boolean;
  yearChanged: boolean;
}

const pad2 = (value: number): string => String(value).padStart(2, '0');

/**
 * Advances a GameTimeState by one 10-minute simulation step.
 */
export function advanceTimeBy10Minutes(current: GameTimeState): TimeAdvanceResult {
  let minute = current.minute + 10;
  let hour = current.hour;
  let day = current.day;
  let month = current.month;
  let year = current.year;

  let hourChanged = false;
  let dayChanged = false;
  let monthChanged = false;
  let yearChanged = false;

  if (minute >= 60) {
    minute -= 60;
    hour += 1;
    hourChanged = true;
  }

  if (hour >= 24) {
    hour -= 24;
    day += 1;
    dayChanged = true;
  }

  if (day > TIME_CONFIG.daysPerMonth) {
    day = 1;
    month += 1;
    monthChanged = true;
  }

  if (month > TIME_CONFIG.monthsPerYear) {
    month = 1;
    year += 1;
    yearChanged = true;
  }

  return {
    time: {
      minute,
      hour,
      day,
      month,
      year,
      totalMinutes: current.totalMinutes + 10,
      speed: current.speed,
    },
    hourChanged,
    dayChanged,
    monthChanged,
    yearChanged,
  };
}

/**
 * Formats date and time as "Day 01, Month 01, Year 1 | 08:30".
 */
export function formatGameDateTime(time: GameTimeState): string {
  return `${formatDateLabel(time)} | ${pad2(time.hour)}:${pad2(time.minute)}`;
}

/**
 * Formats calendar date as "Day 01, Month 01, Year 1".
 */
export function formatDateLabel(date: CalendarDate): string {
  return `Day ${pad2(date.day)}, Month ${pad2(date.month)}, Year ${date.year}`;
}

/**
 * Compares two calendar dates. Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareGameDates(a: CalendarDate, b: CalendarDate): number {
  if (a.year !== b.year) return a.year < b.year ? -1 : 1;
  if (a.month !== b.month) return a.month < b.month ? -1 : 1;
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  return 0;
}

/**
 * Adds a number of in-game days to a calendar date, wrapping months and years.
 */
export function addDaysToDate(date: CalendarDate, daysToAdd: number): CalendarDate {
  let day = date.day + daysToAdd;
  let month = date.month;
  let year = date.year;

  while (day > TIME_CONFIG.daysPerMonth) {
    day -= TIME_CONFIG.daysPerMonth;
    month += 1;
    if (month > TIME_CONFIG.monthsPerYear) {
      month = 1;
      year += 1;
    }
  }

  return { day, month, year };
}
