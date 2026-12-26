<script lang="ts">
import CheckIcon from "@lucide/svelte/icons/check";
import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
import ListIcon from "@lucide/svelte/icons/list";
import LogOutIcon from "@lucide/svelte/icons/log-out";
import PlusIcon from "@lucide/svelte/icons/plus";
import { onMount } from "svelte";
import { afterNavigate, goto } from "$app/navigation";
import { resolve } from "$app/paths";
import { page } from "$app/state";
import logo from "$lib/assets/favicon.svg";
import { authClient } from "$lib/client/auth-client";
import * as Popover from "$lib/components/ui/popover";
import { Separator } from "$lib/components/ui/separator";
import * as Tooltip from "$lib/components/ui/tooltip";
import { eventBadgeColor } from "$lib/event-color";
import { cn } from "$lib/utils.js";

type SidebarUser = {
	id: string;
	name: string;
	email: string;
	image?: string | null;
};

type SidebarEvent = {
	id: string;
	title: string;
};

let {
	user,
	events = [],
}: {
	user: SidebarUser | null;
	events?: SidebarEvent[];
} = $props();

let menuOpen = $state(false);
let eventsOpen = $state(false);
let profileOpen = $state(false);
let signingOut = $state(false);
let signOutError = $state("");

const activeEventId = $derived(
	page.route.id === "/e/[id]" ? page.params.id : null,
);

function initialOf(value: string | null | undefined) {
	return Array.from(value?.trim() ?? "")[0]?.toUpperCase() || "?";
}

const initial = $derived(initialOf(user?.name));
const isCreating = $derived(page.route.id === "/create");
const activeEvent = $derived(
	events.find((event) => event.id === activeEventId) ?? null,
);
const activeEventColor = $derived(
	activeEvent ? eventBadgeColor(activeEvent) : null,
);
const activeEventIndex = $derived(
	events.findIndex((event) => event.id === activeEventId),
);
const activeIndex = $derived(
	activeEventIndex >= 0 ? activeEventIndex : isCreating ? events.length : -1,
);

$effect(() => {
	const locked = eventsOpen || profileOpen;
	if (!locked) return;
	document.documentElement.classList.add("nav-panel-open");
	return () => {
		document.documentElement.classList.remove("nav-panel-open");
	};
});

afterNavigate(() => {
	closeMobilePanels();
});

onMount(() => {
	const query = window.matchMedia("(max-width: 39.999rem)");
	const update = () => {
		if (!query.matches) {
			eventsOpen = false;
			profileOpen = false;
		}
	};
	query.addEventListener("change", update);
	return () => query.removeEventListener("change", update);
});

function closeMobilePanels() {
	eventsOpen = false;
	profileOpen = false;
	signOutError = "";
}

function handleWindowClick(event: MouseEvent) {
	if (!eventsOpen && !profileOpen) return;
	const target = event.target;
	if (target instanceof Element && target.closest(".rail")) return;
	closeMobilePanels();
}

function handleWindowKeydown(event: KeyboardEvent) {
	if (event.key !== "Escape") return;
	const active = document.activeElement;
	if (
		eventsOpen &&
		active instanceof Element &&
		active.closest("#mobile-events-panel")
	) {
		document.querySelector<HTMLButtonElement>(".events-trigger")?.focus();
	}
	if (
		profileOpen &&
		active instanceof Element &&
		active.closest("#mobile-profile-panel")
	) {
		document
			.querySelector<HTMLButtonElement>(".mobile-profile-trigger")
			?.focus();
	}
	closeMobilePanels();
}

async function signOut() {
	signingOut = true;
	signOutError = "";
	try {
		const result = await authClient.signOut();
		if (result.error) {
			signOutError = result.error.message || "Couldn't log out. Try again.";
			signingOut = false;
			return;
		}
	} catch {
		signOutError = "Couldn't log out. Try again.";
		signingOut = false;
		return;
	}
	signingOut = false;
	menuOpen = false;
	profileOpen = false;
	await goto(resolve("/login"), { invalidateAll: true });
}
</script>

{#snippet avatarContent()}
	{#if user?.image}
		<img src={user.image} alt="" width="32" height="32" class="size-full object-cover" />
	{:else}
		<span aria-hidden="true">
			{initial}
		</span>
	{/if}
{/snippet}

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<Tooltip.Provider delayDuration={200}>
	<aside aria-label="Sidebar" class="rail">
		<div class="mobile-row">
			<a
				href={resolve("/")}
				aria-label="neet home"
				title="neet home"
				onclick={closeMobilePanels}
				class="sidebar-home shrink-0 transition-transform duration-100 ease-[var(--ease-out)] hover:scale-[1.03] active:scale-[0.97]"
			>
				<img src={logo} alt="" width="28" height="28" class="size-6 sm:size-7" />
			</a>

			<button
				type="button"
				aria-label={eventsOpen ? "Close events list" : "Open events list"}
				aria-expanded={eventsOpen}
				aria-controls="mobile-events-panel"
				onclick={() => {
					profileOpen = false;
					eventsOpen = !eventsOpen;
				}}
				class="events-trigger flex h-11 min-w-0 flex-1 items-center gap-2 rounded-[12px] px-2 text-left transition-transform duration-100 ease-[var(--ease-out)] rail-hover active:scale-[0.98] sm:hidden"
			>
				{#if activeEvent && activeEventColor}
					<span
						class="tile flex size-8 shrink-0 items-center justify-center font-semibold text-[12px] tracking-[-0.01em]"
						style:background-color={activeEventColor.background}
						style:color={activeEventColor.foreground}
					>
						{initialOf(activeEvent.title)}
					</span>
					<span class="min-w-0 flex-1 truncate font-medium text-[13px] rail-text">
						{activeEvent.title}
					</span>
				{:else}
					<span class="tile grid size-8 shrink-0 place-items-center rail-subtle rail-text-60">
						<ListIcon class="size-4" aria-hidden="true" />
					</span>
					<span class="flex-1 font-medium text-[13px] rail-text-80">
						Events
					</span>
				{/if}
				<ChevronDownIcon
					class={cn(
						"size-3.5 shrink-0 rail-text-45 transition-transform duration-150 ease-[var(--ease-out)]",
						eventsOpen && "rotate-180",
					)}
					aria-hidden="true"
				/>
			</button>

			<a
				href={resolve("/create")}
				aria-label="New event"
				aria-current={isCreating ? "page" : undefined}
				onclick={closeMobilePanels}
				class={cn(
					"create-button tile flex size-7 shrink-0 items-center justify-center rail-text-45 transition-transform duration-100 ease-[var(--ease-out)] hover:scale-[1.03] rail-hover-strong active:scale-[0.97] sm:hidden",
					isCreating && "rail-active rail-text",
				)}
			>
				<PlusIcon class="size-3.5" aria-hidden="true" />
			</a>

			{#if user}
				<button
					type="button"
					aria-label={profileOpen ? "Close account menu" : "Open account menu"}
					aria-expanded={profileOpen}
					aria-controls="mobile-profile-panel"
					onclick={() => {
						eventsOpen = false;
						signOutError = "";
						profileOpen = !profileOpen;
					}}
					class="mobile-profile-trigger avatar-trigger flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full rail-avatar font-semibold text-[11px] transition-transform duration-100 ease-[var(--ease-out)] hover:scale-[1.03] active:scale-[0.97] rail-expanded-ring sm:hidden"
				>
					{@render avatarContent()}
				</button>

				<Popover.Root bind:open={menuOpen}>
					<Popover.Trigger>
						{#snippet child({ props })}
							<button
								{...props}
								type="button"
								aria-label="Account menu"
								class="avatar-trigger hidden size-7 shrink-0 items-center justify-center overflow-hidden rounded-full rail-avatar font-semibold text-[11px] transition-transform duration-100 ease-[var(--ease-out)] hover:scale-[1.03] active:scale-[0.97] rail-expanded-ring sm:flex sm:size-8"
							>
								{@render avatarContent()}
							</button>
						{/snippet}
					</Popover.Trigger>
					<Popover.Content
						side="right"
						align="end"
						sideOffset={14}
						collisionPadding={12}
						class="w-60 gap-1 rounded-2xl! p-2 [corner-shape:squircle]"
					>
						<div class="flex min-w-0 flex-col gap-1 px-2.5 py-2">
							<span class="truncate font-medium text-[13px] leading-tight">
								{user.name}
							</span>
							<span class="truncate text-muted-foreground text-xs leading-tight">
								{user.email}
							</span>
						</div>
						<Separator class="my-0.5" />
						{#if signOutError}
							<p class="px-2.5 py-1 text-destructive text-xs" role="alert">
								{signOutError}
							</p>
						{/if}
						<button
							type="button"
							onclick={signOut}
							disabled={signingOut}
							class="flex h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left font-medium text-[13px] text-foreground transition-transform duration-100 ease-[var(--ease-out)] hover:bg-muted focus-visible:bg-muted focus-visible:outline-none active:scale-[0.99] disabled:opacity-50 [corner-shape:squircle]"
						>
							<LogOutIcon class="size-4 text-muted-foreground" aria-hidden="true" />
							{signingOut ? "Logging out…" : signOutError ? "Try again" : "Log out"}
						</button>
					</Popover.Content>
				</Popover.Root>
			{/if}
		</div>

		<div
			id="mobile-events-panel"
			class="mobile-panel"
			data-open={eventsOpen}
			inert={!eventsOpen}
		>
			<div class="mobile-panel-clip">
				<div class="mobile-panel-scroll">
					<div class="rail-divider mx-3 h-px"></div>
					<div class="flex flex-col gap-0.5 px-2 py-2">
						{#if events.length === 0}
							<p class="px-2.5 py-3 text-[13px] rail-text-70">
								No events yet.
							</p>
						{/if}
						{#each events as event (event.id)}
							{@const color = eventBadgeColor(event)}
							{@const active = activeEventId === event.id}
							<a
								href={resolve("/e/[id]", { id: event.id })}
								onclick={closeMobilePanels}
								aria-current={active ? "page" : undefined}
								class={cn(
									"flex min-h-12 items-center gap-3 rounded-[12px] px-2.5 py-2 text-left text-[13px] transition-transform duration-100 ease-[var(--ease-out)] active:scale-[0.98]",
									active
										? "rail-active rail-text"
										: "rail-text-80 rail-hover",
								)}
							>
								<span
									class="tile flex size-8 shrink-0 items-center justify-center font-semibold text-[12px] tracking-[-0.01em]"
									style:background-color={color.background}
									style:color={color.foreground}
								>
									{initialOf(event.title)}
								</span>
								<span class="min-w-0 flex-1 truncate font-medium">
									{event.title}
								</span>
								{#if active}
									<CheckIcon
										class="size-4 shrink-0 rail-text-70"
										aria-hidden="true"
									/>
								{/if}
							</a>
						{/each}
						<a
							href={resolve("/create")}
							onclick={closeMobilePanels}
							aria-current={isCreating ? "page" : undefined}
							class={cn(
								"flex min-h-12 items-center gap-3 rounded-[12px] px-2.5 py-2 text-left font-medium text-[13px] transition-transform duration-100 ease-[var(--ease-out)] active:scale-[0.98]",
								isCreating
									? "rail-active rail-text"
									: "rail-text-70 rail-hover",
							)}
						>
							<span class="tile grid size-8 shrink-0 place-items-center rail-subtle rail-text-60">
								<PlusIcon class="size-4" aria-hidden="true" />
							</span>
							New event
						</a>
					</div>
				</div>
			</div>
		</div>

		{#if user}
			<div
				id="mobile-profile-panel"
				class="mobile-panel"
				data-open={profileOpen}
				inert={!profileOpen}
			>
				<div class="mobile-panel-clip">
					<div class="mobile-panel-scroll">
						<div class="rail-divider mx-3 h-px"></div>
						<div class="flex flex-col gap-0.5 px-2 py-2">
							<div class="flex min-h-12 items-center gap-3 px-2.5 py-2">
								<span class="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full rail-avatar font-semibold text-[11px]">
									{#if user.image}
										<img
											src={user.image}
											alt=""
											width="32"
											height="32"
											class="size-full object-cover"
										/>
									{:else}
										<span aria-hidden="true">{initial}</span>
									{/if}
								</span>
								<div class="flex min-w-0 flex-1 flex-col gap-0.5">
									<span class="truncate font-medium text-[13px] rail-text leading-tight">
										{user.name}
									</span>
									<span class="truncate text-[12px] rail-text-70 leading-tight">
										{user.email}
									</span>
								</div>
							</div>
							{#if signOutError}
								<p class="px-2.5 text-[12px] rail-error" role="alert">
									{signOutError}
								</p>
							{/if}
							<button
								type="button"
								onclick={signOut}
								disabled={signingOut}
								class="flex min-h-12 w-full items-center gap-3 rounded-[12px] px-2.5 py-2 text-left font-medium text-[13px] rail-text-80 transition-transform duration-100 ease-[var(--ease-out)] rail-hover active:scale-[0.98] disabled:opacity-50"
							>
								<span class="tile grid size-8 shrink-0 place-items-center rail-subtle rail-text-60">
									<LogOutIcon class="size-4" aria-hidden="true" />
								</span>
								{signingOut ? "Logging out…" : signOutError ? "Try again" : "Log out"}
							</button>
						</div>
					</div>
				</div>
			</div>
		{/if}

		<nav
			aria-label="Events"
			class="relative hidden min-h-0 w-full flex-1 flex-col items-center gap-3 overflow-y-auto overscroll-contain py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex"
			style:--active-index={activeIndex}
		>
			{#if activeIndex >= 0}
				<span class="tile active-ring" aria-hidden="true"></span>
			{/if}

			{#each events as event (event.id)}
				{@const active = activeEventId === event.id}
				{@const color = eventBadgeColor(event)}
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props })}
							<a
								{...props}
								href={resolve("/e/[id]", { id: event.id })}
								aria-label={event.title}
								aria-current={active ? "page" : undefined}
								style:--event-bg={color.background}
								style:--event-bg-hover={color.backgroundHover}
								style:--event-fg={color.foreground}
								class="event-badge tile flex size-8 shrink-0 items-center justify-center font-semibold text-[12px] tracking-[-0.01em] transition-transform duration-100 ease-[var(--ease-out)] hover:scale-[1.03] active:scale-[0.97]"
							>
								{initialOf(event.title)}
							</a>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content
						side="right"
						sideOffset={10}
						class="rounded-lg px-2.5 py-1.5 font-medium text-[12px]"
					>
						{event.title}
					</Tooltip.Content>
				</Tooltip.Root>
			{/each}

			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props })}
						<a
							{...props}
							href={resolve("/create")}
							aria-label="New event"
							aria-current={isCreating ? "page" : undefined}
							class={cn(
								"create-button tile flex size-8 shrink-0 items-center justify-center rail-text-45 transition-transform duration-100 ease-[var(--ease-out)] hover:scale-[1.03] rail-hover-strong active:scale-[0.97]",
								isCreating && "rail-active rail-text",
							)}
						>
							<PlusIcon class="size-3.5" aria-hidden="true" />
						</a>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Content
					side="right"
					sideOffset={10}
					class="rounded-lg px-2.5 py-1.5 font-medium text-[12px]"
				>
					New event
				</Tooltip.Content>
			</Tooltip.Root>
		</nav>
	</aside>
</Tooltip.Provider>

<style>
	.rail {
		--rail-bg: #ffffff;
		--rail-border: #e8e8e8;
		--rail-shadow:
			0 1px 3px rgb(16 24 40 / 0.03),
			0 8px 24px rgb(16 24 40 / 0.055),
			0 20px 56px rgb(16 24 40 / 0.08),
			inset 0 1px 0 rgb(255 255 255 / 0.95);
		--rail-fg: #0a0a0a;
		--rail-fg-rgb: 10 10 10;
		--rail-ring: rgb(10 10 10 / 0.45);
		--rail-ring-open: rgb(10 10 10 / 0.55);
		--rail-focus: #0a0a0a;
		--rail-avatar-bg: #ededed;
		--rail-avatar-fg: #0a0a0a;
		--rail-error: #b42318;
		--rail-ring-offset: var(--rail-bg);
		position: fixed;
		z-index: 50;
		top: calc(var(--sidebar-edge) + env(safe-area-inset-top, 0px));
		bottom: calc(var(--sidebar-edge) + env(safe-area-inset-bottom, 0px));
		left: calc(var(--sidebar-edge) + env(safe-area-inset-left, 0px));
		display: flex;
		width: var(--sidebar-width);
		flex-direction: column;
		align-items: center;
		gap: 1rem;
		padding: 1rem 0;
		background: var(--rail-bg);
		border: 1px solid var(--rail-border);
		border-radius: 18px;
		box-shadow: var(--rail-shadow);
	}

	.rail :where(a, button):focus-visible {
		outline: 2px solid var(--rail-focus);
		outline-offset: 2px;
	}

	.rail-text-80 {
		color: rgb(var(--rail-fg-rgb) / 0.8);
	}

	.rail-text-70 {
		color: rgb(var(--rail-fg-rgb) / 0.7);
	}

	.rail-text-60 {
		color: rgb(var(--rail-fg-rgb) / 0.6);
	}

	.rail-text-55 {
		color: rgb(var(--rail-fg-rgb) / 0.55);
	}

	.rail-text-50 {
		color: rgb(var(--rail-fg-rgb) / 0.5);
	}

	.rail-text-45 {
		color: rgb(var(--rail-fg-rgb) / 0.45);
	}

	.rail-text {
		color: var(--rail-fg);
	}

	.rail-subtle {
		background-color: rgb(var(--rail-fg-rgb) / 0.045);
	}

	.rail-active {
		background-color: rgb(var(--rail-fg-rgb) / 0.08);
	}

	.rail-divider {
		background-color: rgb(var(--rail-fg-rgb) / 0.09);
	}

	.rail-avatar {
		background-color: var(--rail-avatar-bg);
		color: var(--rail-avatar-fg);
	}

	.rail-error {
		color: var(--rail-error);
	}

	.rail-expanded-ring[aria-expanded="true"] {
		box-shadow:
			0 0 0 2px var(--rail-ring-offset),
			0 0 0 4px var(--rail-ring-open);
	}

	@media (hover: hover) and (pointer: fine) {
		.rail-hover:hover {
			background-color: rgb(var(--rail-fg-rgb) / 0.045);
			color: var(--rail-fg);
		}

		.rail-hover-strong:hover {
			background-color: rgb(var(--rail-fg-rgb) / 0.08);
			color: var(--rail-fg);
		}
	}

	.mobile-row {
		display: contents;
	}

	.mobile-panel {
		display: none;
	}

	.tile {
		border-radius: 8px;
	}

	.event-badge,
	.create-button,
	.sidebar-home,
	.avatar-trigger {
		position: relative;
	}

	.event-badge {
		background-color: var(--event-bg);
		color: var(--event-fg);
	}

	.active-ring {
		position: absolute;
		top: 0.5rem;
		left: 50%;
		width: 2rem;
		height: 2rem;
		pointer-events: none;
		box-shadow:
			0 0 0 2px var(--rail-ring-offset),
			0 0 0 4px var(--rail-ring);
		transform: translate(-50%, calc(var(--active-index) * 2.75rem));
		transition: transform 200ms var(--ease-out);
	}

	@media (hover: hover) and (pointer: fine) {
		.event-badge:hover {
			background-color: var(--event-bg-hover);
		}
	}

	@supports (corner-shape: squircle) {
		.rail {
			border-radius: 22px;
			corner-shape: squircle;
		}

		.tile {
			border-radius: 12px;
			corner-shape: squircle;
		}
	}

	@media (max-width: 39.999rem) {
		.rail {
			top: calc(var(--sidebar-edge) + env(safe-area-inset-top, 0px));
			right: calc(var(--sidebar-edge) + env(safe-area-inset-right, 0px));
			bottom: auto;
			width: auto;
			max-width: 30rem;
			margin-inline: auto;
			flex-direction: column;
			align-items: stretch;
			gap: 0;
			padding: 0;
		}

		.mobile-row {
			display: flex;
			width: 100%;
			align-items: center;
			gap: 0.75rem;
			padding: 0.5rem 0.75rem;
		}

		.mobile-panel {
			display: grid;
			width: 100%;
			grid-template-rows: 0fr;
			transition: grid-template-rows 220ms var(--ease-out);
		}

		.mobile-panel[data-open="true"] {
			grid-template-rows: 1fr;
		}

		.mobile-panel-clip {
			min-height: 0;
			overflow: hidden;
		}

		.mobile-panel-scroll {
			max-height: min(62dvh, 24rem);
			overflow-y: auto;
			overscroll-behavior: contain;
		}

		.sidebar-home::after,
		.avatar-trigger::after {
			position: absolute;
			content: "";
			inset: -10px;
		}

		.create-button::after {
			position: absolute;
			content: "";
			inset: -8px;
		}
	}

	@media (min-width: 40rem) {
		.sidebar-home {
			order: 1;
		}

		.rail > nav {
			order: 2;
		}

		.avatar-trigger {
			order: 3;
		}

		.tile {
			border-radius: 9px;
		}

		@supports (corner-shape: squircle) {
			.tile {
				border-radius: 14px;
				corner-shape: squircle;
			}
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.active-ring,
		.mobile-panel {
			transition: none;
		}
	}

</style>
