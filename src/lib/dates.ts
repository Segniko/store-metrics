import { DatePresetKey, DateRange } from "./types";

/**
 * Anchor reference date for the Store Order History dataset (May–October 2025).
 * Monday, 27 Oct 2025 is the start of "this week".
 */
export const DATASET_MIN_DATE = "2025-05-01";
export const DATASET_MAX_DATE = "2025-10-27";
export const REFERENCE_TODAY = "2025-10-27";

export const DATE_PRESETS: Record<
  Exclude<DatePresetKey, "custom">,
  { label: string; startDate: string; endDate: string; description: string }
> = {
  this_week: {
    label: "This Week",
    startDate: "2025-10-27",
    endDate: "2025-10-27",
    description: "Week starting Mon, Oct 27, 2025 (up to Oct 27)",
  },
  last_week: {
    label: "Last Week",
    startDate: "2025-10-20",
    endDate: "2025-10-26",
    description: "Oct 20 – Oct 26, 2025",
  },
  this_month: {
    label: "This Month",
    startDate: "2025-10-01",
    endDate: "2025-10-27",
    description: "Oct 1 – Oct 27, 2025",
  },
  last_month: {
    label: "Last Month",
    startDate: "2025-09-01",
    endDate: "2025-09-30",
    description: "Sep 1 – Sep 30, 2025",
  },
  all_time: {
    label: "May – Oct 2025",
    startDate: DATASET_MIN_DATE,
    endDate: DATASET_MAX_DATE,
    description: "Full store history (May 1 – Oct 27, 2025)",
  },
};

export function isValidIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function isDateInRange(
  date: string | null | undefined,
  startDate: string,
  endDate: string
): boolean {
  if (!date) return false;
  return date >= startDate && date <= endDate;
}

export function resolveDatePreset(
  preset: DatePresetKey,
  customStart?: string,
  customEnd?: string
): DateRange {
  if (preset !== "custom") {
    const config = DATE_PRESETS[preset];
    return {
      preset,
      label: config.label,
      startDate: config.startDate,
      endDate: config.endDate,
    };
  }

  const startDate =
    customStart && isValidIsoDate(customStart) ? customStart : DATASET_MIN_DATE;
  const endDate =
    customEnd && isValidIsoDate(customEnd) ? customEnd : DATASET_MAX_DATE;

  const [normalizedStart, normalizedEnd] =
    startDate <= endDate ? [startDate, endDate] : [endDate, startDate];

  return {
    preset: "custom",
    label: `${formatShortDate(normalizedStart)} – ${formatShortDate(normalizedEnd)}`,
    startDate: normalizedStart,
    endDate: normalizedEnd,
  };
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function formatShortDate(isoDate: string): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
}

export function formatBucketLabel(bucket: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(bucket)) {
    const [, m, d] = bucket.split("-").map(Number);
    return `${MONTH_NAMES[m - 1]} ${d}`;
  }
  if (/^\d{4}-\d{2}$/.test(bucket)) {
    const [y, m] = bucket.split("-").map(Number);
    return `${MONTH_NAMES[m - 1]} ${y}`;
  }
  return bucket;
}

export function daysBetweenInclusive(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const end = new Date(`${endDate}T00:00:00Z`).getTime();
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

/**
 * Infers a DateRange from natural-language merchant phrasing (e.g., "this week",
 * "last week", "this month", "September", "May to October") while falling back
 * to the currently selected dashboard range.
 */
export function detectDateRangeFromQuestion(
  question: string,
  fallbackRange?: DateRange
): DateRange {
  const q = question.toLowerCase();

  if (/\bthis week\b|\boct(ober)?\s*27\b/.test(q)) {
    return resolveDatePreset("this_week");
  }
  if (/\blast week\b|\bprevious week\b|\boct(ober)?\s*20\b/.test(q)) {
    return resolveDatePreset("last_week");
  }
  if (/\bthis month\b/.test(q)) {
    return resolveDatePreset("this_month");
  }
  if (/\blast month\b|\bprevious month\b/.test(q)) {
    return resolveDatePreset("last_month");
  }
  if (
    /\ball[\s-]*time\b|\bentire\b|\bmay\s*(to|-|through)\s*oct/.test(q) ||
    /\boverall\b|\bfull\s+history\b/.test(q)
  ) {
    return resolveDatePreset("all_time");
  }

  const monthMap: Array<{ pattern: RegExp; start: string; end: string; label: string }> = [
    { pattern: /\bmay\b/, start: "2025-05-01", end: "2025-05-31", label: "May 2025" },
    { pattern: /\bjune?\b/, start: "2025-06-01", end: "2025-06-30", label: "June 2025" },
    { pattern: /\bjuly?\b/, start: "2025-07-01", end: "2025-07-31", label: "July 2025" },
    { pattern: /\baug(ust)?\b/, start: "2025-08-01", end: "2025-08-31", label: "August 2025" },
    { pattern: /\bsep(tember)?\b/, start: "2025-09-01", end: "2025-09-30", label: "September 2025" },
    { pattern: /\boct(ober)?\b/, start: "2025-10-01", end: "2025-10-27", label: "October 2025 (Oct 1–27)" },
  ];

  for (const m of monthMap) {
    if (m.pattern.test(q)) {
      return {
        preset: "custom",
        label: m.label,
        startDate: m.start,
        endDate: m.end,
      };
    }
  }

  return fallbackRange ?? resolveDatePreset("this_month");
}
