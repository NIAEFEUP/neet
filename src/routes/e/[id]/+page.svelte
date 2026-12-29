<script lang="ts">
import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
import CalendarIcon from "@lucide/svelte/icons/calendar";
import CheckIcon from "@lucide/svelte/icons/check";
import ClockIcon from "@lucide/svelte/icons/clock";
import LinkIcon from "@lucide/svelte/icons/link";
import LoaderCircle from "@lucide/svelte/icons/loader-circle";
import UserPlusIcon from "@lucide/svelte/icons/user-plus";
import UserRoundIcon from "@lucide/svelte/icons/user-round";
import XIcon from "@lucide/svelte/icons/x";
import type { SubmitFunction } from "@sveltejs/kit";
import { onDestroy, onMount, tick, untrack } from "svelte";
import { enhance } from "$app/forms";
import { page } from "$app/state";
import type { CellMode, PublicResponse, SelectedCells, SlotBlock } from "$lib";
import {
	AvailabilityResponses,
	areConsecutiveDays,
	MINUTES_PER_DAY,
	normalizeDays,
	parseTime,
	TimeGrid,
} from "$lib";
import GoogleSignInButton from "$lib/components/auth/GoogleSignInButton.svelte";
import { Badge } from "$lib/components/ui/badge";
import { Button } from "$lib/components/ui/button";
import { Input } from "$lib/components/ui/input";
import { Label } from "$lib/components/ui/label";
import * as Select from "$lib/components/ui/select";
import { Separator } from "$lib/components/ui/separator";
import { MAX_GUEST_NAME_LENGTH } from "$lib/guest";
import type { ActionData, PageData } from "./$types";

let { data, form } = $props<{ data: PageData; form: ActionData }>();

let selected = $state<SelectedCells>(
	untrack(() => data.participant?.selected ?? {}),
);
let brush = $state<CellMode>("yes");
let isSubmitting = $state(false);
let saved = $state(false);
let view = $state<"responses" | "answer">("responses");
let guestName = $state(
	untrack(() => (data.user ? "" : (data.participant?.name ?? ""))),
);
let guestConfirmed = $state(
	untrack(() => !data.user && data.participant !== null),
);
let guestError = $state("");
let copyStatus = $state<"idle" | "copied" | "error">("idle");
let copyStatusResetTimer: ReturnType<typeof setTimeout> | undefined;

let hoveredResponseId = $state<string | null>(null);
let selectedResponseIds = $state<string[]>([]);

// Hover previews one hour; clicking pins it so the participant states stay
// readable after the pointer leaves the grid.
let hoveredSlotBlock = $state<SlotBlock | null>(null);
let selectedSlotBlock = $state<SlotBlock | null>(null);
const activeSlotBlock = $derived(selectedSlotBlock ?? hoveredSlotBlock);

const dates = $derived(data.event.proposedDates);
const isGuestViewer = $derived(!data.user);
const loginRedirectTarget = $derived(`${page.url.pathname}${page.url.search}`);
const eventColor = $derived(data.event.color);
const headerHasColor = $derived(eventColor !== "");
const headerIsLight = $derived(!headerHasColor || isLightColor(eventColor));
const headerTitleClass = $derived(
	headerIsLight ? "text-foreground" : "text-background",
);
const headerMutedClass = $derived(
	headerIsLight ? "text-foreground/70" : "text-background/70",
);
const startMinute = $derived(parseTime(data.event.startTime) ?? 0);
const endMinute = $derived(parseTime(data.event.endTime) ?? MINUTES_PER_DAY);
const isolatedResponse = $derived(
	activeSlotBlock
		? null
		: hoveredResponseId
			? (data.responses.find(
					(response: PublicResponse) => response.id === hoveredResponseId,
				) ?? null)
			: null,
);

const slotYesIds = $derived.by(() => new Set(activeSlotBlock?.yesIds ?? []));
const slotMaybeIds = $derived.by(
	() => new Set(activeSlotBlock?.maybeIds ?? []),
);

function slotStatusFor(id: string): "yes" | "maybe" | "no" | null {
	if (!activeSlotBlock) return null;
	if (slotYesIds.has(id)) return "yes";
	if (slotMaybeIds.has(id)) return "maybe";
	return "no";
}

const selectedResponses = $derived(
	selectedResponseIds.length > 0
		? data.responses.filter((response: PublicResponse) =>
				selectedResponseIds.includes(response.id),
			)
		: [],
);
const selectedResponseCount = $derived(selectedResponses.length);
const everyoneActive = $derived(
	selectedResponseIds.length === 0 && !hoveredResponseId,
);
const answerHeading = $derived(
	data.participant ? "Update your availability" : "Add your availability",
);
const availabilityLabel = $derived(
	isolatedResponse
		? `${isolatedResponse.name}'s availability`
		: selectedResponseCount > 0
			? "Selected availability"
			: "Everyone's availability",
);

const responsesHeading = $derived(
	isolatedResponse
		? `${isolatedResponse.name}'s availability`
		: selectedResponseCount === 0
			? "Everyone's availability"
			: selectedResponseCount === 1
				? `${selectedResponses[0].name}'s availability`
				: "Selected availability",
);
const responsesSubtitle = $derived(
	isolatedResponse
		? "Showing only this participant's selected times."
		: selectedResponseCount > 0
			? `Showing ${selectedResponseCount} selected ${selectedResponseCount === 1 ? "person" : "people"}.`
			: "Hover a name to preview their schedule. Check people to compare, or select a time to see who's free.",
);

const creatorLabel = $derived.by(() => {
	const names = data.event.creators;
	if (names.length === 0) return null;
	if (names.length === 1) return `By ${names[0]}`;
	return `By ${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
});

const timeLabel = $derived(
	data.event.startTime && data.event.endTime
		? `${data.event.startTime} – ${data.event.endTime} · ${data.event.timezone}`
		: `All day · ${data.event.timezone}`,
);

const dateLabel = $derived.by(() => {
	const days = normalizeDays(dates);
	if (days.length === 0) return "";

	const format = (date: Date) =>
		date.toLocaleDateString("en-US", {
			month: "short",
			day: "numeric",
			year: "numeric",
		});

	const first = format(days[0]);
	if (days.length === 1) return first;

	const last = format(days[days.length - 1]);
	if (!areConsecutiveDays(days)) return `${days.length} days selected`;

	return first === last ? first : `${first} – ${last}`;
});

onDestroy(() => {
	clearTimeout(copyStatusResetTimer);
});

function isLightColor(hex: string): boolean {
	const value = hex.replace("#", "");
	if (!/^[0-9a-f]{6}$/i.test(value)) return false;

	const r = Number.parseInt(value.slice(0, 2), 16);
	const g = Number.parseInt(value.slice(2, 4), 16);
	const b = Number.parseInt(value.slice(4, 6), 16);
	return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
}

function markDirty() {
	saved = false;
}

function confirmGuest() {
	const name = guestName.trim();
	if (!name) {
		guestError = "Enter your name to continue.";
		return;
	}
	if (name.length > MAX_GUEST_NAME_LENGTH) {
		guestError = `Names can be at most ${MAX_GUEST_NAME_LENGTH} characters.`;
		return;
	}
	guestName = name;
	guestError = "";
	guestConfirmed = true;
}

async function openAnswer() {
	saved = false;
	hoveredResponseId = null;
	clearSlotSelection();
	view = "answer";

	// On a phone the calendar is painted with the finger, so the page can only be
	// scrolled from outside it. Frame the form right away, from its heading down
	// so the Save and Responses buttons stay on screen.
	if (!matchMedia("(pointer: coarse)").matches) return;
	await tick();
	document.getElementById("availability-heading")?.scrollIntoView({
		block: "start",
		behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
			? "auto"
			: "smooth",
	});
}

function closeAnswer() {
	hoveredResponseId = null;
	clearSlotSelection();
	view = "responses";
}

function showEveryone() {
	hoveredResponseId = null;
	selectedResponseIds = [];
}

function toggleResponse(id: string) {
	hoveredResponseId = null;
	selectedResponseIds = selectedResponseIds.includes(id)
		? selectedResponseIds.filter((selectedId) => selectedId !== id)
		: [...selectedResponseIds, id];
}

const handleRemoveGuestEnhance = (guestId: string): SubmitFunction => {
	return () => {
		return async ({ result, update }) => {
			await update();
			if (result.type !== "success") return;

			clearSlotSelection();
			if (hoveredResponseId === guestId) hoveredResponseId = null;
			const remaining = selectedResponseIds.filter(
				(selectedId) => selectedId !== guestId,
			);
			if (remaining.length === 0) showEveryone();
			else selectedResponseIds = remaining;
		};
	};
};

async function copyLink() {
	try {
		await navigator.clipboard.writeText(page.url.href);
		copyStatus = "copied";
	} catch {
		copyStatus = "error";
	}

	clearTimeout(copyStatusResetTimer);
	copyStatusResetTimer = setTimeout(() => {
		copyStatus = "idle";
	}, 2400);
}

const handleEnhance: SubmitFunction = () => {
	isSubmitting = true;
	saved = false;

	return async ({ result, update }) => {
		await update({ reset: false });
		isSubmitting = false;
		if (result.type === "success") {
			showEveryone();
			clearSlotSelection();
			if (isGuestViewer) guestConfirmed = true;
			saved = true;
			view = "responses";
		}
	};
};

function clearSlotSelection() {
	selectedSlotBlock = null;
	hoveredSlotBlock = null;
}

function handleBlockHover(block: SlotBlock | null) {
	if (selectedSlotBlock) return;
	hoveredSlotBlock = block;
}

function handleBlockSelect(block: SlotBlock | null) {
	if (!block) {
		clearSlotSelection();
		return;
	}

	const unpinning = selectedSlotBlock?.key === block.key;
	selectedSlotBlock = unpinning ? null : block;
	// Unpinning leaves the pointer on the slot, so fall back to the lighter
	// hover preview instead of dropping every state at once.
	hoveredSlotBlock = unpinning ? block : null;
}

function handleDocumentClick(event: MouseEvent) {
	const root = document.querySelector("[data-slot-selection-root]");
	if (root && !root.contains(event.target as Node)) {
		clearSlotSelection();
	}
}

function handleKeydown(event: KeyboardEvent) {
	if (event.key === "Escape") {
		clearSlotSelection();
	}
}

onMount(() => {
	document.addEventListener("click", handleDocumentClick);
	document.addEventListener("keydown", handleKeydown);

	return () => {
		document.removeEventListener("click", handleDocumentClick);
		document.removeEventListener("keydown", handleKeydown);
	};
});
</script>

<svelte:head>
	<title>{data.event.title} · neet</title>
	<meta
		name="description"
		content={data.event.description ||
			`Share your availability for ${data.event.title} and find a time that works for everyone.`}
	/>
</svelte:head>

<div class="page-shell">
	<header
		class={headerHasColor
			? "rounded-xl px-5 py-6 sm:px-7 sm:py-7"
			: "pb-2"}
		style:background-color={headerHasColor ? eventColor : undefined}
	>
		<div class="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
			<div class="min-w-0">
				<h1
					class={headerHasColor
						? `-ml-[0.04em] break-words font-semibold text-2xl tracking-tight sm:text-3xl ${headerTitleClass}`
						: "-ml-[0.04em] break-words font-semibold text-4xl text-foreground tracking-tight sm:text-5xl"}
				>
					{data.event.title}
				</h1>
				{#if data.event.description}
					<p
						class={headerHasColor
							? `mt-2 max-w-2xl whitespace-pre-wrap text-sm leading-6 ${headerMutedClass}`
							: "mt-3 max-w-2xl whitespace-pre-wrap text-muted-foreground text-sm leading-6"}
					>
						{data.event.description}
					</p>
				{/if}

				<div
					class={headerHasColor
						? `mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm ${headerMutedClass}`
						: "mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-muted-foreground text-xs"}
				>
					{#if creatorLabel}
						<span class="inline-flex items-center gap-1.5">
							<UserRoundIcon class="size-3.5" aria-hidden="true" />
							{creatorLabel}
						</span>
					{/if}
					<span class="inline-flex items-center gap-1.5">
						<CalendarIcon class="size-3.5" aria-hidden="true" />
						{dateLabel}
					</span>
					<span class="inline-flex items-center gap-1.5">
						<ClockIcon class="size-3.5" aria-hidden="true" />
						{timeLabel}
					</span>
				</div>
			</div>

			<Button
				variant={headerHasColor
					? headerIsLight
						? "outline"
						: "secondary"
					: "outline"}
				size="sm"
				class="self-start"
				onclick={copyLink}
				aria-live="polite"
			>
				{#if copyStatus === "copied"}
					<CheckIcon aria-hidden="true" />
					Copied
				{:else}
					<LinkIcon aria-hidden="true" />
					{copyStatus === "error" ? "Try again" : "Copy link"}
				{/if}
			</Button>
		</div>
	</header>

	{#snippet participantRow(response: PublicResponse)}
		{@const checked = selectedResponseIds.includes(response.id)}
		{@const status = slotStatusFor(response.id)}
		<div class="flex items-center gap-0.5">
			<label
				class={[
					"participant-row group relative flex min-w-0 flex-1 cursor-pointer items-center overflow-hidden rounded-md py-1.5 pr-2 font-medium text-sm transition-colors duration-150",
					checked ? "bg-muted/60" : "hover:bg-muted/60",
				]}
				onmouseenter={() => {
					if (!activeSlotBlock) hoveredResponseId = response.id;
				}}
			>
				<input
					type="checkbox"
					class="sr-only"
					checked={checked}
					onchange={() => toggleResponse(response.id)}
					onfocus={() => {
						if (!activeSlotBlock) hoveredResponseId = response.id;
					}}
					onblur={() => (hoveredResponseId = null)}
				/>
				<span
					class={[
						"participant-checkbox pointer-events-none absolute top-1/2 left-2 flex size-4 -translate-y-1/2 items-center justify-center rounded-[5px] border shadow-xs transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-focus-within:ring-2 group-focus-within:ring-ring/50",
						checked
							? "scale-100 border-primary bg-primary text-primary-foreground opacity-100"
							: "scale-90 border-input bg-background opacity-0 group-focus-within:scale-100 group-focus-within:opacity-100",
					]}
					aria-hidden="true"
				>
					<CheckIcon
						class={`size-3 transition-opacity duration-100 ${checked ? "opacity-100" : "opacity-0"}`}
					/>
				</span>
				<span
					class={[
						"participant-name flex min-w-0 flex-1 items-center gap-1.5 pr-6 pl-2 transition-[translate] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
						checked ? "translate-x-6" : "group-focus-within:translate-x-6",
						status === "yes" && "text-green-700",
						status === "maybe" && "text-amber-700",
						status === "no" && "text-muted-foreground line-through decoration-1",
					]}
				>
					<span class="truncate">{response.name}</span>
					{#if response.isGuest}
						<Badge
							variant="secondary"
							class="h-4 shrink-0 px-1.5 text-[10px] uppercase tracking-wide"
						>
							guest
						</Badge>
					{/if}
					{#if status}
						<span class="sr-only">
							— {status === "yes"
								? "available"
								: status === "maybe"
									? "if need be"
									: "not available"}
						</span>
					{/if}
				</span>
				<span
					class={[
						"participant-status-dot pointer-events-none absolute top-1/2 right-2 size-1.5 -translate-y-1/2 rounded-full transition-[opacity,translate,scale,background-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
						status
							? "translate-x-0 scale-100 opacity-100"
							: "translate-x-3 scale-50 opacity-0",
						status === "yes" && "bg-green-700",
						status === "maybe" && "bg-amber-500",
						status === "no" && "bg-neutral-300",
						{ "is-hiding": !status },
					]}
					aria-hidden="true"
				></span>
			</label>
			{#if data.canManage && response.isGuest}
				<form
					method="POST"
					action="?/removeGuestResponse"
					use:enhance={handleRemoveGuestEnhance(response.id)}
				>
					<input type="hidden" name="participantId" value={response.id} />
					<button
						type="submit"
						class="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50"
						aria-label={`Remove guest response from ${response.name}`}
						title="Remove guest response"
					>
						<XIcon class="size-3.5" aria-hidden="true" />
					</button>
				</form>
			{/if}
		</div>
	{/snippet}

	{#snippet responsesSidebar()}
		<aside
			aria-labelledby="participants-heading"
			class="border-border border-t pt-5 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-6"
		>
			<h2 id="participants-heading" class="font-semibold text-base">
				Responses
			</h2>
			<p class="mt-0.5 text-muted-foreground text-xs">
				{data.responses.length} participant{data.responses.length === 1 ? "" : "s"}
			</p>

			{#if data.canManage}
				<form method="POST" action="?/toggleGuestAccess" use:enhance class="mt-3">
					<input
						type="hidden"
						name="allowGuests"
						value={data.event.allowGuests ? "false" : "true"}
					/>
					<Button
						type="submit"
						variant="outline"
						size="sm"
						class="w-full justify-between"
					>
						<span class="inline-flex items-center gap-1.5">
							<UserPlusIcon class="size-3.5" aria-hidden="true" />
							Guest access
						</span>
						<Badge variant={data.event.allowGuests ? "default" : "outline"}>
							{data.event.allowGuests ? "On" : "Off"}
						</Badge>
					</Button>
					{#if form?.guestAccessError}
						<p class="mt-2 text-destructive text-xs" role="alert">
							{form.guestAccessError}
						</p>
					{/if}
				</form>
			{/if}

			{#if data.responses.length === 0}
				<p class="mt-3 text-muted-foreground text-xs">No responses yet.</p>
			{:else}
				<div
					role="group"
					aria-label="Participant filters"
					class="mt-2.5 flex flex-col gap-0.5"
					onmouseleave={() => (hoveredResponseId = null)}
				>
					<button
						type="button"
						aria-pressed={everyoneActive}
						onmouseenter={() => (hoveredResponseId = null)}
						onclick={showEveryone}
						class={[
							"w-full cursor-pointer rounded-md px-2 py-1.5 text-left font-medium text-sm transition-colors duration-150",
							everyoneActive
								? "bg-muted text-foreground"
								: "text-foreground hover:bg-muted/60",
						]}
					>
						Everyone
					</button>

					{#each data.responses as response (response.id)}
						{@render participantRow(response)}
					{/each}
				</div>
				{#if form?.removeGuestError}
					<p class="mt-2 text-destructive text-xs" role="alert">
						{form.removeGuestError}
					</p>
				{/if}
			{/if}

			<Separator class="my-4" />

			<section aria-labelledby="best-time-heading">
				<h2 id="best-time-heading" class="font-semibold text-base">
					Best time
				</h2>
				<p class="mt-1.5 font-semibold text-sm">No best time yet</p>
				<p class="mt-1 text-muted-foreground text-xs leading-4">
					A suggested time will appear once availability has been compared.
				</p>
			</section>
		</aside>
	{/snippet}

	<div class="mt-8">
		{#if view === "responses"}
			<div
				class="grid gap-8 xl:grid-cols-[minmax(0,1fr)_14rem] xl:gap-8"
				data-slot-selection-root
			>
			<section aria-labelledby="responses-heading" class="min-w-0">
				<div
					class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"
				>
					<div>
						<h2
							id="responses-heading"
							class="font-semibold text-2xl tracking-tight"
						>
							{responsesHeading}
						</h2>
						<p class="mt-1 text-muted-foreground text-sm">
							{responsesSubtitle}
						</p>
					</div>

					<div class="flex items-center gap-3 self-start">
						{#if saved}
							<span
								class="flex items-center gap-1.5 text-green-700 text-xs dark:text-green-500"
								aria-live="polite"
							>
								<CheckIcon class="size-3.5" aria-hidden="true" />
								Saved
							</span>
						{/if}
						<Button onclick={openAnswer}>
							{data.participant ? "Update availability" : "Add availability"}
						</Button>
					</div>
				</div>

				<div class="mt-6">
					<AvailabilityResponses
						{dates}
						{startMinute}
						{endMinute}
						responses={data.responses}
						counts={data.heat}
						activeId={activeSlotBlock ? null : hoveredResponseId}
						selectedIds={selectedResponseIds}
						label={availabilityLabel}
						hoveredBlockKey={hoveredSlotBlock?.key ?? null}
						selectedBlockKey={selectedSlotBlock?.key ?? null}
						onBlockHover={handleBlockHover}
						onBlockSelect={handleBlockSelect}
					/>
				</div>
			</section>

			{@render responsesSidebar()}
		</div>
	{:else if isGuestViewer && !guestConfirmed}
		<section
			aria-labelledby="availability-heading"
			class="mx-auto w-full max-w-md rounded-2xl border border-border bg-card px-5 py-6 sm:px-7"
		>
			<div class="flex items-start justify-between gap-4">
				<div>
					<h2
						id="availability-heading"
						class="scroll-mt-[calc(var(--header-h)+1rem)] font-semibold text-2xl tracking-tight"
					>
						Answer as a guest
					</h2>
					<p class="mt-1.5 text-muted-foreground text-sm">
						Enter your name to share your availability for this event. No
						account needed.
					</p>
				</div>
				<Button type="button" variant="outline" size="sm" onclick={closeAnswer}>
					<ArrowLeftIcon aria-hidden="true" />
					Responses
				</Button>
			</div>

			<form
				class="mt-5 space-y-2"
				onsubmit={(event) => {
					event.preventDefault();
					confirmGuest();
				}}
			>
				<Label for="guest-name">Your name</Label>
				<Input
					id="guest-name"
					name="name"
					bind:value={guestName}
					maxlength={MAX_GUEST_NAME_LENGTH}
					autocomplete="name"
					placeholder="Your name"
					required
					class="h-11 sm:h-9"
					aria-invalid={guestError ? "true" : undefined}
					oninput={() => (guestError = "")}
				/>
				{#if guestError}
					<p class="text-destructive text-xs" role="alert">{guestError}</p>
				{/if}
				<Button type="submit" class="mt-2 h-11 w-full sm:h-9">
					Continue as guest
				</Button>
			</form>

			<div class="my-5 flex items-center gap-3">
				<Separator class="flex-1" />
				<span class="text-muted-foreground text-xs">or</span>
				<Separator class="flex-1" />
			</div>

			<GoogleSignInButton
				class="w-full justify-center"
				callbackURL={loginRedirectTarget}
				errorCallbackURL={`/login?redirectTo=${encodeURIComponent(loginRedirectTarget)}`}
			/>
			<p class="mt-3 text-center text-muted-foreground text-xs leading-5">
				Workspace members can sign in to answer as themselves.
			</p>
		</section>
	{:else}
		<div class="grid gap-8 xl:grid-cols-[minmax(0,1fr)_14rem] xl:gap-8">
			<form
				method="POST"
				action="?/saveAvailability"
				use:enhance={handleEnhance}
				class="min-w-0"
			>
				<input type="hidden" name="selected" value={JSON.stringify(selected)} />

				<section aria-labelledby="availability-heading" class="min-w-0">
					<div
						class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"
					>
						<div>
							<h2
								id="availability-heading"
								class="scroll-mt-[calc(var(--header-h)+1rem)] font-semibold text-2xl tracking-tight"
							>
								{answerHeading}
							</h2>
							<p class="mt-1 text-muted-foreground text-sm">
								Click and drag to mark your available times.
							</p>
						</div>

						<div class="flex flex-col gap-2 self-start sm:items-end">
							<div class="flex flex-wrap items-center gap-2">
								<Button type="button" variant="outline" onclick={closeAnswer}>
									<ArrowLeftIcon aria-hidden="true" />
									Responses
								</Button>
								{#if dates.length > 0}
									<Button
										type="submit"
										disabled={isSubmitting}
										aria-busy={isSubmitting}
									>
										{#if isSubmitting}
											<LoaderCircle class="animate-spin" aria-hidden="true" />
											Saving…
										{:else}
											Save availability
										{/if}
									</Button>
								{/if}
							</div>
							{#if form?.message}
								<span class="text-destructive text-xs" aria-live="polite">
									{form.message}
								</span>
							{/if}
						</div>
					</div>

					<div class="mt-5 flex flex-wrap items-end gap-x-5 gap-y-4">
						<div class="w-full space-y-1.5 sm:w-52">
							{#if isGuestViewer}
								<Label
									for="guest-name"
									class="font-medium text-[11px] text-muted-foreground uppercase tracking-wide"
								>
									Answering as
								</Label>
								<Input
									id="guest-name"
									name="name"
									bind:value={guestName}
									maxlength={MAX_GUEST_NAME_LENGTH}
									autocomplete="name"
									placeholder="Your name"
									required
									class="h-9"
								/>
							{:else}
								<span
									class="font-medium text-[11px] text-muted-foreground uppercase tracking-wide"
								>
									Answering as
								</span>
								<p class="flex h-9 items-center gap-2 text-sm">
									{#if data.user?.image}
										<img
											src={data.user.image}
											alt=""
											width="20"
											height="20"
											class="size-5 shrink-0 rounded-full"
										/>
									{/if}
									<span class="truncate">{data.user?.name ?? "Your account"}</span>
								</p>
							{/if}
						</div>

						<div class="w-full space-y-1.5 sm:w-52">
							<Label
								for="timezone"
								class="font-medium text-[11px] text-muted-foreground uppercase tracking-wide"
							>
								Timezone
							</Label>
							<Select.Root type="single" value={data.event.timezone}>
								<Select.Trigger id="timezone" class="w-full" aria-label="Timezone">
									<Select.Value placeholder="Select a timezone" />
								</Select.Trigger>
								<Select.Content>
									<Select.Item value={data.event.timezone} label={data.event.timezone}>
										{data.event.timezone}
									</Select.Item>
								</Select.Content>
							</Select.Root>
						</div>

						<div
							class="flex items-center gap-1 self-end pb-0.5"
							role="group"
							aria-label="Marking as"
						>
							<Button
								type="button"
								size="sm"
								variant={brush === "yes" ? "secondary" : "ghost"}
								aria-pressed={brush === "yes"}
								onclick={() => (brush = "yes")}
								class="gap-2"
							>
								<span class="size-2 rounded-[2px] bg-green-700" aria-hidden="true"></span>
								Yes
							</Button>
							<Button
								type="button"
								size="sm"
								variant={brush === "maybe" ? "secondary" : "ghost"}
								aria-pressed={brush === "maybe"}
								onclick={() => (brush = "maybe")}
								class="gap-2"
							>
								<span class="size-2 rounded-[2px] bg-yellow-600" aria-hidden="true"></span>
								If need be
							</Button>
						</div>
					</div>

					{#if dates.length > 0}
						<div class="-mx-4 mt-4">
							<TimeGrid
								{dates}
								{startMinute}
								{endMinute}
								mode={brush}
								bind:selected
								onchange={markDirty}
								label="Your availability for {data.event.title}"
							/>
						</div>
					{:else}
						<p class="mt-6 text-muted-foreground text-sm">
							This event has no proposed dates yet.
						</p>
					{/if}
				</section>
			</form>

			{@render responsesSidebar()}
		</div>
		{/if}
	</div>
</div>


<style>
	@media (hover: hover) and (pointer: fine) {
		.participant-row:hover .participant-checkbox {
			opacity: 1;
			scale: 1;
		}

		.participant-row:hover .participant-name {
			translate: 1.5rem 0;
		}
	}

	/* Exits are quicker than entrances, but the dot still holds its opacity
	   briefly so the slide out reads as motion instead of a blink. */
	.participant-status-dot.is-hiding {
		transition:
			translate 100ms cubic-bezier(0.23, 1, 0.32, 1),
			scale 100ms cubic-bezier(0.23, 1, 0.32, 1),
			opacity 50ms linear 20ms,
			background-color 100ms ease-out;
	}

	@media (prefers-reduced-motion: reduce) {
		.participant-checkbox {
			scale: 1;
			transition-property: opacity;
		}

		.participant-status-dot,
		.participant-status-dot.is-hiding {
			translate: 0 -50%;
			scale: 1;
			transition-property: opacity;
		}

		.participant-name {
			transition: none;
		}
	}
</style>
