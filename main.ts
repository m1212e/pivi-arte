// Entry point of the ARTE app: speaks the host protocol over stdin/stdout
// (see @pivi/sdk/protocol.ts). One screen, `browse`, with a sidebar (search,
// home, the live channel, ARTE's categories) beside the content: a catalogue
// page as a hero and a shelf per row, a row or a search as a grid that loads
// more while it scrolls, a collection (a series, a magazine) as its seasons.
//
// A video card's sessionId is the ARTE program id, which `resolveStream` maps
// to the player configuration; `LIVE` is the live channel. Inside a
// collection the session's context is the collection id, so `resolveNext`
// plays the following episode.
import type { HomeCard } from '@pivi/sdk/dashboard';
import type { UiNode } from '@pivi/sdk/ui';
import { defineApp } from '@pivi/sdk/app';
import type { PlaybackProgress } from '@pivi/sdk/protocol';
import {
	CATEGORIES,
	collection,
	config,
	editionOf,
	HERO_SIZE,
	homeFromHtml,
	imageOf,
	isCollectionId,
	isProgramId,
	LIVE_ID,
	masterDetails,
	nextAfter,
	page,
	playlist,
	rowPage,
	search,
	searchFromHtml,
	stream,
	streamOfConfig,
	type Category,
	type Edition,
	type Item,
	type Page,
	type Row
} from './api';
import {
	addFavorite,
	favorites,
	lastViewed,
	removeFavorite,
	saveTimecode,
	SignedOutError,
	type AccountItem
} from './account';
import { isWatched, ProgressStore, resumePosition } from './progress';
import { beginSignIn, cancelSignIn, isSignedIn, loadSession, signOut, type DeviceCodeAuth } from './auth';
import { durationLabel, messagesFor } from './i18n';
import { loadRecentSearches, recentSearches, rememberSearch } from './recentSearches';

const SCREEN_ID = 'browse';
const SIDEBAR_WIDTH = '14rem';
const DASHBOARD_CARDS = 15;
// Cards per shelf before "Show all" takes over.
const SHELF_ITEMS = 24;
const SKELETONS = 5;
// Rows ARTE pages ahead before the grid stops asking.
const MAX_GRID_ITEMS = 600;
const LIVE_STALE_MS = 5 * 60_000;
// A page opened again within this long is shown as loaded, not fetched again.
const PAGE_STALE_MS = 10 * 60_000;
const RETRY_MS = 15_000;

function log(level: 'info' | 'warn' | 'error', message: string) {
	console.error(`[${level}] ${message}`);
}

function errorText(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

// --- state -----------------------------------------------------------------

type PageCode = 'HOME' | Category;

/** What the content area shows; the stack's last entry is on screen. */
type View =
	| { kind: 'page'; code: PageCode }
	| { kind: 'search' }
	| { kind: 'collection'; id: string }
	// All of one row, from a page or a collection.
	| { kind: 'row'; key: string; title: string; context?: string }
	// The account's lists, and the sign-in code.
	| { kind: 'account'; list: AccountList }
	| { kind: 'signIn' };

type AccountList = 'favorites' | 'history';

/** A row shown whole: what was loaded so far and where the rest is. */
type Grid = { items: Item[]; next?: string; loading: boolean; failures: number };

let edition: Edition = 'fr';
let t = messagesFor('en');
let activated = false;
// Bumped when the edition changes, so answers for the old one are dropped.
let generation = 0;

let stack: View[] = [{ kind: 'page', code: 'HOME' }];
const pages = new Map<PageCode, Page>();
const pagesAt = new Map<PageCode, number>();
const collections = new Map<string, Page>();
const grids = new Map<string, Grid>();
// Keys that last failed to load.
const failed = new Set<string>();
const loading = new Set<string>();

let live: { title: string; description?: string; image?: string; at: number } | undefined;

// The signed-in account's lists, loaded when it signs in and on refresh.
const account: { favorites?: AccountItem[]; history?: AccountItem[] } = {};
let signIn: DeviceCodeAuth | undefined;
// A watched item counts as finished from here on and leaves "Continue watching".
const FINISHED = 0.95;

type SearchState = { query: string; items?: Item[]; next?: string; loadingMore: boolean; failures: number };
let searchState: SearchState | undefined;

function current(): View {
	return stack[stack.length - 1] ?? { kind: 'page', code: 'HOME' };
}

// --- rendering -------------------------------------------------------------

function videoAction(item: Item, context?: string) {
	return { type: 'session' as const, sessionId: item.id, ...(context ? { context } : {}) };
}

function itemCard(item: Item & { progress?: number }, context?: string): UiNode {
	const meta = item.subtitle ?? item.description ?? 'ARTE';
	const badge = item.kind === 'video' ? (item.badge ?? durationLabel(item.duration)) : item.badge;
	return {
		type: 'mediaCard',
		title: item.title,
		meta,
		image: item.image ?? '',
		...(badge ? { badge } : {}),
		...(item.kind === 'video' && item.progress ? { progress: item.progress } : {}),
		...(item.kind === 'collection'
			? { stacked: true, onSelect: `open:${item.id}` }
			: { action: videoAction(item, context) })
	};
}

// The card at the end of a shelf that has more than it shows.
function showAllCard(row: Row, key: string): UiNode {
	const preview = row.items[SHELF_ITEMS] ?? row.items[row.items.length - 1];
	return {
		type: 'mediaCard',
		title: t.showAll,
		meta: row.title,
		image: preview?.image ?? '',
		stacked: true,
		onSelect: `row:${key}`
	};
}

function shelf(row: Row, key: string, context?: string): UiNode {
	const more = row.next || row.items.length > SHELF_ITEMS;
	return {
		type: 'shelf',
		title: row.title,
		children: [
			...row.items.slice(0, SHELF_ITEMS).map((item) => itemCard(item, context)),
			...(more ? [showAllCard(row, key)] : [])
		]
	};
}

function skeletons(count = SKELETONS): UiNode[] {
	return Array.from({ length: count }, (): UiNode => ({ type: 'skeleton' }));
}

function grid(cards: UiNode[], more: string | undefined, title?: string): UiNode {
	return {
		type: 'container',
		direction: 'row',
		wrap: true,
		...(title ? { title } : {}),
		...(more ? { onReachEnd: more } : {}),
		children: [...cards, ...(more ? skeletons() : [])]
	};
}

function statusMessage(text: string, retry?: string): UiNode {
	return {
		type: 'container',
		direction: 'column',
		center: true,
		children: [
			{ type: 'icon', path: 'tv', size: 'large' },
			{ type: 'text', value: text, variant: 'headline' },
			...(retry ? [{ type: 'button', label: t.tryAgain, size: 'lg', onSelect: retry } as UiNode] : [])
		]
	};
}

function pending(key: string, retry: string): UiNode {
	return failed.has(key) ? statusMessage(t.loadFailed, retry) : { type: 'spinner' };
}

function backButton(): UiNode {
	return {
		type: 'container',
		direction: 'row',
		children: [{ type: 'button', label: t.back, icon: 'arrow-left', variant: 'soft', size: 'md', onSelect: 'back' }]
	};
}

function liveHero(): UiNode | undefined {
	if (!live) return undefined;
	return {
		type: 'hero',
		title: t.liveNow(live.title),
		description: live.description ?? '',
		...(live.image ? { image: live.image } : {}),
		badge: 'LIVE',
		source: 'ARTE',
		action: { type: 'session', sessionId: LIVE_ID }
	};
}

// A category opens on its first video with a description, as arte.tv does.
function featuredHero(content: Page): UiNode | undefined {
	for (const row of content.rows) {
		const item = row.items.find((entry) => entry.kind === 'video' && entry.description);
		if (item) {
			return {
				type: 'hero',
				title: item.subtitle ? `${item.title} – ${item.subtitle}` : item.title,
				description: item.description ?? '',
				...(item.image ? { image: imageOf(item.image, HERO_SIZE) } : {}),
				...(durationLabel(item.duration) ? { badge: durationLabel(item.duration) } : {}),
				source: 'ARTE',
				action: videoAction(item)
			};
		}
	}
	return undefined;
}

function pageView(code: PageCode): UiNode {
	const content = pages.get(code);
	if (!content) return pending(`page:${code}`, `nav:${code}`);
	if (content.rows.length === 0) return statusMessage(t.empty, `nav:${code}`);
	const hero = code === 'HOME' ? (liveHero() ?? featuredHero(content)) : featuredHero(content);
	return {
		type: 'container',
		direction: 'column',
		children: [
			...(hero ? [hero] : []),
			...(code === 'HOME' ? accountShelves() : []),
			...content.rows.map((row, index) =>
				shelf({ ...row, title: row.title || (code === 'HOME' ? 'ARTE' : t.categories[code]) }, `${code}|${index}`)
			)
		]
	};
}

function collectionView(id: string): UiNode {
	const content = collections.get(id);
	const body = (): UiNode[] => {
		if (!content) return [pending(`collection:${id}`, `open:${id}`)];
		const first = content.rows.flatMap((row) => row.items).find((item) => item.kind === 'video');
		const buttons: UiNode[] = [
			...(first
				? [{ type: 'button', label: t.play, icon: 'play', variant: 'solid', size: 'lg', action: videoAction(first, id) } as UiNode]
				: []),
			...favoriteButton(id)
		];
		const header: UiNode[] = [
			...(content.title ? [{ type: 'text', value: content.title, variant: 'display' } as UiNode] : []),
			...(content.description ? [{ type: 'text', value: content.description, variant: 'body', lines: 4 } as UiNode] : []),
			...(buttons.length ? [{ type: 'container', direction: 'row', children: buttons } as UiNode] : [])
		];
		if (content.rows.length === 0) return [...header, statusMessage(t.collectionEmpty)];
		// One season reads best as a grid; several as a shelf each.
		if (content.rows.length === 1) {
			const row = content.rows[0];
			const key = `${id}|0`;
			const whole = grids.get(key);
			const items = whole?.items ?? row.items;
			const next = whole ? whole.next : row.next;
			return [...header, grid(items.map((item) => itemCard(item, id)), next ? `more:${key}` : undefined, row.title || undefined)];
		}
		return [...header, ...content.rows.map((row, index) => shelf(row, `${id}|${index}`, id))];
	};
	return { type: 'container', direction: 'column', children: [backButton(), ...body()] };
}

function rowSource(key: string): Row | undefined {
	const [scope, index] = key.split('|');
	if (scope === 'account') {
		const items = index === 'favorites' ? account.favorites : unfinished(account.history);
		return items ? { id: index, title: index === 'favorites' ? t.myList : t.continueWatching, items } : undefined;
	}
	const content = isCollectionId(scope) ? collections.get(scope) : pages.get(scope as PageCode);
	return content?.rows[Number(index)];
}

function rowView(view: Extract<View, { kind: 'row' }>): UiNode {
	const whole = grids.get(view.key);
	const row = rowSource(view.key);
	const items = whole?.items ?? row?.items ?? [];
	const next = whole ? whole.next : row?.next;
	return {
		type: 'container',
		direction: 'column',
		children: [
			backButton(),
			items.length
				? grid(items.map((item) => itemCard(item, view.context)), next ? `more:${view.key}` : undefined, view.title)
				: statusMessage(t.empty)
		]
	};
}

// --- account -----------------------------------------------------------------

function unfinished(items: AccountItem[] | undefined): AccountItem[] {
	return (items ?? []).filter((item) => item.kind === 'video' && (item.progress ?? 0) < FINISHED);
}

function isFavorite(id: string): boolean {
	return !!account.favorites?.some((item) => item.id === id);
}

function favoriteButton(id: string): UiNode[] {
	if (!isSignedIn() || !account.favorites) return [];
	const saved = isFavorite(id);
	return [
		{
			type: 'button',
			label: saved ? t.removeFromList : t.addToList,
			icon: saved ? 'check' : 'plus',
			variant: 'soft',
			size: 'lg',
			onSelect: `${saved ? 'unfavorite' : 'favorite'}:${id}`
		}
	];
}

// On the home page, signed in: where the viewer left off, then their list.
function accountShelves(): UiNode[] {
	if (!isSignedIn()) return [];
	const shelves: UiNode[] = [];
	const resume = unfinished(account.history);
	if (resume.length) {
		shelves.push(shelf({ id: 'history', title: t.continueWatching, items: resume }, 'account|history'));
	}
	if (account.favorites?.length) {
		shelves.push(shelf({ id: 'favorites', title: t.myList, items: account.favorites }, 'account|favorites'));
	}
	return shelves;
}

function accountView(list: AccountList): UiNode {
	const items = list === 'favorites' ? account.favorites : unfinished(account.history);
	const title = list === 'favorites' ? t.myList : t.continueWatching;
	if (!items) return pending(`account:${list}`, `nav:${list}`);
	if (items.length === 0) return statusMessage(list === 'favorites' ? t.listEmpty : t.historyEmpty);
	return grid(items.map((item) => itemCard(item)), undefined, title);
}

function signInView(): UiNode {
	if (!signIn) return { type: 'spinner' };
	if (signIn.status !== 'pending') {
		return statusMessage(signIn.status === 'expired' ? t.codeExpired : t.signInFailed, 'signIn');
	}
	return {
		type: 'container',
		direction: 'column',
		center: true,
		children: [
			{ type: 'icon', path: 'log-in', size: 'large' },
			{ type: 'text', value: t.signInTitle, variant: 'headline' },
			{ type: 'text', value: t.signInSteps(signIn.verificationUrl), variant: 'body' },
			{ type: 'text', value: signIn.userCode, variant: 'display' },
			{ type: 'text', value: t.signInPhone, variant: 'subtitle' },
			{
				type: 'container',
				direction: 'row',
				children: [{ type: 'button', label: t.cancel, variant: 'soft', size: 'lg', onSelect: 'cancelSignIn' }]
			}
		]
	};
}

function recentView(): UiNode {
	const recent = recentSearches();
	if (recent.length === 0) return statusMessage(t.typeToSearch);
	return {
		type: 'container',
		direction: 'column',
		title: t.recentSearches,
		children: recent.map((query, index): UiNode => ({ type: 'button', label: query, icon: 'history', onSelect: `recent:${index}` }))
	};
}

function searchView(): UiNode {
	if (!searchState) return recentView();
	const { query, items, next } = searchState;
	if (!items) {
		if (failed.has('search')) return statusMessage(t.loadFailed, 'retrySearch');
		return grid(skeletons(SKELETONS * 2), undefined, t.resultsFor(query));
	}
	if (items.length === 0) return statusMessage(t.noResults(query));
	return grid(items.map((item) => itemCard(item)), next ? 'more:search' : undefined, t.resultsFor(query));
}

function mainView(): UiNode {
	const view = current();
	switch (view.kind) {
		case 'page':
			return pageView(view.code);
		case 'search':
			return searchView();
		case 'collection':
			return collectionView(view.id);
		case 'row':
			return rowView(view);
		case 'account':
			return accountView(view.list);
		case 'signIn':
			return signInView();
	}
}

function navButton(label: string, icon: string, eventId: string, selected: boolean): UiNode {
	return { type: 'button', label, variant: 'nav', icon, selected, onSelect: eventId };
}

const CATEGORY_ICONS: Record<Category, string> = {
	SER: 'tv',
	CIN: 'film',
	DOR: 'video',
	ACT: 'trending-up',
	CPO: 'sparkles',
	DEC: 'compass',
	HIS: 'clock',
	SCI: 'star'
};

// The sidebar entry a view belongs to, so it stays lit inside a collection.
function sectionOf(): string {
	const root = stack[0];
	if (!root) return 'HOME';
	if (root.kind === 'page') return root.code;
	return root.kind === 'account' ? root.list : root.kind;
}

function sidebar(): UiNode {
	const section = sectionOf();
	return {
		type: 'container',
		direction: 'column',
		width: SIDEBAR_WIDTH,
		sticky: true,
		children: [
			{
				type: 'textInput',
				label: t.search,
				placeholder: t.searchPlaceholder,
				search: true,
				onInput: 'typing',
				onSubmit: 'search'
			},
			navButton(t.home, 'home', 'nav:HOME', section === 'HOME'),
			{ type: 'button', label: t.live, variant: 'nav', icon: 'radio', action: { type: 'session', sessionId: LIVE_ID } },
			...CATEGORIES.map((code) => navButton(t.categories[code], CATEGORY_ICONS[code], `nav:${code}`, section === code)),
			...accountEntries(section)
		]
	};
}

function accountEntries(section: string): UiNode[] {
	if (!isSignedIn()) {
		return [navButton(t.signIn, 'log-in', 'signIn', section === 'signIn')];
	}
	return [
		{ type: 'text', value: t.account, variant: 'title' },
		navButton(t.continueWatching, 'history', 'nav:history', section === 'history'),
		navButton(t.myList, 'heart', 'nav:favorites', section === 'favorites'),
		navButton(t.signOut, 'log-out', 'signOut', false)
	];
}

function publishScreen() {
	if (!activated) return;
	app.publishScreen({
		screenId: SCREEN_ID,
		root: {
			type: 'container',
			direction: 'row',
			alignStart: true,
			children: [sidebar(), { type: 'container', direction: 'column', grow: true, children: [mainView()] }]
		}
	});
}

function itemToHomeCard(item: Item): HomeCard {
	return {
		kind: 'suggestion',
		id: item.id,
		title: item.title,
		meta: item.subtitle ?? 'ARTE',
		image: item.image ?? '',
		action: videoAction(item)
	};
}

function publishDashboard() {
	if (!activated) return;
	const cards: HomeCard[] = [];
	// Where the viewer left off on ARTE comes first, as a resume card.
	for (const item of unfinished(account.history).slice(0, 5)) {
		cards.push({
			kind: 'resume',
			id: `resume:${item.id}`,
			title: item.title,
			subtitle: item.subtitle ?? 'ARTE',
			image: item.image ?? '',
			progress: item.progress ?? 0,
			action: videoAction(item)
		});
	}
	if (live) {
		cards.push({
			kind: 'suggestion',
			id: LIVE_ID,
			title: t.liveNow(live.title),
			meta: 'ARTE',
			image: live.image ?? '',
			action: { type: 'session', sessionId: LIVE_ID }
		});
	}
	const seen = new Set<string>(unfinished(account.history).map((item) => item.id));
	for (const row of pages.get('HOME')?.rows ?? []) {
		for (const item of row.items) {
			// A collection opens inside the app's screen, a home card can only play.
			if (item.kind !== 'video' || seen.has(item.id)) continue;
			seen.add(item.id);
			cards.push(itemToHomeCard(item));
		}
		if (cards.length >= DASHBOARD_CARDS) break;
	}
	app.publishDashboard({ cards: cards.slice(0, DASHBOARD_CARDS) });
}

// --- loading ---------------------------------------------------------------

/** Runs `run` once at a time per key, remembers a failure and republishes either way. */
async function load(key: string, run: (stale: () => boolean) => Promise<void>) {
	if (loading.has(key)) return;
	const started = generation;
	const stale = () => generation !== started;
	loading.add(key);
	failed.delete(key);
	try {
		await run(stale);
	} catch (err) {
		if (!stale()) failed.add(key);
		log('error', `${key} failed: ${errorText(err)}`);
	} finally {
		loading.delete(key);
	}
	if (!stale()) publishScreen();
}

let homeRetry: ReturnType<typeof setTimeout> | undefined;

function loadPage(code: PageCode, force = false) {
	const at = pagesAt.get(code);
	if (!force && at && Date.now() - at < PAGE_STALE_MS && !failed.has(`page:${code}`)) return Promise.resolve();
	return load(`page:${code}`, async (stale) => {
		let content: Page;
		try {
			content = await page(edition, code);
			if (code === 'HOME' && content.rows.length === 0) throw new Error('home page without rows');
		} catch (err) {
			// The website's own HTML still lists the home page's videos.
			if (code !== 'HOME') throw err;
			log('warn', `EMAC home failed (${errorText(err)}), reading arte.tv instead`);
			content = await homeFromHtml(edition);
		}
		if (stale()) return;
		pages.set(code, content);
		pagesAt.set(code, Date.now());
		if (code === 'HOME') publishDashboard();
	}).finally(() => {
		// The TV may have booted before its network: the home page tries again
		// by itself until it loads.
		clearTimeout(homeRetry);
		if (code === 'HOME' && failed.has('page:HOME')) homeRetry = setTimeout(() => void loadPage('HOME', true), RETRY_MS);
	});
}

function loadLive(force = false) {
	if (!force && live && Date.now() - live.at < LIVE_STALE_MS) return Promise.resolve();
	return load('live', async (stale) => {
		const found = streamOfConfig(await config(edition, LIVE_ID), edition);
		if (stale() || !found) return;
		live = {
			title: found.title,
			...(found.description ? { description: found.description } : {}),
			...(found.image ? { image: found.image } : {}),
			at: Date.now()
		};
		publishDashboard();
	});
}

function loadCollection(id: string) {
	return load(`collection:${id}`, async (stale) => {
		const content = await collection(edition, id);
		if (!stale()) collections.set(id, content);
	});
}

let accountAt = 0;
const ACCOUNT_STALE_MS = 60_000;

async function loadAccount(force = false) {
	if (!isSignedIn()) return;
	if (!force && Date.now() - accountAt < ACCOUNT_STALE_MS && account.favorites && account.history) return;
	await load('account', async (stale) => {
		accountAt = Date.now();
		const [saved, history] = await Promise.allSettled([favorites(edition), lastViewed(edition)]);
		if (stale()) return;
		for (const result of [saved, history]) {
			if (result.status === 'rejected') {
				log('error', `account list failed: ${errorText(result.reason)}`);
				if (result.reason instanceof SignedOutError) return onSignedOut();
			}
		}
		if (saved.status === 'fulfilled') account.favorites = saved.value;
		else failed.add('account:favorites');
		if (history.status === 'fulfilled') account.history = history.value;
		else failed.add('account:history');
		publishDashboard();
	});
}

// ARTE ended the session (or it was signed out): the account's parts go.
function onSignedOut() {
	account.favorites = undefined;
	account.history = undefined;
	failed.delete('account:favorites');
	failed.delete('account:history');
	if (stack.some((view) => view.kind === 'account')) stack = [{ kind: 'page', code: 'HOME' }];
	publishScreen();
	publishDashboard();
}

function startSignIn() {
	stack = [{ kind: 'signIn' }];
	signIn = undefined;
	publishScreen();
	beginSignIn((auth) => {
		const first = !signIn || signIn.userCode !== auth.userCode;
		signIn = auth;
		// The phone gets the link with the code filled in, once per code.
		if (first && auth.status === 'pending') app.openOnPhone(auth.phoneUrl);
		publishScreen();
	})
		.then(async () => {
			signIn = undefined;
			stack = [{ kind: 'page', code: 'HOME' }];
			publishScreen();
			await loadAccount(true);
		})
		.catch((err: unknown) => {
			log('warn', `sign-in ended: ${errorText(err)}`);
			// A code that failed or expired stays on screen with a retry.
			if (!signIn || signIn.status === 'pending') {
				signIn = signIn ? { ...signIn, status: 'error' } : { verificationUrl: '', phoneUrl: '', userCode: '', status: 'error' };
			}
			publishScreen();
		});
}

async function toggleFavorite(id: string, save: boolean) {
	if (!isSignedIn() || !account.favorites) return;
	const before = account.favorites;
	// Shown at once, put right if ARTE refuses.
	const own = collections.get(id);
	account.favorites = save
		? [
				{ id, kind: isCollectionId(id) ? 'collection' : 'video', title: own?.title ?? id, ...(firstImage(own) ? { image: firstImage(own) } : {}) },
				...before.filter((entry) => entry.id !== id)
			]
		: before.filter((entry) => entry.id !== id);
	publishScreen();
	try {
		if (save) await addFavorite(edition, id);
		else await removeFavorite(id);
		// ARTE's own teaser for it replaces the placeholder.
		void loadAccount(true);
	} catch (err) {
		log('error', `${save ? 'adding' : 'removing'} ${id} failed: ${errorText(err)}`);
		account.favorites = before;
		if (err instanceof SignedOutError) return onSignedOut();
		publishScreen();
	}
}

function firstImage(content: Page | undefined): string | undefined {
	return content?.rows.flatMap((row) => row.items).find((item) => item.image)?.image;
}

// One more page of a row shown whole, or of the search.
async function loadMore(key: string) {
	if (key === 'search') return moreSearch();
	let whole = grids.get(key);
	if (!whole) {
		const row = rowSource(key);
		if (!row) return;
		whole = { items: row.items, next: row.next, loading: false, failures: 0 };
		grids.set(key, whole);
	}
	if (whole.loading || !whole.next) return;
	const target = whole;
	const started = generation;
	target.loading = true;
	try {
		const more = await rowPage(target.next as string);
		const have = new Set(target.items.map((item) => item.id));
		target.items = [...target.items, ...more.items.filter((item) => !have.has(item.id))];
		// A page with nothing new would ask for the same again forever.
		target.next = more.items.some((item) => !have.has(item.id)) && target.items.length < MAX_GRID_ITEMS ? more.next : undefined;
		target.failures = 0;
	} catch (err) {
		// The skeleton asks again every few seconds; give up after a few tries.
		if (++target.failures >= 3) target.next = undefined;
		log('error', `more of ${key} failed: ${errorText(err)}`);
	} finally {
		target.loading = false;
	}
	if (generation === started) publishScreen();
}

let typingTimer: ReturnType<typeof setTimeout> | undefined;

async function runSearch(query: string, remember: boolean) {
	const state: SearchState = { query, loadingMore: false, failures: 0 };
	searchState = state;
	if (current().kind !== 'search') stack = [{ kind: 'search' }];
	failed.delete('search');
	publishScreen();
	if (remember) void rememberSearch(query);
	const started = generation;
	try {
		let result: { items: Item[]; next?: string };
		try {
			result = await search(edition, query);
		} catch (err) {
			log('warn', `EMAC search failed (${errorText(err)}), reading arte.tv instead`);
			result = await searchFromHtml(edition, query);
		}
		if (searchState !== state || generation !== started) return;
		state.items = result.items;
		state.next = result.next;
	} catch (err) {
		if (searchState === state) failed.add('search');
		log('error', `search "${query}" failed: ${errorText(err)}`);
	}
	if (searchState === state && generation === started) publishScreen();
}

async function moreSearch() {
	const state = searchState;
	if (!state?.next || state.loadingMore) return;
	state.loadingMore = true;
	try {
		const more = await rowPage(state.next);
		const have = new Set((state.items ?? []).map((item) => item.id));
		const fresh = more.items.filter((item) => !have.has(item.id));
		state.items = [...(state.items ?? []), ...fresh];
		state.next = fresh.length && state.items.length < MAX_GRID_ITEMS ? more.next : undefined;
		state.failures = 0;
	} catch (err) {
		if (++state.failures >= 3) state.next = undefined;
		log('error', `more results failed: ${errorText(err)}`);
	} finally {
		state.loadingMore = false;
	}
	if (searchState === state) publishScreen();
}

// --- events ----------------------------------------------------------------

function textOf(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function onTyping(value: unknown) {
	const text = textOf(value);
	clearTimeout(typingTimer);
	// Results follow the typing after a short pause, so each keystroke
	// doesn't start its own search. Only a submitted search is remembered.
	if (text.length >= 2) {
		typingTimer = setTimeout(() => {
			if (searchState?.query !== text) void runSearch(text, false);
		}, 500);
	} else if (!text && current().kind === 'search') {
		searchState = undefined;
		publishScreen();
	}
}

function onSearch(value: unknown) {
	clearTimeout(typingTimer);
	const text = textOf(value);
	if (!text) return;
	if (searchState?.query === text && searchState.items) {
		// Already showing these results: just remember them.
		void rememberSearch(text);
		return;
	}
	void runSearch(text, true);
}

function onRecent(index: string) {
	const query = recentSearches()[Number(index)];
	if (query) void runSearch(query, true);
}

function onNav(code: string) {
	if (code === 'favorites' || code === 'history') {
		if (!isSignedIn()) return;
		stack = [{ kind: 'account', list: code }];
		publishScreen();
		void loadAccount(failed.has(`account:${code}`));
		return;
	}
	if (code !== 'HOME' && !(CATEGORIES as readonly string[]).includes(code)) return;
	const pageCode = code as PageCode;
	clearTimeout(typingTimer);
	stack = [{ kind: 'page', code: pageCode }];
	publishScreen();
	// A page opened again after a while is reloaded, so it doesn't go stale;
	// what was loaded stays on screen meanwhile.
	void loadPage(pageCode, pages.get(pageCode)?.rows.length === 0);
	if (pageCode === 'HOME') {
		void loadLive();
		void loadAccount();
	}
}

function onOpen(id: string) {
	if (!isCollectionId(id)) return;
	const view = current();
	if (!(view.kind === 'collection' && view.id === id)) stack = [...stack, { kind: 'collection', id }];
	publishScreen();
	if (!collections.has(id) || failed.has(`collection:${id}`)) void loadCollection(id);
}

function onRow(key: string) {
	const row = rowSource(key);
	if (!row) return;
	const [scope] = key.split('|');
	const context = isCollectionId(scope) ? scope : undefined;
	const title = row.title || (isCollectionId(scope) ? (collections.get(scope)?.title ?? '') : '');
	stack = [...stack, { kind: 'row', key, title, ...(context ? { context } : {}) }];
	// Start from what the shelf showed, every time.
	grids.delete(key);
	publishScreen();
}

function onBack() {
	if (stack.length > 1) stack = stack.slice(0, -1);
	publishScreen();
}

const PATTERN_EVENTS: [RegExp, (arg: string) => void][] = [
	[/^nav:(.+)$/, onNav],
	[/^open:(.+)$/, onOpen],
	[/^row:(.+)$/, onRow],
	[/^more:(.+)$/, (key) => void loadMore(key)],
	[/^recent:(\d+)$/, onRecent],
	[/^favorite:(.+)$/, (id) => void toggleFavorite(id, true)],
	[/^unfavorite:(.+)$/, (id) => void toggleFavorite(id, false)]
];

function routeUiEvent(eventId: string, value: unknown) {
	if (eventId === 'typing') return onTyping(value);
	if (eventId === 'search') return onSearch(value);
	if (eventId === 'retrySearch') return searchState && void runSearch(searchState.query, false);
	if (eventId === 'back') return onBack();
	if (eventId === 'signIn') return startSignIn();
	if (eventId === 'cancelSignIn') {
		cancelSignIn();
		signIn = undefined;
		stack = [{ kind: 'page', code: 'HOME' }];
		return publishScreen();
	}
	if (eventId === 'signOut') return void signOut().then(onSignedOut);
	for (const [pattern, handler] of PATTERN_EVENTS) {
		const match = pattern.exec(eventId);
		if (match) return handler(match[1]);
	}
}

// --- protocol --------------------------------------------------------------

function setLocale() {
	edition = editionOf(app.locale);
	t = messagesFor(app.locale);
}

// Everything browsed belongs to one edition; a new one starts over.
function resetCatalogue() {
	generation++;
	pages.clear();
	pagesAt.clear();
	collections.clear();
	grids.clear();
	failed.clear();
	loading.clear();
	live = undefined;
	account.favorites = undefined;
	account.history = undefined;
	searchState = undefined;
	stack = [{ kind: 'page', code: 'HOME' }];
}

// Answers within the host's request timeout even when ARTE is slow.
function within<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
	return Promise.race([promise, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms).unref())]);
}

// --- watch progress ------------------------------------------------------------

// Signed in, the account's watch history (lastvieweds) keeps where each
// program stopped, shared with arte.tv and ARTE's apps; `played` covers this
// run until the history has the write. Signed out, positions stay on the box.
const played = new ProgressStore();
const stored = new ProgressStore('progress.json');
// The history gets a playing position about once a minute, not every report.
const ACCOUNT_WRITE_INTERVAL_MS = 60_000;
const lastAccountWrite = new Map<string, number>();

async function startPositionFor(programId: string, durationSeconds: number): Promise<number | undefined> {
	const local = (await played.get(programId)) ?? (isSignedIn() ? undefined : await stored.get(programId));
	if (local) return local.watched ? undefined : resumePosition(local.position, local.duration || durationSeconds);
	if (!isSignedIn()) return undefined;
	const history = await within(lastViewed(edition).catch(() => [] as AccountItem[]), 8_000, [] as AccountItem[]);
	const entry = history.find((item) => item.id === programId);
	return entry?.timecode ? resumePosition(entry.timecode, durationSeconds) : undefined;
}

async function onPlaybackProgress(report: PlaybackProgress) {
	if (report.sessionId === LIVE_ID) return;
	await played.record(report);
	if (!isSignedIn()) {
		await stored.record(report);
		return;
	}
	const now = Date.now();
	if (report.state === 'playing' && now - (lastAccountWrite.get(report.sessionId) ?? 0) < ACCOUNT_WRITE_INTERVAL_MS) return;
	lastAccountWrite.set(report.sessionId, now);
	const finished = report.state === 'ended' || isWatched(report.position, report.duration);
	try {
		await saveTimecode(report.sessionId, finished ? report.duration : report.position);
	} catch (err) {
		log('warn', `saving the position of ${report.sessionId} failed: ${errorText(err)}`);
		return;
	}
	if (report.state === 'stopped' || report.state === 'ended') void loadAccount(true);
}

const app = defineApp(() => ({
	async onActivate() {
		setLocale();
		await Promise.all([loadRecentSearches(), loadSession()]);
		activated = true;
		publishScreen();
		await Promise.all([loadPage('HOME', true), loadLive(true), loadAccount(true)]);
	},

	// The language decides which edition of ARTE is browsed, so everything is
	// loaded again in the new one; the app's own words follow too.
	onLocale() {
		if (!activated) return;
		const previous = edition;
		setLocale();
		if (edition !== previous) {
			resetCatalogue();
			publishScreen();
			void loadPage('HOME', true);
			void loadLive(true);
			void loadAccount(true);
		} else {
			publishScreen();
			publishDashboard();
		}
	},

	// The catalogue changes through the day and the live program every hour or
	// so: both are fetched again when the home screen opens.
	onRefreshDashboard() {
		if (!activated) return;
		void loadPage('HOME');
		void loadLive();
		void loadAccount();
	},

	onUiEvent(event) {
		if (event.screenId === SCREEN_ID) routeUiEvent(event.eventId, event.value);
	},

	// The player configuration decides the video version (voiced in the browsed
	// edition where one exists) and carries the stream; its HLS master lists the
	// heights for the quality picker and the subtitles, each a single WebVTT
	// file the player can show.
	resolveStream: async ({ sessionId }) => {
		if (sessionId !== LIVE_ID && !isProgramId(sessionId)) throw new Error(`Unknown session ${sessionId}`);
		const resolved = await stream(edition, sessionId);
		const details = await within(
			masterDetails(resolved.hlsUrl).catch((err) => {
				log('warn', `reading the master of ${sessionId} failed: ${errorText(err)}`);
				return undefined;
			}),
			15_000,
			undefined
		);
		const qualities = details?.heights ?? [];
		const subtitles = details?.subtitles ?? [];
		const startPosition = resolved.live ? undefined : await startPositionFor(sessionId, resolved.durationSeconds);
		return {
			...(startPosition !== undefined ? { startPosition } : {}),
			videoUrl: resolved.hlsUrl,
			vcodec: 'h264',
			videoContainer: 'hls',
			title: resolved.live ? `ARTE · ${resolved.title}` : resolved.title,
			duration: resolved.live ? 0 : resolved.durationSeconds,
			...(resolved.live ? { live: true, controls: { seek: false, seekButtons: false } } : {}),
			...(qualities.length > 1 ? { qualities } : {}),
			...(subtitles.length && !resolved.live
				? {
						subtitleTracks: subtitles.map((subtitle) => ({
							language: subtitle.language,
							label: subtitle.label,
							kind: 'caption' as const,
							url: subtitle.url,
							format: 'vtt' as const
						}))
					}
				: {})
		};
	},

	onPlaybackProgress,

	// Inside a collection the context is its id: the next episode is the one
	// after this in ARTE's playlist of it, or in the collection's rows as shown.
	resolveNext: async ({ sessionId, context }) => {
		if (!context || !isCollectionId(context)) return {};
		const ids = await within(
			playlist(edition, context).catch((err) => {
				log('warn', `playlist of ${context} failed: ${errorText(err)}`);
				return [] as string[];
			}),
			10_000,
			[] as string[]
		);
		const shown = (collections.get(context)?.rows ?? [])
			.flatMap((row) => row.items)
			.filter((item) => item.kind === 'video')
			.map((item) => item.id);
		const next = nextAfter(ids, sessionId) ?? nextAfter(shown, sessionId);
		return next ? { sessionId: next } : {};
	}
}));
