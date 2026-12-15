// The whole app, run the way the host runs it and spoken to over its stdin and
// stdout, with ARTE answered from fixtures (test/preload.ts). Every message it
// sends is checked against the schemas the host checks it with.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dashboardContributionSchema } from '@pivi/sdk/dashboard';
import { resolvedStreamSchema, resolveNextResultSchema } from '@pivi/sdk/protocol';
import { appScreenSchema, type UiNode } from '@pivi/sdk/ui';

type Message = { id?: number; method?: string; params?: any; result?: any; error?: { message: string } };

let child: ChildProcessWithoutNullStreams;
const received: Message[] = [];
const waiters: (() => void)[] = [];
let nextId = 1;

function send(message: Message) {
	child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
}

async function until<T>(find: () => T | undefined, what: string, ms = 5_000): Promise<T> {
	const deadline = Date.now() + ms;
	for (;;) {
		const found = find();
		if (found !== undefined) return found;
		if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
		await new Promise<void>((resolve) => {
			waiters.push(resolve);
			setTimeout(resolve, 50);
		});
	}
}

async function request(method: string, params: unknown): Promise<Message> {
	const id = nextId++;
	send({ id, method, params });
	return until(() => received.find((message) => message.id === id && !message.method), method);
}

function screens() {
	return received.filter((message) => message.method === 'app/publishScreen').map((message) => message.params);
}

/** The next screen published after `count` screens, once `test` holds for it. */
async function screenAfter(count: number, test: (root: UiNode) => boolean, what: string, ms?: number): Promise<UiNode> {
	return until(() => screens().slice(count).map((screen) => screen.root as UiNode).find(test), what, ms);
}

// The fake ARTE runs in the app's process; its favourites are read back through the app's own list.
function accountFavorites(): string[] {
	return screens()
		.slice(-1)
		.flatMap((screen) => nodes(screen.root as UiNode))
		.filter((node) => node.type === 'button' && typeof node.onSelect === 'string' && node.onSelect.startsWith('unfavorite:'))
		.map((node) => (node as { onSelect: string }).onSelect.slice('unfavorite:'.length));
}

function event(eventId: string, value?: unknown) {
	send({ method: 'host/uiEvent', params: { screenId: 'browse', eventId, ...(value === undefined ? {} : { value }) } });
}

function nodes(root: UiNode): UiNode[] {
	const children =
		root.type === 'container' || root.type === 'shelf' ? root.children : root.type === 'list' ? root.items : [];
	return [root, ...children.flatMap(nodes)];
}

const has = (root: UiNode, test: (node: UiNode) => boolean) => nodes(root).some(test);
const cards = (root: UiNode) => nodes(root).filter((node): node is Extract<UiNode, { type: 'mediaCard' }> => node.type === 'mediaCard');

beforeAll(() => {
	child = spawn('bun', ['--preload', './test/preload.ts', './main.ts'], {
		cwd: import.meta.dirname,
		env: { ...process.env, PIVI_STORAGE_DIR: mkdtempSync(join(tmpdir(), 'arte-storage-')) }
	});
	let buffer = '';
	child.stdout.on('data', (chunk: Buffer) => {
		buffer += chunk.toString('utf8');
		let newline: number;
		while ((newline = buffer.indexOf('\n')) >= 0) {
			const line = buffer.slice(0, newline);
			buffer = buffer.slice(newline + 1);
			if (line.trim()) received.push(JSON.parse(line));
		}
		for (const wake of waiters.splice(0)) wake();
	});
	child.stderr.on('data', () => {});
});

afterAll(() => child.kill());

describe('the ARTE app', () => {
	it('opens on the home page with the live channel and the rows', async () => {
		await until(() => received.find((message) => message.method === 'app/ready'), 'ready');
		send({ method: 'host/activate', params: { locale: 'de-DE' } });
		const home = await screenAfter(0, (root) => has(root, (node) => node.type === 'shelf'), 'the home rows');
		expect(has(home, (node) => node.type === 'hero' && node.title === 'Jetzt live: Der Zauberberg')).toBe(true);
		expect(has(home, (node) => node.type === 'button' && node.label === 'Startseite' && node.selected === true)).toBe(true);
		const titles = cards(home).map((card) => card.title);
		expect(titles).toEqual(['Virginia Woolf', 'Twin Peaks', 'Alle anzeigen', "Kurzfilm 'X'"]);
		expect(cards(home)[0]).toMatchObject({ badge: 'Letzter Tag', action: { type: 'session', sessionId: '100001-000-A' } });
		expect(cards(home)[1]).toMatchObject({ stacked: true, onSelect: 'open:RC-020001' });
		for (const screen of screens()) appScreenSchema.parse(screen);
	});

	it('puts the live channel and the home videos on the dashboard', async () => {
		const dashboard = await until(
			() =>
				received
					.filter((message) => message.method === 'app/publishDashboard')
					.map((message) => dashboardContributionSchema.parse(message.params))
					.find((contribution) => contribution.cards[0]?.id === 'LIVE'),
			'the dashboard'
		);
		expect(dashboard.cards.map((card) => card.id)).toEqual(['LIVE', '100001-000-A', '100005-000-A']);
	});

	it('shows a whole row and loads more of it', async () => {
		let count = screens().length;
		event('row:HOME|0');
		const row = await screenAfter(count, (root) => has(root, (node) => node.type === 'container' && node.onReachEnd === 'more:HOME|0'), 'the row');
		expect(has(row, (node) => node.type === 'button' && node.onSelect === 'back')).toBe(true);
		count = screens().length;
		event('more:HOME|0');
		const more = await screenAfter(count, (root) => cards(root).some((card) => card.title === 'Zweite Seite'), 'the second page');
		// The second page's next link leads off ARTE, so the grid ends there.
		expect(has(more, (node) => node.type === 'skeleton')).toBe(false);
		expect(cards(more).map((card) => card.title)).toEqual(['Virginia Woolf', 'Twin Peaks', 'Zweite Seite']);
		event('back');
	});

	it('opens a series with its seasons and plays them in order', async () => {
		const count = screens().length;
		event('open:RC-020001');
		const series = await screenAfter(count, (root) => has(root, (node) => node.type === 'text' && node.value === 'Twin Peaks'), 'the series');
		expect(nodes(series).filter((node) => node.type === 'shelf').map((node) => (node as { title: string }).title)).toEqual([
			'Twin Peaks - Staffel 1',
			'Twin Peaks - Staffel 2'
		]);
		expect(cards(series)[0]).toMatchObject({ action: { type: 'session', sessionId: '100301-001-A', context: 'RC-020001' } });
		expect(has(series, (node) => node.type === 'button' && node.label === 'Abspielen')).toBe(true);
		const next = await request('app/resolveNext', { sessionId: '100301-002-A', context: 'RC-020001' });
		expect(resolveNextResultSchema.parse(next.result)).toEqual({ sessionId: '100302-001-A' });
		const last = await request('app/resolveNext', { sessionId: '100302-001-A', context: 'RC-020001' });
		expect(last.result).toEqual({});
	});

	it('goes back to where it came from', async () => {
		const count = screens().length;
		event('back');
		const home = await screenAfter(count, (root) => has(root, (node) => node.type === 'hero'), 'home again');
		expect(cards(home)[0].title).toBe('Virginia Woolf');
	});

	it('browses a category', async () => {
		const count = screens().length;
		event('nav:CIN');
		const films = await screenAfter(count, (root) => cards(root).some((card) => card.title === 'Film 0'), 'the films');
		expect(has(films, (node) => node.type === 'button' && node.label === 'Filme' && node.selected === true)).toBe(true);
		// 24 cards and the card that shows them all.
		expect(cards(films)).toHaveLength(25);
		expect(has(films, (node) => node.type === 'hero')).toBe(false);
	});

	it('searches, and remembers what was searched', async () => {
		let count = screens().length;
		event('search', 'klima');
		const results = await screenAfter(count, (root) => cards(root).some((card) => card.title === 'Klima im Wandel'), 'the results');
		expect(has(results, (node) => node.type === 'container' && node.title === 'Ergebnisse für „klima“')).toBe(true);
		count = screens().length;
		event('typing', '');
		const recent = await screenAfter(count, (root) => has(root, (node) => node.type === 'button' && node.onSelect === 'recent:0'), 'recent searches');
		expect(has(recent, (node) => node.type === 'button' && node.label === 'klima')).toBe(true);
	});

	it('shows an error with a retry for what fails to load', async () => {
		const count = screens().length;
		event('open:RC-099999');
		const error = await screenAfter(count, (root) => has(root, (node) => node.type === 'button' && node.onSelect === 'open:RC-099999'), 'the error');
		expect(has(error, (node) => node.type === 'text' && node.value === 'Das ließ sich gerade nicht laden.')).toBe(true);
	});

	it('resolves a video with its qualities and subtitles', async () => {
		const answer = await request('app/resolveStream', { sessionId: '100001-000-A' });
		const resolved = resolvedStreamSchema.parse(answer.result);
		expect(resolved).toMatchObject({
			videoUrl: 'https://manifest-arte.akamaized.net/master.m3u8',
			videoContainer: 'hls',
			title: 'Virginia Woolf – Ein Zimmer für sich allein',
			duration: 3558,
			qualities: [432, 720, 1080]
		});
		expect(resolved.subtitleTracks?.map((track) => track.language)).toEqual(['de', 'fr']);
	});

	it('resumes a video where the player left it', async () => {
		send({
			method: 'host/playbackProgress',
			params: { sessionId: '100001-000-A', position: 1200, duration: 3558, state: 'stopped' }
		});
		const answer = await request('app/resolveStream', { sessionId: '100001-000-A' });
		expect(resolvedStreamSchema.parse(answer.result).startPosition).toBe(1200);
		send({
			method: 'host/playbackProgress',
			params: { sessionId: '100001-000-A', position: 3550, duration: 3558, state: 'ended' }
		});
		const again = await request('app/resolveStream', { sessionId: '100001-000-A' });
		expect(resolvedStreamSchema.parse(again.result).startPosition).toBeUndefined();
	});

	it('resolves the live channel as live', async () => {
		const answer = await request('app/resolveStream', { sessionId: 'LIVE' });
		expect(resolvedStreamSchema.parse(answer.result)).toMatchObject({
			videoUrl: 'https://artesimulcast.akamaized.net/hls/live/2030993/artelive_de/index.m3u8',
			live: true,
			duration: 0,
			controls: { seek: false, seekButtons: false }
		});
	});

	it('refuses what it cannot play', async () => {
		expect((await request('app/resolveStream', { sessionId: '100009-000-A' })).error?.message).toContain('geoblocked');
		expect((await request('app/resolveStream', { sessionId: 'file:///etc/passwd' })).error?.message).toContain('Unknown session');
	});

	it('offers a sign-in, signed out', async () => {
		const screen = screens().at(-1)?.root as UiNode;
		expect(has(screen, (node) => node.type === 'button' && node.onSelect === 'signIn' && node.label === 'Anmelden')).toBe(true);
		expect(has(screen, (node) => node.type === 'button' && node.onSelect === 'nav:favorites')).toBe(false);
	});

	it('signs in with a code on the TV and the link on the phone', async () => {
		let count = screens().length;
		event('signIn');
		const code = await screenAfter(count, (root) => has(root, (node) => node.type === 'text' && node.value === 'ABCD-EFGH'), 'the code');
		expect(has(code, (node) => node.type === 'text' && node.value.includes('https://id.arte.tv/device'))).toBe(true);
		const phone = await until(() => received.find((message) => message.method === 'app/openOnPhone'), 'the phone link');
		expect(phone.params).toEqual({ url: 'https://id.arte.tv/device?user_code=ABCD-EFGH' });
		count = screens().length;
		const home = await screenAfter(
			count,
			(root) => has(root, (node) => node.type === 'shelf' && node.title === 'Weiterschauen'),
			'the signed-in home',
			10_000
		);
		const shelves = nodes(home).filter((node): node is Extract<UiNode, { type: 'shelf' }> => node.type === 'shelf');
		// Finished videos are left out of "Continue watching", progress shows on the cards.
		const resume = shelves.find((node) => node.title === 'Weiterschauen');
		expect(cards(resume as UiNode).map((card) => [card.title, card.progress])).toEqual([
			['Twin Peaks (1/2)', 0.4],
			['Prozent', 0.25]
		]);
		expect(cards(shelves.find((node) => node.title === 'Meine Liste') as UiNode).map((card) => card.title)).toEqual([
			'Twin Peaks',
			'Kurzfilm'
		]);
		expect(has(home, (node) => node.type === 'button' && node.onSelect === 'nav:favorites')).toBe(true);
		expect(has(home, (node) => node.type === 'button' && node.onSelect === 'signOut')).toBe(true);
	}, 15_000);

	it('puts where the viewer left off on the dashboard', async () => {
		const dashboard = await until(
			() =>
				received
					.filter((message) => message.method === 'app/publishDashboard')
					.map((message) => dashboardContributionSchema.parse(message.params))
					.find((contribution) => contribution.cards[0]?.kind === 'resume'),
			'resume cards'
		);
		expect(dashboard.cards.slice(0, 3).map((card) => card.id)).toEqual(['resume:100301-001-A', 'resume:100007-000-A', 'LIVE']);
	});

	it('resumes from the account history, and writes the position to it', async () => {
		send({
			method: 'host/playbackProgress',
			params: { sessionId: '100001-000-A', position: 600.4, duration: 3558, state: 'paused' }
		});
		const answer = await request('app/resolveStream', { sessionId: '100001-000-A' });
		expect(resolvedStreamSchema.parse(answer.result).startPosition).toBe(600);
	});

	it('adds a series to My list and takes it off again', async () => {
		let count = screens().length;
		event('open:RC-020003');
		const magazine = await screenAfter(count, (root) => has(root, (node) => node.type === 'button' && node.onSelect === 'favorite:RC-020003'), 'the add button');
		expect(has(magazine, (node) => node.type === 'button' && node.label === 'Zu Meiner Liste')).toBe(true);
		count = screens().length;
		event('favorite:RC-020003');
		await screenAfter(count, (root) => has(root, (node) => node.type === 'button' && node.onSelect === 'unfavorite:RC-020003'), 'the remove button');
		await until(() => (accountFavorites().includes('RC-020003') ? true : undefined), 'ARTE to have it');
		count = screens().length;
		event('unfavorite:RC-020003');
		await screenAfter(count, (root) => has(root, (node) => node.type === 'button' && node.onSelect === 'favorite:RC-020003'), 'the add button again');
	});

	it('lists My list in its own view', async () => {
		const count = screens().length;
		event('nav:favorites');
		const list = await screenAfter(count, (root) => has(root, (node) => node.type === 'container' && node.title === 'Meine Liste'), 'My list');
		expect(cards(list)[0]).toMatchObject({ title: 'Twin Peaks', onSelect: 'open:RC-020001' });
	});

	it('signs out', async () => {
		const count = screens().length;
		event('signOut');
		const home = await screenAfter(count, (root) => has(root, (node) => node.type === 'button' && node.onSelect === 'signIn'), 'signed out');
		expect(has(home, (node) => node.type === 'shelf' && node.title === 'Meine Liste')).toBe(false);
	});

	it('switches the edition with the language', async () => {
		const count = screens().length;
		send({ method: 'host/locale', params: { locale: 'fr-FR' } });
		// The fake has no French catalogue, so the French home page fails and offers a retry.
		const french = await screenAfter(count, (root) => has(root, (node) => node.type === 'button' && node.label === 'Accueil'), 'the French screen');
		expect(has(french, (node) => node.type === 'button' && node.label === 'Cinéma')).toBe(true);
	});
});
