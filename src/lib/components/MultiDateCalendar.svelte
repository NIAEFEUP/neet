<script lang="ts">
import {
	type DateValue,
	getDayOfWeek,
	getLocalTimeZone,
	isSameDay,
	isSameMonth,
	parseDate,
	today,
} from "@internationalized/date";
import { onDestroy, tick } from "svelte";
import { Calendar, Day as CalendarDay } from "$lib/components/ui/calendar";
import { cn } from "$lib/utils.js";

interface Props {
	/** Selected days, in the order they were picked. */
	value?: DateValue[];
	placeholder?: DateValue;
	minValue?: DateValue;
	maxDays?: number;
	onDatesTrimmed?: (dates: DateValue[]) => void;
	onInteractionStart?: () => void;
	calendarLabel?: string;
	class?: string;
}

let {
	value = $bindable([]),
	placeholder = $bindable(),
	minValue,
	maxDays = 30,
	onDatesTrimmed,
	onInteractionStart,
	calendarLabel = "Dates",
	class: className,
}: Props = $props();

type Press = {
	pointerId: number;
	anchor: DateValue;
	base: DateValue[];
	mode: "add" | "remove" | "resize";
	runStart?: DateValue;
	startX: number;
	startY: number;
	moved: boolean;
	lastKey: string;
};

let press = $state<Press | null>(null);
/** The visual selection while a drag is in flight; the real value lands on release. */
let paintPreview = $state<DateValue[] | null>(null);
/** The day currently under the brush while painting. */
let paintHoverKey = $state<string | null>(null);
/** Hover is managed here instead of with :hover so WebKit cannot leave it stuck. */
let hoveredKey = $state<string | null>(null);
let suppressClick = false;
let suppressClickTimer: ReturnType<typeof setTimeout> | undefined;

const maxSelection = $derived(Math.max(1, Math.trunc(maxDays) || 1));
const displayedDates = $derived(paintPreview ?? value);
const selectedKeys = $derived(
	new Set(displayedDates.map((date) => date.toString())),
);
const isPainting = $derived(paintPreview !== null);
const minDay = $derived(minValue ?? today(getLocalTimeZone()));

function key(date: DateValue) {
	return date.toString();
}

function isSelectable(date: DateValue) {
	return date.compare(minDay) >= 0;
}

function datesBetween(from: DateValue, to: DateValue): DateValue[] {
	const forward = from.compare(to) <= 0;
	const start = forward ? from : to;
	const end = forward ? to : from;
	const dates: DateValue[] = [];

	let current = start;
	while (current.compare(end) <= 0) {
		dates.push(current);
		current = current.add({ days: 1 });
	}

	return forward ? dates : dates.reverse();
}

function previewFor(current: Press, hover: DateValue): DateValue[] {
	const inRange = datesBetween(current.anchor, hover);

	if (current.mode === "resize" && current.runStart) {
		const runStart = current.runStart;
		const result: DateValue[] = [];
		const seen = new Set<string>();

		const add = (date: DateValue) => {
			const dateKey = key(date);
			if (seen.has(dateKey)) return;
			seen.add(dateKey);
			result.push(date);
		};

		// Follow the grabbed endpoint forward; dragging behind the run start
		// removes the run entirely. Build the resized run first so newly painted
		// days are kept when the selection is already at the cap.
		if (hover.compare(runStart) >= 0) {
			for (const date of datesBetween(runStart, hover)) {
				if (result.length >= maxSelection) break;
				if (!isSelectable(date)) continue;
				add(date);
			}
		}

		// Fill any remaining slots with the dates outside the run being resized.
		for (const date of current.base) {
			if (result.length >= maxSelection) break;
			if (date.compare(runStart) < 0 || date.compare(current.anchor) > 0) {
				add(date);
			}
		}

		return result;
	}

	if (current.mode === "remove") {
		const remove = new Set(inRange.map(key));
		return current.base.filter((date) => !remove.has(key(date)));
	}

	const result = [...current.base];
	const seen = new Set(result.map(key));

	for (const date of inRange) {
		if (result.length >= maxSelection) break;
		if (!isSelectable(date)) continue;

		const dateKey = key(date);
		if (seen.has(dateKey)) continue;

		seen.add(dateKey);
		result.push(date);
	}

	return result;
}

/**
 * Bits UI follows the last selected date when the value changes. Restore the
 * placeholder's month after that sync so clicking a leading/trailing day never
 * flips the calendar, even when no selected day belongs to the visible month.
 */
let viewRestoreToken = 0;
/** The visible view before an interaction, captured before Bits UI can move it. */
let interactionView: DateValue | undefined;
let calendarRef = $state<HTMLDivElement | null>(null);

function rememberViewBeforeInteraction() {
	onInteractionStart?.();
	interactionView = placeholder;
}

function focusedDayValue(): string | null {
	const root = calendarRef;
	const active = document.activeElement;
	if (!root || !(active instanceof HTMLElement)) return null;
	if (!root.contains(active)) return null;

	const day = active.closest<HTMLElement>("[data-bits-day]");
	if (!day || !root.contains(day)) return null;

	return day.getAttribute("data-value");
}

function focusWasLost(): boolean {
	const active = document.activeElement;
	return (
		active === null ||
		active === document.body ||
		active === document.documentElement
	);
}

function setValuePreservingView(dates: DateValue[]) {
	const view = interactionView ?? placeholder;
	interactionView = undefined;
	const focusedDay = view ? focusedDayValue() : null;
	value = dates.slice(0, maxSelection);

	const token = ++viewRestoreToken;
	if (!view) return;

	void tick().then(async () => {
		if (token !== viewRestoreToken) return;
		if (placeholder && !isSameMonth(placeholder, view)) {
			placeholder = view;
		}

		if (!focusedDay) return;
		await tick();
		if (token !== viewRestoreToken || !focusWasLost()) return;

		const day = calendarRef?.querySelector<HTMLElement>(
			`[data-bits-day][data-value="${CSS.escape(focusedDay)}"]`,
		);
		if (day && !day.hasAttribute("data-outside-visible-months")) {
			day.focus({ preventScroll: true });
			return;
		}

		// Bits UI omits outside-month cells from its arrow-key order, so restore
		// focus to an in-month cell when the focused day is outside the view.
		const fallback =
			calendarRef?.querySelector<HTMLElement>(
				"[data-bits-day][data-focused]:not([data-outside-visible-months])",
			) ??
			calendarRef?.querySelector<HTMLElement>(
				'[data-bits-day]:not([data-outside-visible-months]):not([data-disabled])[tabindex="0"]',
			);
		fallback?.focus({ preventScroll: true });
	});
}

/**
 * A run endpoint keeps all four corners round. Paint the track colour into
 * the inner half of its cell so it fills the little gaps beside the rounded
 * corners and joins the neighbouring track. A run that continues on the next
 * calendar row has no horizontal neighbour to join, so it stays clean.
 */
function cellStyleFor(date: DateValue): string | undefined {
	if (!selectedKeys.has(key(date))) return undefined;

	const runStart = !selectedKeys.has(key(date.subtract({ days: 1 })));
	const runEnd = !selectedKeys.has(key(date.add({ days: 1 })));
	const weekday = getDayOfWeek(date, "en-US", "sun");

	// Keep the accent track behind middle days. When one is hovered it grows
	// rounded corners, and this layer fills those corners with track colour.
	if (!runStart && !runEnd) {
		const radius =
			weekday === 0
				? "var(--cell-radius) 0 0 var(--cell-radius)"
				: weekday === 6
					? "0 var(--cell-radius) var(--cell-radius) 0"
					: "0";
		return `background: var(--accent); border-radius: ${radius}`;
	}

	// Single days have nothing to connect to.
	if (runStart && runEnd) return undefined;

	// A pair becomes one solid capsule; longer runs keep the lighter track.
	const pair = runStart
		? !selectedKeys.has(key(date.add({ days: 2 })))
		: !selectedKeys.has(key(date.subtract({ days: 2 })));
	const fill = pair ? "var(--primary)" : "var(--accent)";

	if (runStart && weekday !== 6) {
		return `background: linear-gradient(to right, transparent 50%, ${fill} 50%)`;
	}

	if (runEnd && weekday !== 0) {
		return `background: linear-gradient(to left, transparent 50%, ${fill} 50%)`;
	}

	return undefined;
}

function applyValue(next: DateValue[] | undefined) {
	const dates = next ?? [];

	// Clicks at the limit are stopped before they reach the calendar, but keep
	// this guard for keyboard/programmatic changes. Bits UI appends new days,
	// so truncating drops the attempted 31st day rather than an older one.
	setValuePreservingView(dates);
}

function findDayAt(x: number, y: number) {
	const element = document
		.elementFromPoint(x, y)
		?.closest<HTMLElement>("[data-bits-day]");
	if (!element) return null;

	const raw = element.getAttribute("data-value");
	if (!raw) return null;

	try {
		return {
			date: parseDate(raw),
			disabled: element.hasAttribute("data-disabled"),
		};
	} catch {
		return null;
	}
}

function handlePointerDown(event: PointerEvent) {
	if (press) return;
	if (event.pointerType === "mouse" && event.button !== 0) return;

	rememberViewBeforeInteraction();

	// A fresh press re-arms click handling after a previous drag.
	suppressClick = false;
	clearTimeout(suppressClickTimer);

	const element = (event.target as HTMLElement | null)?.closest<HTMLElement>(
		"[data-bits-day]",
	);
	if (!element || element.hasAttribute("data-disabled")) return;

	hoveredKey = null;

	const raw = element.getAttribute("data-value");
	if (!raw) return;

	let anchor: DateValue;
	try {
		anchor = parseDate(raw);
	} catch {
		return;
	}

	const alreadySelected = selectedKeys.has(key(anchor));
	const isRunEnd =
		alreadySelected && !selectedKeys.has(key(anchor.add({ days: 1 })));

	let mode: Press["mode"] = alreadySelected ? "remove" : "add";
	let runStart: DateValue | undefined;

	if (alreadySelected && isRunEnd) {
		mode = "resize";

		let start = anchor;
		while (selectedKeys.has(key(start.subtract({ days: 1 })))) {
			start = start.subtract({ days: 1 });
		}
		runStart = start;
	}

	press = {
		pointerId: event.pointerId,
		anchor,
		base: [...value],
		mode,
		runStart,
		startX: event.clientX,
		startY: event.clientY,
		moved: false,
		lastKey: key(anchor),
	};
}

function handlePointerMove(event: PointerEvent) {
	const current = press;
	if (!current || event.pointerId !== current.pointerId) return;

	if (!current.moved) {
		const dx = event.clientX - current.startX;
		const dy = event.clientY - current.startY;
		if (Math.hypot(dx, dy) < 4) return;
		current.moved = true;
	}

	// Stop the browser from starting a text selection while the pointer
	// travels across the calendar.
	event.preventDefault();

	const hit = findDayAt(event.clientX, event.clientY);
	if (!hit || hit.disabled || !isSelectable(hit.date)) {
		paintHoverKey = null;
		return;
	}

	const hoverKey = key(hit.date);
	paintHoverKey = hoverKey;

	if (hoverKey === current.lastKey && paintPreview) return;

	current.lastKey = hoverKey;
	paintPreview = previewFor(current, hit.date);
}

function handleCalendarPointerMove(event: PointerEvent) {
	if (press) return;

	const day = (event.target as HTMLElement | null)?.closest<HTMLElement>(
		"[data-bits-day]",
	);
	hoveredKey = day?.getAttribute("data-value") ?? null;
}

function handleCalendarPointerLeave() {
	hoveredKey = null;
}

function finishPress() {
	press = null;
	paintPreview = null;
	paintHoverKey = null;
}

function handlePointerUp(event: PointerEvent) {
	const current = press;
	if (!current || event.pointerId !== current.pointerId) return;

	if (current.moved && paintPreview) {
		const next = paintPreview;
		setValuePreservingView(next);

		if (onDatesTrimmed && current.mode === "resize" && current.runStart) {
			const runStart = current.runStart;
			const kept = new Set(next.map(key));
			const dropped = current.base.filter(
				(date) =>
					(date.compare(runStart) < 0 || date.compare(current.anchor) > 0) &&
					!kept.has(key(date)),
			);
			if (dropped.length > 0) onDatesTrimmed(dropped);
		}

		suppressClick = true;
		// Some browsers do not emit a click after a drag. Re-arm on a
		// timer as well so a stray click can never be swallowed later.
		suppressClickTimer = setTimeout(() => {
			suppressClick = false;
		}, 250);
	}

	finishPress();
}

function handlePointerCancel(event: PointerEvent) {
	const current = press;
	if (!current || event.pointerId !== current.pointerId) return;
	finishPress();
}

function handleClickCapture(event: MouseEvent) {
	if (suppressClick) {
		suppressClick = false;
		event.preventDefault();
		event.stopPropagation();
		return;
	}

	rememberViewBeforeInteraction();

	if (value.length < maxSelection) return;

	const day = (event.target as HTMLElement | null)?.closest<HTMLElement>(
		"[data-bits-day]",
	);
	if (
		day &&
		!day.hasAttribute("data-disabled") &&
		!day.hasAttribute("data-selected")
	) {
		event.preventDefault();
		event.stopPropagation();
	}
}

function handleKeyDownCapture() {
	rememberViewBeforeInteraction();
}

function preventSelection(event: Event) {
	event.preventDefault();
}

$effect(() => {
	const current = press;
	if (!current) return;

	const options = { passive: false } as const;
	window.addEventListener("pointermove", handlePointerMove, options);
	window.addEventListener("pointerup", handlePointerUp);
	window.addEventListener("pointercancel", handlePointerCancel);
	window.addEventListener("blur", finishPress);
	document.addEventListener("selectstart", preventSelection);

	return () => {
		window.removeEventListener("pointermove", handlePointerMove);
		window.removeEventListener("pointerup", handlePointerUp);
		window.removeEventListener("pointercancel", handlePointerCancel);
		window.removeEventListener("blur", finishPress);
		document.removeEventListener("selectstart", preventSelection);
	};
});

onDestroy(() => clearTimeout(suppressClickTimer));
</script>

<Calendar
	bind:ref={calendarRef}
	type="multiple"
	bind:value
	onValueChange={applyValue}
	bind:placeholder
	minValue={minDay}
	fixedWeeks
	cellStyle={cellStyleFor}
	{calendarLabel}
	class={cn(
		"relative w-fit touch-none",
		isPainting && "cursor-crosshair",
		className,
	)}
	data-painting={isPainting ? "" : undefined}
	onpointerdown={handlePointerDown}
	onpointermove={handleCalendarPointerMove}
	onpointerleave={handleCalendarPointerLeave}
	onclickcapture={handleClickCapture}
	onkeydowncapture={handleKeyDownCapture}
>
	{#snippet day({ day })}
		{@const selected = selectedKeys.has(key(day))}
		{@const previousSelected = selectedKeys.has(key(day.subtract({ days: 1 })))}
		{@const nextSelected = selectedKeys.has(key(day.add({ days: 1 })))}
		{@const runStart = selected && !previousSelected}
		{@const runEnd = selected && !nextSelected}
		{@const weekday = getDayOfWeek(day, "en-US", "sun")}
		{@const endpoint = selected && (runStart || runEnd)}
		{@const shape =
			!selected || endpoint
				? "rounded-(--cell-radius)"
				: weekday === 0
					? "rounded-s-(--cell-radius)"
					: weekday === 6
						? "rounded-e-(--cell-radius)"
						: "rounded-none"}
		{@const previewSelected = selected && !value.some((date) => isSameDay(date, day))}
		<CalendarDay
			data-preview-selected={previewSelected ? "" : undefined}
			data-hovered={hoveredKey === key(day) ? "" : undefined}
			data-paint-hover={paintHoverKey === key(day) ? "" : undefined}
			data-endpoint={endpoint ? "" : undefined}
			managedHover
			style={selected
				? `--today-gap: ${endpoint ? "var(--primary)" : "var(--accent)"}`
				: undefined}
			class={cn(
				isPainting
					? "cursor-crosshair"
					: runEnd
						? "cursor-ew-resize"
						: "cursor-pointer",
				shape,
				endpoint
					? "bg-primary text-primary-foreground hover:text-primary-foreground"
					: selected
						? "bg-accent text-accent-foreground"
						: undefined,
			)}
		/>
	{/snippet}
</Calendar>
