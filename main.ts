// Entry point of the ARTE app: speaks the host protocol over stdin/stdout
// (see @pivi/sdk/protocol.ts). The videos of ARTE's home catalogue page and
// its search pages come from api.ts, in the edition pivi's locale maps to,
// and a card starts playback through the shared player. The sessionId is the
// ARTE program id, which `resolveStream` maps to the player configuration.
import type { HomeCard } from '@pivi/sdk/dashboard';
import type { UiNode } from '@pivi/sdk/ui';
import { defineApp } from '@pivi/sdk/app';
import { editionOf, home, search, stream, variantHeights, type Video } from './api';

const SCREEN_ID = 'browse';
const SIDEBAR_WIDTH = '14rem';
const DASHBOARD_CARDS = 15;
const EMPTY_ERROR = "Couldn't load this right now.";

function log(level: 'warn' | 'error', message: string) {
	console.error(`[${level}] ${message}`);
}

// --- state ---------------------------------------------------------------

let edition = 'fr';
let homeVideos: Video[] | undefined;
let searchState: { query: string; results?: Video[] } | undefined;
// Keys that last failed to load.
const failed = new Set<string>();

// --- rendering -----------------------------------------------------------

function videoCard(video: Video): UiNode {
	return {
		type: 'mediaCard',
		title: video.title,
		meta: video.label ?? 'ARTE',
		image: video.image ?? '',
		action: { type: 'session', sessionId: video.id }
	};
}

function grid(cards: UiNode[], title?: string): UiNode {
	return { type: 'container', direction: 'row', wrap: true, title, children: cards };
}

function statusMessage(text: string, retry?: string): UiNode {
	return {
		type: 'container',
		direction: 'column',
		center: true,
		children: [
			{ type: 'text', value: text, variant: 'headline' },
			...(retry
				? [{ type: 'button', label: 'Try again', size: 'lg', onSelect: retry } as UiNode]
				: [])
		]
	};
}

function pending(key: string, retry: string): UiNode {
	return failed.has(key) ? statusMessage(EMPTY_ERROR, retry) : { type: 'spinner' };
}

function homeView(): UiNode {
	if (!homeVideos) return pending('home', 'nav:home');
	if (homeVideos.length === 0) return statusMessage('Nothing to browse right now.');
	return grid(homeVideos.map(videoCard), 'ARTE');
}

function searchView(): UiNode {
	if (!searchState) return statusMessage('Type something to search.');
	const { query, results } = searchState;
	if (!results) return pending('search', 'retrySearch');
	if (results.length === 0) return statusMessage(`No results for "${query}".`);
	return grid(results.map(videoCard), `Results for "${query}"`);
}

function mainView(): UiNode {
	return searchState ? searchView() : homeView();
}

function sidebar(): UiNode {
	return {
		type: 'container',
		direction: 'column',
		width: SIDEBAR_WIDTH,
		sticky: true,
		children: [
			{
				type: 'textInput',
				label: 'Search',
				placeholder: 'Search ARTE',
				search: true,
				onInput: 'typing',
				onSubmit: 'search'
			},
			{
				type: 'button',
				label: 'Home',
				variant: 'nav',
				icon: 'home',
				selected: !searchState,
				onSelect: 'nav:home'
			},
			{ type: 'text', value: edition.toUpperCase(), variant: 'title' }
		]
	};
}

function publishScreen() {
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

function videoToCard(video: Video): HomeCard {
	return {
		kind: 'suggestion',
		id: video.id,
		title: video.title,
		meta: 'ARTE',
		image: video.image ?? '',
		action: { type: 'session', sessionId: video.id }
	};
}

function publishDashboard() {
	app.publishDashboard({ cards: (homeVideos ?? []).slice(0, DASHBOARD_CARDS).map(videoToCard) });
}

// --- loading -------------------------------------------------------------

async function load(key: string, run: () => Promise<void>) {
	failed.delete(key);
	try {
		await run();
	} catch (err) {
		failed.add(key);
		log('error', `${key} failed: ${err instanceof Error ? err.message : String(err)}`);
	}
	publishScreen();
}

function loadHome() {
	return load('home', async () => {
		homeVideos = await home(edition);
		publishDashboard();
	});
}

async function loadDashboard() {
	if (!homeVideos) await loadHome();
	else publishDashboard();
}

// --- events --------------------------------------------------------------

let typingTimer: ReturnType<typeof setTimeout> | undefined;

function textOf(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

async function runSearch(query: string) {
	const current: NonNullable<typeof searchState> = { query };
	searchState = current;
	failed.delete('search');
	publishScreen();
	try {
		current.results = await search(edition, query);
	} catch (err) {
		if (searchState === current) failed.add('search');
		log('error', `search "${query}" failed: ${err instanceof Error ? err.message : String(err)}`);
	}
	if (searchState === current) publishScreen();
}

function onTyping(value: unknown) {
	const text = textOf(value);
	clearTimeout(typingTimer);
	// Results follow the typing after a short pause, so each keystroke
	// doesn't start its own search.
	if (text.length >= 2) typingTimer = setTimeout(() => void runSearch(text), 400);
}

function onSearch(value: unknown) {
	clearTimeout(typingTimer);
	const text = textOf(value);
	if (text) void runSearch(text);
}

function onNav() {
	searchState = undefined;
	publishScreen();
	void loadHome();
}

function routeUiEvent(eventId: string, value: unknown) {
	if (eventId === 'typing') return onTyping(value);
	if (eventId === 'search') return onSearch(value);
	if (eventId === 'retrySearch') return searchState && void runSearch(searchState.query);
	if (eventId === 'nav:home') return onNav();
}

// --- protocol ------------------------------------------------------------

let activated = false;

const app = defineApp(() => ({
	onActivate() {
		activated = true;
		edition = editionOf(app.locale);
		return loadHome();
	},

	// The language decides which edition of ARTE is browsed, so everything
	// is loaded again in the new one.
	onLocale() {
		const next = editionOf(app.locale);
		if (!activated || next === edition) return;
		edition = next;
		homeVideos = undefined;
		searchState = undefined;
		failed.clear();
		publishScreen();
		void loadHome();
	},

	// The catalogue goes stale within days, reload it on refresh.
	onRefreshDashboard() {
		if (activated) void loadDashboard();
	},

	onUiEvent(event) {
		if (event.screenId === SCREEN_ID) routeUiEvent(event.eventId, event.value);
	},

	// The sessionId is the ARTE program id the card was built from; the
	// player configuration decides the video version (voiced in the browsed
	// edition where one exists) and carries the stream.
	resolveStream: async ({ sessionId }) => {
		const resolved = await stream(edition, sessionId);
		const qualities = await variantHeights(resolved.hlsUrl).catch(() => []);
		return {
			videoUrl: resolved.hlsUrl,
			vcodec: 'h264',
			videoContainer: 'hls',
			title: resolved.title,
			duration: resolved.live ? 0 : resolved.durationSeconds,
			...(resolved.live ? { live: true, controls: { seek: false, seekButtons: false } } : {}),
			...(qualities.length > 1 ? { qualities } : {})
		};
	}
}));
