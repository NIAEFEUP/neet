import { fail, redirect } from "@sveltejs/kit";
import { Temporal } from "temporal-polyfill";
import { parseTime } from "$lib/components/time-grid/date-utils";
import { MAX_CO_CREATORS, type MemberOption } from "$lib/members";
import { db } from "../../prisma/db";
import type { Actions } from "./$types";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SELECTED_DAYS = 30;

/** Daily bounds follow the half-hour slot grid. */
const START_TIME_PATTERN = /^([01]\d|2[0-3]):(00|30)$/;
/** The end boundary is exclusive, so 24:00 means midnight at the end of the day. */
const END_TIME_PATTERN = /^(?:([01]\d|2[0-3]):(00|30)|24:00)$/;

export const actions = {
	default: async ({ request, locals }) => {
		const user = locals.user;
		const data = await request.formData();
		const titleStr = data.get("title")?.toString().trim() ?? "";
		const dateStrs = data
			.getAll("dates")
			.map((date) => date.toString().trim())
			.filter(Boolean);
		const timezoneStr = data.get("timezone")?.toString().trim() ?? "";
		const descriptionStr = data.get("description")?.toString().trim() ?? "";
		const eventColorStr = data.get("eventColor")?.toString().trim() ?? "";
		const eventColor =
			eventColorStr === "" || /^#[0-9a-f]{6}$/i.test(eventColorStr)
				? eventColorStr
				: "";
		const allowGuests =
			data.get("allowGuests") === "on" || data.get("allowGuests") === "true";
		const startTimeStr = data.get("startTime")?.toString().trim() || null;
		const endTimeStr = data.get("endTime")?.toString().trim() || null;
		const creatorIds = [
			...new Set(
				data
					.getAll("creatorIds")
					.map((id) => id.toString().trim())
					.filter(Boolean),
			),
		].filter((id) => id !== user?.id);

		let creators: MemberOption[] = [];

		if (user && creatorIds.length > 0 && creatorIds.length <= MAX_CO_CREATORS) {
			try {
				const found = await db.orm.public.User.where((member) =>
					member.id.in(creatorIds),
				)
					.select("id", "name", "email")
					.all();
				const byId = new Map(found.map((member) => [member.id, member]));

				// Preserve submitted order and return enough detail to restore the
				// picker's chips after a failed submission / refresh.
				creators = creatorIds.flatMap((id) => {
					const member = byId.get(id);
					return member
						? [{ id: member.id, name: member.name, email: member.email }]
						: [];
				});
			} catch (e) {
				console.error("LOAD EVENT CREATORS ERROR:", e);
				return fail(500, {
					title: titleStr,
					description: descriptionStr,
					eventColor,
					allowGuests,
					dates: dateStrs,
					startTime: startTimeStr,
					endTime: endTimeStr,
					timezone: timezoneStr,
					creatorIds,
					creators: [] as MemberOption[],
					success: false,
					message: "Failed to create event. Please try again.",
				});
			}
		}

		const formData = {
			title: titleStr,
			description: descriptionStr,
			eventColor,
			allowGuests,
			dates: dateStrs,
			startTime: startTimeStr,
			endTime: endTimeStr,
			timezone: timezoneStr,
			creatorIds,
			creators,
		};

		if (!user) {
			return fail(401, {
				...formData,
				success: false,
				message: "Sign in again to create an event.",
			});
		}

		if (!titleStr || dateStrs.length === 0 || !timezoneStr) {
			return fail(400, {
				...formData,
				success: false,
				message: "All required fields must be filled out.",
			});
		}

		if (!Intl.supportedValuesOf("timeZone").includes(timezoneStr)) {
			return fail(400, {
				...formData,
				success: false,
				message: "Invalid timezone selected.",
			});
		}

		const proposedDates: Temporal.PlainDate[] = [];
		const seenDates = new Set<string>();

		for (const dateStr of dateStrs) {
			if (!DATE_PATTERN.test(dateStr)) {
				return fail(400, {
					...formData,
					success: false,
					message: "Invalid date format.",
				});
			}

			try {
				const date = Temporal.PlainDate.from(dateStr);
				const dateKey = date.toString();

				if (seenDates.has(dateKey)) continue;

				seenDates.add(dateKey);
				proposedDates.push(date);
			} catch {
				return fail(400, {
					...formData,
					success: false,
					message: "Invalid date format.",
				});
			}
		}

		proposedDates.sort(Temporal.PlainDate.compare);
		formData.dates = proposedDates.map((date) => date.toString());

		if (proposedDates.length > MAX_SELECTED_DAYS) {
			return fail(400, {
				...formData,
				success: false,
				message: `Events cannot include more than ${MAX_SELECTED_DAYS} days.`,
			});
		}

		if ((startTimeStr && !endTimeStr) || (!startTimeStr && endTimeStr)) {
			return fail(400, {
				...formData,
				success: false,
				message:
					"Both start time and end time must be provided if limiting daily hours.",
			});
		}

		if (
			(startTimeStr && !START_TIME_PATTERN.test(startTimeStr)) ||
			(endTimeStr && !END_TIME_PATTERN.test(endTimeStr))
		) {
			return fail(400, {
				...formData,
				success: false,
				message:
					"Start and end times must be on a half hour (e.g. 09:00 or 09:30).",
			});
		}

		const startMinute = startTimeStr ? parseTime(startTimeStr) : null;
		const endMinute = endTimeStr ? parseTime(endTimeStr) : null;

		if (
			startMinute !== null &&
			endMinute !== null &&
			startMinute >= endMinute
		) {
			return fail(400, {
				...formData,
				success: false,
				message: "Daily start time must be before end time.",
			});
		}

		if (creatorIds.length > MAX_CO_CREATORS) {
			return fail(400, {
				...formData,
				success: false,
				message: `Events can have at most ${MAX_CO_CREATORS} co-creators.`,
			});
		}

		let id = "";
		let success = false;
		let attempts = 0;

		try {
			if (creators.length !== creatorIds.length) {
				return fail(400, {
					...formData,
					success: false,
					message:
						"One or more selected creators no longer exist. Pick them again.",
				});
			}

			while (!success && attempts < 5) {
				// We still use a small retry loop in case UUIDv7 generation collides on the same millisecond (extremely rare but good practice)
				try {
					const event = await db.transaction(async (tx) => {
						const created = await tx.orm.public.Event.create({
							title: titleStr,
							description: descriptionStr ? descriptionStr : null,
							timezone: timezoneStr,
							proposedDates,
							startTime: startTimeStr,
							endTime: endTimeStr,
							allowGuests,
						});

						for (const creatorId of [user.id, ...creatorIds]) {
							await tx.orm.public.EventCreator.create({
								eventId: created.id,
								userId: creatorId,
							});
						}

						return created;
					});
					id = event.id;
					success = true;
				} catch (e) {
					if (
						// biome-ignore lint/suspicious/noExplicitAny: catching unknown error
						(e as any).code === "P2002" ||
						// biome-ignore lint/suspicious/noExplicitAny: catching unknown error
						(e as any).message?.includes("Unique constraint failed")
					) {
						attempts++;
					} else {
						throw e;
					}
				}
			}

			if (!success) {
				throw new Error("Failed to generate a unique event ID.");
			}
		} catch (e) {
			console.error("CREATE EVENT ERROR:", e);
			return fail(500, {
				...formData,
				success: false,
				message: "Failed to create event. Please try again.",
			});
		}

		redirect(303, `/e/${id}?color=${encodeURIComponent(eventColor)}`);
	},
} satisfies Actions;
