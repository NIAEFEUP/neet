export type EventBadgeColor = {
	background: string;
	backgroundHover: string;
	foreground: string;
};

const FALLBACK_BADGE_COLOR: EventBadgeColor = {
	background: "#E23744",
	backgroundHover: "#CB313D",
	foreground: "#FFF7ED",
};

/**
 * Vibrant, cheerful badge fills for the paper sidebar: coral, orange, green,
 * teal, sky, blue, purple, magenta and pink, with warm off-white initials.
 */
export const EVENT_BADGE_COLORS: readonly EventBadgeColor[] = [
	FALLBACK_BADGE_COLOR,
	{ background: "#E85D08", backgroundHover: "#D15307", foreground: "#FFF7ED" },
	{ background: "#1E9E58", backgroundHover: "#1B8E4F", foreground: "#FFF7ED" },
	{ background: "#12968F", backgroundHover: "#10857F", foreground: "#FFF7ED" },
	{ background: "#168FD0", backgroundHover: "#147FBA", foreground: "#FFF7ED" },
	{ background: "#2F63F2", backgroundHover: "#2A59DA", foreground: "#FFF7ED" },
	{ background: "#9233F5", backgroundHover: "#832EDC", foreground: "#FFF7ED" },
	{ background: "#C83DE0", backgroundHover: "#B437C9", foreground: "#FFF7ED" },
	{ background: "#E63177", backgroundHover: "#CF2C6B", foreground: "#FFF7ED" },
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
