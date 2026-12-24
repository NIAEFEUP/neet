/** A member who can be picked as an event co-creator. */
export type MemberOption = {
	id: string;
	name: string;
	email: string;
};

/** Upper bound on extra creators per event, matching the server validation. */
export const MAX_CO_CREATORS = 20;
