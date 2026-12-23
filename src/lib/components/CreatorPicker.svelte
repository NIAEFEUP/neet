<script lang="ts">
import LoaderCircle from "@lucide/svelte/icons/loader-circle";
import PlusIcon from "@lucide/svelte/icons/plus";
import UsersRoundIcon from "@lucide/svelte/icons/users-round";
import XIcon from "@lucide/svelte/icons/x";
import { onDestroy } from "svelte";
import { Badge } from "$lib/components/ui/badge";
import { Button } from "$lib/components/ui/button";
import * as Command from "$lib/components/ui/command";
import * as Popover from "$lib/components/ui/popover";
import { MAX_CO_CREATORS, type MemberOption } from "$lib/members";

type CurrentUser = {
	id: string;
	name: string;
};

let {
	currentUser,
	selected = $bindable([]),
	isLight = true,
}: {
	currentUser: CurrentUser;
	selected?: MemberOption[];
	isLight?: boolean;
} = $props();

let query = $state("");
let results = $state<MemberOption[]>([]);
let searching = $state(false);
let searchError = $state("");
let pickerOpen = $state(false);

let debounceTimer: ReturnType<typeof setTimeout> | undefined;
let controller: AbortController | undefined;

const atLimit = $derived(selected.length >= MAX_CO_CREATORS);
const visibleResults = $derived(
	results.filter(
		(member) =>
			member.id !== currentUser.id &&
			!selected.some((picked) => picked.id === member.id),
	),
);
const queryTooShort = $derived(query.trim().length < 2);

const mutedClass = $derived(
	isLight ? "text-foreground/70" : "text-background/70",
);
const chipClass = $derived(
	isLight
		? "border-foreground/10 bg-foreground/5 text-foreground"
		: "border-background/20 bg-background/10 text-background",
);
const addButtonClass = $derived(
	isLight
		? "text-foreground/70 hover:bg-foreground/5 hover:text-foreground"
		: "text-background/70 hover:bg-background/10 hover:text-background",
);
const removeButtonClass = $derived(
	isLight
		? "text-foreground/60 hover:bg-foreground/10 hover:text-foreground"
		: "text-background/60 hover:bg-background/15 hover:text-background",
);

function clearSearch() {
	clearTimeout(debounceTimer);
	controller?.abort();
	controller = undefined;
	results = [];
	searching = false;
	searchError = "";
}

async function runSearch(term: string, request: AbortController) {
	try {
		const response = await fetch(`/api/members?q=${encodeURIComponent(term)}`, {
			signal: request.signal,
		});
		if (!response.ok) throw new Error("Search failed");

		const payload = (await response.json()) as { members?: MemberOption[] };
		if (request !== controller) return;
		results = Array.isArray(payload.members) ? payload.members : [];
	} catch {
		if (request.signal.aborted || request !== controller) return;
		results = [];
		searchError = "Couldn't search members. Try again.";
	} finally {
		if (!request.signal.aborted && request === controller) {
			searching = false;
		}
	}
}

function handleInput(value: string) {
	query = value;
	clearTimeout(debounceTimer);
	controller?.abort();
	controller = undefined;
	searchError = "";

	const term = value.trim();
	if (term.length < 2) {
		results = [];
		searching = false;
		return;
	}

	const request = new AbortController();
	controller = request;
	searching = true;

	debounceTimer = setTimeout(() => {
		void runSearch(term, request);
	}, 180);
}

function handleOpenChange(nextOpen: boolean) {
	pickerOpen = nextOpen;
	if (!nextOpen) {
		query = "";
		clearSearch();
	}
}

onDestroy(() => {
	clearTimeout(debounceTimer);
	controller?.abort();
});

function addMember(member: MemberOption) {
	if (atLimit || selected.some((picked) => picked.id === member.id)) return;

	selected = [...selected, member];
	query = "";
	clearSearch();
	if (selected.length >= MAX_CO_CREATORS) pickerOpen = false;
}

function removeMember(id: string) {
	selected = selected.filter((member) => member.id !== id);
}
</script>

<div class="mt-4 flex flex-wrap items-center gap-2.5 text-sm">
	<span class={`inline-flex items-center gap-1.5 ${mutedClass}`}>
		<UsersRoundIcon class="size-3.5" aria-hidden="true" />
		Creators
	</span>

	<Badge
		variant="outline"
		class={`h-8 max-w-full min-w-0 gap-1.5 rounded-[min(var(--radius-md),8px)] px-2.5 py-0 text-xs font-medium sm:h-7 ${chipClass}`}
	>
		<span class="min-w-0 truncate">{currentUser.name}</span>
		<span class={`shrink-0 text-[11px] ${mutedClass}`}>You</span>
	</Badge>

	{#each selected as member (member.id)}
		<Badge
			variant="outline"
			class={`h-8 max-w-full min-w-0 gap-1 overflow-visible rounded-[min(var(--radius-md),8px)] pr-1 pl-2.5 py-0 text-xs font-medium sm:h-7 ${chipClass}`}
		>
			<span class="min-w-0 truncate">{member.name}</span>
			<Button
				type="button"
				variant="ghost"
				size="icon-xs"
				aria-label={`Remove ${member.name}`}
				onclick={() => removeMember(member.id)}
				class={`relative size-6 shrink-0 rounded-[min(var(--radius-md),6px)] p-0 after:absolute after:-inset-2.5 after:content-[''] active:scale-90 sm:size-5 ${removeButtonClass}`}
			>
				<XIcon class="size-3" aria-hidden="true" />
			</Button>
		</Badge>
	{/each}

	{#if atLimit}
		<span class={`text-xs ${mutedClass}`}>
			Up to {MAX_CO_CREATORS} co-creators
		</span>
	{:else}
		<Popover.Root
			bind:open={pickerOpen}
			onOpenChange={handleOpenChange}
		>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="ghost"
						size="xs"
						aria-label="Add creator"
						class={`relative h-8 rounded-[min(var(--radius-md),8px)] px-2.5 text-xs font-medium after:absolute after:-inset-x-1 after:-inset-y-1.5 after:content-[''] active:scale-95 sm:h-7 ${addButtonClass}`}
					>
						<PlusIcon class="size-3" aria-hidden="true" />
						Add
					</Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Content
				align="start"
				sideOffset={6}
				collisionPadding={8}
				class="overflow-hidden rounded-xl! p-0"
			>
				<Command.Root shouldFilter={false} label="Search members">
					<Command.Input
						placeholder="Search by name or email"
						autofocus
						autocomplete="off"
						bind:value={query}
						oninput={(event) => handleInput(event.currentTarget.value)}
						onkeydown={(event) => {
							// Enter picks a member; it should never submit the event form.
							if (event.key === "Enter") event.preventDefault();
						}}
					/>
					<Command.List class="max-h-64">
						{#if searching}
							<div
								class="flex items-center justify-center gap-2 px-2 py-6 text-muted-foreground text-sm"
								aria-live="polite"
							>
								<LoaderCircle
									class="size-3.5 animate-spin"
									aria-hidden="true"
								/>
								Searching…
							</div>
						{:else if searchError}
							<p
								class="px-2 py-6 text-center text-destructive text-sm"
								role="alert"
							>
								{searchError}
							</p>
						{:else if queryTooShort}
							<p class="px-2 py-6 text-center text-muted-foreground text-sm">
								Type at least 2 characters to search.
							</p>
						{:else if visibleResults.length === 0}
							<Command.Empty>No members found.</Command.Empty>
						{:else}
							<Command.Group heading="Members">
								{#each visibleResults as member (member.id)}
									<Command.Item
										value={member.id}
										onSelect={() => addMember(member)}
										class="touch-manipulation items-start py-2 active:bg-muted"
									>
										<div class="flex min-w-0 flex-1 flex-col gap-0.5">
											<span class="truncate font-medium">{member.name}</span>
											<span class="truncate text-muted-foreground text-xs">
												{member.email}
											</span>
										</div>
									</Command.Item>
								{/each}
							</Command.Group>
						{/if}
					</Command.List>
				</Command.Root>
			</Popover.Content>
		</Popover.Root>
	{/if}

	{#each selected as member (member.id)}
		<input type="hidden" name="creatorIds" value={member.id} />
	{/each}
</div>
