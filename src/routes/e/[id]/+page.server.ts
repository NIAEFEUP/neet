import { error, fail, redirect } from "@sveltejs/kit";
import {
	availabilityToSelected,
	parseSelectedCells,
	selectedToAvailability,
	validateSelectedCells,
} from "$lib/components/time-grid/availability";
import { parseTime } from "$lib/components/time-grid/date-utils";
import type {
	HeatmapCounts,
	PublicResponse,
} from "$lib/components/time-grid/types";
import {
	allowGuestSubmission,
	createGuestIdentity,
	guestCookieName,
	guestCookieSettings,
	hashGuestToken,
	MAX_GUEST_RESPONSES_PER_EVENT,
	normalizeGuestName,
	validateGuestName,
} from "$lib/server/guest-access";
import { SLOT_MINUTES } from "$lib/time-window";
import { db } from "../../../prisma/db";
import type { Actions, PageServerLoad } from "./$types";

async function isEventCreator(
	eventId: string,
	userId: string,
): Promise<boolean> {
	const creator = await db.orm.public.EventCreator.where({
		eventId,
		userId,
	}).first();
	return creator !== null;
}

export const load: PageServerLoad = async ({
	params,
	locals,
	url,
	cookies,
}) => {
	const event = await db.orm.public.Event.where({ id: params.id })
		.include("creators", (creators) => creators.include("user"))
		.first();

	if (!event) {
		throw error(404, { message: "Event not found" });
	}

	const user = locals.user;

	// Guest access is the only way an unauthenticated visitor may stay here.
	if (!user && !event.allowGuests) {
		const redirectTo = `${url.pathname}${url.search}`;
		redirect(303, `/login?redirectTo=${encodeURIComponent(redirectTo)}`);
	}

	const creators = event.creators
		.map((creator) => creator.user.name)
		.sort((a, b) => a.localeCompare(b));

	const dates = event.proposedDates.map((date) => date.toString());
	const colorParam = url.searchParams.get("color") ?? "";
	const color = /^#[0-9a-f]{6}$/i.test(colorParam) ? colorParam : "";

	// Every response is public, so load them all in one pass: one participant
	// query and one availability query, then group the ranges by participant.
	const [participants, availabilities] = await Promise.all([
		db.orm.public.Participant.where({ eventId: event.id }).all(),
		db.orm.public.Availability.where({ eventId: event.id }).all(),
	]);

	const blocksByParticipant = new Map<string, typeof availabilities>();
	for (const block of availabilities) {
		const blocks = blocksByParticipant.get(block.participantId) ?? [];
		blocks.push(block);
		blocksByParticipant.set(block.participantId, blocks);
	}

	const responses: PublicResponse[] = participants
		.map((row) => ({
			id: row.id,
			name: row.name,
			isGuest: row.userId === null,
			selected: availabilityToSelected(
				blocksByParticipant.get(row.id) ?? [],
				event.timezone,
				SLOT_MINUTES,
			),
		}))
		.sort((a, b) => a.name.localeCompare(b.name));

	// One cell can hold both signals: a count of yes and a count of if-need-be.
	const heat: HeatmapCounts = {};
	for (const response of responses) {
		for (const [key, mode] of Object.entries(response.selected)) {
			let cell = heat[key];
			if (!cell) {
				cell = { yes: 0, maybe: 0 };
				heat[key] = cell;
			}
			cell[mode] += 1;
		}
	}

	// Members are identified by their account; guests by the per-event cookie.
	let mine = null;
	if (user) {
		mine = participants.find((row) => row.userId === user.id) ?? null;
	} else {
		const token = cookies.get(guestCookieName(event.id));
		if (token) {
			const hash = hashGuestToken(token);
			mine =
				participants.find(
					(row) => row.userId === null && row.guestTokenHash === hash,
				) ?? null;
		}
	}

	const current = mine
		? (responses.find((response) => response.id === mine.id) ?? null)
		: null;

	return {
		event: {
			id: event.id,
			title: event.title,
			description: event.description,
			timezone: event.timezone,
			proposedDates: dates,
			startTime: event.startTime,
			endTime: event.endTime,
			allowGuests: event.allowGuests,
			color,
			creators,
		},
		participant: current
			? { name: current.name, selected: current.selected }
			: null,
		responses,
		heat,
		canManage: Boolean(
			user && event.creators.some((creator) => creator.userId === user.id),
		),
	};
};

export const actions = {
	saveAvailability: async ({
		request,
		params,
		locals,
		cookies,
		getClientAddress,
	}) => {
		const user = locals.user;

		const event = await db.orm.public.Event.where({ id: params.id }).first();

		if (!event) {
			return fail(404, { message: "This event no longer exists." });
		}

		if (!user && !event.allowGuests) {
			return fail(401, { message: "Sign in again to save your availability." });
		}

		const form = await request.formData();
		const selected = parseSelectedCells(form.get("selected"));

		if (!selected) {
			return fail(400, {
				message: "We couldn't read your time selection. Try marking it again.",
			});
		}
		if (Object.keys(selected).length === 0) {
			return fail(400, {
				message: "Mark at least one hour before saving.",
			});
		}

		const dates = event.proposedDates.map((date) => date.toString());
		const startMinute = parseTime(event.startTime) ?? 0;
		const endMinute = parseTime(event.endTime) ?? 24 * 60;

		const invalid = validateSelectedCells(
			selected,
			dates,
			startMinute,
			endMinute,
			SLOT_MINUTES,
		);
		if (invalid) {
			return fail(400, { message: invalid });
		}

		let name: string;

		if (user) {
			// Stored on the participant row so the responses list needs no join.
			name = user.name;
		} else {
			name = normalizeGuestName(form.get("name"));
			const nameError = validateGuestName(name);
			if (nameError) return fail(400, { message: nameError });

			const rateLimitKey = `${event.id}:${getClientAddress()}`;
			if (!allowGuestSubmission(rateLimitKey)) {
				return fail(429, {
					message:
						"Too many guest submissions. Please wait a few minutes and try again.",
				});
			}
		}

		const blocks = selectedToAvailability(
			selected,
			event.timezone,
			SLOT_MINUTES,
		);

		try {
			const result = await db.transaction(async (tx) => {
				let id: string;
				let identity: { token: string; hash: string } | null = null;

				if (user) {
					const existing = await tx.orm.public.Participant.where({
						eventId: event.id,
						userId: user.id,
					}).first();

					if (existing) {
						await tx.orm.public.Participant.where({
							id: existing.id,
						}).update({ name });
						id = existing.id;
					} else {
						const created = await tx.orm.public.Participant.create({
							eventId: event.id,
							userId: user.id,
							name,
						});
						id = created.id;
					}
				} else {
					// Serialize guest admission per event so concurrent new guests
					// cannot all pass the cap check at the boundary.
					const lockPlan = db.raw
						.sql`SELECT id, "allowGuests" FROM "public"."Event" WHERE id = ${event.id}::uuid FOR UPDATE`
						.returnsRow({ id: "pg/uuid@1", allowGuests: "pg/bool@1" })
						.build();
					const [lockedEvent] = await tx.query(lockPlan);
					if (!lockedEvent?.allowGuests) {
						return { kind: "guest_disabled" as const };
					}

					const cookieToken = cookies.get(guestCookieName(event.id));
					let existingGuestId: string | null = null;
					if (cookieToken) {
						const hash = hashGuestToken(cookieToken);
						const existing = await tx.orm.public.Participant.where({
							eventId: event.id,
						})
							.where((participant) => participant.guestTokenHash.eq(hash))
							.where((participant) => participant.userId.isNull())
							.first();
						existingGuestId = existing?.id ?? null;
					}

					if (existingGuestId) {
						await tx.orm.public.Participant.where({
							id: existingGuestId,
						}).update({ name });
						id = existingGuestId;
					} else {
						const guestCount = await tx.orm.public.Participant.where({
							eventId: event.id,
						})
							.where((participant) => participant.userId.isNull())
							.aggregate((aggregate) => ({ total: aggregate.count() }));

						if (guestCount.total >= MAX_GUEST_RESPONSES_PER_EVENT) {
							return { kind: "cap" as const };
						}

						// Guest identity is issued by the server; callers never pass one.
						identity = createGuestIdentity();
						const created = await tx.orm.public.Participant.create({
							eventId: event.id,
							userId: null,
							guestTokenHash: identity.hash,
							name,
						});
						id = created.id;
					}
				}

				// The ORM's delete removes a single row for a non-unique filter;
				// a resubmission has to replace all of this participant's blocks.
				const deletePlan = tx.sql.public.Availability.delete()
					.where((f, fns) => fns.eq(f.participantId, id))
					.build();
				await tx.execute(deletePlan);

				for (const block of blocks) {
					await tx.orm.public.Availability.create({
						eventId: event.id,
						participantId: id,
						startTime: block.startTime,
						endTime: block.endTime,
						status: block.status,
					});
				}

				return { kind: "save" as const, identity };
			});

			if (result.kind === "guest_disabled") {
				return fail(401, {
					message: "Sign in again to save your availability.",
				});
			}

			if (result.kind === "cap") {
				return fail(403, {
					message:
						"This event has reached the maximum number of guest responses.",
				});
			}

			if (result.identity) {
				cookies.set(
					guestCookieName(event.id),
					result.identity.token,
					guestCookieSettings(event.id),
				);
			}

			return { success: true };
		} catch (cause) {
			console.error("SAVE AVAILABILITY ERROR:", cause);
			return fail(500, {
				message: "Could not save your availability. Please try again.",
			});
		}
	},

	toggleGuestAccess: async ({ request, params, locals }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, {
				guestAccessError: "Sign in again to change guest access.",
			});
		}

		const event = await db.orm.public.Event.where({ id: params.id }).first();
		if (!event) {
			return fail(404, { guestAccessError: "This event no longer exists." });
		}

		if (!(await isEventCreator(event.id, user.id))) {
			return fail(403, {
				guestAccessError: "Only event creators can change guest access.",
			});
		}

		const form = await request.formData();
		const allowGuests = form.get("allowGuests") === "true";

		await db.orm.public.Event.where({ id: event.id }).update({ allowGuests });

		return { success: true };
	},

	removeGuestResponse: async ({ request, params, locals }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, {
				removeGuestError: "Sign in again to remove a response.",
			});
		}

		const event = await db.orm.public.Event.where({ id: params.id }).first();
		if (!event) {
			return fail(404, { removeGuestError: "This event no longer exists." });
		}

		if (!(await isEventCreator(event.id, user.id))) {
			return fail(403, {
				removeGuestError: "Only event creators can remove guest responses.",
			});
		}

		const form = await request.formData();
		const participantId = form.get("participantId")?.toString().trim() ?? "";
		if (!participantId) {
			return fail(400, { removeGuestError: "Missing guest response." });
		}

		const participant = await db.orm.public.Participant.where({
			id: participantId,
			eventId: event.id,
		}).first();
		if (!participant) {
			return fail(404, { removeGuestError: "This response no longer exists." });
		}
		if (participant.userId !== null) {
			return fail(400, {
				removeGuestError: "Only guest responses can be removed.",
			});
		}

		await db.orm.public.Participant.where({ id: participant.id }).delete();

		return { success: true };
	},
} satisfies Actions;
