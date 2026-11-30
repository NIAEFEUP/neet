import { cellKey } from "./grid-utils";
import type { PublicResponse, SlotBlock } from "./types";

interface AvailabilitySignature {
	yes: string[];
	maybe: string[];
}

function buildSignature(
	responses: PublicResponse[],
	day: Date,
	minute: number,
): AvailabilitySignature {
	const key = cellKey(day, minute);
	const yes: string[] = [];
	const maybe: string[] = [];

	for (const response of responses) {
		const mode = response.selected[key];
		if (mode === "yes") {
			yes.push(response.id);
		} else if (mode === "maybe") {
			maybe.push(response.id);
		}
	}

	yes.sort((a, b) => a.localeCompare(b));
	maybe.sort((a, b) => a.localeCompare(b));

	return { yes, maybe };
}

/**
 * One selectable block per slot. Inspection is slot-granular, so consecutive
 * slots with identical answers deliberately stay separate instead of merging
 * into a single longer range.
 */
export function computeSlotBlocks(
	responses: PublicResponse[],
	days: Date[],
	slots: number[],
	slotMinutes: number,
): SlotBlock[] {
	const blocks: SlotBlock[] = [];

	for (let dayIndex = 0; dayIndex < days.length; dayIndex++) {
		const day = days[dayIndex];

		for (const minute of slots) {
			const signature = buildSignature(responses, day, minute);
			if (signature.yes.length === 0 && signature.maybe.length === 0) {
				continue;
			}

			blocks.push({
				dayIndex,
				day,
				startMinute: minute,
				endMinute: minute + slotMinutes,
				key: `${dayIndex}:${minute}`,
				yesIds: signature.yes,
				maybeIds: signature.maybe,
			});
		}
	}

	return blocks;
}

/**
 * Finds the slot that contains the given cell. Returns `null` for empty cells.
 */
export function findSlotBlock(
	blocks: SlotBlock[],
	dayIndex: number,
	minute: number,
): SlotBlock | null {
	return (
		blocks.find(
			(block) =>
				block.dayIndex === dayIndex &&
				block.startMinute <= minute &&
				block.endMinute > minute,
		) ?? null
	);
}
