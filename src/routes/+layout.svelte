<script lang="ts">
import { page } from "$app/state";
import "./layout.css";
import logo from "$lib/assets/favicon.svg";
import AppSidebar from "$lib/components/AppSidebar.svelte";
import type { LayoutProps } from "./$types";

let { data, children }: LayoutProps = $props();
const isHome = $derived(page.route.id === "/");
/** The login page owns the whole viewport; no app chrome around it. */
const isBare = $derived(isHome || page.route.id === "/login");
</script>

<svelte:head>
	<link rel="icon" href={logo} />
</svelte:head>

<a
	href="#main-content"
	class="fixed top-3 left-3 z-[60] -translate-y-24 rounded-md bg-[#0a0a0a] px-4 py-2 font-medium text-sm text-white transition-transform duration-150 ease-[var(--ease-out)] focus:translate-y-0"
>
	Skip to content
</a>

<!-- §7 mobile-native: floating sidebar clears notch/safe-area insets -->
{#if !isBare}
	<AppSidebar user={data.user ?? null} events={data.events ?? []} />
{/if}

<!-- §3 mobile-native: 100dvh tracks visible area including browser chrome collapse -->
<main
	id="main-content"
	tabindex="-1"
	class={isHome ? "home-main" : isBare ? undefined : "app-main"}
	style:min-height={isHome ? undefined : "calc(100dvh - var(--header-h))"}
	style:padding-bottom={isHome
		? undefined
		: "env(safe-area-inset-bottom, 0px)"}
>
	{@render children()}
</main>
