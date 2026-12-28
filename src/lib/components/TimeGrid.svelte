<script lang="ts">
import { onDestroy, tick } from "svelte";
import { hapticTap } from "$lib/haptics";
import { SLOT_MINUTES } from "../time-window";
import {
	formatDayRange,
	formatTime,
	MINUTES_PER_DAY,
	normalizeDays,
	slotsBetween,
} from "./time-grid/date-utils";
import {
	columnId,
	getCellCoordFromPoint,
	gridCellId,
	rowId,
} from "./time-grid/grid-utils";
import TimeGridCell from "./time-grid/TimeGridCell.svelte";
import TimeGridDaysHeader from "./time-grid/TimeGridDaysHeader.svelte";
import TimeGridHeader from "./time-grid/TimeGridHeader.svelte";
import { TimeGridState } from "./time-grid/time-grid-state.svelte";
import type {
	CellCoord,
	CellMode,
	DayInput,
	SelectedCells,
} from "./time-grid/types";

/**
 * Days shown at once. A week keeps a column wide enough to tap on a phone, and
 * it is the unit people think in when picking times.
 */
const DAYS_PER_PAGE = 7;

/**
 * How close to the top or bottom of the visible grid a paint drag has to get
 * before the page starts scrolling under it, and how fast it scrolls at the
 * very edge. Speed ramps up linearly across the zone.
 */
const EDGE_SCROLL_ZONE_PX = 56;
const EDGE_SCROLL_MAX_PX_PER_FRAME = 14;

/**
 * How far a press has to travel before it counts as a drag. A finger wobbles a
 * pixel or two during a tap, and a tap must never scroll or mark a second cell.
 */
const DRAG_SLOP_PX = 6;

interface Props {
	/** The day columns to render. ISO dates ('YYYY-MM-DD') or local `Date`s. */
	dates: DayInput[];
	/** First row, in minutes since midnight, inclusive. Defaults to midnight. */
	startMinute?: number;
	/** Last boundary, in minutes since midnight, exclusive. Defaults to the day's end. */
	endMinute?: number;
	/** Length of one row, in minutes. Defaults to the app-wide 30. */
	slotMinutes?: number;
	/** The brush new drags apply. */
	mode?: CellMode;
	selected?: SelectedCells;
	onchange?: (selected: SelectedCells) => void;
	/** Accessible name for the grid. */
	label?: string;
}

let {
	dates,
	startMinute = 0,
	endMinute = MINUTES_PER_DAY,
	slotMinutes = SLOT_MINUTES,
	mode = "yes",
	selected = $bindable({}),
	onchange,
	label = "Availability",
}: Props = $props();

/** Hydration-safe per-instance prefix for the ids the ARIA grid needs. */
const idPrefix = $props.id();

let days = $derived(normalizeDays(dates));
let slots = $derived(slotsBetween(startMinute, endMinute, slotMinutes));

const gridState = new TimeGridState({
	getSelected: () => selected,
	setSelected: (next) => {
		selected = next;
		onchange?.(next);
	},
	getDays: () => days,
	getMode: () => mode,
	getSlotMinutes: () => slotMinutes,
});

// Paging. The page index is clamped on read rather than corrected in an effect,
// so a range that shrinks underneath the user can never leave the grid blank.
let page = $state(0);
let pageCount = $derived(Math.max(1, Math.ceil(days.length / DAYS_PER_PAGE)));
let currentPage = $derived(Math.min(page, pageCount - 1));
let pageStart = $derived(currentPage * DAYS_PER_PAGE);
/** The columns on screen. Indices stay relative to the full range. */
let visibleDays = $derived(days.slice(pageStart, pageStart + DAYS_PER_PAGE));
let rangeLabel = $derived(formatDayRange(visibleDays));

// Keyboard cursor. The grid itself is the single tab stop; arrows move this
// cursor and `aria-activedescendant` tells assistive technology which cell it is
// on, so a screen reader is not forced through every slot of every day.
let focusedCell = $state<CellCoord | null>(null);
let gridFocused = $state(false);
let hintId = $derived(`${idPrefix}-hint`);

// Clamped on read, so a range that shrinks under the cursor can never leave the
// active cell pointing outside the grid. Nothing has to correct the stored
// coordinate in an effect.
let activeCell = $derived.by<CellCoord | null>(() => {
	if (!focusedCell || !days.length || !slots.length) return null;

	return {
		dayIndex: Math.min(focusedCell.dayIndex, days.length - 1),
		minute: slots.includes(focusedCell.minute) ? focusedCell.minute : slots[0],
	};
});

let activeDescendant = $derived(
	activeCell
		? gridCellId(idPrefix, activeCell.dayIndex, activeCell.minute)
		: undefined,
);

// Gesture bookkeeping deliberately uses plain variables rather than runes: none
// of it is rendered, and reading reactive state inside the scroll-guard
// attachment would make that attachment tear down and re-register mid-gesture.
/** Set while a gesture is ours, which is when the browser must stop scrolling. */
let activePointerId: number | null = null;
/** True while a touch press is in flight. Used to scope the context-menu guard. */
let touchGesture = false;
/** The grid the gesture started on, its day labels, and the iOS home strip. */
let gestureGrid: HTMLElement | null = null;
let gestureHeader: Element | null = null;
let gestureScroller: HTMLElement | null = null;
let safeBottom = 0;
/** Where the press landed, and where the pointer last was. */
let startPoint = { x: 0, y: 0 };
let lastPoint = { x: 0, y: 0 };
/** True once the press has travelled far enough to be a drag, not a tap. */
let gestureMoved = false;
let edgeScrollFrame: number | null = null;

const clamp = (value: number, min: number, max: number) =>
	Math.min(max, Math.max(min, value));

function resetPointer() {
	activePointerId = null;
	touchGesture = false;
	gestureGrid = null;
	gestureHeader = null;
	gestureScroller = null;
	gestureMoved = false;
	if (edgeScrollFrame !== null) {
		cancelAnimationFrame(edgeScrollFrame);
		edgeScrollFrame = null;
	}
}

// A grid removed mid-drag (a save that returns to the responses view, a swipe
// back) gets no `pointerup`, so the edge-scroll loop has to be stopped here.
onDestroy(resetPointer);

/**
 * Scrolls the active content card while a paint drag is held near the top or
 * bottom edge, so a block taller than the screen can be painted in one go.
 * Runs every frame because the finger can sit still while the card moves under
 * it, and the cell under it changes all the same.
 */
function edgeScroll() {
	edgeScrollFrame = requestAnimationFrame(edgeScroll);
	if (!gestureMoved || !gestureGrid || !gestureHeader) return;

	// The day labels stick to the top of the card scrollport, so the visible top
	// of the grid is their bottom edge, not the viewport's. The bottom boundary
	// is the card's bottom edge; without a card we fall back to the viewport,
	// leaving room for the iPhone home indicator strip.
	const headerRect = gestureHeader.getBoundingClientRect();
	const gridRect = gestureGrid.getBoundingClientRect();
	const scrollerRect = gestureScroller?.getBoundingClientRect();
	const visibleBottom = scrollerRect
		? scrollerRect.bottom
		: window.innerHeight - safeBottom;

	let delta = 0;
	const fromTop = lastPoint.y - headerRect.bottom;
	const fromBottom = visibleBottom - lastPoint.y;
	// Only scroll toward grid that is actually hidden: when the labels are not
	// stuck, the grid's top is already on screen and there is nothing above.
	if (fromTop < EDGE_SCROLL_ZONE_PX && gridRect.top < headerRect.top - 1) {
		delta = -speedFor(fromTop);
	} else if (
		fromBottom < EDGE_SCROLL_ZONE_PX &&
		gridRect.bottom > visibleBottom
	) {
		delta = speedFor(fromBottom);
	}
	if (delta === 0) return;

	if (gestureScroller) {
		gestureScroller.scrollBy({ top: delta });
	} else {
		window.scrollBy(0, delta);
	}
	const coord = cellAt(lastPoint.x, lastPoint.y);
	if (coord) gridState.updateDrag(coord);
}

function speedFor(distanceFromEdge: number): number {
	const depth = clamp(1 - distanceFromEdge / EDGE_SCROLL_ZONE_PX, 0, 1);
	return Math.ceil(depth * EDGE_SCROLL_MAX_PX_PER_FRAME);
}

function cellAt(x: number, y: number): CellCoord | null {
	return getCellCoordFromPoint(x, y);
}

/**
 * Mouse, touch and pen all paint the moment they land on a cell. A tap is a
 * drag that never moved, which `endDrag` commits as a single cell. On touch
 * this only works because the cells refuse one-finger panning
 * (`touch-action: pinch-zoom`): the page scrolls from outside the cells.
 */
function handlePointerDown(event: PointerEvent) {
	// One gesture at a time: a second finger must not yank an in-flight drag.
	if (!event.isPrimary || activePointerId !== null) return;
	if (event.pointerType === "mouse" && event.button !== 0) return;

	// Cells are resolved from the point rather than from the event target, so a
	// single handler on the grid covers every cell and ignores the headers.
	const coord = cellAt(event.clientX, event.clientY);
	if (!coord) return;

	// Pointer input is not keyboard input: the next Tab puts the cursor back.
	gridFocused = false;
	// Suppress the native text-selection drag that would otherwise start.
	event.preventDefault();

	activePointerId = event.pointerId;
	touchGesture = event.pointerType !== "mouse";
	if (touchGesture) hapticTap();
	gridState.beginDrag(coord);

	gestureGrid = event.currentTarget as HTMLElement;
	// Without capture, a mouse released outside the window never reports
	// `pointerup`, and the edge scroll would keep running and painting.
	gestureGrid.setPointerCapture(event.pointerId);
	gestureHeader = gestureGrid.querySelector('[role="columnheader"]');
	gestureScroller = gestureGrid.closest<HTMLElement>(".app-main");
	safeBottom =
		Number.parseFloat(
			getComputedStyle(gestureGrid).getPropertyValue("--safe-bottom"),
		) || 0;
	startPoint = { x: event.clientX, y: event.clientY };
	lastPoint = startPoint;
	edgeScrollFrame = requestAnimationFrame(edgeScroll);
}

function handlePointerMove(event: PointerEvent) {
	if (event.pointerId !== activePointerId) return;

	lastPoint = { x: event.clientX, y: event.clientY };
	gestureMoved ||=
		Math.hypot(lastPoint.x - startPoint.x, lastPoint.y - startPoint.y) >
		DRAG_SLOP_PX;
	// A tap that wobbles across a cell boundary must still mark one cell.
	if (!gestureMoved) return;

	const coord = cellAt(event.clientX, event.clientY);
	if (coord) gridState.updateDrag(coord);
}

function handlePointerUp(event: PointerEvent) {
	if (event.pointerId !== activePointerId) return;

	resetPointer();
	gridState.endDrag();
}

function handlePointerCancel(event: PointerEvent) {
	if (event.pointerId !== activePointerId) return;
	resetPointer();
	gridState.cancelDrag();
}

function handleKeyDown(event: KeyboardEvent) {
	if (event.key !== "Escape") return;
	resetPointer();
	gridState.cancelDrag();
}

function handleWindowBlur() {
	resetPointer();
	gridState.cancelDrag();
}

function handleGridFocus(event: FocusEvent) {
	// Only keyboard focus moves the cursor. A tap or click that happens to focus
	// the grid must not scroll the page to the first slot mid-gesture.
	if (!(event.currentTarget as HTMLElement).matches(":focus-visible")) return;
	gridFocused = true;

	if (!visibleDays.length || !slots.length) return;

	const lastVisibleDay = pageStart + visibleDays.length - 1;
	if (
		!activeCell ||
		activeCell.dayIndex < pageStart ||
		activeCell.dayIndex > lastVisibleDay
	) {
		focusedCell = { dayIndex: pageStart, minute: slots[0] };
		scrollCellIntoView(focusedCell);
	}
}

function handleGridBlur() {
	gridFocused = false;
	resetPointer();
	gridState.cancelDrag();
}

function scrollCellIntoView(coord: CellCoord) {
	document
		.getElementById(gridCellId(idPrefix, coord.dayIndex, coord.minute))
		?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function setFocus(coord: CellCoord) {
	focusedCell = coord;
	gridFocused = true;
	scrollCellIntoView(coord);
}

function moveFocus(base: CellCoord, dayDelta: number, slotDelta: number) {
	const lastVisibleDay = pageStart + visibleDays.length - 1;
	const dayIndex = clamp(base.dayIndex + dayDelta, pageStart, lastVisibleDay);
	const slotIndex = clamp(
		slots.indexOf(base.minute) + slotDelta,
		0,
		slots.length - 1,
	);

	setFocus({ dayIndex, minute: slots[slotIndex] });
}

function handleGridKeyDown(event: KeyboardEvent) {
	if (event.altKey || event.ctrlKey || event.metaKey) return;
	if (!visibleDays.length || !slots.length) return;

	const base = activeCell ?? { dayIndex: pageStart, minute: slots[0] };

	switch (event.key) {
		case "ArrowLeft":
			event.preventDefault();
			moveFocus(base, -1, 0);
			return;
		case "ArrowRight":
			event.preventDefault();
			moveFocus(base, 1, 0);
			return;
		case "ArrowUp":
			event.preventDefault();
			moveFocus(base, 0, -1);
			return;
		case "ArrowDown":
			event.preventDefault();
			moveFocus(base, 0, 1);
			return;
		case "Home":
			event.preventDefault();
			setFocus({ dayIndex: base.dayIndex, minute: slots[0] });
			return;
		case "End":
			event.preventDefault();
			setFocus({
				dayIndex: base.dayIndex,
				minute: slots[slots.length - 1],
			});
			return;
		case "PageUp":
			event.preventDefault();
			void changePage(-1);
			return;
		case "PageDown":
			event.preventDefault();
			void changePage(1);
			return;
		case "Enter":
		case " ":
			event.preventDefault();
			focusedCell = base;
			gridFocused = true;
			gridState.toggleCell(base);
			return;
		default:
			return;
	}
}

async function changePage(delta: number) {
	const target = clamp(currentPage + delta, 0, pageCount - 1);
	if (target === currentPage) return;

	// A drag in flight belongs to the old page: its start cell would stay there
	// and the rectangle would paint days that are no longer on screen.
	resetPointer();
	gridState.cancelDrag();
	page = target;

	const current = activeCell;
	if (current) {
		const lastPageDay = Math.min(
			days.length - 1,
			target * DAYS_PER_PAGE + DAYS_PER_PAGE - 1,
		);
		focusedCell = {
			dayIndex: clamp(current.dayIndex, target * DAYS_PER_PAGE, lastPageDay),
			minute: current.minute,
		};

		// The new page's cells do not exist until the update flushes.
		await tick();
		scrollCellIntoView(focusedCell);
	}
}

/**
 * A long-press on Android raises the browser's context menu in the middle of a
 * paint drag, which cancels it. Suppressed only while a touch press is actually
 * in flight: the menu from a long-press always arrives with the finger still
 * down, so this is reliable, and desktop right-click has nothing to do with us
 * and keeps working.
 */
function handleContextMenu(event: MouseEvent) {
	if (touchGesture) event.preventDefault();
}

/**
 * Backstop for `touch-action` on the cells: stops the page from scrolling while
 * a touch that started on a cell is painting.
 *
 * Registered non-passively so the scroll can still be cancelled. Touch events
 * keep the target fixed at `touchstart`, so every `touchmove` of the gesture
 * still bubbles here even if the finger leaves the grid.
 */
function preventScrollWhilePainting(node: HTMLElement) {
	function onTouchMove(event: TouchEvent) {
		if (activePointerId === null) return;
		// A second finger means pinch-zoom. Give it to the browser: blocking it is
		// an accessibility failure, and the first finger was not painting anyway.
		if (event.touches.length > 1) {
			resetPointer();
			gridState.cancelDrag();
			return;
		}
		if (event.cancelable) event.preventDefault();
	}

	node.addEventListener("touchmove", onTouchMove, { passive: false });
	return () => node.removeEventListener("touchmove", onTouchMove);
}
</script>

<svelte:window
	onpointermove={handlePointerMove}
	onpointerup={handlePointerUp}
	onpointercancel={handlePointerCancel}
	onkeydown={handleKeyDown}
	onblur={handleWindowBlur}
/>

	<div class="w-fit max-w-full p-4">
	<TimeGridHeader
		{rangeLabel}
		showNavigation={pageCount > 1}
		canGoPrevious={currentPage > 0}
		canGoNext={currentPage < pageCount - 1}
		onPrevious={() => void changePage(-1)}
		onNext={() => void changePage(1)}
		selectedCount={gridState.selectedCount}
		onClear={() => gridState.clearSelection()}
	/>

	{#if visibleDays.length === 0 || slots.length === 0}
		<p class="px-2 py-6 text-center text-[13px] text-[#9b9b9b]">
			There are no dates to show for this event.
		</p>
	{:else}
		<p
			class="mb-3 hidden text-[#6b6b6b] text-[11px] [@media(pointer:coarse)]:block"
		>
			Tap or drag to mark · scroll from outside the grid
		</p>

		<!-- No card, no canvas, no gutter: the grid sits on the page. What separated
		     tiles before was a 2px gap on every edge — 170-odd little voids. Now the
		     only structure is the row rules, and the only colour is what you chose.
		     No scroll box of its own either, so a touch on a cell always paints and
		     the page scrolls from outside the cells.
		     Nothing caps a `1fr` column, so on a wide screen a two-day range turned
		     each slot into a 7:1 plank. A capped column keeps every tile the same
		     shape no matter how many days are on screen.
		     Rows are shorter on touch screens so a typical day fits on a phone
		     without scrolling at all. -->
		<div
			class="grid select-none auto-rows-[36px] outline-none [@media(pointer:coarse)]:auto-rows-[28px]"
			role="grid"
			tabindex="0"
			aria-label={label}
			aria-describedby={hintId}
			aria-rowcount={slots.length + 1}
			aria-colcount={visibleDays.length + 1}
			aria-activedescendant={activeDescendant}
			style="grid-template-columns: 44px repeat({visibleDays.length}, minmax(0, 120px)); column-gap: 2px;"
			onpointerdown={handlePointerDown}
			oncontextmenu={handleContextMenu}
			onfocus={handleGridFocus}
			onblur={handleGridBlur}
			onkeydown={handleGridKeyDown}
			{@attach preventScrollWhilePainting}
		>
			<TimeGridDaysHeader
				days={visibleDays}
				startIndex={pageStart}
				{idPrefix}
				pageScroll
			/>

			{#each slots as currentMinute (currentMinute)}
				<div role="row" class="contents">
					<div
						class="flex items-center justify-end bg-white pr-2 text-[11px] text-[#b5b5b5] tabular-nums"
						role="rowheader"
						id={rowId(idPrefix, currentMinute)}
					>
						{formatTime(currentMinute)}
					</div>

					{#each visibleDays as day, index (day.getTime())}
						{@const dayIndex = pageStart + index}
						<TimeGridCell
							id={gridCellId(idPrefix, dayIndex, currentMinute)}
							labelledBy={`${columnId(idPrefix, dayIndex)} ${rowId(idPrefix, currentMinute)}`}
							{dayIndex}
							minute={currentMinute}
							date={day}
							visualState={gridState.getCellVisualState(dayIndex, currentMinute)}
							radius={gridState.getCellRadius(dayIndex, currentMinute)}
							selected={gridState.isSelected(dayIndex, currentMinute)}
							focused={gridFocused &&
								activeCell?.dayIndex === dayIndex &&
								activeCell?.minute === currentMinute}
						/>
					{/each}
				</div>
			{/each}
		</div>
	{/if}

	<p id={hintId} class="sr-only">
		Use the arrow keys to move between slots, and Enter or Space to mark or
		clear one.
	</p>

	<!-- With a mouse the empty state doubles as the help text and leaves once
	     there is a mark. Below the grid, so leaving does not shift the rows. -->
	{#if gridState.selectedCount === 0}
		<p
			class="mt-3 text-center text-[#b5b5b5] text-[11px] [@media(pointer:coarse)]:hidden"
		>
			Drag across to mark when you're free
		</p>
	{/if}
</div>

