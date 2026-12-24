import { redirect } from "@sveltejs/kit";
import { db } from "../prisma/db";
import type { LayoutServerLoad } from "./$types";

/** Routes reachable without a session. Everything else redirects to /login. */
const PUBLIC_PATHS = new Set(["/", "/login"]);

/**
 * Exposes the signed-in member and the events they create to the app shell.
 * The floating sidebar lists those events as quick links.
 */
export const load: LayoutServerLoad = async ({ locals, url }) => {
	// Never bounce a public route onto itself (or /login onto /login).
	if (!locals.user && !PUBLIC_PATHS.has(url.pathname)) {
		const redirectTo = `${url.pathname}${url.search}`;
		redirect(303, `/login?redirectTo=${encodeURIComponent(redirectTo)}`);
	}

	const userId = locals.user?.id;
	const events = userId
		? await db.orm.public.Event.select("id", "title")
				.where((event) =>
					event.creators.some((creator) => creator.userId.eq(userId)),
				)
				.orderBy((event) => event.createdAt.desc())
				.all()
		: [];

	return { user: locals.user ?? null, events };
};
