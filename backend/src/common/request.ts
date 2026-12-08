import { nullIfBlank } from './validation.js';

/**
 * The caller's User-Agent, or null when there is none. A header that is present but empty (or
 * only spaces) is "no user agent" too: stored as '' it would show up in the session list as an
 * empty device name instead of the null the contract promises for "unknown".
 */
export function userAgentOf(headers: { 'user-agent'?: string | string[] | undefined }): string | null {
  const value = headers['user-agent'];
  return typeof value === 'string' ? nullIfBlank(value.trim()) : null;
}
