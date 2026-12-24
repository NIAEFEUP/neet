<script lang="ts">
import LogOutIcon from "@lucide/svelte/icons/log-out";
import PlusIcon from "@lucide/svelte/icons/plus";
import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import { page } from "$app/state";
import logo from "$lib/assets/favicon.svg";
import { authClient } from "$lib/client/auth-client";
import * as Popover from "$lib/components/ui/popover";
import { Separator } from "$lib/components/ui/separator";
import * as Tooltip from "$lib/components/ui/tooltip";
import { EVENT_BADGE_FOREGROUND, eventBadgeColor } from "$lib/event-color";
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
let signingOut = $state(false);

const activeEventId = $derived(
	page.route.id === "/e/[id]" ? page.params.id : null,
);
const initial = $derived(user?.name.trim().charAt(0).toUpperCase() || "?");
const isCreating = $derived(page.route.id === "/create");
const activeEventIndex = $derived(
	events.findIndex((event) => event.id === activeEventId),
);
const activeIndex = $derived(
	activeEventIndex >= 0 ? activeEventIndex : isCreating ? events.length : -1,
);

async function signOut() {
	signingOut = true;
	menuOpen = false;
	try {
		await authClient.signOut();
	} catch {
		// Even if the request fails, drop the client anyway.
	}
	signingOut = false;
	await goto(resolve("/login"), { invalidateAll: true });
}
</script>

<Tooltip.Provider delayDuration={200}>
	<aside
		aria-label="Sidebar"
		class="rail fixed z-50 flex flex-col items-center gap-3 py-3 sm:gap-4 sm:py-4"
		style="top: calc(var(--sidebar-edge) + env(safe-area-inset-top, 0px)); bottom: calc(var(--sidebar-edge) + env(safe-area-inset-bottom, 0px)); left: calc(var(--sidebar-edge) + env(safe-area-inset-left, 0px)); width: var(--sidebar-width);"
	>
		<a
			href={resolve("/")}
			aria-label="neet home"
			title="neet home"
			class="shrink-0 transition-transform duration-100 ease-[var(--ease-out)] hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717] focus-visible:outline-none active:scale-[0.97]"
		>
			<img src={logo} alt="" width="28" height="28" class="size-6 sm:size-7" />
		</a>

		<nav
			aria-label="Events"
			class="relative flex min-h-0 w-full flex-1 flex-col items-center gap-2.5 overflow-y-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-3"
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
								style:--event-fg={EVENT_BADGE_FOREGROUND}
								class="event-badge tile flex size-7 shrink-0 items-center justify-center font-semibold text-[11px] tracking-[-0.01em] transition-transform duration-100 ease-[var(--ease-out)] hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717] focus-visible:outline-none active:scale-[0.97] sm:size-8 sm:text-[12px]"
							>
								{event.title.trim().charAt(0).toUpperCase() || "?"}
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
								"tile flex size-7 shrink-0 items-center justify-center text-white/45 transition-transform duration-100 ease-[var(--ease-out)] hover:scale-[1.03] hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717] focus-visible:outline-none active:scale-[0.97] sm:size-8",
								isCreating && "bg-white/10 text-white",
							)}
						>
							<PlusIcon class="size-3 sm:size-3.5" aria-hidden="true" />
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

	{#if user}
		<Popover.Root bind:open={menuOpen}>
			<Popover.Trigger>
				{#snippet child({ props })}
					<button
						{...props}
						type="button"
						aria-label="Account menu"
						class="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e5e5e5] font-semibold text-[11px] text-[#171717] transition-transform duration-100 ease-[var(--ease-out)] hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717] focus-visible:outline-none active:scale-[0.97] aria-expanded:ring-2 aria-expanded:ring-white/60 aria-expanded:ring-offset-2 aria-expanded:ring-offset-[#171717] sm:size-8"
					>
						{#if user.image}
							<img
								src={user.image}
								alt=""
								width="32"
								height="32"
								class="size-full object-cover"
							/>
						{:else}
							<span aria-hidden="true">
								{initial}
							</span>
						{/if}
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
				<button
					type="button"
					onclick={signOut}
					disabled={signingOut}
					class="flex h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left font-medium text-[13px] text-foreground transition-transform duration-100 ease-[var(--ease-out)] hover:bg-muted focus-visible:bg-muted focus-visible:outline-none active:scale-[0.99] disabled:opacity-50 [corner-shape:squircle]"
				>
					<LogOutIcon class="size-4 text-muted-foreground" aria-hidden="true" />
					{signingOut ? "Logging out…" : "Log out"}
				</button>
			</Popover.Content>
		</Popover.Root>
	{/if}
	</aside>
</Tooltip.Provider>

<style>
	.rail {
		background: #171717;
		border: 1px solid rgb(255 255 255 / 0.06);
		border-radius: 18px;
		box-shadow:
			0 18px 44px -16px rgb(0 0 0 / 0.45),
			0 2px 8px rgb(0 0 0 / 0.18),
			inset 0 1px 0 rgb(255 255 255 / 0.07);
	}

	.tile {
		border-radius: 8px;
	}

	.event-badge {
		background-color: var(--event-bg);
		color: var(--event-fg);
	}

	.active-ring {
		--ring-size: 1.75rem;
		--ring-step: calc(1.75rem + 0.625rem);
		position: absolute;
		top: 0.5rem;
		left: 50%;
		width: var(--ring-size);
		height: var(--ring-size);
		pointer-events: none;
		box-shadow:
			0 0 0 2px #171717,
			0 0 0 4px rgb(255 255 255 / 0.85);
		transform: translate(
			-50%,
			calc(var(--active-index) * var(--ring-step))
		);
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

	@media (min-width: 40rem) {
		.tile {
			border-radius: 9px;
		}

		.active-ring {
			--ring-size: 2rem;
			--ring-step: calc(2rem + 0.75rem);
		}

		@supports (corner-shape: squircle) {
			.tile {
				border-radius: 14px;
				corner-shape: squircle;
			}
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.active-ring {
			transition: none;
		}
	}
</style>
