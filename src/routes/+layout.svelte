<script lang="ts">
import { onMount, tick } from "svelte";
import { afterNavigate } from "$app/navigation";
import { page } from "$app/state";
import "./layout.css";
import logo from "$lib/assets/favicon.svg";
import AppSidebar from "$lib/components/AppSidebar.svelte";
import type { LayoutProps } from "./$types";

let { data, children }: LayoutProps = $props();
const isHome = $derived(page.route.id === "/");
/** The login page owns the whole viewport; no app chrome around it. */
const isBare = $derived(isHome || page.route.id === "/login");

const CARD_SCROLL_KEY = "neet:card-scroll";

function readCardScrollPositions(): Record<string, number> {
	try {
		const stored = sessionStorage.getItem(CARD_SCROLL_KEY);
		return stored ? (JSON.parse(stored) as Record<string, number>) : {};
	} catch {
		return {};
	}
}

function cardScrollKey(): string | null {
	const state = history.state as Record<string, unknown> | null;
	const index = state?.["sveltekit:history"];
	return typeof index === "number" || typeof index === "string"
		? String(index)
		: null;
}

let mainElement: HTMLElement | null = null;
let renderedKey: string | null = null;
let scrollFrame: number | null = null;
let pendingSave: { key: string; top: number } | null = null;

function writeCardScrollPosition(key: string, top: number) {
	const positions = readCardScrollPositions();
	positions[key] = top;
	try {
		sessionStorage.setItem(CARD_SCROLL_KEY, JSON.stringify(positions));
	} catch {
		// Storage can be unavailable in private modes; nav still works.
	}
}

function flushPendingCardScroll() {
	if (scrollFrame !== null) {
		cancelAnimationFrame(scrollFrame);
		scrollFrame = null;
	}
	if (!pendingSave) return;
	writeCardScrollPosition(pendingSave.key, pendingSave.top);
	pendingSave = null;
}

onMount(() => {
	mainElement = document.getElementById("main-content");
	if (!mainElement) return;
	renderedKey = cardScrollKey();

	const handleScroll = () => {
		const main = mainElement;
		if (!main?.classList.contains("app-main") || !renderedKey) return;
		pendingSave = { key: renderedKey, top: main.scrollTop };
		if (scrollFrame !== null) return;
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = null;
			const save = pendingSave;
			pendingSave = null;
			if (save) writeCardScrollPosition(save.key, save.top);
		});
	};

	mainElement.addEventListener("scroll", handleScroll, { passive: true });
	return () => {
		mainElement?.removeEventListener("scroll", handleScroll);
		if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
		scrollFrame = null;
		pendingSave = null;
	};
});

afterNavigate(async (navigation) => {
	await tick();
	flushPendingCardScroll();

	const main = document.getElementById("main-content");
	if (!(main instanceof HTMLElement) || !main.classList.contains("app-main")) {
		return;
	}

	renderedKey = cardScrollKey();

	if (navigation.type === "popstate" || navigation.type === "enter") {
		const saved = renderedKey
			? readCardScrollPositions()[renderedKey]
			: undefined;
		main.scrollTop = typeof saved === "number" ? saved : 0;
		return;
	}

	// SvelteKit has already scrolled the requested fragment target; keep it.
	if (navigation.to?.url.hash) return;

	const sameUrl =
		navigation.from?.url.pathname === navigation.to?.url.pathname &&
		navigation.from?.url.search === navigation.to?.url.search;
	if (navigation.type === "form" && sameUrl) return;

	main.scrollTop = 0;
});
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
	class={isHome ? "home-main" : isBare ? "bare-main" : "app-main"}
>
	{@render children()}
</main>
