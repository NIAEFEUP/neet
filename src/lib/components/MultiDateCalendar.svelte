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
import { onDestroy } from "svelte";
import { Calendar, Day as CalendarDay } from "$lib/components/ui/calendar";
import { cn } from "$lib/utils.js";

interface Props {
	/** Selected days, in the order they were picked. */
	value?: DateValue[];
	placeholder?: DateValue;
	minValue?: DateValue;
	maxDays?: number;
	calendarLabel?: string;
	class?: string;
}

let {
	value = $bindable([]),
	placeholder = $bindable(),
	minValue,
	maxDays = 30,
	calendarLabel = "Dates",
	class: className,
}: Props = $props();

type Press = {
	pointerId: number;
	anchor: DateValue;
	base: DateValue[];
	mode: "add" | "remove";
	startX: number;
	startY: number;
	moved: boolean;
	lastKey: string;
};

let press = $state<Press | null>(null);
/** The visual selection while a drag is in flight; the real value lands on release. */
let paintPreview = $state<DateValue[] | null>(null);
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
 * Bits UI follows the last selected date when the value changes. Keep the
 * visible month in place by putting days from the current view last, so
 * clicking a leading/trailing day never flips the calendar to another month.
 */
function orderForViewport(dates: DateValue[]): DateValue[] {
	const view = placeholder;
	if (!view || dates.length === 0) return dates;

	const last = dates[dates.length - 1];
	if (isSameMonth(last, view)) return dates;

	let fallbackIndex = -1;
	for (let index = dates.length - 1; index >= 0; index -= 1) {
		if (isSameMonth(dates[index], view)) {
			fallbackIndex = index;
			break;
		}
	}

	if (fallbackIndex === -1) return dates;

	const ordered = [...dates];
	const [fallback] = ordered.splice(fallbackIndex, 1);
	ordered.push(fallback);
	return ordered;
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

	// Single days and middle track days have nothing to connect here.
	if (runStart === runEnd) return undefined;

	const weekday = getDayOfWeek(date, "en-US", "sun");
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
	value = orderForViewport(dates.slice(0, maxSelection));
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

	// A fresh press re-arms click handling after a previous drag.
	suppressClick = false;
	clearTimeout(suppressClickTimer);

	const element = (event.target as HTMLElement | null)?.closest<HTMLElement>(
		"[data-bits-day]",
	);
	if (!element || element.hasAttribute("data-disabled")) return;

	const raw = element.getAttribute("data-value");
	if (!raw) return;

	let anchor: DateValue;
	try {
		anchor = parseDate(raw);
	} catch {
		return;
	}

	const alreadySelected = value.some((date) => isSameDay(date, anchor));

	press = {
		pointerId: event.pointerId,
		anchor,
		base: [...value],
		mode: alreadySelected ? "remove" : "add",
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
	if (!hit || hit.disabled || !isSelectable(hit.date)) return;

	const hoverKey = key(hit.date);
	if (hoverKey === current.lastKey && paintPreview) return;

	current.lastKey = hoverKey;
	paintPreview = previewFor(current, hit.date);
}

function finishPress() {
	press = null;
	paintPreview = null;
}

function handlePointerUp(event: PointerEvent) {
	const current = press;
	if (!current || event.pointerId !== current.pointerId) return;

	if (current.moved && paintPreview) {
		value = orderForViewport(paintPreview.slice(0, maxSelection));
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
	onclickcapture={handleClickCapture}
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
			style={selected
				? `--today-gap: ${endpoint ? "var(--primary)" : "var(--accent)"}`
				: undefined}
			class={cn(
				isPainting ? "cursor-crosshair" : "cursor-pointer",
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
