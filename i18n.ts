// The app's own words, in the languages of ARTE's six editions. Everything
// else on screen (row titles, program titles, descriptions) comes from ARTE
// in the edition's language already.
import type { Category, Edition } from './api';

type Messages = {
	home: string;
	live: string;
	liveNow: (title: string) => string;
	search: string;
	searchPlaceholder: string;
	categories: Record<Category, string>;
	tryAgain: string;
	loadFailed: string;
	empty: string;
	typeToSearch: string;
	recentSearches: string;
	resultsFor: (query: string) => string;
	noResults: (query: string) => string;
	back: string;
	showAll: string;
	play: string;
	collectionEmpty: string;
};

const en: Messages = {
	home: 'Home',
	live: 'Live',
	liveNow: (title) => `Live now: ${title}`,
	search: 'Search',
	searchPlaceholder: 'Search ARTE',
	categories: {
		SER: 'Series',
		CIN: 'Films',
		DOR: 'Documentaries',
		ACT: 'Current affairs',
		CPO: 'Culture',
		DEC: 'Discovery',
		HIS: 'History',
		SCI: 'Science'
	},
	tryAgain: 'Try again',
	loadFailed: "Couldn't load this right now.",
	empty: 'Nothing here right now.',
	typeToSearch: 'Type something to search.',
	recentSearches: 'Recent searches',
	resultsFor: (query) => `Results for "${query}"`,
	noResults: (query) => `No results for "${query}".`,
	back: 'Back',
	showAll: 'Show all',
	play: 'Play',
	collectionEmpty: 'No videos here right now.'
};

const de: Messages = {
	home: 'Startseite',
	live: 'Live',
	liveNow: (title) => `Jetzt live: ${title}`,
	search: 'Suche',
	searchPlaceholder: 'ARTE durchsuchen',
	categories: {
		SER: 'Serien',
		CIN: 'Filme',
		DOR: 'Dokus',
		ACT: 'Aktuelles',
		CPO: 'Kultur',
		DEC: 'Entdeckung',
		HIS: 'Geschichte',
		SCI: 'Wissenschaft'
	},
	tryAgain: 'Erneut versuchen',
	loadFailed: 'Das ließ sich gerade nicht laden.',
	empty: 'Hier gibt es gerade nichts.',
	typeToSearch: 'Gib etwas ein, um zu suchen.',
	recentSearches: 'Letzte Suchen',
	resultsFor: (query) => `Ergebnisse für „${query}“`,
	noResults: (query) => `Keine Ergebnisse für „${query}“.`,
	back: 'Zurück',
	showAll: 'Alle anzeigen',
	play: 'Abspielen',
	collectionEmpty: 'Hier gibt es gerade keine Videos.'
};

const fr: Messages = {
	home: 'Accueil',
	live: 'Direct',
	liveNow: (title) => `En direct : ${title}`,
	search: 'Recherche',
	searchPlaceholder: 'Rechercher sur ARTE',
	categories: {
		SER: 'Séries',
		CIN: 'Cinéma',
		DOR: 'Documentaires',
		ACT: 'Actualités',
		CPO: 'Culture',
		DEC: 'Découverte',
		HIS: 'Histoire',
		SCI: 'Sciences'
	},
	tryAgain: 'Réessayer',
	loadFailed: 'Impossible de charger ceci pour le moment.',
	empty: "Rien à voir pour l'instant.",
	typeToSearch: 'Saisissez un terme pour lancer la recherche.',
	recentSearches: 'Recherches récentes',
	resultsFor: (query) => `Résultats pour « ${query} »`,
	noResults: (query) => `Aucun résultat pour « ${query} ».`,
	back: 'Retour',
	showAll: 'Tout afficher',
	play: 'Lire',
	collectionEmpty: "Aucune vidéo pour l'instant."
};

const es: Messages = {
	home: 'Inicio',
	live: 'Directo',
	liveNow: (title) => `En directo: ${title}`,
	search: 'Buscar',
	searchPlaceholder: 'Buscar en ARTE',
	categories: {
		SER: 'Series',
		CIN: 'Cine',
		DOR: 'Documentales',
		ACT: 'Actualidad',
		CPO: 'Cultura',
		DEC: 'Descubrimiento',
		HIS: 'Historia',
		SCI: 'Ciencia'
	},
	tryAgain: 'Reintentar',
	loadFailed: 'No se ha podido cargar ahora mismo.',
	empty: 'No hay nada por ahora.',
	typeToSearch: 'Escribe algo para buscar.',
	recentSearches: 'Búsquedas recientes',
	resultsFor: (query) => `Resultados para «${query}»`,
	noResults: (query) => `No hay resultados para «${query}».`,
	back: 'Volver',
	showAll: 'Ver todo',
	play: 'Reproducir',
	collectionEmpty: 'No hay vídeos por ahora.'
};

const it: Messages = {
	home: 'Home',
	live: 'Diretta',
	liveNow: (title) => `In diretta: ${title}`,
	search: 'Cerca',
	searchPlaceholder: 'Cerca su ARTE',
	categories: {
		SER: 'Serie',
		CIN: 'Cinema',
		DOR: 'Documentari',
		ACT: 'Attualità',
		CPO: 'Cultura',
		DEC: 'Scoperta',
		HIS: 'Storia',
		SCI: 'Scienza'
	},
	tryAgain: 'Riprova',
	loadFailed: 'Impossibile caricare ora.',
	empty: 'Niente da vedere per ora.',
	typeToSearch: 'Scrivi qualcosa per cercare.',
	recentSearches: 'Ricerche recenti',
	resultsFor: (query) => `Risultati per «${query}»`,
	noResults: (query) => `Nessun risultato per «${query}».`,
	back: 'Indietro',
	showAll: 'Mostra tutto',
	play: 'Riproduci',
	collectionEmpty: 'Nessun video per ora.'
};

const pl: Messages = {
	home: 'Start',
	live: 'Na żywo',
	liveNow: (title) => `Teraz na żywo: ${title}`,
	search: 'Szukaj',
	searchPlaceholder: 'Szukaj w ARTE',
	categories: {
		SER: 'Seriale',
		CIN: 'Filmy',
		DOR: 'Dokumenty',
		ACT: 'Aktualności',
		CPO: 'Kultura',
		DEC: 'Odkrycia',
		HIS: 'Historia',
		SCI: 'Nauka'
	},
	tryAgain: 'Spróbuj ponownie',
	loadFailed: 'Nie udało się teraz tego wczytać.',
	empty: 'Na razie nic tu nie ma.',
	typeToSearch: 'Wpisz coś, aby wyszukać.',
	recentSearches: 'Ostatnie wyszukiwania',
	resultsFor: (query) => `Wyniki dla „${query}”`,
	noResults: (query) => `Brak wyników dla „${query}”.`,
	back: 'Wstecz',
	showAll: 'Pokaż wszystko',
	play: 'Odtwórz',
	collectionEmpty: 'Na razie brak filmów.'
};

const MESSAGES: Record<Edition, Messages> = { en, de, fr, es, it, pl };

/**
 * The words for the user's locale: its own language where the app has it,
 * otherwise English (the edition may still be French, ARTE's fallback).
 */
export function messagesFor(locale: string): Messages {
	const language = locale.split('-')[0]?.toLowerCase() ?? '';
	return MESSAGES[language as Edition] ?? en;
}

/** A program's length as the card's badge: "52 min", "1 h 35 min". */
export function durationLabel(seconds: number | undefined): string | undefined {
	if (!seconds || seconds <= 0) return undefined;
	const minutes = Math.max(1, Math.round(seconds / 60));
	if (minutes < 60) return `${minutes} min`;
	const rest = minutes % 60;
	return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${Math.floor(minutes / 60)} h`;
}
