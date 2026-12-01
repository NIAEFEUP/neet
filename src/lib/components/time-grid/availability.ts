import { Temporal } from "temporal-polyfill";
import { MINUTES_PER_DAY } from "./date-utils";
import { cellKey, parseCellKey } from "./grid-utils";
import type { CellMode, SelectedCells } from "./types";

/** The values stored in the database, mirroring the contract enum. */
export type AvailabilityStatus = "yes" | "if_need_be";

export interface AvailabilityBlock {
	startTime: Temporal.Instant;
	endTime: Temporal.Instant;
	status: AvailabilityStatus;
}

/** A block as read back from the ORM, where the status is just a string. */
export interface StoredAvailabilityBlock {
	startTime: Temporal.Instant;
	endTime: Temporal.Instant;
	status: string;
}

const MODE_TO_STATUS: Record<CellMode, AvailabilityStatus> = {
	yes: "yes",
	maybe: "if_need_be",
};

const STATUS_TO_MODE: Record<AvailabilityStatus, CellMode> = {
	yes: "yes",
	if_need_be: "maybe",
};

export function isCellMode(value: unknown): value is CellMode {
	return value === "yes" || value === "maybe";
}

export function modeToStatus(mode: CellMode): AvailabilityStatus {
	return MODE_TO_STATUS[mode];
}

export function statusToMode(status: string): CellMode | null {
	return STATUS_TO_MODE[status as AvailabilityStatus] ?? null;
}

function instantAt(
	date: string,
	minute: number,
	timeZone: string,
): Temporal.Instant {
	const plainDate = Temporal.PlainDate.from(date).add({
		days: Math.floor(minute / MINUTES_PER_DAY),
	});
	const minuteOfDay = minute % MINUTES_PER_DAY;

	return plainDate
		.toZonedDateTime({
			timeZone,
			plainTime: Temporal.PlainTime.from({
				hour: Math.floor(minuteOfDay / 60),
				minute: minuteOfDay % 60,
			}),
		})
		.toInstant();
}

/**
 * Collapses the per-slot cells into the contiguous ranges the database stores,
 * in the event's timezone. Two modes are never merged into one range, and a
 * run that crosses midnight becomes two ranges because the date changes.
 */
export function selectedToAvailability(
	selected: SelectedCells,
	timeZone: string,
	slotMinutes: number,
): AvailabilityBlock[] {
	const step = Math.max(1, slotMinutes);

	// Group slot starts by day and mode first, so grouping consecutive slots is
	// a simple scan.
	const days = new Map<string, Map<CellMode, number[]>>();

	for (const [key, mode] of Object.entries(selected)) {
		const parsed = parseCellKey(key);
		if (!parsed || !isCellMode(mode)) continue;

		let byMode = days.get(parsed.date);
		if (!byMode) {
			byMode = new Map();
			days.set(parsed.date, byMode);
		}

		const minutes = byMode.get(mode) ?? [];
		minutes.push(parsed.minute);
		byMode.set(mode, minutes);
	}

	const blocks: AvailabilityBlock[] = [];

	for (const [date, byMode] of days) {
		for (const [mode, minutes] of byMode) {
			const unique = [...new Set(minutes)].sort((a, b) => a - b);
			let start = unique[0];
			let previous = unique[0];

			for (let i = 1; i < unique.length; i++) {
				const minute = unique[i];
				if (minute === previous + step) {
					previous = minute;
					continue;
				}

				blocks.push({
					startTime: instantAt(date, start, timeZone),
					endTime: instantAt(date, previous + step, timeZone),
					status: modeToStatus(mode),
				});
				start = minute;
				previous = minute;
			}

			blocks.push({
				startTime: instantAt(date, start, timeZone),
				endTime: instantAt(date, previous + step, timeZone),
				status: modeToStatus(mode),
			});
		}
	}

	return blocks;
}

/**
 * Expands stored ranges back into editable slot cells. Walks absolute time so
 * a range that crosses midnight (or a DST boundary) still lands on the wall
 * clock the grid shows.
 */
export function availabilityToSelected(
	blocks: StoredAvailabilityBlock[],
	timeZone: string,
	slotMinutes: number,
): SelectedCells {
	const selected: SelectedCells = {};
	const step = Math.max(1, slotMinutes);

	for (const block of blocks) {
		const mode = statusToMode(block.status);
		if (!mode) continue;

		let cursor = block.startTime.toZonedDateTimeISO(timeZone);
		const end = block.endTime.toZonedDateTimeISO(timeZone);

		while (Temporal.ZonedDateTime.compare(cursor, end) < 0) {
			selected[
				cellKey(
					cursor.toPlainDate().toString(),
					cursor.hour * 60 + cursor.minute,
				)
			] = mode;
			cursor = cursor.add({ minutes: step });
		}
	}

	return selected;
}

/**
 * Parses the hidden form field the grid writes. Returns `null` for anything
 * that is not a plain object of `CellKey -> CellMode` pairs.
 */
export function parseSelectedCells(
	raw: FormDataEntryValue | null,
): SelectedCells | null {
	if (typeof raw !== "string" || raw.trim() === "") return null;

	try {
		const value: unknown = JSON.parse(raw);
		if (!value || typeof value !== "object" || Array.isArray(value)) {
			return null;
		}

		const selected: SelectedCells = {};
		for (const [key, mode] of Object.entries(value)) {
			if (!isCellMode(mode) || !parseCellKey(key)) return null;
			selected[key] = mode;
		}

		return selected;
	} catch {
		return null;
	}
}

/**
 * Rejects cells that fall outside the event's dates, daily bounds or slot grid,
 * so a tampered form cannot write availability for a day or time the organizer
 * never offered.
 */
export function validateSelectedCells(
	selected: SelectedCells,
	dates: string[],
	startMinute: number,
	endMinute: number,
	slotMinutes: number,
): string | null {
	const allowedDates = new Set(dates);
	const step = Math.max(1, slotMinutes);

	for (const key of Object.keys(selected)) {
		const parsed = parseCellKey(key);
		if (!parsed) return "That time selection could not be read.";
		if (!allowedDates.has(parsed.date)) {
			return "That selection includes a day this event does not cover.";
		}
		if (parsed.minute < startMinute || parsed.minute >= endMinute) {
			return "That selection includes a time outside the event's daily hours.";
		}
		if ((parsed.minute - startMinute) % step !== 0) {
			return "That selection does not line up with the event's time slots.";
		}
	}

	return null;
}
