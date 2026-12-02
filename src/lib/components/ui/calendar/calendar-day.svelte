<script lang="ts">
import { Calendar as CalendarPrimitive } from "bits-ui";
import { cn } from "$lib/utils.js";

let {
	ref = $bindable(null),
	class: className,
	managedHover = false,
	...restProps
}: CalendarPrimitive.DayProps & { managedHover?: boolean } = $props();
</script>

<CalendarPrimitive.Day
	bind:ref
	class={cn(
		"calendar-day relative flex size-(--cell-size) flex-col items-center justify-center gap-1 p-0 leading-none font-normal whitespace-nowrap select-none",
		managedHover
			? "data-hovered:not-data-selected:not-data-preview-selected:bg-accent/50 data-hovered:not-data-selected:not-data-preview-selected:text-accent-foreground"
			: "not-data-selected:not-data-preview-selected:hover:bg-accent/50 not-data-selected:not-data-preview-selected:hover:text-accent-foreground",
		// Outside months
		managedHover
			? "[&[data-outside-month]:not([data-selected])]:text-muted-foreground"
			: "[&[data-outside-month]:not([data-selected])]:text-muted-foreground [&[data-outside-month]:not([data-selected])]:hover:text-accent-foreground",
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
			border-radius 120ms var(--ease-out),
			color 120ms var(--ease-out);
	}

	/* Drag painting must follow the pointer exactly, so the preview has no fades. */
	:global([data-painting] .calendar-day) {
		transition: none;
	}

	/*
	 * Endpoints get a thin hover ring. Middle track days darken instead, which
	 * keeps the track's silhouette intact.
	 */
	:global(.calendar-day[data-selected][data-hovered][data-endpoint])::before,
	:global(.calendar-day[data-paint-hover])::before {
		position: absolute;
		content: "";
		inset: 1px;
		pointer-events: none;
		border: 1px solid color-mix(in oklab, currentColor 45%, transparent);
		border-radius: inherit;
	}

	:global(.calendar-day[data-paint-hover])::before {
		border-color: color-mix(in oklab, currentColor 60%, transparent);
	}

	:global(.calendar-day[data-selected][data-hovered]:not([data-endpoint])) {
		border-radius: var(--cell-radius);
		background-color: var(--primary);
		color: var(--primary-foreground);
	}

	:global(.calendar-day[data-today]) {
		--today-ring: var(--primary);
		--today-gap: var(--background);
	}

	:global(.calendar-day[data-today][data-selected]),
	:global(.calendar-day[data-today][data-preview-selected]) {
		--today-ring: currentColor;
	}

	/*
	 * Two concentric rings drawn with inset shadows. Inset shadows follow the
	 * day's radius and stay parallel at the corners, unlike two bordered boxes.
	 * The middle shadow matches the fill colour so it reads as a gap.
	 */
	:global(.calendar-day[data-today])::after {
		position: absolute;
		content: "";
		inset: 1px;
		pointer-events: none;
		border-radius: inherit;
		box-shadow:
			inset 0 0 0 1px var(--today-ring),
			inset 0 0 0 2px var(--today-gap),
			inset 0 0 0 4px var(--today-ring);
		transition: box-shadow 120ms var(--ease-out);
	}

	:global([data-painting] .calendar-day[data-today])::after {
		transition: none;
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.calendar-day) {
			transition-duration: 80ms;
		}

		:global(.calendar-day[data-today])::after {
			transition-duration: 80ms;
		}
	}
</style>
