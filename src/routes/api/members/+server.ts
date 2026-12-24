import { and, or } from "@prisma/orm-postgres/orm-client";
import { json } from "@sveltejs/kit";
import { db } from "../../../prisma/db";
import type { RequestHandler } from "./$types";

const MAX_RESULTS = 8;

/** Escape LIKE wildcards so user input matches literally. */
function escapeLike(value: string): string {
	return value.replace(/[\\%_]/g, "\\$&");
}

/** Member search backing the co-creator picker. */
export const GET: RequestHandler = async ({ url, locals }) => {
	const user = locals.user;
	if (!user) {
		return json({ message: "Sign in to search members." }, { status: 401 });
	}

	const query = url.searchParams.get("q")?.trim() ?? "";
	if (query.length < 2) {
		return json({ members: [] });
	}

	const pattern = `%${escapeLike(query)}%`;
	const members = await db.orm.public.User.select("id", "name", "email")
		.where((member) =>
			and(
				member.id.neq(user.id),
				or(member.name.ilike(pattern), member.email.ilike(pattern)),
			),
		)
		.orderBy((member) => member.name.asc())
		.limit(MAX_RESULTS)
		.all();

	return json({ members });
};
