import { sql, type SQL } from 'drizzle-orm';
import type { AnyMySqlColumn } from 'drizzle-orm/mysql-core';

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

// Arabic letters people swap when they type, and the collation keeps apart: أ إ آ ا at the start of a
// word, ة ه and ى ي at its end. The article is part of the word too: «شحن» is in «الشحن» and «للشحن».
const ALEFS = ['ا', 'أ', 'إ', 'آ'];
const ENDINGS = [['ة', 'ه'], ['ى', 'ي']];
const ARTICLES = ['ال', 'لل'];

/** Every common spelling of one word, the typed one first. A word that is not Arabic has one. */
function spellings(word: string): string[] {
  if (!/^\p{Script=Arabic}/u.test(word)) return [word];
  const article = ARTICLES.find((prefix) => word.startsWith(prefix) && [...word].length - prefix.length >= MIN_WORD_LENGTH);
  const stem = article === undefined ? word : word.slice(article.length);
  const withAlefs = (text: string) => (ALEFS.includes(text.charAt(0)) ? ALEFS.map((alef) => alef + text.slice(1)) : [text]);
  const starts = [...withAlefs(word), ...ARTICLES.flatMap((prefix) => withAlefs(stem).map((text) => prefix + text))];
  const ending = ENDINGS.find((pair) => pair.includes(word.slice(-1))) ?? [word.slice(-1)];
  return [...new Set([word, ...starts.flatMap((text) => ending.map((last) => text.slice(0, -1) + last))])];
}

/** Words past the eighth are not asked for: a name is found long before, and each costs index reads. */
const MAX_WORDS = 8;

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
    const query = [...new Set(words)].slice(0, MAX_WORDS).map((word) => {
      const forms = spellings(word).map((form) => `${form}*`);
      return forms.length === 1 ? `+${forms[0]}` : `+(${forms.join(' ')})`;
    });
    return { kind: 'words', query: query.join(' ') };
  }
  // LIKE wildcards are escaped (with `!`, see the ESCAPE clause), so `%` and `_` are plain characters.
  return { kind: 'prefix', pattern: `${escapeLike(text.trim())}%` };
}

const escapeLike = (text: string): string => text.replace(/[!%_]/g, (char) => `!${char}`);

/**
 * The search condition across companies: by word on a column that has a FULLTEXT index, or "starts
 * with" when the text has no searchable word. The text is always a bound value.
 */
export function wordMatch(column: AnyMySqlColumn, text: string): SQL {
  const search = parseTenantSearch(text);
  return search.kind === 'words'
    ? sql`MATCH(${column}) AGAINST(${search.query} IN BOOLEAN MODE)`
    : sql`${column} LIKE ${search.pattern} ESCAPE '!'`;
}

/**
 * "Contains", for a list already narrowed to ONE company by an index: it reads that company's rows
 * only. Never use it across companies, where no index can serve it.
 */
export function containsText(column: AnyMySqlColumn, text: string): SQL {
  const plain = escapeLike(text.trim());
  if (!/\p{Script=Arabic}/u.test(plain)) return sql`${column} LIKE ${`%${plain}%`} ESCAPE '!'`;
  // Both sides in one spelling, so «احمد» finds «أحمد».
  const same = [...ALEFS.slice(1).map((alef) => [alef, 'ا'] as const), ['ة', 'ه'] as const, ['ى', 'ي'] as const];
  const folded = same.reduce<SQL>((value, [from, to]) => sql`REPLACE(${value}, ${from}, ${to})`, sql`${column}`);
  return sql`${folded} LIKE ${`%${same.reduce((value, [from, to]) => value.replaceAll(from, to), plain)}%`} ESCAPE '!'`;
}
