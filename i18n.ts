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
	signIn: string;
	signOut: string;
	myList: string;
	continueWatching: string;
	addToList: string;
	removeFromList: string;
	signInTitle: string;
	signInSteps: (url: string) => string;
	signInPhone: string;
	codeExpired: string;
	signInFailed: string;
	newCode: string;
	cancel: string;
	listEmpty: string;
	historyEmpty: string;
	account: string;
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
	collectionEmpty: 'No videos here right now.',
	signIn: "Sign in",
	signOut: "Sign out",
	myList: "My list",
	continueWatching: "Continue watching",
	addToList: "Add to My list",
	removeFromList: "Remove from My list",
	signInTitle: "Sign in to ARTE",
	signInSteps: (url) => `On your phone or computer, open ${url} and enter this code:`,
	signInPhone: "The link was sent to your phone too.",
	codeExpired: "The code expired.",
	signInFailed: "Signing in didn't work.",
	newCode: "Get a new code",
	cancel: "Cancel",
	listEmpty: "Nothing in My list yet. Add series from their page.",
	historyEmpty: "Nothing watched on ARTE yet.",
	account: "Your ARTE"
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
	collectionEmpty: 'Hier gibt es gerade keine Videos.',
	signIn: "Anmelden",
	signOut: "Abmelden",
	myList: "Meine Liste",
	continueWatching: "Weiterschauen",
	addToList: "Zu Meiner Liste",
	removeFromList: "Aus Meiner Liste entfernen",
	signInTitle: "Bei ARTE anmelden",
	signInSteps: (url) => `Öffne auf dem Handy oder Computer ${url} und gib diesen Code ein:`,
	signInPhone: "Der Link wurde auch an dein Handy geschickt.",
	codeExpired: "Der Code ist abgelaufen.",
	signInFailed: "Die Anmeldung hat nicht geklappt.",
	newCode: "Neuen Code holen",
	cancel: "Abbrechen",
	listEmpty: "Meine Liste ist noch leer. Serien lassen sich auf ihrer Seite hinzufügen.",
	historyEmpty: "Noch nichts auf ARTE angesehen.",
	account: "Dein ARTE"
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
	collectionEmpty: "Aucune vidéo pour l'instant.",
	signIn: "Se connecter",
	signOut: "Se déconnecter",
	myList: "Ma liste",
	continueWatching: "Reprendre",
	addToList: "Ajouter à Ma liste",
	removeFromList: "Retirer de Ma liste",
	signInTitle: "Se connecter à ARTE",
	signInSteps: (url) => `Sur votre téléphone ou ordinateur, ouvrez ${url} et saisissez ce code :`,
	signInPhone: "Le lien a aussi été envoyé sur votre téléphone.",
	codeExpired: "Le code a expiré.",
	signInFailed: "La connexion a échoué.",
	newCode: "Obtenir un nouveau code",
	cancel: "Annuler",
	listEmpty: "Ma liste est vide. Ajoutez des séries depuis leur page.",
	historyEmpty: "Rien de regardé sur ARTE pour l'instant.",
	account: "Mon ARTE"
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
	collectionEmpty: 'No hay vídeos por ahora.',
	signIn: "Iniciar sesión",
	signOut: "Cerrar sesión",
	myList: "Mi lista",
	continueWatching: "Seguir viendo",
	addToList: "Añadir a Mi lista",
	removeFromList: "Quitar de Mi lista",
	signInTitle: "Iniciar sesión en ARTE",
	signInSteps: (url) => `En tu móvil u ordenador, abre ${url} e introduce este código:`,
	signInPhone: "El enlace también se ha enviado a tu móvil.",
	codeExpired: "El código ha caducado.",
	signInFailed: "No se ha podido iniciar sesión.",
	newCode: "Obtener un código nuevo",
	cancel: "Cancelar",
	listEmpty: "Mi lista está vacía. Añade series desde su página.",
	historyEmpty: "Aún no has visto nada en ARTE.",
	account: "Mi ARTE"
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
	collectionEmpty: 'Nessun video per ora.',
	signIn: "Accedi",
	signOut: "Esci",
	myList: "La mia lista",
	continueWatching: "Continua a guardare",
	addToList: "Aggiungi alla mia lista",
	removeFromList: "Rimuovi dalla mia lista",
	signInTitle: "Accedi ad ARTE",
	signInSteps: (url) => `Sul telefono o sul computer apri ${url} e inserisci questo codice:`,
	signInPhone: "Il link è stato inviato anche al tuo telefono.",
	codeExpired: "Il codice è scaduto.",
	signInFailed: "Accesso non riuscito.",
	newCode: "Nuovo codice",
	cancel: "Annulla",
	listEmpty: "La tua lista è vuota. Aggiungi le serie dalla loro pagina.",
	historyEmpty: "Ancora niente visto su ARTE.",
	account: "Il mio ARTE"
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
	collectionEmpty: 'Na razie brak filmów.',
	signIn: "Zaloguj się",
	signOut: "Wyloguj się",
	myList: "Moja lista",
	continueWatching: "Oglądaj dalej",
	addToList: "Dodaj do Mojej listy",
	removeFromList: "Usuń z Mojej listy",
	signInTitle: "Zaloguj się do ARTE",
	signInSteps: (url) => `Na telefonie lub komputerze otwórz ${url} i wpisz ten kod:`,
	signInPhone: "Link został też wysłany na Twój telefon.",
	codeExpired: "Kod wygasł.",
	signInFailed: "Logowanie nie powiodło się.",
	newCode: "Nowy kod",
	cancel: "Anuluj",
	listEmpty: "Twoja lista jest pusta. Dodawaj seriale z ich strony.",
	historyEmpty: "Nic jeszcze nie obejrzano w ARTE.",
	account: "Moje ARTE"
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
