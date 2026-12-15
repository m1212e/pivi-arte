// Optional sign-in with an ARTE account, through the device code flow ARTE's
// own smart TV apps use (the public `smart-tv` client of ARTE's Keycloak at
// id.arte.tv, which the Kodi add-on arteplussept uses too): the TV shows a
// code, the person enters it on their phone, and the TV gets a token for the
// account. No client secret is involved.
//
// Tokens live in the storage volume, so they are per profile and survive
// restarts. Nothing else about the account is stored.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { storagePath } from '@pivi/sdk/storage';

const ID_BASE = 'https://id.arte.tv/auth/realms/myarte-prod/protocol/openid-connect';
export const CLIENT_ID = 'smart-tv';
const FILE = storagePath('arte-auth.json');
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
// Refreshed this long before it runs out, so a request never races the expiry.
const EXPIRY_MARGIN_MS = 60_000;

type Tokens = {
	accessToken: string;
	tokenType: string;
	refreshToken?: string;
	expiresAt?: number;
};

let tokens: Tokens | undefined;

export type DeviceCodeStatus = 'pending' | 'expired' | 'error';

/** What the TV shows while a sign-in waits for the phone. */
export type DeviceCodeAuth = {
	// Where to enter the code by hand.
	verificationUrl: string;
	// The same page with the code filled in, for the phone.
	phoneUrl: string;
	userCode: string;
	status: DeviceCodeStatus;
};

type TokenResponse = {
	access_token?: string;
	token_type?: string;
	refresh_token?: string;
	expires_in?: number;
	error?: string;
};

function toTokens(body: TokenResponse & { access_token: string }): Tokens {
	return {
		accessToken: body.access_token,
		tokenType: body.token_type || 'Bearer',
		...(body.refresh_token ? { refreshToken: body.refresh_token } : {}),
		...(body.expires_in ? { expiresAt: Date.now() + body.expires_in * 1000 } : {})
	};
}

async function save(next: Tokens | undefined) {
	tokens = next;
	try {
		if (next) await writeFile(FILE, JSON.stringify(next), { mode: 0o600 });
		else await rm(FILE, { force: true });
	} catch {
		// Without storage the session just doesn't survive a restart.
	}
}

function isTokens(value: unknown): value is Tokens {
	return typeof value === 'object' && value !== null && typeof (value as Tokens).accessToken === 'string';
}

/** Restores the profile's session; call before anything checks isSignedIn. */
export async function loadSession() {
	try {
		const parsed: unknown = JSON.parse(await readFile(FILE, 'utf8'));
		tokens = isTokens(parsed) ? { ...parsed, tokenType: parsed.tokenType || 'Bearer' } : undefined;
	} catch {
		tokens = undefined;
	}
}

export function isSignedIn(): boolean {
	return !!tokens;
}

function postForm(path: string, form: Record<string, string>): Promise<Response> {
	return fetch(`${ID_BASE}/${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
		body: new URLSearchParams(form),
		signal: AbortSignal.timeout(10_000)
	});
}

type RefreshResult = 'ok' | 'invalid' | 'transient';

let refreshing: Promise<RefreshResult> | undefined;

/**
 * Renews the tokens. 'invalid' only when ARTE definitively refused the refresh
 * token (400/401, invalid_grant), 'transient' for network errors and 5xx,
 * which keep the session. Single-flight, so a rotated refresh token is never
 * sent twice.
 */
function refresh(): Promise<RefreshResult> {
	refreshing ??= runRefresh().finally(() => (refreshing = undefined));
	return refreshing;
}

async function runRefresh(): Promise<RefreshResult> {
	const current = tokens;
	if (!current?.refreshToken) return current ? 'invalid' : 'transient';
	let response: Response;
	try {
		response = await postForm('token', {
			client_id: CLIENT_ID,
			grant_type: 'refresh_token',
			refresh_token: current.refreshToken
		});
	} catch {
		return 'transient';
	}
	if (response.status === 400 || response.status === 401) return 'invalid';
	if (!response.ok) return 'transient';
	const body = (await response.json().catch(() => ({}))) as TokenResponse;
	if (typeof body.access_token !== 'string') return 'transient';
	// Signed out (or in anew) while the request ran: don't resurrect.
	if (tokens !== current) return tokens ? 'ok' : 'invalid';
	const next = toTokens(body as TokenResponse & { access_token: string });
	next.refreshToken ??= current.refreshToken;
	await save(next);
	return 'ok';
}

/** The authorization header value, refreshed first when it's about to run out. */
export async function authorization(): Promise<string | undefined> {
	if (!tokens) return undefined;
	if (tokens.expiresAt && Date.now() > tokens.expiresAt - EXPIRY_MARGIN_MS) {
		if ((await refresh()) === 'invalid') await save(undefined);
	}
	return tokens ? `${tokens.tokenType} ${tokens.accessToken}` : undefined;
}

/**
 * Called when ARTE rejected the token anyway. True when a refresh got a new
 * one to retry with; signs out only when the refresh was refused.
 */
export async function recoverFromRejection(): Promise<boolean> {
	const result = await refresh();
	if (result === 'ok') return true;
	if (result === 'invalid') await save(undefined);
	return false;
}

export async function signOut() {
	const refreshToken = tokens?.refreshToken;
	await save(undefined);
	if (refreshToken) {
		// Best effort, the session is forgotten here either way.
		await postForm('logout', { client_id: CLIENT_ID, refresh_token: refreshToken }).catch(() => {});
	}
}

type DeviceResponse = {
	device_code: string;
	user_code: string;
	verification_uri: string;
	verification_uri_complete?: string;
	expires_in: number;
	interval?: number;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let signingIn: Promise<void> | undefined;
let cancelled = false;

/**
 * Runs the device code flow, reporting the code through `onStatus`, and
 * resolves once the person approved it on their phone. Rejects when the code
 * expired, ARTE refused, or the sign-in was cancelled. Only one runs at a time.
 */
export function beginSignIn(onStatus: (auth: DeviceCodeAuth) => void, pollMs?: number): Promise<void> {
	cancelled = false;
	signingIn ??= runSignIn(onStatus, pollMs).finally(() => (signingIn = undefined));
	return signingIn;
}

/** Stops a sign-in that waits for the phone. */
export function cancelSignIn() {
	cancelled = true;
}

async function runSignIn(onStatus: (auth: DeviceCodeAuth) => void, pollMs?: number) {
	const response = await postForm('auth/device', { client_id: CLIENT_ID, scope: 'openid' });
	if (!response.ok) throw new Error(`ARTE device sign-in answered ${response.status}`);
	const device = (await response.json()) as DeviceResponse;
	const verificationUrl = device.verification_uri;
	const phoneUrl =
		device.verification_uri_complete ||
		`${verificationUrl}${verificationUrl.includes('?') ? '&' : '?'}user_code=${encodeURIComponent(device.user_code)}`;
	const report = (status: DeviceCodeStatus) =>
		onStatus({ verificationUrl, phoneUrl, userCode: device.user_code, status });
	report('pending');

	const deadline = Date.now() + device.expires_in * 1000;
	let interval = pollMs ?? Math.max(device.interval ?? 5, 1) * 1000;
	while (Date.now() < deadline) {
		await sleep(interval);
		if (cancelled) throw new Error('Sign-in cancelled');
		const poll = await postForm('token', {
			client_id: CLIENT_ID,
			device_code: device.device_code,
			grant_type: DEVICE_GRANT
		});
		const body = (await poll.json().catch(() => ({}))) as TokenResponse;
		if (poll.ok && typeof body.access_token === 'string') {
			await save(toTokens(body as TokenResponse & { access_token: string }));
			return;
		}
		if (body.error === 'slow_down') interval += 5000;
		else if (body.error !== 'authorization_pending') {
			report('error');
			throw new Error(`ARTE sign-in failed: ${body.error ?? poll.status}`);
		}
	}
	report('expired');
	throw new Error('The sign-in code expired');
}
