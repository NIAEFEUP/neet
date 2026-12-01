/**
 * A day column. Pass a local `Date`, or an ISO calendar date (`'YYYY-MM-DD'`).
 * Strings are preferred when the data comes from the server: they carry no
 * timezone, so the column always shows the date the organizer picked.
 */
export type DayInput = Date | string;

export interface CellCoord {
	dayIndex: number;
	/** Start of the slot, in minutes since midnight. */
	minute: number;
}

export type CellKey = string;

/**
 * How a guest can make a block: a plain yes, or if they are needed. Mirrors the
 * database `AvailabilityStatus` enum (`yes` / `if_need_be`).
 */
export type CellMode = "yes" | "maybe";

export type CellVisualState =
	| "idle"
	/** Held down, before a long-press has been confirmed into a drag. */
	| "pressing"
	/** The drag is applying the current brush. */
	| "active-yes"
	| "active-maybe"
	/** The drag is clearing a block that is already entirely in the brush. */
	| "active-clearing"
	| "yes"
	| "maybe";

export type SelectedCells = Record<CellKey, CellMode>;

/** One guest's public response, with their hours expanded to editable cells. */
export interface PublicResponse {
	id: string;
	name: string;
	selected: SelectedCells;
}

/** How many guests picked each mode for a slot. */
export interface HeatCell {
	yes: number;
	maybe: number;
}

export type HeatmapCounts = Record<CellKey, HeatCell>;

/**
 * One selectable slot on a single day. Hover and click are slot-granular, so
 * each slot keeps its own answer set instead of merging with identical
 * neighbours. Used to draw the selected outline and drive the status sidebar.
 * Times are minutes since midnight; the end is exclusive.
 */
export interface SlotBlock {
	dayIndex: number;
	day: Date;
	startMinute: number;
	endMinute: number;
	key: string;
	yesIds: string[];
	maybeIds: string[];
}
