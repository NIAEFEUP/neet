/**
 * The working-day default used by a fresh create form and the picker's Reset,
 * in minutes since midnight (09:00 – 17:00).
 */
export const DEFAULT_TIME_WINDOW = [9 * 60, 17 * 60] as const;

/**
 * Every event is scheduled in half-hour slots. One-hour blocks are just two
 * adjacent slots, so there is no per-event interval to configure.
 */
export const SLOT_MINUTES = 30;
