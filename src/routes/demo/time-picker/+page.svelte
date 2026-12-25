<script lang="ts">
	import { ClampedHoursPicker, MINUTES_PER_DAY } from "$lib";

	let hours = $state([9 * 60, 17 * 60]);
	let stepMinutes = $state(60);

	function setStep(next: number) {
		stepMinutes = next;
		const [start, end] = hours;

		if (start <= 0 && end >= MINUTES_PER_DAY) return;

		const snappedStart = Math.floor(start / next) * next;
		const snappedEnd = Math.min(
			MINUTES_PER_DAY,
			Math.max(snappedStart + next, Math.ceil(end / next) * next),
		);
		hours = [snappedStart, snappedEnd];
	}
</script>

<svelte:head>
	<title>Time picker</title>
</svelte:head>

<div class="stage">
	<div class="picker">
		<div class="mb-5 flex items-center justify-center gap-2" role="group" aria-label="Slot length">
			{#each [30, 60] as step (step)}
				<button
					type="button"
					aria-pressed={stepMinutes === step}
					onclick={() => setStep(step)}
					class={[
						"rounded-md border border-[#e2e2e2] px-3 py-1.5 text-[13px]",
						{ "bg-white": stepMinutes === step },
					]}
				>
					{step === 30 ? "30 min" : "1 hour"}
				</button>
			{/each}
		</div>
		<ClampedHoursPicker bind:value={hours} {stepMinutes} />
	</div>
</div>

<style>
	:global(body > div > aside),
	:global(body > div > a[href="#main-content"]) {
		display: none;
	}

	:global(html),
	:global(body) {
		background: #fafafa;
	}

	.stage {
		display: flex;
		min-height: 100dvh;
		align-items: center;
		justify-content: center;
		padding: 2rem 1.25rem;
		background: #fafafa;
	}

	.picker {
		width: min(30rem, 100%);
		--primary: #f7b267;
		--primary-foreground: #3d2b1f;
		--muted: #f0f0f1;
		--muted-foreground: #71717a;
	}

	@media (min-width: 640px) {
		.stage {
			padding: 3rem 2rem;
		}
	}
</style>
