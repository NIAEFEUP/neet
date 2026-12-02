<script lang="ts">
import { Calendar as CalendarPrimitive } from "bits-ui";
import { cn } from "$lib/utils.js";

let {
	ref = $bindable(null),
	class: className,
	...restProps
}: CalendarPrimitive.DayProps = $props();
</script>

<CalendarPrimitive.Day
	bind:ref
	class={cn(
		"calendar-day relative flex size-(--cell-size) flex-col items-center justify-center gap-1 p-0 leading-none font-normal whitespace-nowrap select-none",
		"not-data-selected:not-data-preview-selected:hover:bg-accent/50 not-data-selected:not-data-preview-selected:hover:text-accent-foreground",
		// Outside months
		"[&[data-outside-month]:not([data-selected])]:text-muted-foreground [&[data-outside-month]:not([data-selected])]:hover:text-accent-foreground",
		// Disabled
		"data-[disabled]:pointer-events-none data-[disabled]:text-muted-foreground data-[disabled]:opacity-50",
		// Unavailable
		"data-[unavailable]:line-through",
		// focus
		"focus-visible:relative focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
		// inner spans
		"[&>span]:text-xs [&>span]:opacity-70",
		className
	)}
	{...restProps}
/>

<style>
	:global(.calendar-day) {
		transition:
			background-color 120ms var(--ease-out),
			color 120ms var(--ease-out);
	}

	/* Drag painting must follow the pointer exactly, so the preview has no fades. */
	:global([data-painting] .calendar-day) {
		transition: none;
	}

	/*
	 * Today is marked with two concentric rings rather than a filled cell. The
	 * rings are pseudo-elements so toggling them never changes the day's box or
	 * nudges the grid. The outer ring is a hairline; the inner one is heavier.
	 */
	:global(.calendar-day[data-today])::before,
	:global(.calendar-day[data-today])::after {
		position: absolute;
		content: "";
		pointer-events: none;
		border: 1px solid var(--primary);
		border-radius: inherit;
		transition: border-color 120ms var(--ease-out);
	}

	:global(.calendar-day[data-today])::before {
		inset: 0;
	}

	:global(.calendar-day[data-today])::after {
		inset: 2px;
		border-width: 2px;
		border-radius: inherit;
	}

	/* On a filled selection the rings flip to the day's foreground so they stay
	   legible against the primary or accent background. */
	:global(.calendar-day[data-today][data-selected])::before,
	:global(.calendar-day[data-today][data-selected])::after,
	:global(.calendar-day[data-today][data-preview-selected])::before,
	:global(.calendar-day[data-today][data-preview-selected])::after {
		border-color: currentColor;
	}

	:global([data-painting] .calendar-day[data-today])::before,
	:global([data-painting] .calendar-day[data-today])::after {
		transition: none;
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.calendar-day) {
			transition-duration: 80ms;
		}

		:global(.calendar-day[data-today])::before,
		:global(.calendar-day[data-today])::after {
			transition-duration: 80ms;
		}
	}
</style>
