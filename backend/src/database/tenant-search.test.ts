import { describe, expect, it } from 'vitest';
import { parseTenantSearch } from './tenant-search.js';

// How the text typed in the company search box becomes a query (ADR-0035). The behaviour against
// a real MariaDB is in tenant-search.integration.test.ts.
describe('parseTenantSearch', () => {
  it('requires every word, each as the start of a word of the name', () => {
    expect(parseTenantSearch('nile pharma')).toEqual({ kind: 'words', query: '+nile* +pharma*' });
    expect(parseTenantSearch('  Nile   ')).toEqual({ kind: 'words', query: '+Nile*' });
  });

  it('keeps Arabic words, digits and underscores whole', () => {
    expect(parseTenantSearch('store_24 2026')).toEqual({ kind: 'words', query: '+store_24* +2026*' });
  });

  it('asks for an Arabic word in its common spellings, with and without the article', () => {
    const forms = (text: string) => {
      const search = parseTenantSearch(text);
      return search.kind === 'words' ? search.query.replace(/[+()*]/g, '').split(' ') : [];
    };
    expect(parseTenantSearch('نور')).toEqual({ kind: 'words', query: '+(نور* النور* للنور*)' });
    expect(forms('احمد')).toEqual(expect.arrayContaining(['احمد', 'أحمد', 'الأحمد']));
    expect(forms('شركه')).toEqual(expect.arrayContaining(['شركه', 'شركة', 'الشركة']));
    expect(forms('الكترونيات')).toEqual(expect.arrayContaining(['الكترونيات', 'إلكترونيات']));
    expect(forms('مصطفي')).toEqual(expect.arrayContaining(['مصطفي', 'مصطفى']));
    // Typing the article asks for it: «النور» is not «نور».
    expect(forms('النور')).toContain('للنور');
    expect(forms('النور')).not.toContain('نور');
  });

  it('asks for the first eight words only, whatever is pasted', () => {
    const search = parseTenantSearch(Array.from({ length: 25 }, (_, i) => `اي${String.fromCharCode(0x628 + i)}ه`).join(' '));
    expect(search.kind === 'words' && search.query.match(/\+/g)?.length).toBe(8);
  });

  it('drops words the index does not hold: under 3 letters and stopwords', () => {
    expect(parseTenantSearch('the coffee co')).toEqual({ kind: 'words', query: '+coffee*' });
    expect(parseTenantSearch('About Time')).toEqual({ kind: 'words', query: '+Time*' });
  });

  it('never lets typed text act as a search operator', () => {
    for (const text of ['+alpha -beta', '"alpha beta"', 'alpha* (beta)', '~alpha <beta >x @3', "alpha' OR 1=1 --"]) {
      const search = parseTenantSearch(text);
      expect(search.kind, text).toBe('words');
      if (search.kind === 'words') expect(search.query, text).toMatch(/^(\+[\p{L}\p{N}_]+\*)( \+[\p{L}\p{N}_]+\*)*$/u);
    }
    expect(parseTenantSearch('+alpha -beta')).toEqual({ kind: 'words', query: '+alpha* +beta*' });
  });

  it('asks for the same word once', () => {
    expect(parseTenantSearch('nile nile')).toEqual({ kind: 'words', query: '+nile*' });
  });

  it('falls back to "name starts with" when no word is searchable, escaping LIKE wildcards', () => {
    expect(parseTenantSearch('al')).toEqual({ kind: 'prefix', pattern: 'al%' });
    expect(parseTenantSearch('the')).toEqual({ kind: 'prefix', pattern: 'the%' });
    expect(parseTenantSearch('%')).toEqual({ kind: 'prefix', pattern: '!%%' });
    expect(parseTenantSearch('a_')).toEqual({ kind: 'prefix', pattern: 'a!_%' });
    expect(parseTenantSearch('!')).toEqual({ kind: 'prefix', pattern: '!!%' });
  });
});
