// ARTE, through the same two doors its own website uses: the catalogue pages
// of www.arte.tv (their cards are server-rendered, so each page's videos are
// read out of its HTML) and the player configuration of api.arte.tv, which
// yt-dlp and streamlink also use (API_BASE there is
// https://api.arte.tv/api/player/v2). The catalogue endpoints and the player
// configuration were verified against the live site.
//
// ARTE is published in six language editions (fr, de, en, es, it, pl); the
// app follows pivi's locale into the matching one and plays the video version
// voiced in it where one exists, by scoring the versions the same way
// yt-dlp's ARTE extractor does.
export class ApiError extends Error {}

const USER_AGENT =
	'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36';

// ARTE's own abbreviations in its stream version codes (yt-dlp's LANG_MAP).
const EDITIONS = ['fr', 'de', 'en', 'es', 'it', 'pl'];
const LANG_CODES: Record<string, string> = {
	fr: 'F',
	de: 'A',
	en: 'E[ANG]',
	es: 'E[ESP]',
	it: 'E[ITA]',
	pl: 'E[POL]'
};

// The edition for a BCP 47 tag, French as the fallback.
export function editionOf(locale: string): string {
	const language = locale.split('-')[0]?.toLowerCase() ?? '';
	return EDITIONS.includes(language) ? language : 'fr';
}

export type Video = {
	id: string;
	title: string;
	// The label above the title on the card ("Doku – 60 Min.").
	label?: string;
	image?: string;
};

// --- catalogue pages --------------------------------------------------------

// The titles carry HTML entities (&#x27; and friends), which the cards
// decode for the screen.
function decodeEntities(text: string): string {
	return text
		.replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
		.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, '&');
}

// The cards of a catalogue page: one <a> per video id (twice, once for the
// image, once for the text), the title in the first heading after the id and
// the label in the span before it. The image URL appears in the <img> src of
// the first anchor's card.
export function videosOfHtml(html: string): Video[] {
	const videos = new Map<string, Video>();
	for (const match of html.matchAll(/href="\/[a-z]{2}\/videos\/(\d{6}-\d{3}-[AF])\/[a-z0-9-]+\/"/g)) {
		const id = match[1];
		if (videos.has(id)) continue;
		const start = match.index ?? 0;
		const card = html.slice(start, start + 2500);
		const title = /<[hH][1-6][^>]*>([^<]{2,200})<\/[hH][1-6]>/.exec(card)?.[1].trim();
		if (!title) continue;
		const label = /<span[^>]*>([^<]{2,40})<\/span>/.exec(card)?.[1].trim();
		const image = /<img[^>]+src="(https:\/\/api-cdn\.arte\.tv\/img\/v2\/image\/[^"]+)"/.exec(card)?.[1];
		videos.set(id, {
			id,
			title: decodeEntities(title),
			label: !label || label === title ? undefined : decodeEntities(label),
			image
		});
	}
	return [...videos.values()];
}

async function fetchHtml(url: string): Promise<string> {
	const response = await fetch(url, {
		headers: { 'user-agent': USER_AGENT },
		signal: AbortSignal.timeout(15_000)
	});
	if (!response.ok) throw new ApiError(`arte.tv answered ${response.status}`);
	return response.text();
}

export async function home(edition: string): Promise<Video[]> {
	return videosOfHtml(await fetchHtml(`https://www.arte.tv/${edition}/videos/`));
}

export async function search(edition: string, query: string): Promise<Video[]> {
	const html = await fetchHtml(`https://www.arte.tv/${edition}/search/?q=${encodeURIComponent(query)}`);
	return videosOfHtml(html);
}

// --- player configuration ----------------------------------------------------

type Config = {
	data?: {
		attributes?: {
			live?: boolean;
			metadata?: {
				title?: string;
				subtitle?: string;
				duration?: { seconds?: number };
			};
			streams?: {
				protocol?: string;
				url?: string;
				versions?: { eStat?: { ml5?: string }; shortLabel?: string }[];
			}[];
		};
	};
};

export type Stream = {
	title: string;
	hlsUrl: string;
	durationSeconds: number;
	live: boolean;
};

// How well a version code serves the edition: voice in it first, no audio
// description, then original voice, matching subtitles, none at all, and no
// hard-of-hearing subtitles (yt-dlp's scoring).
export function versionScore(versionCode: string | undefined, edition: string): number {
	const match = /^V(O?)([FA]|E\[[A-Z]+\]|EU)?(AUD)?(?:-ST(M?)([FA]|E\[[A-Z]+\]|EU))?/.exec(versionCode ?? '');
	if (!match) return -1;
	const code = LANG_CODES[edition] ?? 'F';
	return Number(
		(match[2] === code ? '1' : '0') +
			(match[3] === undefined || match[3] === '-' ? '1' : '0') +
			(match[1] === 'O' ? '1' : '0') +
			(match[5] === code ? '1' : '0') +
			(match[4] === undefined ? '1' : '0') +
			(match[6] === undefined ? '1' : '0')
	);
}

export function streamOfConfig(config: Config, edition: string): Stream | undefined {
	const attributes = config.data?.attributes;
	const streams = (attributes?.streams ?? []).filter((stream) => stream.url?.includes('.m3u8'));
	if (streams.length === 0) return undefined;
	// The streams are stable; the higher-scoring version of two equals is
	// found with a scan, not a sort, to keep the website's own order.
	let best = streams[0];
	let bestScore = -1;
	for (const stream of streams) {
		const score = versionScore(stream.versions?.[0]?.eStat?.ml5, edition);
		if (score > bestScore) {
			bestScore = score;
			best = stream;
		}
	}
	const metadata = attributes?.metadata;
	return {
		title: [metadata?.subtitle, metadata?.title].filter(Boolean).join(' – ') || 'ARTE',
		hlsUrl: best.url as string,
		durationSeconds: metadata?.duration?.seconds ?? 0,
		live: !!attributes?.live
	};
}

export async function stream(edition: string, id: string): Promise<Stream> {
	const response = await fetch(`https://api.arte.tv/api/player/v2/config/${edition}/${id}`, {
		headers: { 'user-agent': USER_AGENT, 'x-validated-age': '18' },
		signal: AbortSignal.timeout(15_000)
	});
	if (!response.ok) throw new ApiError(`api.arte.tv answered ${response.status}`);
	const stream = streamOfConfig((await response.json()) as Config, edition);
	if (!stream) throw new ApiError('No stream for this video in this edition');
	return stream;
}

// The heights of the variants an HLS master lists, so the player can offer a
// quality picker for them. ARTE's masters carry absolute variant URLs.
export function variantHeightsOf(playlist: string): number[] {
	const heights: number[] = [];
	const lines = playlist.split('\n');
	for (let i = 0; i < lines.length; i++) {
		if (lines[i]?.startsWith('#EXT-X-STREAM-INF')) {
			const resolution = /RESOLUTION=(\d+)x(\d+)/.exec(lines[i] ?? '');
			const height = resolution ? Number(resolution[2]) : 0;
			if (height > 0 && lines[i + 1]?.trim()) heights.push(height);
		}
	}
	return [...new Set(heights)].sort((a, b) => a - b);
}

export async function variantHeights(masterUrl: string): Promise<number[]> {
	const response = await fetch(masterUrl, {
		headers: { 'user-agent': USER_AGENT },
		signal: AbortSignal.timeout(10_000)
	});
	if (!response.ok) throw new ApiError(`HLS master answered ${response.status}`);
	return variantHeightsOf(await response.text());
}
