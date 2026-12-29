import { redirect } from "@sveltejs/kit";
import { db } from "../prisma/db";
import type { LayoutServerLoad } from "./$types";

/** Routes reachable without a session. Everything else redirects to /login. */
const PUBLIC_PATHS = new Set(["/", "/login"]);

/**
 * Event pages decide for themselves whether guests can view them, based on
 * the event's `allowGuests` flag, so the layout lets them through.
 */
function isEventPath(pathname: string): boolean {
	return /^\/e\/[^/]+$/.test(pathname);
}

/**
 * Exposes the signed-in member and the events they create to the app shell.
 * The floating sidebar lists those events as quick links.
 */
export const load: LayoutServerLoad = async ({ locals, url }) => {
	// Never bounce a public route onto itself (or /login onto /login).
	if (
		!locals.user &&
		!PUBLIC_PATHS.has(url.pathname) &&
		!isEventPath(url.pathname)
	) {
		const redirectTo = `${url.pathname}${url.search}`;
		redirect(303, `/login?redirectTo=${encodeURIComponent(redirectTo)}`);
	}

	let events: Array<{ id: string; title: string }> = [];
	const userId = locals.user?.id;

	if (userId && !PUBLIC_PATHS.has(url.pathname)) {
		try {
			events = await db.orm.public.Event.select("id", "title")
				.where((event) =>
					event.creators.some((creator) => creator.userId.eq(userId)),
				)
				.orderBy((event) => event.createdAt.desc())
				.all();
		} catch (error) {
			// The sidebar is optional navigation; never block page rendering on it.
			console.error("LOAD SIDEBAR EVENTS ERROR:", error);
		}
	}

	return { user: locals.user ?? null, events };
};
