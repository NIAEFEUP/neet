import { createHash, randomBytes } from "node:crypto";
import { MAX_GUEST_NAME_LENGTH } from "$lib/guest";

export { MAX_GUEST_NAME_LENGTH };

/** Upper bound on guest responses for a single event. */
export const MAX_GUEST_RESPONSES_PER_EVENT = 200;

const COOKIE_PREFIX = "neet_guest_";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_SUBMISSIONS = 20;
const RATE_LIMIT_PRUNE_THRESHOLD = 5000;

type RateBucket = {
	count: number;
	resetAt: number;
};

const rateBuckets = new Map<string, RateBucket>();

/** Per-event cookie that identifies one guest's response. */
export function guestCookieName(eventId: string): string {
	return `${COOKIE_PREFIX}${eventId}`;
}

export function guestCookieSettings(eventId: string) {
	return {
		path: `/e/${eventId}`,
		httpOnly: true,
		sameSite: "lax" as const,
		secure: process.env.NODE_ENV === "production",
		maxAge: COOKIE_MAX_AGE_SECONDS,
	};
}

/** Generates a bearer token for a guest and the hash we store on the row. */
export function createGuestIdentity(): { token: string; hash: string } {
	const token = randomBytes(32).toString("base64url");
	return { token, hash: hashGuestToken(token) };
}

export function hashGuestToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

export function normalizeGuestName(value: FormDataEntryValue | null): string {
	return typeof value === "string" ? value.trim() : "";
}

export function validateGuestName(name: string): string | null {
	if (!name) return "Enter your name before saving.";
	if (name.length > MAX_GUEST_NAME_LENGTH) {
		return `Names can be at most ${MAX_GUEST_NAME_LENGTH} characters.`;
	}
	return null;
}

/**
 * In-process sliding window per IP + event. Good enough for a single Node
 * server; keeps a burst of guest writes from filling the event.
 */
export function allowGuestSubmission(key: string, now = Date.now()): boolean {
	if (rateBuckets.size > RATE_LIMIT_PRUNE_THRESHOLD) {
		for (const [bucketKey, bucket] of rateBuckets) {
			if (bucket.resetAt <= now) rateBuckets.delete(bucketKey);
		}
	}

	const current = rateBuckets.get(key);
	if (!current || current.resetAt <= now) {
		rateBuckets.set(key, {
			count: 1,
			resetAt: now + RATE_LIMIT_WINDOW_MS,
		});
		return true;
	}

	if (current.count >= RATE_LIMIT_MAX_SUBMISSIONS) return false;
	current.count += 1;
	return true;
}
