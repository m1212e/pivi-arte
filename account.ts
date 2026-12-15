// What a signed-in ARTE account adds: its list of favourites ("My list") and
// what it watched last, with progress ("Continue watching"), from the same
// account API arte.tv uses (api.arte.tv/api/sso/v3, as the Kodi add-on
// arteplussept reads it). Favourites can be added and removed; the watch
// history gets the position pivi's player reports (saveTimecode), like
// ARTE's own players write it.
import { ApiError, itemOfTeaser, type Item, type RawTeaser } from './api';
import { authorization, recoverFromRejection } from './auth';

const SSO = 'https://api.arte.tv/api/sso/v3';
const PAGE_SIZE = 50;

export class SignedOutError extends ApiError {}

type RawAccountItem = RawTeaser & {
	lastviewed?: { is?: boolean | null; timecode?: number | null; progress?: number | null } | null;
	progress?: number | null;
};

type RawList = { data?: (RawAccountItem | null)[] | null };

/** An item of the account's lists, with how far it was watched (0..1) and where it stopped (seconds). */
export type AccountItem = Item & { progress?: number; timecode?: number };

// Progress comes as a fraction; a percentage is read as one too.
function progressOf(raw: RawAccountItem): number | undefined {
	const value = raw.lastviewed?.progress ?? raw.progress;
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
	return Math.min(1, value > 1 ? value / 100 : value);
}

export function accountItemsOf(raw: RawList | null | undefined): AccountItem[] {
	const items = new Map<string, AccountItem>();
	for (const entry of raw?.data ?? []) {
		if (!entry) continue;
		const item = itemOfTeaser(entry);
		if (!item || items.has(item.id)) continue;
		const progress = progressOf(entry);
		const timecode = entry.lastviewed?.timecode;
		items.set(item.id, {
			...item,
			...(progress !== undefined ? { progress } : {}),
			...(typeof timecode === 'number' && timecode > 0 ? { timecode } : {})
		});
	}
	return [...items.values()];
}

async function request(path: string, init: { method?: string; body?: URLSearchParams } = {}): Promise<Response> {
	for (let attempt = 0; attempt < 2; attempt++) {
		const auth = await authorization();
		if (!auth) throw new SignedOutError('Not signed in');
		const response = await fetch(`${SSO}/${path}`, {
			method: init.method ?? 'GET',
			headers: {
				authorization: auth,
				// The account API takes the TV's token only from the web client.
				client: 'web',
				accept: 'application/json',
				...(init.body ? { 'content-type': 'application/x-www-form-urlencoded' } : {})
			},
			...(init.body ? { body: init.body } : {}),
			signal: AbortSignal.timeout(15_000)
		});
		if (response.status === 401 && attempt === 0 && (await recoverFromRejection())) continue;
		if (response.status === 401) throw new SignedOutError('ARTE ended the session');
		if (!response.ok) throw new ApiError(`ARTE account answered ${response.status}`);
		return response;
	}
	throw new SignedOutError('Not signed in');
}

async function list(path: string): Promise<AccountItem[]> {
	return accountItemsOf((await (await request(`${path}?page=1&limit=${PAGE_SIZE}`)).json()) as RawList);
}

export function favorites(edition: string): Promise<AccountItem[]> {
	return list(`favorites/${edition}`);
}

/** The account's watch history, most recent first. */
export function lastViewed(edition: string): Promise<AccountItem[]> {
	return list(`lastvieweds/${edition}`);
}

/** Where the account stopped watching a program, in its watch history. */
export async function saveTimecode(programId: string, seconds: number): Promise<void> {
	await request('lastvieweds', {
		method: 'PUT',
		body: new URLSearchParams({ programId, timecode: String(Math.max(0, Math.round(seconds))) })
	});
}

export async function addFavorite(edition: string, programId: string): Promise<void> {
	await request('favorites', { method: 'PUT', body: new URLSearchParams({ programId, language: edition }) });
}

export async function removeFavorite(programId: string): Promise<void> {
	await request(`favorites/${encodeURIComponent(programId)}`, { method: 'DELETE' });
}
