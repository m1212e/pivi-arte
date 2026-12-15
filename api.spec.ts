import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	cleanText,
	collection,
	collectionOf,
	editionOf,
	imageOf,
	itemOfTeaser,
	masterDetails,
	nextAfter,
	page,
	pageOf,
	pickSubtitles,
	playlist,
	playlistIdsOf,
	rowPage,
	search,
	stream,
	streamOfConfig,
	subtitleRenditionsOf,
	UnavailableError,
	unavailableReason,
	variantHeightsOf,
	versionScore,
	videosOfHtml,
	vttFileOf
} from './api';
import { durationLabel, messagesFor } from './i18n';
import { installFakeArte } from './test/fakeArte';

const json = (name: string) => JSON.parse(readFileSync(new URL(`./test/fixtures/${name}`, import.meta.url), 'utf8'));
const text = (name: string) => readFileSync(new URL(`./test/fixtures/${name}`, import.meta.url), 'utf8');

describe('editionOf', () => {
	it("maps a locale to the closest of ARTE's six editions", () => {
		expect(editionOf('de-DE')).toBe('de');
		expect(editionOf('fr-CA')).toBe('fr');
		expect(editionOf('pl')).toBe('pl');
		expect(editionOf('pt-BR')).toBe('fr');
	});
});

describe('the app words', () => {
	it('follow the language, English otherwise', () => {
		expect(messagesFor('de-AT').home).toBe('Startseite');
		expect(messagesFor('fr').categories.CIN).toBe('Cinéma');
		expect(messagesFor('nl-NL').home).toBe('Home');
	});

	it('write durations the short way', () => {
		expect(durationLabel(3558)).toBe('59 min');
		expect(durationLabel(5700)).toBe('1 h 35 min');
		expect(durationLabel(7200)).toBe('2 h');
		expect(durationLabel(20)).toBe('1 min');
		expect(durationLabel(0)).toBeUndefined();
	});
});

describe('cleanText', () => {
	it('decodes entities and drops markup', () => {
		expect(cleanText('Kurz &amp; gut &#x27;X&#x27;')).toBe("Kurz & gut 'X'");
		expect(cleanText('Eins.<br />Zwei <i>drei</i>.')).toBe('Eins.\nZwei drei.');
		expect(cleanText(null)).toBe('');
	});
});

describe('imageOf', () => {
	it('fills in the size and drops the burnt-in title', () => {
		expect(imageOf('https://api-cdn.arte.tv/img/v2/image/abc/__SIZE__?type=TEXT', '640x360')).toBe(
			'https://api-cdn.arte.tv/img/v2/image/abc/640x360'
		);
		expect(imageOf('https://api-cdn.arte.tv/img/v2/image/abc/940x530', '1920x1080')).toBe(
			'https://api-cdn.arte.tv/img/v2/image/abc/1920x1080'
		);
		expect(imageOf('http://insecure/abc', '640x360')).toBeUndefined();
	});
});

describe('itemOfTeaser', () => {
	it('keeps videos and collections, and nothing else', () => {
		expect(itemOfTeaser({ programId: '100001-000-A', title: 'A', kind: { code: 'SHOW' } })?.kind).toBe('video');
		expect(itemOfTeaser({ programId: 'RC-020001', title: 'S', kind: { code: 'TV_SERIES' } })?.kind).toBe('collection');
		expect(itemOfTeaser({ programId: 'RC-020002', title: 'T', kind: { code: 'TOPIC' } })).toBeUndefined();
		expect(itemOfTeaser({ programId: '100002-000-A', title: 'T', kind: { code: 'TRAILER' } })).toBeUndefined();
		expect(itemOfTeaser({ programId: null, title: 'L', kind: { code: 'EXTERNAL' } })).toBeUndefined();
		expect(itemOfTeaser({ programId: '../etc', title: 'X' })).toBeUndefined();
		expect(
			itemOfTeaser({ programId: '100003-000-A', title: 'Soon', availability: { hasVideoStreams: false } })
		).toBeUndefined();
	});
});

describe('pageOf', () => {
	const home = pageOf(json('home.json'));

	it('reads a row per zone, skipping account zones and empty ones', () => {
		expect(home.rows.map((row) => row.title)).toEqual(['Highlights', 'Kurz & gut']);
	});

	it('reads the teasers', () => {
		expect(home.rows[0].items).toEqual([
			{
				id: '100001-000-A',
				kind: 'video',
				title: 'Virginia Woolf',
				subtitle: 'Ein Zimmer für sich allein',
				description: 'Ein Porträt der Schriftstellerin.\nNeu.',
				image: 'https://api-cdn.arte.tv/img/v2/image/abc/640x360',
				duration: 3558,
				badge: 'Letzter Tag'
			},
			{
				id: 'RC-020001',
				kind: 'collection',
				title: 'Twin Peaks',
				description: 'Die Kultserie.',
				image: 'https://api-cdn.arte.tv/img/v2/image/abc/640x360'
			}
		]);
	});

	it('keeps the link to the next page, but only on ARTE', () => {
		expect(home.rows[0].next).toBe('https://api.arte.tv/api/emac/v4/de/web/zones/z1/content?page=2&pageId=HOME');
		expect(home.rows[1].next).toBeUndefined();
		expect(pageOf({ zones: [{ id: 'x', content: { data: [{ programId: '100001-000-A', title: 'A' }], pagination: { links: { next: 'https://evil.example/x' } } } }] }).rows[0].next).toBeUndefined();
	});

	it('reads the page wrapped the way www.arte.tv wraps it', () => {
		expect(pageOf(undefined).rows).toEqual([]);
	});
});

describe('collectionOf', () => {
	it('reads a series as its seasons, without itself', () => {
		const series = collectionOf(json('collection.json'), 'RC-020001');
		expect(series.title).toBe('Twin Peaks');
		expect(series.description).toBe('Agent Cooper ermittelt.');
		expect(series.rows.map((row) => row.title)).toEqual(['Twin Peaks - Staffel 1', 'Twin Peaks - Staffel 2']);
		expect(series.rows[0].items.map((item) => item.id)).toEqual(['100301-001-A', '100301-002-A']);
		expect(series.rows[1].next).toContain('collectionId=RC-020001');
	});

	it("reads a magazine's videos, not its topics", () => {
		const magazine = collectionOf(json('magazine.json'), 'RC-020003');
		expect(magazine.rows.map((row) => row.title)).toEqual(['Alle Videos']);
		expect(magazine.rows[0].items).toHaveLength(2);
	});
});

describe('versionScore', () => {
	it('prefers the version voiced in the browsed edition', () => {
		expect(versionScore('VF', 'fr')).toBeGreaterThan(versionScore('VA', 'fr'));
		expect(versionScore('VA', 'de')).toBeGreaterThan(versionScore('VF', 'de'));
	});

	it('puts the audio description last', () => {
		expect(versionScore('VF', 'fr')).toBeGreaterThan(versionScore('VFAUD', 'fr'));
		expect(versionScore('VF-STF', 'fr')).toBeGreaterThan(versionScore('VFAUD', 'fr'));
	});

	it('prefers no subtitles, then ones that are not for the hard of hearing', () => {
		expect(versionScore('VA', 'de')).toBeGreaterThan(versionScore('VA-STA', 'de'));
		expect(versionScore('VO-STA', 'de')).toBeGreaterThan(versionScore('VO-STMA', 'de'));
		expect(versionScore('VOF-STA', 'de')).toBeGreaterThan(versionScore('VOF-STF', 'de'));
	});

	it('scores an unknown code out of the ranking', () => {
		expect(versionScore(undefined, 'fr')).toBe(-1);
	});
});

describe('streamOfConfig', () => {
	const config = json('config-vod.json');

	it('picks the version for the edition', () => {
		expect(streamOfConfig(config, 'fr')?.hlsUrl).toBe('https://manifest-arte.akamaized.net/vf.m3u8');
		expect(streamOfConfig(config, 'de')?.hlsUrl).toBe('https://manifest-arte.akamaized.net/master.m3u8');
	});

	it('reads the metadata', () => {
		expect(streamOfConfig(config, 'de')).toMatchObject({
			title: 'Virginia Woolf – Ein Zimmer für sich allein',
			description: 'Ein Porträt.',
			image: 'https://api-cdn.arte.tv/img/v2/image/abc/1920x1080',
			durationSeconds: 3558,
			live: false
		});
	});

	it('reads the live channel in the edition', () => {
		expect(streamOfConfig(json('config-live.json'), 'de')).toMatchObject({
			title: 'Der Zauberberg',
			hlsUrl: 'https://artesimulcast.akamaized.net/hls/live/2030993/artelive_de/index.m3u8',
			live: true
		});
	});

	it('answers undefined when there is no HLS stream', () => {
		expect(streamOfConfig({ data: { attributes: { streams: [] } } }, 'fr')).toBeUndefined();
	});
});

describe('unavailableReason', () => {
	it('tells why there is nothing to play', () => {
		expect(unavailableReason(json('config-vod.json'))).toBeUndefined();
		expect(unavailableReason(json('config-live.json'))).toBeUndefined();
		expect(unavailableReason(json('config-geoblocked.json'))).toEqual({ reason: 'geoblocked' });
		expect(unavailableReason(json('config-expired.json'))?.reason).toBe('expired');
		expect(unavailableReason(json('config-age.json'))).toEqual({
			reason: 'age',
			message: 'Dieses Video ist ab 22 Uhr verfügbar.'
		});
	});
});

describe('HLS', () => {
	const master = text('master.m3u8');
	const base = 'https://manifest-arte.akamaized.net/master.m3u8';

	it('lists each height once, whatever the codec', () => {
		expect(variantHeightsOf(master)).toEqual([432, 720, 1080]);
	});

	it('reads the subtitle renditions', () => {
		const renditions = subtitleRenditionsOf(master, base);
		expect(renditions).toHaveLength(3);
		expect(renditions[0]).toMatchObject({ language: 'de', forced: true, hardOfHearing: false });
		expect(renditions[1]).toMatchObject({ language: 'de', forced: false, hardOfHearing: true });
	});

	it('offers one track per language, full subtitles first', () => {
		const picked = pickSubtitles(subtitleRenditionsOf(master, base));
		expect(picked.map((rendition) => rendition.name)).toEqual([
			'Deutsch (Für Gehörlose und Schwerhörige)',
			'Französisch'
		]);
	});

	it('finds the single WebVTT file of a subtitle playlist', () => {
		const url = 'https://arte-cmafhls.akamaized.net/x/medias/st.m3u8';
		expect(vttFileOf(text('subtitle.m3u8'), url)).toBe('https://arte-cmafhls.akamaized.net/x/medias/100001-000-A_st_VO-FRA.vtt');
		expect(vttFileOf('#EXTM3U\na.vtt\nb.vtt\n', url)).toBeUndefined();
		expect(vttFileOf('#EXTM3U\nseg.m4s\n', url)).toBeUndefined();
	});
});

describe('playlists', () => {
	it('lists the episodes in order and finds the next', () => {
		const ids = playlistIdsOf(json('playlist.json'));
		expect(ids).toEqual(['100301-001-A', '100301-002-A', '100302-001-A']);
		expect(nextAfter(ids, '100301-002-A')).toBe('100302-001-A');
		expect(nextAfter(ids, '100302-001-A')).toBeUndefined();
		expect(nextAfter(ids, '999999-000-A')).toBeUndefined();
	});
});

describe('videosOfHtml', () => {
	const html = [
		'<div><a href="/de/videos/128824-000-A/virginia-woolf/"><img src="https://api-cdn.arte.tv/img/v2/image/DZ/325x183"/></a>',
		'<a href="/de/videos/128824-000-A/virginia-woolf/"><span>Doku – 60 Min.</span><h1>Virginia Woolf</h1></a></div>',
		'<a href="/de/videos/RC-024543/serie/"><h3>A series</h3></a>'
	].join('');

	it('reads one card per id', () => {
		const videos = videosOfHtml(html);
		expect(videos).toHaveLength(2);
		expect(videos[0]).toMatchObject({
			id: '128824-000-A',
			kind: 'video',
			title: 'Virginia Woolf',
			subtitle: 'Doku – 60 Min.',
			image: 'https://api-cdn.arte.tv/img/v2/image/DZ/640x360'
		});
		expect(videos[1]).toMatchObject({ id: 'RC-024543', kind: 'collection' });
	});
});

describe('against the fake ARTE', () => {
	const realFetch = globalThis.fetch;
	beforeAll(installFakeArte);
	afterAll(() => {
		globalThis.fetch = realFetch;
	});

	it('loads a page and follows a row', async () => {
		const home = await page('de', 'HOME');
		const more = await rowPage(home.rows[0].next as string);
		expect(more.items.map((item) => item.id)).toEqual(['100006-000-A', '100001-000-A']);
		// The next link points off ARTE, so it isn't kept.
		expect(more.next).toBeUndefined();
		await expect(rowPage('https://evil.example/zones/x')).rejects.toThrow('off ARTE');
	});

	it('searches', async () => {
		const result = await search('de', 'klima');
		expect(result.items.map((item) => item.id)).toEqual(['100201-000-A', 'RC-020003']);
		expect(result.next).toContain('zones/s1/content');
	});

	it('loads a collection and its playlist', async () => {
		expect((await collection('de', 'RC-020001')).rows).toHaveLength(2);
		expect(await playlist('de', 'RC-020001')).toHaveLength(3);
		await expect(collection('de', '100001-000-A')).rejects.toThrow('Not a collection');
	});

	it('resolves a stream, or says why not', async () => {
		expect((await stream('de', '100001-000-A')).hlsUrl).toBe('https://manifest-arte.akamaized.net/master.m3u8');
		const refusal = await stream('de', '100009-000-A').catch((err: unknown) => err);
		expect(refusal).toBeInstanceOf(UnavailableError);
		expect((refusal as UnavailableError).reason).toBe('geoblocked');
		await expect(stream('de', 'https://evil')).rejects.toThrow('Not a program id');
	});

	it("reads the master's heights and subtitle files", async () => {
		const details = await masterDetails('https://manifest-arte.akamaized.net/master.m3u8');
		expect(details.heights).toEqual([432, 720, 1080]);
		expect(details.subtitles).toEqual([
			{
				language: 'de',
				label: 'Deutsch (Für Gehörlose und Schwerhörige)',
				url: 'https://arte-cmafhls.akamaized.net/am/cmaf/100001-000-A/medias/100001-000-A_st_VO-FRA.vtt'
			},
			{
				language: 'fr',
				label: 'Französisch',
				url: 'https://arte-cmafhls.akamaized.net/am/cmaf/100001-000-A/medias/100001-000-A_st_VO-FRA.vtt'
			}
		]);
	});
});

describe('account lists', () => {
	it('read teasers with their progress, as a fraction', async () => {
		const { accountItemsOf } = await import('./account');
		const items = accountItemsOf({
			data: [
				{ programId: '100001-000-A', title: 'A', lastviewed: { progress: 0.5 } },
				{ programId: '100002-000-A', title: 'B', lastviewed: { progress: 40 } },
				{ programId: '100003-000-A', title: 'C' },
				{ programId: 'RC-020001', title: 'S', kind: { code: 'TV_SERIES' } },
				null
			]
		});
		expect(items.map((item) => [item.id, item.progress])).toEqual([
			['100001-000-A', 0.5],
			['100002-000-A', 0.4],
			['100003-000-A', undefined],
			['RC-020001', undefined]
		]);
	});
});
