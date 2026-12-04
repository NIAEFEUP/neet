<script lang="ts">
import { formatDayNumber, formatDayShort, isTodayDate } from "./date-utils";
import { columnId } from "./grid-utils";

interface Props {
	days: Date[];
	/** First day index of the full range that `days` starts at, for stable ids. */
	startIndex: number;
	/** Unique per grid instance, so two grids on a page never share ids. */
	idPrefix: string;
	/**
	 * True when the page itself scrolls the grid, so the labels must stick under
	 * the sticky site header. False inside a scroll box of the grid's own.
	 */
	pageScroll?: boolean;
}

let { days, startIndex, idPrefix, pageScroll = false }: Props = $props();

let stickyTop = $derived(
	pageScroll ? "top-[calc(3rem+env(safe-area-inset-top,0px))]" : "top-0",
);
</script>

<!-- `contents` keeps the wrapper out of the CSS grid while giving assistive
     technology the row it needs. -->
<div role="row" class="contents">
	<!-- Corner spacer: keeps the sticky day labels aligned with the hour column. -->
	<div
		class={["sticky left-0 z-30 bg-white", stickyTop]}
		aria-hidden="true"
	></div>
	{#each days as day, index (day.getTime())}
		{@const today = isTodayDate(day)}
		<div
			class={[
				"sticky z-20 flex items-center justify-center bg-white px-1 pb-2",
				stickyTop,
			]}
			role="columnheader"
			id={columnId(idPrefix, startIndex + index)}
		>
			<span
				class={[
					"flex items-baseline gap-1 rounded-md px-2 py-0.5 text-[11px]",
					today ? "bg-[#0a0a0a] text-white" : "text-[#b5b5b5]",
				]}
			>
				<span>{formatDayShort(day)}</span>
				<span class={today ? "font-semibold" : "font-medium text-[#9b9b9b]"}>
					{formatDayNumber(day)}
				</span>
			</span>
		</div>
	{/each}
</div>

