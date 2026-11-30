<script lang="ts">
import { Button } from "$lib/components/ui/button";
import { hapticTap, hapticTick } from "$lib/haptics";
import { cn } from "$lib/utils.js";
import { DEFAULT_TIME_WINDOW } from "../time-window";
import { formatHour } from "./time-grid/date-utils";

interface Props {
	/** `[start, end]` hour boundaries, 24h. The end hour is exclusive. */
	value?: number[];
	showHeader?: boolean;
	/** Set false for a comparison copy that should not submit its own fields. */
	submit?: boolean;
	class?: string;
}

let {
	value = $bindable([...DEFAULT_TIME_WINDOW]),
	showHeader = true,
	submit = true,
	class: className,
}: Props = $props();

const MAX_HOUR = 24;
const TRACK_INSET = 6;
const EDGE_PX = 30;
/** Below this width the block splits into two halves: resize start / resize end. */
const SMALL_BLOCK_PX = 20;
const AXIS_LABELS = [0, 6, 12, 18, 24];

const MOVE_PINCH_WIDTH = 64;
const MOVE_PINCH_DEPTH = 2;

/**
 * Asymptotic visual overshoot, in hours. The preview approaches these limits
 * but never reaches them, so a drag never hits a hard wall.
 */
const MOVE_RUBBER_BAND = 0.6;
const RESIZE_RUBBER_BAND = 0.8;
/** How far a 1h window can visibly compress while the committed min stays 1h. */
const INNER_RUBBER_BAND = 0.5;
/** Initial fraction of the pointer's overshoot that the preview follows. */
const RUBBER_BAND_FACTOR = 0.55;

let start = $derived(value[0] ?? 0);
let end = $derived(value[1] ?? MAX_HOUR);
let isWholeDay = $derived(start <= 0 && end >= MAX_HOUR);
let isDefaultWindow = $derived(
	start === DEFAULT_TIME_WINDOW[0] && end === DEFAULT_TIME_WINDOW[1],
);

/**
 * The block follows the pointer at a fractional hour while a drag is in
 * flight, then settles onto the nearest whole hour on release. The committed
 * value stays on whole hours, so the labels and the form never show a time the
 * event model cannot represent.
 */
type Preview = { start: number; end: number };
let preview = $state<Preview | null>(null);

let shownStart = $derived(preview?.start ?? start);
let shownEnd = $derived(preview?.end ?? end);
let shownDuration = $derived(shownEnd - shownStart);
let shownIsWholeDay = $derived(
	shownStart <= 0.001 && shownEnd >= MAX_HOUR - 0.001,
);
let isTightWindow = $derived(shownDuration <= 2);

let trackEl = $state<HTMLElement | null>(null);
let blockEl = $state<HTMLElement | null>(null);

function trackAttachment(node: HTMLElement) {
	trackEl = node;
	return () => {
		trackEl = null;
	};
}

function blockAttachment(node: HTMLElement) {
	blockEl = node;
	return () => {
		blockEl = null;
	};
}

function clamp(hour: number, min: number, max: number) {
	return Math.min(max, Math.max(min, hour));
}

/**
 * Apple's rubber-band curve: the preview follows the pointer at first, then
 * approaches `limit` asymptotically. It never returns a hard edge, so a drag
 * past a bound can always give a little more.
 */
function rubberBand(overshoot: number, limit: number) {
	const distance = Math.max(0, overshoot);
	return (
		(distance * limit * RUBBER_BAND_FACTOR) /
		(limit + RUBBER_BAND_FACTOR * distance)
	);
}

function rubberBandClamp(
	value: number,
	min: number,
	max: number,
	limit: number,
) {
	if (value < min) return min - rubberBand(min - value, limit);
	if (value > max) return max + rubberBand(value - max, limit);
	return value;
}

function setWindow(nextStart: number, nextEnd: number, withHaptic = false) {
	const safeStart = clamp(Math.round(nextStart), 0, MAX_HOUR - 1);
	const safeEnd = clamp(Math.round(nextEnd), safeStart + 1, MAX_HOUR);

	if (safeStart !== start || safeEnd !== end) {
		value = [safeStart, safeEnd];
		if (withHaptic) hapticTick();
	}
}

let blockLeft = $derived(
	`calc(${TRACK_INSET}px + (100% - ${TRACK_INSET * 2}px) * ${shownStart / MAX_HOUR})`,
);
let blockWidth = $derived(
	`calc((100% - ${TRACK_INSET * 2}px) * ${shownDuration / MAX_HOUR})`,
);
/**
 * The rail follows the pill's full overshoot so the pill keeps its resting
 * inset on every side. The extension uses the same rubber-band preview as the
 * pill, so it also eases to a stop instead of hitting a wall.
 */
let railLeft = $derived(
	`calc(0px - (100% - ${TRACK_INSET * 2}px) * ${Math.max(0, -shownStart) / MAX_HOUR})`,
);
let railRight = $derived(
	`calc(0px - (100% - ${TRACK_INSET * 2}px) * ${Math.max(0, shownEnd - MAX_HOUR) / MAX_HOUR})`,
);

type Mode = "move" | "start" | "end";

type Drag = {
	pointerId: number;
	mode: Mode;
	startX: number;
	startY: number;
	startHour: number;
	endHour: number;
	usableWidth: number;
	moved: boolean;
};

let drag = $state<Drag | null>(null);

/**
 * Safari ignores `user-select: none` once a drag leaves the track and starts
 * selecting the nearest text instead. Cancel every selection attempt from the
 * moment the pointer goes down until it is released.
 */
$effect(() => {
	if (!drag) return;

	const cancelSelection = (event: Event) => event.preventDefault();
	document.addEventListener("selectstart", cancelSelection);
	return () => document.removeEventListener("selectstart", cancelSelection);
});

/** The point the block pinches toward while pressed. */
let squeezeOrigin = $state("50% 50%");
/** The whole-window pinch follows the point where the block was picked up. */
let pinchLeft = $state("50%");
let pinchWidth = $state(MOVE_PINCH_WIDTH);
let pinchDepth = $state(MOVE_PINCH_DEPTH);

/** A full-day window cannot move, but it can still stretch elastically. */
let isWholeDayStretch = $derived(isWholeDay && drag?.mode === "move");

/**
 * 0 while the drag is free, approaching 1 as the rubber band saturates.
 * The pressed scale eases back to its resting size with it, so the pill looks
 * like it does at rest once it can no longer move.
 */
let dragResistance = $derived.by(() => {
	const current = drag;
	if (!current || !preview) return 0;

	let overshoot = 0;
	let limit = 1;

	if (current.mode === "move") {
		const maxStart = MAX_HOUR - (current.endHour - current.startHour);
		overshoot = Math.max(
			0,
			-shownStart,
			shownStart - maxStart,
			shownEnd - MAX_HOUR,
		);
		limit = MOVE_RUBBER_BAND;
	} else if (current.mode === "start") {
		const outer = Math.max(0, -shownStart);
		const inner = Math.max(0, shownStart - (current.endHour - 1));
		overshoot = Math.max(outer, inner);
		limit = outer > 0 ? RESIZE_RUBBER_BAND : INNER_RUBBER_BAND;
	} else {
		const outer = Math.max(0, shownEnd - MAX_HOUR);
		const inner = Math.max(0, current.startHour + 1 - shownEnd);
		overshoot = Math.max(outer, inner);
		limit = outer > 0 ? RESIZE_RUBBER_BAND : INNER_RUBBER_BAND;
	}

	return clamp(overshoot / limit, 0, 1);
});

let dragScale = $derived(
	drag
		? `${0.985 + 0.015 * dragResistance} ${0.92 + 0.08 * dragResistance}`
		: undefined,
);

function usableWidth() {
	const track = trackEl;
	if (!track) return 0;
	return Math.max(0, track.getBoundingClientRect().width - TRACK_INSET * 2);
}

function hourAt(clientX: number) {
	const track = trackEl;
	if (!track) return start;

	const rect = track.getBoundingClientRect();
	const usable = rect.width - TRACK_INSET * 2;
	if (usable <= 0) return start;

	const x = clientX - rect.left - TRACK_INSET;
	return clamp(Math.round((x / usable) * MAX_HOUR), 0, MAX_HOUR);
}

function beginBlockDrag(event: PointerEvent) {
	if (event.pointerType === "mouse" && event.button !== 0) return;

	const block = blockEl;
	const width = usableWidth();
	if (!block || width === 0) return;

	// The block sits on top of the track: its gesture must not also count as
	// a track click.
	event.stopPropagation();
	// Suppress the native text-selection drag that would otherwise start once
	// the pointer overshoots the track into selectable content.
	event.preventDefault();
	hapticTap();

	const rect = block.getBoundingClientRect();
	const x = event.clientX - rect.left;
	const edge =
		rect.width < SMALL_BLOCK_PX
			? rect.width / 2
			: Math.min(EDGE_PX, rect.width / 3);
	const mode: Mode =
		x <= edge ? "start" : x >= rect.width - edge ? "end" : "move";
	const grabPercent = clamp((x / rect.width) * 100, 0, 100);

	if (mode === "move") {
		pinchLeft = `${grabPercent}%`;
		pinchWidth = Math.min(MOVE_PINCH_WIDTH, 2 * Math.min(x, rect.width - x));
		pinchDepth = MOVE_PINCH_DEPTH;
	}

	squeezeOrigin =
		mode === "start"
			? "0% 50%"
			: mode === "end"
				? "100% 50%"
				: `${grabPercent}% 50%`;

	preview = { start, end };
	drag = {
		pointerId: event.pointerId,
		mode,
		startX: event.clientX,
		startY: event.clientY,
		startHour: start,
		endHour: end,
		usableWidth: width,
		moved: false,
	};

	if (mode !== "move") {
		const grip = block.querySelector<HTMLElement>(
			mode === "start" ? ".grip-bar-start" : ".grip-bar-end",
		);
		grip?.focus({ preventScroll: true });
	}

	try {
		block.setPointerCapture(event.pointerId);
	} catch {
		// Capture can fail for a pointer that is already gone; the drag still
		// works while the pointer stays over the block.
	}
}

function moveBlockDrag(event: PointerEvent) {
	const current = drag;
	if (!current || current.pointerId !== event.pointerId) return;

	const deltaX = event.clientX - current.startX;
	const deltaY = event.clientY - current.startY;

	if (!current.moved) {
		if (Math.abs(deltaX) < 3 && Math.abs(deltaY) < 3) return;

		// A mostly vertical gesture belongs to the page, not the block.
		if (Math.abs(deltaY) > Math.abs(deltaX)) {
			finishBlockDrag(event);
			return;
		}

		current.moved = true;
	}

	const deltaHours = (deltaX / current.usableWidth) * MAX_HOUR;

	if (current.mode === "move") {
		const width = current.endHour - current.startHour;

		// A full-day window cannot move, but dragging it should still stretch
		// against the day boundary instead of doing nothing.
		if (width >= MAX_HOUR) {
			const stretch = rubberBand(Math.abs(deltaHours), MOVE_RUBBER_BAND);

			preview =
				deltaHours < 0
					? { start: -stretch, end: MAX_HOUR }
					: { start: 0, end: MAX_HOUR + stretch };
			return;
		}

		const rawStart = current.startHour + deltaHours;
		const shown = rubberBandClamp(
			rawStart,
			0,
			MAX_HOUR - width,
			MOVE_RUBBER_BAND,
		);

		preview = { start: shown, end: shown + width };

		// Keep the window's length while it is clamped: clamping the rounded
		// start and adding the original width avoids shrinking it against an edge.
		const nextStart = clamp(Math.round(rawStart), 0, MAX_HOUR - width);
		setWindow(nextStart, nextStart + width, true);
	} else if (current.mode === "start") {
		const rawStart = current.startHour + deltaHours;
		const maxStart = current.endHour - 1;
		let shown = rawStart;

		if (rawStart < 0) {
			shown = -rubberBand(-rawStart, RESIZE_RUBBER_BAND);
		} else if (rawStart > maxStart) {
			shown = maxStart + rubberBand(rawStart - maxStart, INNER_RUBBER_BAND);
		}

		preview = { start: shown, end: current.endHour };
		// Keep the opposite edge fixed: an overdragged start must not push the
		// committed end forward and turn the gesture into a range shift.
		setWindow(Math.min(rawStart, current.endHour - 1), current.endHour, true);
	} else {
		const rawEnd = current.endHour + deltaHours;
		const minEnd = current.startHour + 1;
		let shown = rawEnd;

		if (rawEnd > MAX_HOUR) {
			shown = MAX_HOUR + rubberBand(rawEnd - MAX_HOUR, RESIZE_RUBBER_BAND);
		} else if (rawEnd < minEnd) {
			shown = minEnd - rubberBand(minEnd - rawEnd, INNER_RUBBER_BAND);
		}

		preview = { start: current.startHour, end: shown };
		// Same for the end edge: clamp against the start instead of moving it.
		setWindow(current.startHour, Math.max(rawEnd, current.startHour + 1), true);
	}
}

function finishBlockDrag(event?: PointerEvent) {
	const current = drag;
	if (!current) return;

	if (event) {
		// A fast release can arrive without a final pointermove. Fold that last
		// position in before switching back to the snapped window.
		if (current.moved && event.type === "pointerup") {
			moveBlockDrag(event);
		}

		const block = event.currentTarget as HTMLElement | null;
		if (block?.hasPointerCapture(current.pointerId)) {
			block.releasePointerCapture(current.pointerId);
		}
	}

	drag = null;
	preview = null;
}

function handleTrackPointerDown(event: PointerEvent) {
	if (event.pointerType === "mouse" && event.button !== 0) return;

	// A press that slides off the rail is still a click-jump, not a selection.
	event.preventDefault();

	const hour = hourAt(event.clientX);
	const midpoint = (start + end) / 2;

	if (hour < midpoint) {
		setWindow(Math.min(hour, end - 1), end, true);
	} else {
		setWindow(start, Math.max(hour, start + 1), true);
	}
}

function moveStart(to: number) {
	setWindow(clamp(to, 0, end - 1), end);
}

function moveEnd(to: number) {
	setWindow(start, clamp(to, start + 1, MAX_HOUR));
}

function handleGripKeyDown(event: KeyboardEvent, edge: "start" | "end") {
	const keys = [
		"ArrowLeft",
		"ArrowRight",
		"ArrowUp",
		"ArrowDown",
		"Home",
		"End",
	];
	if (!keys.includes(event.key)) return;

	event.preventDefault();

	const step = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : -1;

	if (edge === "start") {
		if (event.key === "Home") moveStart(0);
		else if (event.key === "End") moveStart(end - 1);
		else moveStart(start + step);
	} else {
		if (event.key === "Home") moveEnd(start + 1);
		else if (event.key === "End") moveEnd(MAX_HOUR);
		else moveEnd(end + step);
	}
}

function reset() {
	hapticTap();
	preview = null;
	value = [...DEFAULT_TIME_WINDOW];
}
</script>

<div class={cn("space-y-3", className)}>
	{#if showHeader}
		<div class="flex min-h-6 items-center justify-between gap-3">
			<p class="text-sm font-medium">Daily hours</p>
			<div class="flex items-center gap-2.5">
				<span class="tabular-nums text-sm font-medium text-foreground">
					{formatHour(start)} – {formatHour(end)}
				</span>
				<Button
					type="button"
					variant="ghost"
					size="xs"
					onclick={reset}
					disabled={isDefaultWindow}
					class="h-8 text-muted-foreground sm:h-6"
				>
					Reset
				</Button>
			</div>
		</div>
	{/if}

	<div
		{@attach trackAttachment}
		class="relative h-12 w-full cursor-pointer select-none"
		role="group"
		aria-label="Daily hours"
		onpointerdown={handleTrackPointerDown}
	>
		<div
			class={[
				"rail pointer-events-none absolute inset-y-0 bg-muted ring-1 ring-foreground/5",
				{ "is-dragging": drag !== null },
			]}
			style:left={railLeft}
			style:right={railRight}
			aria-hidden="true"
		></div>
		<div
			{@attach blockAttachment}
			class={[
				"clamped-block absolute top-[5px] bottom-[5px] flex items-center bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]",
				{ "is-dragging": drag !== null },
			]}
			style:left={blockLeft}
			style:width={blockWidth}
			style:scale={dragScale}
			style:transform-origin={squeezeOrigin}
			data-mode={drag?.mode}
			role="presentation"
			onpointerdown={beginBlockDrag}
			onpointermove={moveBlockDrag}
			onpointerup={finishBlockDrag}
			onpointercancel={finishBlockDrag}
		>
			<!-- Cursor feedback for the resize zones. The actual gesture is one
			     pointer handler on the block, driven by where the press landed. -->
			<span
				class="absolute inset-y-0 left-0 z-0 w-[min(30px,33%)] cursor-ew-resize touch-pan-y"
				aria-hidden="true"
			></span>
			<span
				class="absolute inset-y-0 right-0 z-0 w-[min(30px,33%)] cursor-ew-resize touch-pan-y"
				aria-hidden="true"
			></span>

			<!-- Two rounded indents for a whole-window drag, painted in the
			     track colour. They follow the point where the block was picked up. -->
			<span
				class={["pinch pinch-top", { "is-active": drag?.mode === "move" }]}
				style:left={pinchLeft}
				style:top={`${-pinchDepth}px`}
				style:width={`${pinchWidth}px`}
				style:height={`${pinchDepth * 2}px`}
				aria-hidden="true"
			>
				<svg
					viewBox="0 0 100 10"
					preserveAspectRatio="none"
					class="size-full"
					aria-hidden="true"
				>
					<path d="M0 0H100V5C83 5 67 10 50 10C33 10 17 5 0 5Z" fill="currentColor" />
				</svg>
			</span>
			<span
				class={["pinch pinch-bottom", { "is-active": drag?.mode === "move" }]}
				style:left={pinchLeft}
				style:bottom={`${-pinchDepth}px`}
				style:width={`${pinchWidth}px`}
				style:height={`${pinchDepth * 2}px`}
				aria-hidden="true"
			>
				<svg
					viewBox="0 0 100 10"
					preserveAspectRatio="none"
					class="size-full rotate-180"
					aria-hidden="true"
				>
					<path d="M0 0H100V5C83 5 67 10 50 10C33 10 17 5 0 5Z" fill="currentColor" />
				</svg>
			</span>

			{#if shownIsWholeDay || isWholeDayStretch}
				<span
					class="pointer-events-none absolute inset-0 grid place-items-center text-xs font-medium"
				>
					Any time
				</span>
			{:else}
				<span
					class="pointer-events-none block-label absolute inset-y-0 left-4 flex items-center text-[11px] font-medium tabular-nums transition-opacity duration-150"
					aria-hidden="true"
				>
					{formatHour(start)}
				</span>
				<span
					class="pointer-events-none block-label absolute inset-y-0 right-4 flex items-center text-[11px] font-medium tabular-nums transition-opacity duration-150"
					aria-hidden="true"
				>
					{formatHour(end)}
				</span>
			{/if}

			<!-- The grips are the keyboard surface for the two ends. They sit inside
			     the block so the visible handle and the accessible handle are one. -->
			<span
				class="grip-bar-start absolute top-1/2 left-[min(3px,20%)] z-10 h-4 w-[3px] -translate-y-1/2 cursor-ew-resize touch-pan-y rounded-full bg-primary-foreground/35 transition-[left,right,translate,width,height,background-color] duration-150 hover:w-[4px] hover:bg-primary-foreground/60 focus-visible:w-[4px] focus-visible:bg-primary-foreground/80 focus-visible:ring-2 focus-visible:ring-primary-foreground/40 focus-visible:outline-none"
				data-tight={isTightWindow ? "true" : undefined}
				role="slider"
				tabindex="0"
				aria-label="Daily start time"
				aria-orientation="horizontal"
				aria-valuemin={0}
				aria-valuemax={end - 1}
				aria-valuenow={start}
				aria-valuetext={formatHour(start)}
				onkeydown={(event) => handleGripKeyDown(event, "start")}
			></span>
			<span
				class="grip-bar-end absolute top-1/2 right-[min(3px,20%)] z-10 h-4 w-[3px] -translate-y-1/2 cursor-ew-resize touch-pan-y rounded-full bg-primary-foreground/35 transition-[left,right,translate,width,height,background-color] duration-150 hover:w-[4px] hover:bg-primary-foreground/60 focus-visible:w-[4px] focus-visible:bg-primary-foreground/80 focus-visible:ring-2 focus-visible:ring-primary-foreground/40 focus-visible:outline-none"
				data-tight={isTightWindow ? "true" : undefined}
				role="slider"
				tabindex="0"
				aria-label="Daily end time"
				aria-orientation="horizontal"
				aria-valuemin={start + 1}
				aria-valuemax={MAX_HOUR}
				aria-valuenow={end}
				aria-valuetext={formatHour(end)}
				onkeydown={(event) => handleGripKeyDown(event, "end")}
			></span>
		</div>
	</div>

	<div
		class="flex justify-between px-1.5 text-[10px] tabular-nums text-muted-foreground/70"
		aria-hidden="true"
	>
		{#each AXIS_LABELS as hour (hour)}
			<span>{hour.toString().padStart(2, "0")}</span>
		{/each}
	</div>

	{#if submit}
		<input
			type="hidden"
			name="startTime"
			value={isWholeDay ? "" : formatHour(start)}
		/>
		<input
			type="hidden"
			name="endTime"
			value={isWholeDay ? "" : formatHour(end)}
		/>
	{/if}
</div>

<style>
	.rail {
		/* See the squircle note on .clamped-block. */
		border-radius: 12px;
		transition:
			left 200ms var(--ease-out),
			right 200ms var(--ease-out);
	}

	.rail.is-dragging {
		transition: none;
	}

	.clamped-block {
		/* `corner-shape` ships in Chromium only. WebKit draws a plain circular
		   corner from the same radius, and at 16px on a 38px-tall block that
		   reads as a pill, so the fallback tightens the radius until the
		   silhouette matches the squircle. Measured against both renders. */
		border-radius: 9px;
		container-type: inline-size;
		touch-action: pan-y;
		cursor: grab;
		transition:
			left 200ms var(--ease-out),
			width 200ms var(--ease-out),
			scale 150ms var(--ease-out);
	}

	@supports (corner-shape: squircle) {
		.rail {
			border-radius: 21px;
			corner-shape: squircle;
		}

		.clamped-block {
			border-radius: 16px;
			corner-shape: squircle;
		}
	}

	/* A small window still needs a comfortable grab area. The visual block
	   stays true to the time scale; this only enlarges the hit surface. */
	.clamped-block::before {
		position: absolute;
		content: "";
		inset: -4px -12px;
		touch-action: pan-y;
	}

	.grip-bar-start::before,
	.grip-bar-end::before {
		position: absolute;
		content: "";
		inset: -6px -10px;
		touch-action: pan-y;
	}

	.clamped-block[data-mode="start"],
	.clamped-block[data-mode="end"] {
		cursor: ew-resize;
	}

	.clamped-block[data-mode="move"] {
		cursor: grabbing;
	}

	.clamped-block.is-dragging {
		will-change: left, width, scale;
		transition: scale 150ms var(--ease-out);
	}

	/* At one or two hours the handles sit half over the edge. The full
	   background plus a hairline outline keeps them legible on both the dark
	   block and the light track. */
	.grip-bar-start[data-tight="true"] {
		left: 0;
		width: 5px;
		translate: -50% -50%;
		background-color: var(--primary-foreground);
		outline: 1px solid color-mix(in oklab, var(--foreground) 20%, transparent);
	}

	.grip-bar-end[data-tight="true"] {
		right: 0;
		width: 5px;
		translate: 50% -50%;
		background-color: var(--primary-foreground);
		outline: 1px solid color-mix(in oklab, var(--foreground) 20%, transparent);
	}

	.clamped-block[data-mode="start"] .grip-bar-start,
	.clamped-block[data-mode="end"] .grip-bar-end {
		width: 4px;
		height: 11px;
		background-color: color-mix(in oklab, var(--primary-foreground) 80%, transparent);
	}

	.pinch {
		position: absolute;
		z-index: 0;
		translate: -50% 0;
		color: var(--muted);
		pointer-events: none;
		opacity: 0;
		scale: 0.55 0.4;
		transition:
			opacity 150ms var(--ease-out),
			scale 150ms var(--ease-out);
	}

	.pinch.is-active {
		opacity: 1;
		scale: 1 1;
	}

	/* Hide the edge labels as soon as the window is too narrow for them,
	   regardless of device width. This is a width query, not a duration guess. */
	@container (max-width: 104px) {
		.block-label {
			opacity: 0;
			transition: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.rail,
		.clamped-block,
		.clamped-block.is-dragging,
		.pinch {
			transition: none;
		}
	}
</style>
