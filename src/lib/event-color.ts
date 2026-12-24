export type EventBadgeColor = {
	background: string;
	backgroundHover: string;
};

const FALLBACK_BADGE_COLOR: EventBadgeColor = {
	background: "#FB1000",
	backgroundHover: "#E70F00",
};

/** Warm off-white that reads softer than pure white on the vibrant fills. */
export const EVENT_BADGE_FOREGROUND = "#FFF7ED";

/**
 * Vibrant badge fills that pop against the `#171717` sidebar rail. Each fill
 * keeps its original hue and is darkened only enough to stay readable with the
 * warm off-white initials.
 */
export const EVENT_BADGE_COLORS: readonly EventBadgeColor[] = [
	FALLBACK_BADGE_COLOR,
	{ background: "#D75500", backgroundHover: "#C64E00" },
	{ background: "#AA7200", backgroundHover: "#9C6900" },
	{ background: "#6A8810", backgroundHover: "#627D0F" },
	{ background: "#1E9059", backgroundHover: "#1C8452" },
	{ background: "#1E8D84", backgroundHover: "#1C8279" },
	{ background: "#0A88B5", backgroundHover: "#097DA7" },
	{ background: "#4C73FF", backgroundHover: "#466AEB" },
	{ background: "#F90062", backgroundHover: "#E5005A" },
];

/** FNV-1a with a Murmur-style finalizer for a well-spread 32-bit hash. */
export function hashString(value: string): number {
	let hash = 2166136261;
	for (let index = 0; index < value.length; index += 1) {
		hash ^= value.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
	}
	hash ^= hash >>> 16;
	hash = Math.imul(hash, 0x85ebca6b);
	hash ^= hash >>> 13;
	hash = Math.imul(hash, 0xc2b2ae35);
	hash ^= hash >>> 16;
	return hash >>> 0;
}

/**
 * Picks a stable badge color from an event's identity. The title and id both
 * feed the hash, so events with the same name still get different colors.
 */
export function eventBadgeColor(event: {
	id?: string;
	title: string;
}): EventBadgeColor {
	const key = `${event.title.trim().toLowerCase()}\u0000${event.id ?? ""}`;
	const index = hashString(key) % EVENT_BADGE_COLORS.length;
	return EVENT_BADGE_COLORS[index] ?? FALLBACK_BADGE_COLOR;
}
