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

export function installFakeArte() {
	globalThis.fetch = (async (input: string | URL | Request) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		asked.push(url);
		const name = ROUTES[url];
		if (!name) return new Response('not found', { status: 404 });
		const type = name.endsWith('.json') ? 'application/json' : 'application/vnd.apple.mpegurl';
		return new Response(fixture(name), { status: 200, headers: { 'content-type': type } });
	}) as typeof fetch;
}
