<script lang="ts">
import {
	type DateValue,
	getLocalTimeZone,
	isSameDay,
	parseDate,
	today,
} from "@internationalized/date";
import { LoaderCircle } from "@lucide/svelte";
import CalendarIcon from "@lucide/svelte/icons/calendar";
import ClockIcon from "@lucide/svelte/icons/clock";
import PenIcon from "@lucide/svelte/icons/pen";
import PlusIcon from "@lucide/svelte/icons/plus";
import type { SubmitFunction } from "@sveltejs/kit";
import { onMount, untrack } from "svelte";
import { enhance } from "$app/forms";
import {
	ClampedHoursPicker,
	DEFAULT_TIME_WINDOW,
	formatTime,
	MINUTES_PER_DAY,
	MultiDateCalendar,
	parseTime,
	SLOT_MINUTES,
} from "$lib";
import CreatorPicker from "$lib/components/CreatorPicker.svelte";
import { Button } from "$lib/components/ui/button";
import { ColorPicker } from "$lib/components/ui/color-picker";
import { Input } from "$lib/components/ui/input";
import { Label } from "$lib/components/ui/label";
import * as Select from "$lib/components/ui/select";
import { Textarea } from "$lib/components/ui/textarea";
import type { MemberOption } from "$lib/members";
import type { ActionData, PageData } from "./$types";

let { data, form } = $props<{ data: PageData; form: ActionData }>();

function parseISODate(value: string | null | undefined): DateValue | undefined {
	if (!value) return undefined;

	try {
		return parseDate(value);
	} catch {
		return undefined;
	}
}

function initialTimezone() {
	return form?.timezone ?? "Europe/Lisbon";
}

function initialSelectedDates(): DateValue[] {
	const dates: unknown[] = Array.isArray(form?.dates) ? form.dates : [];

	return dates
		.filter((date): date is string => typeof date === "string")
		.map(parseISODate)
		.filter((date): date is DateValue => date !== undefined);
}

function initialTimeWindow(): number[] {
	const start = parseTime(form?.startTime);
	const end = parseTime(form?.endTime);

	if (start !== null && end !== null && end > start) {
		return [start, end];
	}

	// A fresh form starts at the working-day default. A failed submission
	// with empty times was deliberately "Any time", so preserve that.
	return form ? [0, MINUTES_PER_DAY] : [...DEFAULT_TIME_WINDOW];
}

function initialEventColor() {
	const color = form?.eventColor ?? "";
	return /^#[0-9a-f]{6}$/i.test(color) ? color : "";
}

/** Matches the form's primary button color (--primary). */
const DEFAULT_EVENT_COLOR = "#660910";

function isLightColor(hex: string): boolean {
	const value = hex.replace("#", "");
	if (!/^[0-9a-f]{6}$/i.test(value)) return false;

	const r = Number.parseInt(value.slice(0, 2), 16);
	const g = Number.parseInt(value.slice(2, 4), 16);
	const b = Number.parseInt(value.slice(4, 6), 16);
	return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
}

function handleColorInput(event: Event) {
	const input = event.currentTarget as HTMLInputElement | null;
	if (input) setEventColor(input.value);
}

let timezones = $state(Intl.supportedValuesOf("timeZone"));
let selectedTimezone = $state(initialTimezone());
let timeWindow = $state<number[]>(untrack(initialTimeWindow));
let eventColor = $state(initialEventColor());

let lastEventColor = $state(initialEventColor());
let colorPickerOpen = $state(false);

function setEventColor(next: string) {
	eventColor = next;
	if (next) lastEventColor = next;
	else colorPickerOpen = false;
}

let suppressHoverShadow = $state(false);

function handleCornerAction() {
	suppressHoverShadow = true;
	setEventColor(hasColor ? "" : DEFAULT_EVENT_COLOR);
}

let eventTitle = $state(untrack(() => form?.title ?? ""));
let eventDescription = $state(untrack(() => form?.description ?? ""));
let allowGuests = $state(untrack(() => form?.allowGuests ?? false));
let selectedCreators = $state<MemberOption[]>(
	untrack(() => (form?.creators ? [...form.creators] : [])),
);

let isSubmitting = $state(false);
let dateError = $state("");
let dateNotice = $state("");
let selectedDates = $state<DateValue[]>(untrack(initialSelectedDates));

const MAX_SELECTED_DAYS = 30;
const minDate = today(getLocalTimeZone());

function handleInteractionStart() {
	dateNotice = "";
}

function handleDatesTrimmed(dropped: DateValue[]) {
	const labels = dropped.map((date) =>
		new Date(`${date.toString()}T00:00:00`).toLocaleDateString("en-US", {
			month: "short",
			day: "numeric",
			year: "numeric",
		}),
	);

	dateNotice = `Removed ${labels.join(", ")} to stay within ${MAX_SELECTED_DAYS} days.`;
}

const sortedSelectedDates = $derived(
	[...selectedDates].sort((a, b) => a.compare(b)),
);

$effect(() => {
	if (selectedDates.length > 0) dateError = "";
});

const hasColor = $derived(eventColor !== "");
const previewIsLight = $derived(!hasColor || isLightColor(eventColor));
const swatchColor = $derived(eventColor || lastEventColor);
const swatchIsLight = $derived(isLightColor(swatchColor));
const previewTitleClass = $derived(
	previewIsLight ? "text-foreground" : "text-background",
);
const previewMutedClass = $derived(
	previewIsLight ? "text-foreground/70" : "text-background/70",
);

const previewDateLabel = $derived.by(() => {
	const dates = sortedSelectedDates;
	if (dates.length === 0) return "Select dates";

	const format = (date: DateValue) =>
		new Date(`${date.toString()}T00:00:00`).toLocaleDateString("en-US", {
			month: "short",
			day: "numeric",
			year: "numeric",
		});

	if (dates.length === 1) return format(dates[0]);

	const contiguous = dates.every(
		(date, index) =>
			index === 0 || isSameDay(date, dates[index - 1].add({ days: 1 })),
	);

	return contiguous
		? `${format(dates[0])} – ${format(dates[dates.length - 1])}`
		: `${dates.length} days selected`;
});

const previewTimeLabel = $derived.by(() => {
	const [start, end] = timeWindow;

	if (start <= 0 && end >= MINUTES_PER_DAY) {
		return `Any time · ${selectedTimezone}`;
	}

	return `${formatTime(start)} – ${formatTime(end)} · ${selectedTimezone}`;
});

onMount(() => {
	if (form?.timezone) return;

	const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

	if (!timezones.includes(localTimezone)) {
		timezones = [localTimezone, ...timezones];
	}

	selectedTimezone = localTimezone;
});

const handleEnhance: SubmitFunction = ({ formData, cancel }) => {
	if (formData.getAll("dates").length === 0) {
		cancel();
		dateError = "Select at least one day.";
		return;
	}

	isSubmitting = true;
	return async ({ update }) => {
		await update();
		isSubmitting = false;
	};
};
</script>

<svelte:head>
	<title>Create an event · neet</title>
	<meta
		name="description"
		content="Choose dates and daily hours, then share one link to find a time that works for everyone."
	/>
</svelte:head>

<div class="page-shell" data-width="form">
	<header class="mb-9 sm:mb-10">
		<h1 class="text-2xl font-semibold tracking-tight">Create an event</h1>
		<p class="mt-2 text-sm text-muted-foreground">
			Choose dates, set hours, and share one link.
		</p>
	</header>

	{#if form?.message}
		<p class="mb-6 text-sm text-destructive" role="alert">{form.message}</p>
	{/if}

	<form
		method="POST"
		use:enhance={handleEnhance}
		class="space-y-8"
		style:--primary={hasColor ? eventColor : undefined}
		style:--primary-foreground={hasColor
			? previewIsLight
				? "var(--foreground)"
				: "var(--background)"
			: undefined}
		style:--accent="color-mix(in oklab, var(--primary) 18%, var(--background))"
	>
		<input type="hidden" name="eventColor" value={eventColor} />
		{#each sortedSelectedDates as date (date.toString())}
			<input type="hidden" name="dates" value={date.toString()} />
		{/each}

		<div
			class={`relative rounded-xl border bg-card px-5 py-7 transition-[background-color,border-color] duration-[220ms] ease-[cubic-bezier(0.4,0,0.2,1)] sm:px-7 sm:py-8 ${hasColor ? "border-transparent" : "border-border"}`}
			style:background-color={hasColor ? eventColor : undefined}
		>
			<div class="min-w-0 pr-7 sm:pr-8">
				<Label for="title" class="sr-only">Event title</Label>
				<Input
					type="text"
					name="title"
					id="title"
					required
					data-preserve-font-size
					bind:value={eventTitle}
					placeholder="Your event title"
					class={`block-field h-auto rounded-none border-b border-transparent bg-transparent px-0 py-0 font-semibold text-2xl tracking-tight shadow-none duration-[220ms] ease-[cubic-bezier(0.4,0,0.2,1)] focus-visible:border-current focus-visible:ring-0 sm:text-3xl md:text-3xl ${previewTitleClass} ${previewIsLight ? "placeholder:text-foreground/40" : "placeholder:text-background/40"}`}
				/>

				<Label for="description" class="sr-only">Description</Label>
				<Textarea
					name="description"
					id="description"
					rows={2}
					bind:value={eventDescription}
					placeholder="Context, location, or a meeting link"
					class={`block-field mt-2 min-h-0 resize-none rounded-none border-b border-transparent bg-transparent px-0 py-0 leading-6 shadow-none field-sizing-content duration-[220ms] ease-[cubic-bezier(0.4,0,0.2,1)] focus-visible:border-current focus-visible:ring-0 ${previewMutedClass} ${previewIsLight ? "placeholder:text-foreground/40" : "placeholder:text-background/40"}`}
				/>

				{#if data.user}
					<CreatorPicker
						currentUser={{ id: data.user.id, name: data.user.name }}
						isLight={previewIsLight}
						bind:selected={selectedCreators}
					/>
				{/if}

				<div
					class={`mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm transition-colors duration-[220ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${previewMutedClass}`}
				>
					<span class="inline-flex items-center gap-1.5">
						<CalendarIcon class="size-3.5" aria-hidden="true" />
						{previewDateLabel}
					</span>
					<span class="inline-flex items-center gap-1.5">
						<ClockIcon class="size-3.5" aria-hidden="true" />
						{previewTimeLabel}
					</span>
				</div>
			</div>

			<div class="absolute -top-4 -right-3 size-9 sm:-right-4">
				<div
					class={[
						"bubble absolute top-0 right-6",
						hasColor
							? "pointer-events-auto translate-x-0 translate-y-0 scale-100 opacity-100 blur-0"
							: "pointer-events-none translate-x-6 translate-y-0 scale-50 opacity-0 blur-[2px]",
					]}
					data-hidden={!hasColor}
					inert={!hasColor}
				>
					<ColorPicker
						value={eventColor || DEFAULT_EVENT_COLOR}
						onValueChange={setEventColor}
						bind:open={colorPickerOpen}
						triggerClass="grid size-9 place-items-center rounded-full border-2 border-background shadow-md ring-1 ring-foreground/10"
						triggerStyle={`background-color: ${swatchColor}`}
						triggerLabel="Change block color"
					>
						{#snippet trigger()}
							<PenIcon
								class={`size-4 ${swatchIsLight ? "text-foreground" : "text-background"}`}
								aria-hidden="true"
							/>
						{/snippet}
					</ColorPicker>
				</div>

				<button
					type="button"
					aria-label={hasColor ? "Remove block color" : "Add block color"}
					title={hasColor ? "Remove block color" : "Add block color"}
					onclick={handleCornerAction}
					onpointerleave={() => (suppressHoverShadow = false)}
					data-has-color={hasColor}
					data-hover-shadow={suppressHoverShadow ? "off" : "on"}
					class={[
						"corner-action absolute inset-0 z-10 grid size-9 cursor-pointer place-items-center rounded-full border border-border bg-background text-muted-foreground shadow-md ring-1 ring-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/50",
						hasColor
							? "translate-x-[2px] translate-y-[26px] scale-[0.6667]"
							: "translate-x-0 translate-y-0 scale-100",
					]}
				>
					<PlusIcon
						class={[
							"corner-icon size-4 relative z-10",
							hasColor ? "rotate-45 scale-[1.3125]" : "rotate-0 scale-100",
						]}
						aria-hidden="true"
					/>
				</button>
			</div>
		</div>

		<section aria-labelledby="schedule-heading" class="space-y-5">
			<h2 id="schedule-heading" class="text-sm font-medium text-muted-foreground">
				Schedule
			</h2>

			<div
				class="grid gap-5 md:grid-cols-[minmax(0,17.5rem)_minmax(0,1fr)] md:gap-8 lg:gap-10"
			>
				<div class="min-w-0 space-y-2.5">
					<p class="text-sm font-medium">Dates</p>
					<MultiDateCalendar
						bind:value={selectedDates}
						minValue={minDate}
						maxDays={MAX_SELECTED_DAYS}
						onDatesTrimmed={handleDatesTrimmed}
						onInteractionStart={handleInteractionStart}
						calendarLabel="Event dates"
						class="mx-auto w-fit md:mx-0"
					/>
					<p
						class={[
							"min-h-5 text-xs",
							dateError ? "text-destructive" : "text-muted-foreground",
						]}
						role={dateError ? "alert" : undefined}
						aria-live="polite"
					>
						{#if dateError}
							{dateError}
						{:else if dateNotice}
							{dateNotice}
						{:else if selectedDates.length === 0}
							Pick days or drag to paint.
						{:else}
							{selectedDates.length} of {MAX_SELECTED_DAYS} days selected
						{/if}
					</p>
				</div>

				<div class="space-y-5">
					<ClampedHoursPicker
						bind:value={timeWindow}
						stepMinutes={SLOT_MINUTES}
					/>

					<div class="space-y-2.5">
						<Label for="timezone">Timezone</Label>
						<Select.Root
							type="single"
							name="timezone"
							bind:value={selectedTimezone}
							required
						>
							<Select.Trigger
								id="timezone"
								class="w-full pl-3.5 pr-3 data-[size=default]:h-11 sm:data-[size=default]:h-9"
							>
								<Select.Value placeholder="Select a timezone" />
							</Select.Trigger>
							<Select.Content>
								{#each timezones as timezone (timezone)}
									<Select.Item value={timezone} label={timezone}>{timezone}</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</div>
			</div>
		</section>

		<section aria-labelledby="guest-access-heading" class="space-y-2.5">
			<h2 id="guest-access-heading" class="text-sm font-medium text-muted-foreground">
				Guest access
			</h2>

			<label class="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-card px-4 py-3.5 transition-colors hover:bg-muted/40 has-focus-visible:ring-2 has-focus-visible:ring-ring/50 sm:px-5">
				<input
					type="checkbox"
					name="allowGuests"
					bind:checked={allowGuests}
					class="mt-0.5 size-4 shrink-0 cursor-pointer accent-primary"
				/>
				<span class="space-y-0.5">
					<span class="block font-medium text-sm">
						Allow guests without an account
					</span>
					<span class="block text-muted-foreground text-xs leading-5">
						Anyone with the link can enter a name and share their availability
						for this event. Guests can't create events or access anything else.
					</span>
				</span>
			</label>
		</section>

		<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
			<p class="text-sm text-muted-foreground sm:mr-auto">
				Your link will be ready to share once the event is created.
			</p>
			<Button
				type="submit"
				disabled={isSubmitting}
				aria-busy={isSubmitting}
				class="h-11 w-full text-base sm:h-9 sm:w-auto sm:text-sm"
			>
				{#if isSubmitting}
					<LoaderCircle class="animate-spin" aria-hidden="true" />
					Creating…
				{:else}
					Create event
				{/if}
			</Button>
		</div>
	</form>
</div>

<style>
	.bubble {
		--bubble-in: cubic-bezier(0.34, 1.56, 0.64, 1);
		--bubble-out: cubic-bezier(0.77, 0, 0.175, 1);
		transition:
			translate 300ms var(--bubble-in),
			scale 300ms var(--bubble-in),
			opacity 160ms ease-out,
			filter 300ms var(--bubble-in),
			color 150ms ease;
	}

	/* Merging back: travel is visible, the fade waits until the bubbles
	   are nearly home, and the plus arrives after they start moving. */
	.bubble[data-hidden="true"] {
		transition:
			translate 220ms var(--bubble-out),
			scale 220ms var(--bubble-out),
			opacity 80ms cubic-bezier(0.23, 1, 0.32, 1) 140ms,
			filter 220ms var(--bubble-out),
			color 150ms ease;
	}

	.corner-action {
		--corner-in: cubic-bezier(0.34, 1.56, 0.64, 1);
		--corner-out: cubic-bezier(0.77, 0, 0.175, 1);
		transition:
			translate 300ms var(--corner-in),
			scale 300ms var(--corner-in);
	}

	.corner-action[data-has-color="false"] {
		transition:
			translate 260ms var(--corner-out),
			scale 260ms var(--corner-out);
	}

	.corner-action::after {
		content: "";
		position: absolute;
		inset: 0;
		border-radius: 9999px;
		box-shadow: inset 0 0 8px rgb(0 0 0 / 0.08);
		opacity: 0;
		pointer-events: none;
		transition: opacity 280ms cubic-bezier(0.4, 0, 0.2, 1);
	}

	@media (hover: hover) and (pointer: fine) {
		.corner-action:hover::after {
			opacity: 1;
		}
	}

	.corner-action[data-hover-shadow="off"]::after {
		opacity: 0;
	}

	:global(.corner-icon) {
		transition:
			rotate 300ms var(--corner-in),
			scale 300ms var(--corner-in);
	}

	.corner-action[data-has-color="false"] :global(.corner-icon) {
		transition:
			rotate 260ms var(--corner-out),
			scale 260ms var(--corner-out);
	}

	:global(.block-field)::placeholder {
		transition: color 220ms cubic-bezier(0.4, 0, 0.2, 1);
	}

	@media (prefers-reduced-motion: reduce) {
		.bubble,
		.bubble[data-hidden="true"],
		.corner-action,
		.corner-action[data-has-color="false"],
		:global(.corner-icon),
		.corner-action[data-has-color="false"] :global(.corner-icon) {
			transition: opacity 150ms ease;
			transition-delay: 0ms;
		}
	}
</style>
