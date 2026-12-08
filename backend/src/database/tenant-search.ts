// Company-name search terms (ADR-0035). The admin list used to run `name LIKE '%text%'`, which no
// index can serve: every search read every company. It now searches by WORD through the FULLTEXT
// index `tenants_name_ft`: each word typed must start a word of the name ("nil phar" finds
// "Nile Pharma Co"). This file turns the typed text into that query, mirroring how InnoDB cuts a
// name into words, so nothing typed can act as a search operator.

/** InnoDB does not index shorter words (`innodb_ft_min_token_size`, default 3). */
export const MIN_WORD_LENGTH = 3;
/** Nor longer ones (`innodb_ft_max_token_size`, default 84). */
const MAX_WORD_LENGTH = 84;

/**
 * InnoDB's built-in stopword list (INFORMATION_SCHEMA.INNODB_FT_DEFAULT_STOPWORD). These words are
 * never indexed, so requiring one would make every search that contains it come back empty
 * ("The Coffee House" could not be found by typing "the coffee"). They are dropped from the query.
 */
const STOPWORDS = new Set([
  'a', 'about', 'an', 'are', 'as', 'at', 'be', 'by', 'com', 'de', 'en', 'for', 'from', 'how', 'i',
  'in', 'is', 'it', 'la', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'was', 'what', 'when',
  'where', 'who', 'will', 'with', 'und', 'www',
]);

// A word is letters, digits, combining marks and `_` (InnoDB treats `_` as part of a word).
// Everything else separates words, including every boolean-mode operator: + - < > ( ) ~ * " @
const NOT_WORD = /[^\p{L}\p{N}\p{M}_]+/u;

export type TenantSearch =
  /** `MATCH(name) AGAINST(<query> IN BOOLEAN MODE)`: every word must start a word of the name. */
  | { kind: 'words'; query: string }
  /** No searchable word (one or two letters, or only stopwords): "name starts with" on the name index. */
  | { kind: 'prefix'; pattern: string };

export function parseTenantSearch(text: string): TenantSearch {
  const words = text
    .split(NOT_WORD)
    .filter(
      (word) =>
        [...word].length >= MIN_WORD_LENGTH &&
        [...word].length <= MAX_WORD_LENGTH &&
        !STOPWORDS.has(word.toLowerCase()),
    );
  if (words.length > 0) {
    return { kind: 'words', query: [...new Set(words)].map((word) => `+${word}*`).join(' ') };
  }
  // LIKE wildcards are escaped (with `!`, see the ESCAPE clause), so `%` and `_` are plain characters.
  return { kind: 'prefix', pattern: `${text.trim().replace(/[!%_]/g, (char) => `!${char}`)}%` };
}
