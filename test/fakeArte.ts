// A stand-in for ARTE: answers the URLs the app asks for from recorded-shape
// fixtures (test/fixtures), so tests run without the network. Anything it
// doesn't know is a 404, and every URL asked for is kept in `asked`.
import { readFileSync } from 'node:fs';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const EMAC = 'https://api.arte.tv/api/emac/v4/de/web';
const PLAYER = 'https://api.arte.tv/api/player/v2';
const CMAF = 'https://arte-cmafhls.akamaized.net/am/cmaf/100001-000-A/medias';

export const ROUTES: Record<string, string> = {
	[`${EMAC}/pages/HOME/`]: 'home.json',
	[`${EMAC}/pages/CIN/`]: 'cin.json',
	[`${EMAC}/pages/SEARCH/?query=klima&page=1`]: 'search.json',
	[`${EMAC}/zones/z1/content?page=2&pageId=HOME`]: 'zone-page2.json',
	[`${EMAC}/collections/RC-020001/`]: 'collection.json',
	[`${EMAC}/collections/RC-020003/`]: 'magazine.json',
	[`${PLAYER}/config/de/100001-000-A`]: 'config-vod.json',
	[`${PLAYER}/config/de/100009-000-A`]: 'config-geoblocked.json',
	[`${PLAYER}/config/de/LIVE`]: 'config-live.json',
	[`${PLAYER}/playlist/de/RC-020001`]: 'playlist.json',
	['https://manifest-arte.akamaized.net/master.m3u8']: 'master.m3u8',
	[`${CMAF}/100001-000-A_st_VA-MAL.m3u8`]: 'subtitle.m3u8',
	[`${CMAF}/100001-000-A_st_VO-FRA.m3u8`]: 'subtitle.m3u8'
};

export const asked: string[] = [];

const ID = 'https://id.arte.tv/auth/realms/myarte-prod/protocol/openid-connect';
const SSO = 'https://api.arte.tv/api/sso/v3';
const TOKEN = 'token-1';

/** What the fake account holds, changed by the app's PUT and DELETE. */
export const accountState = { favorites: ['RC-020001', '100005-000-A'], polls: 0 };

const jsonResponse = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// ARTE's Keycloak and account API: the device code is approved on the second poll.
function account(url: string, init: RequestInit | undefined): Response | undefined {
	const method = init?.method ?? 'GET';
	const form = new URLSearchParams(typeof init?.body === 'string' ? init.body : init?.body instanceof URLSearchParams ? init.body : '');
	if (url === `${ID}/auth/device` && method === 'POST' && form.get('client_id') === 'smart-tv') {
		return jsonResponse({
			device_code: 'device-1',
			user_code: 'ABCD-EFGH',
			verification_uri: 'https://id.arte.tv/device',
			verification_uri_complete: 'https://id.arte.tv/device?user_code=ABCD-EFGH',
			expires_in: 60,
			interval: 1
		});
	}
	if (url === `${ID}/token` && method === 'POST') {
		if (form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:device_code') {
			if (++accountState.polls < 2) return jsonResponse({ error: 'authorization_pending' }, 400);
			return jsonResponse({ access_token: TOKEN, token_type: 'Bearer', refresh_token: 'refresh-1', expires_in: 300 });
		}
		return jsonResponse({ error: 'invalid_grant' }, 400);
	}
	if (url === `${ID}/logout`) return new Response(null, { status: 204 });
	if (!url.startsWith(SSO)) return undefined;
	const headers = new Headers(init?.headers);
	if (headers.get('authorization') !== `Bearer ${TOKEN}` || headers.get('client') !== 'web') {
		return jsonResponse({ error: 'unauthorized' }, 401);
	}
	if (url.startsWith(`${SSO}/favorites/de?`)) {
		const all = JSON.parse(fixture('favorites.json')) as { data: { programId: string }[] };
		const known = new Map(all.data.map((entry) => [entry.programId, entry]));
		const data = accountState.favorites.map(
			(id) => known.get(id) ?? { programId: id, kind: { code: id.startsWith('RC-') ? 'MAGAZINE' : 'SHOW' }, title: `Saved ${id}` }
		);
		return jsonResponse({ data, meta: { page: 1, pages: 1 } });
	}
	if (url.startsWith(`${SSO}/lastvieweds/de?`)) return new Response(fixture('lastviewed.json'), { status: 200 });
	if (url === `${SSO}/lastvieweds` && method === 'PUT') {
		const ok = /^\d+$/.test(form.get('timecode') ?? '') && !!form.get('programId');
		return jsonResponse({}, ok ? 200 : 400);
	}
	if (url === `${SSO}/favorites` && method === 'PUT') {
		const id = form.get('programId') ?? '';
		accountState.favorites = [id, ...accountState.favorites.filter((entry) => entry !== id)];
		return jsonResponse({});
	}
	if (url.startsWith(`${SSO}/favorites/`) && method === 'DELETE') {
		const id = decodeURIComponent(url.slice(`${SSO}/favorites/`.length));
		accountState.favorites = accountState.favorites.filter((entry) => entry !== id);
		return jsonResponse({});
	}
	return undefined;
}

export function installFakeArte() {
	globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		asked.push(url);
		const answered = account(url, init);
		if (answered) return answered;
		const name = ROUTES[url];
		if (!name) return new Response('not found', { status: 404 });
		const type = name.endsWith('.json') ? 'application/json' : 'application/vnd.apple.mpegurl';
		return new Response(fixture(name), { status: 200, headers: { 'content-type': type } });
	}) as typeof fetch;
}
