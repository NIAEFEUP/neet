import { SLOT_MINUTES } from "../../time-window";
import type { DayInput } from "./types";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Minutes in a full day. Grid positions are minutes since local midnight. */
export const MINUTES_PER_DAY = 24 * 60;

/**
 * Parses a day column to a local-midnight `Date`.
 *
 * ISO calendar dates are parsed by hand rather than through `new Date(string)`,
 * which treats a bare `'YYYY-MM-DD'` as UTC and can therefore shift the column
 * back a day west of Greenwich. `Date` inputs keep their local calendar day and
 * drop the time, so a timestamp from the database cannot land on the wrong one.
 */
export function parseDay(value: DayInput): Date | null {
	if (value instanceof Date) {
		if (Number.isNaN(value.getTime())) return null;
		return new Date(value.getFullYear(), value.getMonth(), value.getDate());
	}

	const match = ISO_DATE.exec(value.trim());
	if (!match) return null;

	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const date = new Date(year, month - 1, day);

	if (Number.isNaN(date.getTime())) return null;
	// Reject impossible calendar dates such as 2026-02-31, which `Date` rolls over.
	if (
		date.getFullYear() !== year ||
		date.getMonth() !== month - 1 ||
		date.getDate() !== day
	) {
		return null;
	}

	return date;
}

/**
 * Normalizes the days a grid renders: valid local-midnight dates, in input
 * order, with duplicates removed so keyed `{#each}` blocks stay stable.
 */
export function normalizeDays(days: DayInput[]): Date[] {
	const seen = new Set<string>();
	const result: Date[] = [];

	for (const day of days) {
		const date = parseDay(day);
		if (!date) continue;

		const iso = formatDateISO(date);
		if (seen.has(iso)) continue;

		seen.add(iso);
		result.push(date);
	}

	return result;
}

/**
 * The row starts for a grid, in minutes since midnight, between `startMinute`
 * (inclusive) and `endMinute` (exclusive), spaced `slotMinutes` apart. Both
 * bounds are clamped to a single day; an empty or inverted range falls back to
 * one row rather than rendering nothing.
 */
export function slotsBetween(
	startMinute: number,
	endMinute: number,
	slotMinutes: number,
): number[] {
	const step = Number.isFinite(slotMinutes)
		? Math.min(MINUTES_PER_DAY, Math.max(1, Math.trunc(slotMinutes)))
		: SLOT_MINUTES;
	const start = Number.isFinite(startMinute)
		? Math.min(MINUTES_PER_DAY - step, Math.max(0, Math.trunc(startMinute)))
		: 0;
	const end = Number.isFinite(endMinute)
		? Math.min(MINUTES_PER_DAY, Math.max(start + step, Math.trunc(endMinute)))
		: MINUTES_PER_DAY;

	const count = Math.ceil((end - start) / step);
	return Array.from({ length: count }, (_, index) => start + index * step);
}

/**
 * Reads an `'HH:MM'` boundary (e.g. an event's `startTime`) as minutes since
 * midnight. Returns `null` for anything that is not a valid time, so callers
 * can fall back to their own default.
 */
export function parseTime(value?: string | null): number | null {
	if (!value) return null;

	const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
	if (!match) return null;

	const hour = Number(match[1]);
	const minute = Number(match[2]);
	if (hour === 24 && minute === 0) return MINUTES_PER_DAY;
	if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;

	return hour * 60 + minute;
}

/**
 * Whether `days` are in order with no gaps between adjacent days. Empty and
 * single-day lists are trivially consecutive.
 */
export function areConsecutiveDays(days: Date[]): boolean {
	return days.every((day, index) => {
		if (index === 0) return true;

		const previous = days[index - 1];
		const next = new Date(
			previous.getFullYear(),
			previous.getMonth(),
			previous.getDate() + 1,
		);
		return (
			day.getFullYear() === next.getFullYear() &&
			day.getMonth() === next.getMonth() &&
			day.getDate() === next.getDate()
		);
	});
}

/**
 * Formats a range of days as a short label, e.g. 'Oct 14 – 20', collapsing the
 * month when the range stays inside one. Sparse selections fall back to a day
 * count so the label never implies days that are not included.
 */
export function formatDayRange(days: Date[]): string {
	if (days.length === 0) return "";

	const first = days[0];
	const last = days[days.length - 1];
	const month = (date: Date) =>
		date.toLocaleDateString("en-US", { month: "short" });

	if (days.length === 1) {
		return `${month(first)} ${first.getDate()}`;
	}

	if (!areConsecutiveDays(days)) return `${days.length} days`;

	if (
		first.getMonth() === last.getMonth() &&
		first.getFullYear() === last.getFullYear()
	) {
		return `${month(first)} ${first.getDate()} – ${last.getDate()}`;
	}

	return `${month(first)} ${first.getDate()} – ${month(last)} ${last.getDate()}`;
}

/**
 * Whether a date is today. Accepts either a Date or an already-formatted local
 * ISO date ('YYYY-MM-DD'), which is what the grid's data attributes carry.
 */
export function isTodayDate(value: Date | string): boolean {
	const iso = typeof value === "string" ? value : formatDateISO(value);
	return iso === formatDateISO(new Date());
}

/**
 * Formats a Date to a short weekday string (e.g., 'Mon').
 */
export function formatDayShort(date: Date): string {
	return date.toLocaleDateString("en-US", { weekday: "short" });
}

/**
 * Formats a Date to day of month (e.g., '14').
 */
export function formatDayNumber(date: Date): string {
	return date.getDate().toString();
}

/**
 * Formats a Date to a full weekday and date, e.g. 'Monday, October 14'.
 */
export function formatDayLong(date: Date): string {
	return date.toLocaleDateString("en-US", {
		weekday: "long",
		month: "long",
		day: "numeric",
	});
}

/**
 * Formats a Date as a compact weekday and date, e.g. 'Wed, Nov 18'.
 */
export function formatDayCompact(date: Date): string {
	return date.toLocaleDateString("en-US", {
		weekday: "short",
		month: "short",
		day: "numeric",
	});
}

/**
 * Formats minutes since midnight to 24h display (e.g., '09:30'). The exclusive
 * end of the day is the one value that reads as '24:00'.
 */
export function formatTime(minute: number): string {
	const total = Math.min(MINUTES_PER_DAY, Math.max(0, Math.trunc(minute)));
	const hours = Math.floor(total / 60);
	const minutes = total % 60;
	return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}`;
}

/**
 * Formats a block of `slotMinutes` starting at `minute`, e.g. '09:30 – 10:00'.
 */
export function formatTimeRange(
	minute: number,
	slotMinutes = SLOT_MINUTES,
): string {
	return `${formatTime(minute)} – ${formatTime(
		Math.min(MINUTES_PER_DAY, minute + slotMinutes),
	)}`;
}

/**
 * Formats a Date to ISO date string (YYYY-MM-DD) in local time.
 */
export function formatDateISO(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
}
