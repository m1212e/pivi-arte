// ARTE, through the doors its own website and apps use, none of which needs a
// key:
//
// - The EMAC API (api.arte.tv/api/emac/v4) answers the catalogue: a page (the
//   home page, a category, search results) is a list of zones, each zone a
//   row of teasers with its own pagination, and a collection (a series, a
//   magazine) is a page whose zones are its seasons. The Kodi add-on
//   arteplussept and several other clients read the same API.
// - The player configuration (api.arte.tv/api/player/v2/config) carries one
//   program's streams and metadata, and the player playlist
//   (api.arte.tv/api/player/v2/playlist) the episodes of a collection in
//   order. yt-dlp and streamlink read these too.
// - When EMAC fails, the server-rendered catalogue pages of www.arte.tv are
//   read instead, so browsing degrades rather than breaks.
//
// ARTE is published in six language editions (fr, de, en, es, it, pl); the app
// follows pivi's locale into the matching one and plays the video version
// voiced in it where one exists, by scoring the versions the same way yt-dlp's
// ARTE extractor does.
export class ApiError extends Error {}

/** A refusal worth showing as it is: geoblocked, age restricted, expired. */
export class UnavailableError extends ApiError {
	constructor(
		readonly reason: Unavailable,
		// ARTE's own explanation, in the edition's language, where it gave one.
		readonly detail?: string
	) {
		super(detail ? `${reason}: ${detail}` : reason);
	}
}

const USER_AGENT =
	'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36';

const EMAC = 'https://api.arte.tv/api/emac/v4';
const PLAYER = 'https://api.arte.tv/api/player/v2';
// Only ARTE's own API is followed when a response links to a further page.
const API_ORIGINS = ['https://api.arte.tv', 'https://www.arte.tv', 'https://api-cdn.arte.tv'];

// ARTE's own abbreviations in its stream version codes (yt-dlp's LANG_MAP).
export const EDITIONS = ['fr', 'de', 'en', 'es', 'it', 'pl'] as const;
export type Edition = (typeof EDITIONS)[number];
const LANG_CODES: Record<string, string> = {
	fr: 'F',
	de: 'A',
	en: 'E[ANG]',
	es: 'E[ESP]',
	it: 'E[ITA]',
	pl: 'E[POL]'
};

// The edition for a BCP 47 tag, French as the fallback.
export function editionOf(locale: string): Edition {
	const language = locale.split('-')[0]?.toLowerCase() ?? '';
	return (EDITIONS as readonly string[]).includes(language) ? (language as Edition) : 'fr';
}

// --- shared ---------------------------------------------------------------

/** Program ids are `123456-000-A`, collections `RC-012345`, the live channel `LIVE`. */
const PROGRAM_ID = /^\d{6}-\d{3}-[A-Z]$/;
const COLLECTION_ID = /^RC-\d{6}$/;

export function isProgramId(id: string): boolean {
	return PROGRAM_ID.test(id);
}

export function isCollectionId(id: string): boolean {
	return COLLECTION_ID.test(id);
}

export const LIVE_ID = 'LIVE';

async function get(url: string, timeoutMs = 15_000): Promise<Response> {
	const response = await fetch(url, {
		headers: { 'user-agent': USER_AGENT, accept: 'application/json', 'x-validated-age': '18' },
		signal: AbortSignal.timeout(timeoutMs)
	});
	if (!response.ok) throw new ApiError(`${new URL(url).host} answered ${response.status}`);
	return response;
}

async function getJson<T>(url: string, timeoutMs?: number): Promise<T> {
	const body = (await (await get(url, timeoutMs)).json()) as { value?: unknown } | undefined;
	// www.arte.tv's proxy wraps the same answers in { tag, value }.
	return (body && typeof body === 'object' && 'value' in body && body.value ? body.value : body) as T;
}

// The titles carry HTML entities (&#x27; and friends), and descriptions the
// odd <br />, which the screen would show as they are.
export function cleanText(text: string | null | undefined): string {
	if (!text) return '';
	return text
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<[^>]+>/g, '')
		.replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
		.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
		.replace(/&nbsp;/g, ' ')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&')
		.trim();
}

// --- catalogue (EMAC) -------------------------------------------------------

export type RawTeaser = {
	programId?: string | null;
	kind?: { code?: string | null; isCollection?: boolean | null; label?: string | null } | null;
	title?: string | null;
	subtitle?: string | null;
	shortDescription?: string | null;
	teaserText?: string | null;
	mainImage?: { url?: string | null } | null;
	duration?: number | null;
	availability?: { start?: string | null; end?: string | null; hasVideoStreams?: boolean | null } | null;
	stickers?: ({ code?: string | null; label?: string | null } | null)[] | null;
};

type RawContent = {
	data?: (RawTeaser | null)[] | null;
	pagination?: {
		page?: number | null;
		pages?: number | null;
		totalCount?: number | null;
		links?: { next?: string | null } | null;
	} | null;
};

type RawZone = {
	id?: string | null;
	code?: string | null;
	title?: string | null;
	content?: RawContent | null;
	authenticatedContent?: unknown;
};

type RawPage = {
	metadata?: { title?: string | null; description?: string | null } | null;
	zones?: (RawZone | null)[] | null;
};

/** One teaser: a video to play, or a collection to open. */
export type Item = {
	id: string;
	kind: 'video' | 'collection';
	title: string;
	subtitle?: string;
	description?: string;
	image?: string;
	/** Seconds, for videos. */
	duration?: number;
	/** A short sticker ARTE puts on the teaser ("Last chance", "New"). */
	badge?: string;
};

/** A row of teasers and, where ARTE has more, the link to its next page. */
export type Row = {
	id: string;
	title: string;
	items: Item[];
	next?: string;
};

export type Page = {
	title?: string;
	description?: string;
	rows: Row[];
};

// Teaser images are templates: `__SIZE__` stands for the wanted size, and
// `?type=TEXT` asks for the version with the title burnt in, which the card
// would only repeat.
export function imageOf(url: string | null | undefined, size: string): string | undefined {
	if (!url || !url.startsWith('https://')) return undefined;
	return url.replace('__SIZE__', size).replace(/\/\d{2,4}x\d{2,4}(?=$|\?)/, `/${size}`).replace(/\?type=TEXT$/, '');
}

const CARD_SIZE = '640x360';
export const HERO_SIZE = '1920x1080';

// Stickers that are only ARTE's internal markers, not news for the viewer.
const QUIET_STICKERS = new Set(['PLAYABLE', 'FULL_VIDEO']);

/** Reads one teaser, or undefined for what pivi can't show (links, topics, trailers, upcoming). */
export function itemOfTeaser(raw: RawTeaser | null | undefined): Item | undefined {
	const id = raw?.programId ?? '';
	const code = raw?.kind?.code ?? '';
	const title = cleanText(raw?.title);
	if (!raw || !title) return undefined;
	const collection = isCollectionId(id) && code !== 'TOPIC';
	const video = isProgramId(id) && code !== 'TRAILER' && code !== 'EXTERNAL';
	if (!collection && !video) return undefined;
	// Announced programs are listed before they play; they have no stream yet.
	if (video && raw.availability?.hasVideoStreams === false) return undefined;
	const badge = raw.stickers?.find((sticker) => sticker?.label && !QUIET_STICKERS.has(sticker.code ?? ''))?.label;
	const subtitle = cleanText(raw.subtitle);
	const description = cleanText(raw.shortDescription || raw.teaserText);
	return {
		id,
		kind: collection ? 'collection' : 'video',
		title,
		...(subtitle ? { subtitle } : {}),
		...(description ? { description } : {}),
		...(imageOf(raw.mainImage?.url, CARD_SIZE) ? { image: imageOf(raw.mainImage?.url, CARD_SIZE) } : {}),
		...(video && raw.duration && raw.duration > 0 ? { duration: raw.duration } : {}),
		...(badge ? { badge: cleanText(badge) } : {})
	};
}

function itemsOf(content: RawContent | null | undefined): Item[] {
	const items = new Map<string, Item>();
	for (const raw of content?.data ?? []) {
		const item = itemOfTeaser(raw);
		if (item && !items.has(item.id)) items.set(item.id, item);
	}
	return [...items.values()];
}

// A link to a further page is only followed on ARTE's own API.
function nextOf(content: RawContent | null | undefined): string | undefined {
	const next = content?.pagination?.links?.next;
	if (!next) return undefined;
	try {
		const url = new URL(next, EMAC);
		return API_ORIGINS.includes(url.origin) ? url.href : undefined;
	} catch {
		return undefined;
	}
}

/** The rows of an EMAC page, leaving out zones that need an account or hold nothing playable. */
export function pageOf(raw: RawPage | null | undefined): Page {
	const rows: Row[] = [];
	for (const [index, zone] of (raw?.zones ?? []).entries()) {
		if (!zone || zone.authenticatedContent) continue;
		const items = itemsOf(zone.content);
		if (items.length === 0) continue;
		const next = nextOf(zone.content);
		rows.push({
			id: zone.id || zone.code || `zone-${index}`,
			title: cleanText(zone.title),
			items,
			...(next ? { next } : {})
		});
	}
	const title = cleanText(raw?.metadata?.title);
	const description = cleanText(raw?.metadata?.description);
	return { ...(title ? { title } : {}), ...(description ? { description } : {}), rows };
}

/** The ARTE categories, by EMAC page code, in the order arte.tv lists them. */
export const CATEGORIES = ['SER', 'CIN', 'DOR', 'ACT', 'CPO', 'DEC', 'HIS', 'SCI'] as const;
export type Category = (typeof CATEGORIES)[number];

/** A catalogue page: `HOME` or one of the categories. */
export async function page(edition: string, code: 'HOME' | Category): Promise<Page> {
	return pageOf(await getJson<RawPage>(`${EMAC}/${edition}/web/pages/${code}/`));
}

/** The next page of a row, from the link its previous page gave. */
export async function rowPage(next: string): Promise<{ items: Item[]; next?: string }> {
	const url = new URL(next);
	if (!API_ORIGINS.includes(url.origin)) throw new ApiError('Refusing to follow a link off ARTE');
	const content = await getJson<RawContent>(url.href);
	const following = nextOf(content);
	return { items: itemsOf(content), ...(following ? { next: following } : {}) };
}

/** Search results: one row, paged like any other. */
export async function search(edition: string, query: string): Promise<{ items: Item[]; next?: string }> {
	const params = new URLSearchParams({ query, page: '1' });
	const result = pageOf(await getJson<RawPage>(`${EMAC}/${edition}/web/pages/SEARCH/?${params}`));
	// Search answers one zone; should ARTE ever split it, the rows are joined.
	const items = new Map<string, Item>();
	for (const row of result.rows) for (const item of row.items) if (!items.has(item.id)) items.set(item.id, item);
	const next = result.rows[0]?.next;
	return { items: [...items.values()], ...(next ? { next } : {}) };
}

/**
 * A collection: its own teaser (title, description) and its seasons or its
 * videos as rows. A series' zones are its seasons, a magazine lists all its
 * videos in one zone and sorts the same videos by topic in further zones,
 * which are left out.
 */
export function collectionOf(raw: RawPage | null | undefined, id: string): Page {
	const zones = (raw?.zones ?? []).filter((zone): zone is RawZone => !!zone);
	const zonesOf = (prefix: string) => zones.filter((zone) => zone.code?.startsWith(prefix));
	const own = zonesOf('collection_content')[0]?.content?.data?.[0] ?? undefined;
	const seasons = zonesOf('collection_subcollection');
	const videos = zonesOf('collection_videos');
	const magazine = own?.kind?.code === 'MAGAZINE';
	let lists = magazine ? videos : seasons.length ? seasons : videos;
	if (!lists.some((zone) => itemsOf(zone.content).length)) lists = [...seasons, ...videos];
	// Pages from before zones carried codes: everything but the collection itself.
	if (!lists.length) lists = zones.filter((zone) => !zone.code?.startsWith('collection_content'));
	const page = pageOf({ zones: lists });
	const title = cleanText(own?.title) || cleanText(raw?.metadata?.title);
	const description =
		cleanText(own?.shortDescription || own?.teaserText) || cleanText(raw?.metadata?.description);
	// A season's own collection shows up inside it now and then; not again.
	page.rows = page.rows
		.map((row) => ({ ...row, items: row.items.filter((item) => item.id !== id) }))
		.filter((row) => row.items.length > 0);
	return { ...page, ...(title ? { title } : {}), ...(description ? { description } : {}) };
}

export async function collection(edition: string, id: string): Promise<Page> {
	if (!isCollectionId(id)) throw new ApiError(`Not a collection id: ${id}`);
	return collectionOf(await getJson<RawPage>(`${EMAC}/${edition}/web/collections/${id}/`), id);
}

// --- catalogue pages (fallback) ---------------------------------------------

// The cards of a server-rendered catalogue page: one <a> per video id (twice,
// once for the image, once for the text), the title in the first heading after
// the id and the label in the span before it. The image URL appears in the
// <img> src of the first anchor's card.
export function videosOfHtml(html: string): Item[] {
	const videos = new Map<string, Item>();
	for (const match of html.matchAll(/href="\/[a-z]{2}\/videos\/(\d{6}-\d{3}-[A-Z]|RC-\d{6})\/[a-z0-9-]+\/"/g)) {
		const id = match[1];
		if (videos.has(id)) continue;
		const start = match.index ?? 0;
		const card = html.slice(start, start + 2500);
		const title = /<[hH][1-6][^>]*>([^<]{2,200})<\/[hH][1-6]>/.exec(card)?.[1];
		if (!title) continue;
		const label = cleanText(/<span[^>]*>([^<]{2,40})<\/span>/.exec(card)?.[1]);
		const image = /<img[^>]+src="(https:\/\/api-cdn\.arte\.tv\/img\/v2\/image\/[^"]+)"/.exec(card)?.[1];
		videos.set(id, {
			id,
			kind: isCollectionId(id) ? 'collection' : 'video',
			title: cleanText(title),
			...(label && label !== cleanText(title) ? { subtitle: label } : {}),
			...(image ? { image: imageOf(image, CARD_SIZE) } : {})
		});
	}
	return [...videos.values()];
}

async function htmlItems(url: string): Promise<Item[]> {
	const response = await fetch(url, {
		headers: { 'user-agent': USER_AGENT },
		signal: AbortSignal.timeout(15_000)
	});
	if (!response.ok) throw new ApiError(`arte.tv answered ${response.status}`);
	return videosOfHtml(await response.text());
}

/** The home page from arte.tv's own HTML, as one row, for when EMAC is down. */
export async function homeFromHtml(edition: string): Promise<Page> {
	const items = await htmlItems(`https://www.arte.tv/${edition}/videos/`);
	return { rows: items.length ? [{ id: 'html', title: '', items }] : [] };
}

export async function searchFromHtml(edition: string, query: string): Promise<{ items: Item[] }> {
	return { items: await htmlItems(`https://www.arte.tv/${edition}/search/?q=${encodeURIComponent(query)}`) };
}

// --- player configuration ----------------------------------------------------

type Config = {
	data?: {
		attributes?: {
			live?: boolean;
			metadata?: {
				providerId?: string;
				title?: string | null;
				subtitle?: string | null;
				description?: string | null;
				images?: { url?: string | null }[] | null;
				duration?: { seconds?: number } | null;
			} | null;
			rights?: unknown;
			restriction?: {
				geoblocking?: { restrictedArea?: boolean; code?: string } | null;
			} | null;
			error?: { code?: string | null; title?: string | null; message?: string | null } | null;
			streams?: {
				protocol?: string;
				url?: string;
				versions?: { eStat?: { ml5?: string } | null; shortLabel?: string }[] | null;
			}[] | null;
		};
	};
};

export type Stream = {
	title: string;
	description?: string;
	image?: string;
	hlsUrl: string;
	durationSeconds: number;
	live: boolean;
};

// How well a version code serves the edition, after yt-dlp's scoring: voice
// in it first, no audio description, then original voice. Subtitles come
// next: over a voice in the edition's language none at all are best, over
// another voice ones in the edition's language; hard-of-hearing ones last.
// The live channel's versions are `liveDE`, `liveFR` and so on.
export function versionScore(versionCode: string | undefined, edition: string): number {
	const liveVersion = /^live([A-Z]{2})$/.exec(versionCode ?? '');
	if (liveVersion) return liveVersion[1].toLowerCase() === edition ? 1 : 0;
	const match = /^V(O?)([FA]|E\[[A-Z]+\]|EU)?(AUD)?(?:-ST(M?)([FA]|E\[[A-Z]+\]|EU))?/.exec(versionCode ?? '');
	if (!match) return -1;
	const code = LANG_CODES[edition] ?? 'F';
	const voiced = match[2] === code;
	const subtitlesMatch = match[5] === code;
	const noSubtitles = match[5] === undefined;
	return Number(
		(voiced ? '1' : '0') +
			(match[3] === undefined ? '1' : '0') +
			(match[1] === 'O' ? '1' : '0') +
			((voiced ? noSubtitles : subtitlesMatch) ? '1' : '0') +
			((voiced ? subtitlesMatch : noSubtitles) ? '1' : '0') +
			(match[4] !== 'M' ? '1' : '0')
	);
}

/** Why a program can't be played: out of the region, expired, age restricted, or something else. */
export type Unavailable = 'geoblocked' | 'expired' | 'age' | 'other';

/** Why a configuration has no playable stream, or undefined when it has one. */
export function unavailableReason(config: Config): { reason: Unavailable; message?: string } | undefined {
	const attributes = config.data?.attributes;
	const hasStream = (attributes?.streams ?? []).some((stream) => stream.url?.includes('.m3u8'));
	if (attributes?.restriction?.geoblocking?.restrictedArea) return { reason: 'geoblocked' };
	if (hasStream) return undefined;
	const error = attributes?.error;
	const message = cleanText(error?.message || error?.title) || undefined;
	if (error?.code?.startsWith('ERROR_AGE')) return { reason: 'age', ...(message ? { message } : {}) };
	// The live channel carries no rights block; a program without one has expired
	// or isn't in this edition.
	if (!attributes?.live && !attributes?.rights) return { reason: 'expired', ...(message ? { message } : {}) };
	return { reason: 'other', ...(message ? { message } : {}) };
}

export function streamOfConfig(config: Config, edition: string): Stream | undefined {
	const attributes = config.data?.attributes;
	const streams = (attributes?.streams ?? []).filter((stream) => stream.url?.includes('.m3u8'));
	if (streams.length === 0) return undefined;
	// The higher-scoring version of two equals is found with a scan, not a
	// sort, to keep the website's own order.
	let best = streams[0];
	let bestScore = -2;
	for (const stream of streams) {
		const score = versionScore(stream.versions?.[0]?.eStat?.ml5, edition);
		if (score > bestScore) {
			bestScore = score;
			best = stream;
		}
	}
	const metadata = attributes?.metadata;
	const title = [cleanText(metadata?.title), cleanText(metadata?.subtitle)].filter(Boolean).join(' – ');
	const description = cleanText(metadata?.description);
	const image = imageOf(metadata?.images?.[0]?.url, HERO_SIZE);
	return {
		title: title || 'ARTE',
		...(description ? { description } : {}),
		...(image ? { image } : {}),
		hlsUrl: best.url as string,
		durationSeconds: metadata?.duration?.seconds ?? 0,
		live: !!attributes?.live
	};
}

export async function config(edition: string, id: string): Promise<Config> {
	if (id !== LIVE_ID && !isProgramId(id)) throw new ApiError(`Not a program id: ${id}`);
	return getJson<Config>(`${PLAYER}/config/${edition}/${id}`);
}

export async function stream(edition: string, id: string): Promise<Stream> {
	const configuration = await config(edition, id);
	const unavailable = unavailableReason(configuration);
	if (unavailable) throw new UnavailableError(unavailable.reason, unavailable.message);
	const found = streamOfConfig(configuration, edition);
	if (!found) throw new UnavailableError('other');
	return found;
}

// --- collection playlists ------------------------------------------------------

type RawPlaylist = {
	data?: { attributes?: { items?: ({ providerId?: string | null } | null)[] | null } | null } | null;
};

/** The program ids of a collection's playlist, in the order they play. */
export function playlistIdsOf(raw: RawPlaylist | null | undefined): string[] {
	const ids: string[] = [];
	for (const item of raw?.data?.attributes?.items ?? []) {
		const id = item?.providerId;
		if (id && isProgramId(id) && !ids.includes(id)) ids.push(id);
	}
	return ids;
}

export async function playlist(edition: string, collectionId: string): Promise<string[]> {
	if (!isCollectionId(collectionId)) throw new ApiError(`Not a collection id: ${collectionId}`);
	return playlistIdsOf(await getJson<RawPlaylist>(`${PLAYER}/playlist/${edition}/${collectionId}`, 10_000));
}

/** The program after `id` in `ids`, if any. */
export function nextAfter(ids: string[], id: string): string | undefined {
	const index = ids.indexOf(id);
	return index >= 0 ? ids[index + 1] : undefined;
}

// --- HLS -----------------------------------------------------------------------

// `KEY=value` pairs of an attribute list; a quoted value may hold commas.
function attributesOf(line: string): Record<string, string> {
	const attributes: Record<string, string> = {};
	const body = line.slice(line.indexOf(':') + 1);
	for (const match of body.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) {
		attributes[match[1]] = match[2].replace(/^"|"$/g, '');
	}
	return attributes;
}

// The heights of the variants an HLS master lists, so the player can offer a
// quality picker for them. ARTE's masters list each height in H.264 and in
// HEVC, which is the same height to the picker.
export function variantHeightsOf(playlist: string): number[] {
	const heights: number[] = [];
	const lines = playlist.split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		if (lines[i]?.startsWith('#EXT-X-STREAM-INF')) {
			const resolution = /RESOLUTION=(\d+)x(\d+)/.exec(lines[i] ?? '');
			const height = resolution ? Number(resolution[2]) : 0;
			if (height > 0 && lines[i + 1]?.trim()) heights.push(height);
		}
	}
	return [...new Set(heights)].sort((a, b) => a - b);
}

export type SubtitleRendition = {
	language: string;
	name: string;
	/** Only parts the audio doesn't cover (foreign speech), or ARTE's automatic ones. */
	forced: boolean;
	/** Describes sounds too, for the deaf and hard of hearing. */
	hardOfHearing: boolean;
	url: string;
};

/** The subtitle renditions an HLS master lists, with absolute URLs. */
export function subtitleRenditionsOf(playlist: string, base: string): SubtitleRendition[] {
	const renditions: SubtitleRendition[] = [];
	for (const line of playlist.split(/\r?\n/)) {
		if (!line.startsWith('#EXT-X-MEDIA:')) continue;
		const attributes = attributesOf(line);
		if (attributes.TYPE !== 'SUBTITLES' || !attributes.URI) continue;
		let url: string;
		try {
			url = new URL(attributes.URI, base).href;
		} catch {
			continue;
		}
		if (!url.startsWith('https://')) continue;
		const characteristics = attributes.CHARACTERISTICS ?? '';
		renditions.push({
			language: (attributes.LANGUAGE || 'und').toLowerCase(),
			name: attributes.NAME || attributes.LANGUAGE || 'Subtitles',
			forced: attributes.FORCED === 'YES',
			hardOfHearing:
				characteristics.includes('describes-music-and-sound') || /-MAL\b|_MAL[._-]/i.test(characteristics + url),
			url
		});
	}
	return renditions;
}

/**
 * The renditions worth offering: one per language (the player tells tracks
 * apart by language), the full subtitles before forced or automatic ones, and
 * among full ones those without sound descriptions first.
 */
export function pickSubtitles(renditions: SubtitleRendition[]): SubtitleRendition[] {
	const rank = (rendition: SubtitleRendition) => (rendition.forced ? 2 : 0) + (rendition.hardOfHearing ? 1 : 0);
	const byLanguage = new Map<string, SubtitleRendition>();
	for (const rendition of renditions) {
		const have = byLanguage.get(rendition.language);
		if (!have || rank(rendition) < rank(have)) byLanguage.set(rendition.language, rendition);
	}
	return [...byLanguage.values()];
}

/**
 * The WebVTT file a subtitle rendition plays: ARTE wraps each in a media
 * playlist around one file. A playlist cut into many segments has no single
 * file and is skipped.
 */
export function vttFileOf(playlist: string, base: string): string | undefined {
	const uris = playlist
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('#'));
	if (uris.length !== 1) return undefined;
	try {
		const url = new URL(uris[0], base);
		return url.protocol === 'https:' && /\.vtt$/i.test(url.pathname) ? url.href : undefined;
	} catch {
		return undefined;
	}
}

export async function fetchText(url: string, timeoutMs = 10_000): Promise<string> {
	const response = await fetch(url, {
		headers: { 'user-agent': USER_AGENT },
		signal: AbortSignal.timeout(timeoutMs)
	});
	if (!response.ok) throw new ApiError(`${new URL(url).host} answered ${response.status}`);
	return response.text();
}

export type Subtitle = { language: string; label: string; url: string };

/** What the master offers: its heights and its subtitles as single WebVTT files. */
export async function masterDetails(masterUrl: string): Promise<{ heights: number[]; subtitles: Subtitle[] }> {
	const master = await fetchText(masterUrl);
	const picked = pickSubtitles(subtitleRenditionsOf(master, masterUrl));
	const subtitles = await Promise.all(
		picked.map(async (rendition): Promise<Subtitle | undefined> => {
			try {
				const file = vttFileOf(await fetchText(rendition.url, 6_000), rendition.url);
				return file ? { language: rendition.language, label: rendition.name, url: file } : undefined;
			} catch {
				return undefined;
			}
		})
	);
	return {
		heights: variantHeightsOf(master),
		subtitles: subtitles.filter((subtitle): subtitle is Subtitle => !!subtitle)
	};
}
