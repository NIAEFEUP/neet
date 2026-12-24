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

<aside
	aria-label="Sidebar"
	class="rail fixed z-50 flex flex-col items-center gap-3 py-3 sm:gap-4 sm:py-4"
	style="top: calc(var(--sidebar-edge) + env(safe-area-inset-top, 0px)); bottom: calc(var(--sidebar-edge) + env(safe-area-inset-bottom, 0px)); left: calc(var(--sidebar-edge) + env(safe-area-inset-left, 0px)); width: var(--sidebar-width);"
>
	<a
		href={resolve("/")}
		aria-label="neet home"
		title="neet home"
		class="shrink-0 transition-transform duration-150 ease-[var(--ease-out)] hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717] focus-visible:outline-none active:scale-95"
	>
		<img src={logo} alt="" width="28" height="28" class="size-6 sm:size-7" />
	</a>

	<nav
		aria-label="Events"
		class="flex min-h-0 w-full flex-1 flex-col items-center gap-2.5 overflow-y-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-3"
	>
		{#each events as event (event.id)}
			{@const active = activeEventId === event.id}
			<a
				href={resolve("/e/[id]", { id: event.id })}
				aria-label={event.title}
				title={event.title}
				aria-current={active ? "page" : undefined}
				class={cn(
					"tile flex size-7 shrink-0 items-center justify-center bg-[#f26a1f] font-semibold text-[11px] text-white tracking-[-0.01em] shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_1px_2px_rgb(0_0_0/0.25)] transition-[transform,background-color] duration-150 ease-[var(--ease-out)] hover:-translate-y-0.5 hover:bg-[#ff7a2f] focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717] focus-visible:outline-none active:scale-95 sm:size-8 sm:text-[12px]",
					active && "ring-2 ring-white/85 ring-offset-2 ring-offset-[#171717]",
				)}
			>
				{event.title.trim().charAt(0).toUpperCase() || "?"}
			</a>
		{/each}

		<a
			href={resolve("/create")}
			aria-label="New event"
			title="New event"
			aria-current={isCreating ? "page" : undefined}
			class={cn(
				"tile flex size-7 shrink-0 items-center justify-center border border-white/10 bg-white/[0.04] text-white/50 shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_1px_2px_rgb(0_0_0/0.25)] transition-[transform,background-color,color] duration-150 ease-[var(--ease-out)] hover:-translate-y-0.5 hover:bg-white/[0.09] hover:text-white/85 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717] focus-visible:outline-none active:scale-95 sm:size-8",
				isCreating &&
					"border-white/20 bg-white/10 text-white ring-2 ring-white/45",
			)}
		>
			<PlusIcon class="size-3 sm:size-3.5" aria-hidden="true" />
		</a>
	</nav>

	{#if user}
		<Popover.Root bind:open={menuOpen}>
			<Popover.Trigger>
				{#snippet child({ props })}
					<button
						{...props}
						type="button"
						aria-label="Account menu"
						class="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e5e5e5] font-semibold text-[11px] text-[#171717] shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_1px_2px_rgb(0_0_0/0.3)] transition-[transform] duration-150 ease-[var(--ease-out)] hover:ring-2 hover:ring-white/20 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717] focus-visible:outline-none active:scale-95 aria-expanded:ring-2 aria-expanded:ring-white/60 aria-expanded:ring-offset-2 aria-expanded:ring-offset-[#171717] sm:size-8"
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
					class="flex h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left font-medium text-[13px] text-foreground transition-[background-color,transform] duration-150 ease-[var(--ease-out)] hover:bg-muted focus-visible:bg-muted focus-visible:outline-none active:scale-[0.98] disabled:opacity-50 [corner-shape:squircle]"
				>
					<LogOutIcon class="size-4 text-muted-foreground" aria-hidden="true" />
					{signingOut ? "Logging out…" : "Log out"}
				</button>
			</Popover.Content>
		</Popover.Root>
	{/if}
</aside>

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

		@supports (corner-shape: squircle) {
			.tile {
				border-radius: 14px;
				corner-shape: squircle;
			}
		}
	}
</style>
