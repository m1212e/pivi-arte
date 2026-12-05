import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { appManifestSchema } from '@pivi/sdk/manifest';
import { editionOf, streamOfConfig, variantHeightsOf, versionScore, videosOfHtml } from './api';

// The manifest ships as an image label and the host refuses an image whose
// label doesn't validate, so a typo here is an uninstallable app.
describe('the ARTE app manifest', () => {
	const manifest = appManifestSchema.parse(JSON.parse(readFileSync(new URL('./manifest.json', import.meta.url), 'utf8')));

	it('validates against the schema the host uses', () => {
		expect(manifest.id).toBe('arte');
	});

	it('declares what the app actually does', () => {
		expect(manifest.features).toEqual(['dashboard', 'screen', 'playback']);
		expect(manifest.entryScreenId).toBe('browse');
	});

	it('lists every host the app contacts', () => {
		expect(manifest.network?.domains).toEqual(['www.arte.tv', 'api.arte.tv', 'api-cdn.arte.tv', '*.akamaized.net']);
	});
});

describe('editionOf', () => {
	it('maps a locale to the closest of ARTE\'s six editions', () => {
		expect(editionOf('de-DE')).toBe('de');
		expect(editionOf('fr-CA')).toBe('fr');
		expect(editionOf('pt-BR')).toBe('fr');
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

	it('scores an unknown code out of the ranking', () => {
		expect(versionScore(undefined, 'fr')).toBe(-1);
	});
});

describe('streamOfConfig', () => {
	const config = {
		data: {
			attributes: {
				metadata: { title: 'Virginia Woolf', subtitle: 'Ein Zimmer für sich allein', duration: { seconds: 3558 } },
				streams: [
					{ protocol: 'API_HLS_NG_MA', url: 'https://manifest-arte.akamaized.net/vf.m3u8', versions: [{ eStat: { ml5: 'VF' } }] },
					{ protocol: 'API_HLS_NG_MA', url: 'https://manifest-arte.akamaized.net/va.m3u8', versions: [{ eStat: { ml5: 'VA' } }] },
					{ protocol: 'API_HLS_NG_MA', url: 'https://manifest-arte.akamaized.net/vfaud.m3u8', versions: [{ eStat: { ml5: 'VFAUD' } }] }
				]
			}
		}
	};

	it('picks the version for the edition', () => {
		expect(streamOfConfig(config, 'fr')?.hlsUrl).toBe('https://manifest-arte.akamaized.net/vf.m3u8');
		expect(streamOfConfig(config, 'de')?.hlsUrl).toBe('https://manifest-arte.akamaized.net/va.m3u8');
	});

	it('joins the metadata title', () => {
		expect(streamOfConfig(config, 'fr')?.title).toBe('Ein Zimmer für sich allein – Virginia Woolf');
	});

	it('answers undefined when there is no HLS stream', () => {
		expect(streamOfConfig({ data: { attributes: { streams: [] } } }, 'fr')).toBeUndefined();
	});
});

describe('videosOfHtml', () => {
	const html = [
		'<div><a href="/de/videos/128824-000-A/virginia-woolf/"><img src="https://api-cdn.arte.tv/img/v2/image/DZ/325x183"/></a>',
		'<a href="/de/videos/128824-000-A/virginia-woolf/"><span>Doku – 60 Min.</span><h1>Virginia Woolf</h1></a></div>',
		'<a href="/de/videos/124030-000-A/other/"><h3>Another film</h3></a>'
	].join('');

	it('reads one card per video id', () => {
		const videos = videosOfHtml(html);
		expect(videos).toHaveLength(2);
		expect(videos[0]).toMatchObject({
			id: '128824-000-A',
			title: 'Virginia Woolf',
			label: 'Doku – 60 Min.',
			image: 'https://api-cdn.arte.tv/img/v2/image/DZ/325x183'
		});
		expect(videos[1]).toMatchObject({ id: '124030-000-A', title: 'Another film' });
	});
});

describe('variantHeightsOf', () => {
	it('lists the heights of a master playlist', () => {
		const master = [
			'#EXTM3U',
			'#EXT-X-STREAM-INF:BANDWIDTH=1580000,RESOLUTION=640x360',
			'https://arte-cmafhls.akamaized.net/am/cmaf/360.m3u8',
			'#EXT-X-STREAM-INF:BANDWIDTH=4080000,RESOLUTION=1280x720',
			'https://arte-cmafhls.akamaized.net/am/cmaf/720.m3u8'
		].join('\n');
		expect(variantHeightsOf(master)).toEqual([360, 720]);
	});
});
