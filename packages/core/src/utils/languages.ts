import {
  FULL_LANGUAGE_MAPPING,
  LANGUAGES,
  UNKNOWN_SPANISH,
} from './language-list.js';

export { UNKNOWN_SPANISH } from './language-list.js';

/**
 * Returns the canonical display name for a language entry.
 * internal_english_name is used verbatim it is manually curated and already correct.
 * english_name is split on `;` or `(` to strip region/variant qualifiers.
 */
export function getLanguageDisplayName(entry: {
  internal_english_name?: string;
  english_name: string;
  iso_639_1?: string | null;
  iso_3166_1?: string | null;
}): string {
  if (entry.iso_639_1 === 'es' && entry.iso_3166_1) {
    return regionalSpanish('es-' + entry.iso_3166_1) ?? UNKNOWN_SPANISH;
  }
  if (entry.internal_english_name) return entry.internal_english_name;
  return entry.english_name.split(/;|\(/)[0].trim();
}

// ISO 639-2 legacy alias normalisation

const LANGUAGE_ALIAS_MAP: Record<string, string> = {
  fre: 'fra',
  ger: 'deu',
  cze: 'ces',
  slo: 'slk',
  rum: 'ron',
  dut: 'nld',
  gre: 'ell',
  alb: 'sqi',
  baq: 'eus',
  bur: 'mya',
  chi: 'zho',
  per: 'fas',
  arm: 'hye',
  geo: 'kat',
  ice: 'isl',
  mac: 'mkd',
  mao: 'mri',
  may: 'msa',
  tib: 'bod',
  wel: 'cym',
};

/** Codes the mapping holds under another language's entry. */
const SAME_LANGUAGE: Record<string, string> = { fil: 'tgl' };

/** Resolve a deprecated ISO 639-2 alias to its preferred form (lowercased). */
export function normaliseLangCode(code: string): string {
  const lower = code.toLowerCase().trim();
  return LANGUAGE_ALIAS_MAP[lower] ?? SAME_LANGUAGE[lower] ?? lower;
}

const LANGUAGE_BY_NAME = new Map<string, string>(
  LANGUAGES.map((lang) => [lang.toLowerCase(), lang])
);

/**
 * Every english_name spelling in FULL_LANGUAGE_MAPPING
 */
const ENTRY_BY_NAME = new Map<string, (typeof FULL_LANGUAGE_MAPPING)[number]>();
for (const entry of FULL_LANGUAGE_MAPPING) {
  const names = [
    entry.internal_english_name,
    entry.english_name,
    ...entry.english_name.split(';').map((name) => name.split('(')[0]),
  ];
  for (const name of names) {
    const key = name?.trim().toLowerCase();
    if (!key) continue;
    const existing = ENTRY_BY_NAME.get(key);
    if (!existing || (!existing.flag_priority && entry.flag_priority)) {
      ENTRY_BY_NAME.set(key, entry);
    }
  }
}

function indexFirst(
  index: Map<string, (typeof FULL_LANGUAGE_MAPPING)[number]>,
  key: string,
  entry: (typeof FULL_LANGUAGE_MAPPING)[number]
): void {
  const existing = index.get(key);
  if (!existing || (!existing.flag_priority && entry.flag_priority)) {
    index.set(key, entry);
  }
}

/** iso_639_1 code, optionally with a region suffix ("pt-br"), to entry. */
const CODE_ENTRY_MAP = new Map<
  string,
  (typeof FULL_LANGUAGE_MAPPING)[number]
>();
for (const entry of FULL_LANGUAGE_MAPPING) {
  if (!entry.iso_639_1) continue;
  const lang = entry.iso_639_1.toLowerCase();
  indexFirst(CODE_ENTRY_MAP, lang, entry);
  if (entry.iso_3166_1) {
    indexFirst(
      CODE_ENTRY_MAP,
      `${lang}-${entry.iso_3166_1.toLowerCase()}`,
      entry
    );
  }
}

/**
 * Region qualifiers that are not ISO 3166-1 codes. `419` is the UN M49 code for
 * Latin America, which mapLanguageCode routes on.
 */
const REGION_ALIASES: Record<string, string> = {
  'latin america': '419',
  latam: '419',
  la: '419',
};

const QUALIFIER_PATTERN = /^(.*\S)\s*(?:\(([^()]+)\)|\[([^\[\]]+)\])$/;
const MAX_INPUT_LENGTH = 64;

const NORMALISED_LANGUAGE_CACHE = new Map<string, string | undefined>();
const NORMALISED_LANGUAGE_CACHE_MAX = 1000;

function toSupportedLanguage(
  entry: (typeof FULL_LANGUAGE_MAPPING)[number] | undefined
): string | undefined {
  if (!entry) return undefined;
  const candidate = getLanguageDisplayName(entry);
  return LANGUAGES.includes(candidate as (typeof LANGUAGES)[number])
    ? candidate
    : undefined;
}

/** Resolve a BCP 47 / ISO 639 code to its entry. */
function findEntryByCode(
  value: string
): (typeof FULL_LANGUAGE_MAPPING)[number] | undefined {
  const parts = mapLanguageCode(normaliseLangCode(value))
    .toLowerCase()
    .split('-');

  const possible = FULL_LANGUAGE_MAPPING.filter((lang) => {
    if (parts.length === 2) {
      return (
        lang.iso_639_1?.toLowerCase() === parts[0] &&
        lang.iso_3166_1?.toLowerCase() === parts[1]
      );
    }
    return (
      lang.iso_639_1?.toLowerCase() === parts[0] ||
      lang.iso_639_2?.toLowerCase() === parts[0]
    );
  });

  return possible.find((lang) => lang.flag_priority) ?? possible[0];
}

export const CASTILIAN_PATTERN =
  /(?<![a-z0-9])(?:castellano|castilian|european[ ._-]+spanish|espa[ñn]ol[ ._-]+de[ ._-]+espa[ñn]a|spanish[ ._-]*[[(]?spain|(?:es|spa)[-_]es)(?![a-z0-9])/i;
const LATIN_AMERICAN_REGIONS = new Set(
  '419 ar bo br bz cl co cr cu do ec gt hn mx ni pa pe pr py sv uy ve'.split(
    ' '
  )
);

export const LATINO_PATTERN = new RegExp(
  '(?<![a-z0-9])(?:latino|latam|latino?[ ._-]*am[eé]rica(?:n[oa]?)?|(?:es|spa)[-_](?:' +
    [...LATIN_AMERICAN_REGIONS].join('|') +
    '))(?![a-z0-9])',
  'i'
);

/** Reconcile audio language hints using any known track languages. */
export function reconcileSpanishAudioLanguages(
  languages: string[],
  audioTracks?: ReadonlyArray<{ lang?: string }>
): string[] {
  const isRegionalSpanish = (lang: string) =>
    lang === 'Spanish' || lang === 'Latino';
  if (
    !languages.includes(UNKNOWN_SPANISH) ||
    !languages.some(isRegionalSpanish)
  ) {
    return languages;
  }

  const trackLanguages = new Set(audioTracks?.map((track) => track.lang));
  if (trackLanguages.has(UNKNOWN_SPANISH)) {
    return languages.filter(
      (lang) => !isRegionalSpanish(lang) || trackLanguages.has(lang)
    );
  }
  return languages.filter((lang) => lang !== UNKNOWN_SPANISH);
}

export function isUnqualifiedSpanish(value: string): boolean {
  return /^(?:es|spa|spanish|espa[ñn]ol|spanish \(unknown\))$/i.test(
    value.trim()
  );
}

/** Read an explicit Spanish region in a language label or track title. */
function spanishLanguageFromText(value: string): string | undefined {
  const castilian = CASTILIAN_PATTERN.test(value);
  const latino = LATINO_PATTERN.test(value);
  if (castilian && latino) return UNKNOWN_SPANISH;
  if (castilian) return 'Spanish';
  if (latino) return 'Latino';
  return isUnqualifiedSpanish(value) ? UNKNOWN_SPANISH : undefined;
}

function regionalSpanish(
  code: string
): 'Spanish' | 'Latino' | typeof UNKNOWN_SPANISH | undefined {
  const match = /^(?:es|spa)(?:[-_][a-z]{4})?[-_]([a-z]{2}|419)$/i.exec(code);
  const region = match?.[1].toLowerCase();
  if (region === 'es') return 'Spanish';
  if (region)
    return LATIN_AMERICAN_REGIONS.has(region) ? 'Latino' : UNKNOWN_SPANISH;
}

// Public utilities

/** Normalise well-known BCP 47 variants to the canonical code used in FULL_LANGUAGE_MAPPING. */
export function mapLanguageCode(code: string): string {
  switch (code.toLowerCase()) {
    case 'zh-tw':
    case 'zh-hans':
      return 'zh';
    case 'es-419':
      return 'es-MX';
    default:
      return code;
  }
}

/** Convert a BCP 47 code (e.g. "pt-BR") to a LANGUAGES display name. */
export function convertLangCodeToName(code: string): string | undefined {
  if (isUnqualifiedSpanish(code)) return UNKNOWN_SPANISH;
  const regional = regionalSpanish(code);
  if (regional) return regional;
  const parts = code.split('-');
  // Only a two-part code matches on region; any other shape matches on its first part.
  const key =
    parts.length === 2
      ? `${parts[0].toLowerCase()}-${parts[1].toLowerCase()}`
      : parts[0].toLowerCase();
  const chosenLang = CODE_ENTRY_MAP.get(key);
  if (!chosenLang) return undefined;
  const candidateLang = getLanguageDisplayName(chosenLang);
  return LANGUAGES.includes(candidateLang as any) ? candidateLang : undefined;
}

/**
 * Normalise any language value (display name or code string) to a LANGUAGES
 * display name. Returns undefined if unrecognised.
 */
export function normaliseLanguage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (value.length > MAX_INPUT_LENGTH) return computeNormalisedLanguage(value);

  const cached = NORMALISED_LANGUAGE_CACHE.get(value);
  if (cached !== undefined || NORMALISED_LANGUAGE_CACHE.has(value)) {
    return cached;
  }
  const result = computeNormalisedLanguage(value);
  if (NORMALISED_LANGUAGE_CACHE.size >= NORMALISED_LANGUAGE_CACHE_MAX) {
    NORMALISED_LANGUAGE_CACHE.clear();
  }
  NORMALISED_LANGUAGE_CACHE.set(value, result);
  return result;
}

/** Normalise a source's raw audio or subtitle language, which may omit region. */
export function normaliseReportedLanguage(value: string): string | undefined {
  return isUnqualifiedSpanish(value)
    ? UNKNOWN_SPANISH
    : normaliseLanguage(value);
}

function computeNormalisedLanguage(value: string): string | undefined {
  let raw = value.trim();
  if (raw.length > MAX_INPUT_LENGTH) return undefined;

  // each pass strips one trailing qualifier, so this always terminates
  while (raw) {
    const regional = regionalSpanish(raw);
    if (regional) return regional;
    const byName = LANGUAGE_BY_NAME.get(raw.toLowerCase());
    if (byName) return byName;
    if (isUnqualifiedSpanish(raw)) return UNKNOWN_SPANISH;

    const byFullName = toSupportedLanguage(
      ENTRY_BY_NAME.get(raw.toLowerCase())
    );
    if (byFullName) return byFullName;

    const byCode = toSupportedLanguage(findEntryByCode(raw));
    if (byCode) return byCode;

    const qualified = QUALIFIER_PATTERN.exec(raw);
    if (!qualified) return spanishLanguageFromText(raw);

    const base = qualified[1].trim();
    const qualifier = (qualified[2] ?? qualified[3]).trim();
    const baseCode =
      ENTRY_BY_NAME.get(base.toLowerCase())?.iso_639_1 ??
      findEntryByCode(base)?.iso_639_1;
    const region =
      REGION_ALIASES[qualifier.toLowerCase()] ??
      (/^[a-z]{2}$/i.test(qualifier) ? qualifier : undefined);

    if (baseCode && region) {
      const byRegion = toSupportedLanguage(
        findEntryByCode(`${baseCode}-${region}`)
      );
      if (byRegion) return byRegion;
    }

    if (baseCode === 'es') {
      return spanishLanguageFromText(raw) ?? UNKNOWN_SPANISH;
    }

    raw = base;
  }

  return undefined;
}

// Languages where the ISO 639-1 code is not sufficient to disambiguate between multiple languages with the same name
// so we append the country code in those cases.
const AMBIGIOUS_LANGUAGES = new Set(
  ['Latino', 'Portuguese (Brazil)'].map((lang) => lang.toLowerCase())
);
/**
 * Convert a LANGUAGES display name (e.g. "Portuguese") to an
 * upper-case ISO 639-1 code (e.g. "PT"). Returns undefined if unrecognised.
 */
export function languageToCode(language: string): string | undefined {
  const cached = LANGUAGE_CODE_CACHE.get(language);
  if (cached !== undefined || LANGUAGE_CODE_CACHE.has(language)) return cached;

  const result = computeLanguageCode(language);
  // values come from parsed release names, so bound the cache rather than
  // letting junk input grow it forever
  if (LANGUAGE_CODE_CACHE.size >= LANGUAGE_CODE_CACHE_MAX) {
    LANGUAGE_CODE_CACHE.clear();
  }
  LANGUAGE_CODE_CACHE.set(language, result);
  return result;
}

/**
 * Scanning FULL_LANGUAGE_MAPPING costs ~70µs a call because every row is
 * re-split and re-lowercased. The stream formatter calls this a dozen times per
 * stream, so the result is memoised above.
 */
const LANGUAGE_CODE_CACHE = new Map<string, string | undefined>();
const LANGUAGE_CODE_CACHE_MAX = 1000;

function computeLanguageCode(language: string): string | undefined {
  const possibleLangs = FULL_LANGUAGE_MAPPING.filter(
    (lang) =>
      lang.english_name
        .split(';')
        .some(
          (name) =>
            name.split('(')[0].trim().toLowerCase() === language.toLowerCase()
        ) ||
      (lang.internal_english_name &&
        lang.internal_english_name.toLowerCase() === language.toLowerCase()) ||
      lang.name.toLowerCase() === language.toLowerCase()
  );
  if (possibleLangs.length === 0) return undefined;
  const selectedLang =
    possibleLangs.find((lang) => lang.flag_priority) ?? possibleLangs[0];
  if (
    AMBIGIOUS_LANGUAGES.has(getLanguageDisplayName(selectedLang).toLowerCase())
  ) {
    return `${selectedLang.iso_639_1?.toUpperCase()}-${selectedLang.iso_3166_1?.toUpperCase()}`;
  }
  return selectedLang.iso_639_1?.toUpperCase();
}

/** Every spelling languageToIso6392 accepts (names, ISO codes), to entry. */
const ANY_NAME_ENTRY_MAP = new Map<
  string,
  (typeof FULL_LANGUAGE_MAPPING)[number]
>();
for (const entry of FULL_LANGUAGE_MAPPING) {
  const keys = new Set(
    entry.english_name
      .split(';')
      .map((name) => name.split('(')[0].trim().toLowerCase())
  );
  if (entry.internal_english_name) {
    keys.add(entry.internal_english_name.toLowerCase());
  }
  keys.add(entry.name.toLowerCase());
  if (entry.iso_639_1) keys.add(entry.iso_639_1.toLowerCase());
  keys.add(entry.iso_639_2.toLowerCase());
  for (const key of keys) indexFirst(ANY_NAME_ENTRY_MAP, key, entry);
}

/**
 * Convert a language display name to a lower-case ISO 639-2 code ("por"),
 * the form Jellyfin clients expect on media streams.
 */
export function languageToIso6392(language: string): string | undefined {
  const needle = language.trim().toLowerCase();
  if (!needle) return undefined;
  if (needle === UNKNOWN_SPANISH.toLowerCase()) return 'spa';
  return ANY_NAME_ENTRY_MAP.get(needle)?.iso_639_2.toLowerCase();
}

/** Convert an ISO 639-1 code (e.g. "pt") to a display name. */
export function iso6391ToLanguage(code: string): string | undefined {
  const langs = FULL_LANGUAGE_MAPPING.filter(
    (lang) => lang.iso_639_1?.toLowerCase() === code.toLowerCase()
  );
  if (langs.length === 0) return undefined;
  const selectedLang = langs.find((lang) => lang.flag_priority) ?? langs[0];
  return getLanguageDisplayName(selectedLang);
}

/** Convert an ISO 3166-1 country code (e.g. "BR") to an ISO 639-1 language code. */
export function iso31661ToIso6391(countryCode: string): string | undefined {
  const entry =
    FULL_LANGUAGE_MAPPING.find(
      (lang) =>
        lang.iso_3166_1?.toLowerCase() === countryCode.toLowerCase() &&
        lang.flag_priority
    ) ??
    FULL_LANGUAGE_MAPPING.find(
      (lang) => lang.iso_3166_1?.toLowerCase() === countryCode.toLowerCase()
    );
  return entry?.iso_639_1 || undefined;
}

/** Convert an ISO 639-2/3 code (e.g. "por") to an ISO 639-1 code. */
export function iso6392ToIso6391(code: string): string | undefined {
  const entry = FULL_LANGUAGE_MAPPING.find(
    (lang) => (lang as any).iso_639_2?.toLowerCase() === code.toLowerCase()
  );
  return entry?.iso_639_1 || undefined;
}

const TAG_LANGUAGE_CACHE = new Map<string, string | undefined>();

/**
 * The language a BCP 47 or ISO 639 tag names ("es-419" is "Latino"), also
 * outside LANGUAGES; a region the mapping lacks falls back to the language.
 */
export function tagLanguage(tag: string): string | undefined {
  const key = tag.trim().toLowerCase();
  if (!key || key.length > MAX_INPUT_LENGTH) return undefined;
  if (TAG_LANGUAGE_CACHE.has(key)) return TAG_LANGUAGE_CACHE.get(key);
  const entry = findEntryByCode(key) ?? findEntryByCode(key.split(/[-_]/)[0]);
  const name = regionalSpanish(key) ?? (entry && getLanguageDisplayName(entry));
  if (TAG_LANGUAGE_CACHE.size >= NORMALISED_LANGUAGE_CACHE_MAX) {
    TAG_LANGUAGE_CACHE.clear();
  }
  TAG_LANGUAGE_CACHE.set(key, name);
  return name;
}

const BIBLIOGRAPHIC = Object.fromEntries(
  Object.entries(LANGUAGE_ALIAS_MAP).map(([b, t]) => [t, b])
);

/** A language's ISO 639-2/B code, the form Jellyfin stores ("ger", not "deu"). */
export function languageToIso6392B(language: string): string | undefined {
  const code = languageToIso6392(language);
  return code && (BIBLIOGRAPHIC[code] ?? code);
}

const languageEmojiMap: Record<string, string> = {
  multi: '🌎',
  english: '🇬🇧',
  japanese: '🇯🇵',
  chinese: '🇨🇳',
  russian: '🇷🇺',
  arabic: '🇸🇦',
  portuguese: '🇵🇹',
  'portuguese (brazil)': '🇧🇷',
  spanish: '🇪🇸',
  french: '🇫🇷',
  german: '🇩🇪',
  italian: '🇮🇹',
  korean: '🇰🇷',
  hindi: '🇮🇳',
  bengali: '🇧🇩',
  punjabi: '🇵🇰',
  marathi: '🇮🇳',
  gujarati: '🇮🇳',
  tamil: '🇮🇳',
  telugu: '🇮🇳',
  kannada: '🇮🇳',
  malayalam: '🇮🇳',
  thai: '🇹🇭',
  vietnamese: '🇻🇳',
  indonesian: '🇮🇩',
  turkish: '🇹🇷',
  hebrew: '🇮🇱',
  persian: '🇮🇷',
  ukrainian: '🇺🇦',
  greek: '🇬🇷',
  lithuanian: '🇱🇹',
  latvian: '🇱🇻',
  estonian: '🇪🇪',
  polish: '🇵🇱',
  czech: '🇨🇿',
  slovak: '🇸🇰',
  hungarian: '🇭🇺',
  romanian: '🇷🇴',
  bulgarian: '🇧🇬',
  serbian: '🇷🇸',
  croatian: '🇭🇷',
  slovenian: '🇸🇮',
  dutch: '🇳🇱',
  danish: '🇩🇰',
  finnish: '🇫🇮',
  swedish: '🇸🇪',
  norwegian: '🇳🇴',
  malay: '🇲🇾',
  latino: '💃🏻',
  Latino: '🇲🇽',
};

export function languageToEmoji(language: string): string | undefined {
  return languageEmojiMap[language.toLowerCase()];
}

export function emojiToLanguage(emoji: string): string | undefined {
  return Object.entries(languageEmojiMap).find(
    ([_, value]) => value === emoji
  )?.[0];
}
