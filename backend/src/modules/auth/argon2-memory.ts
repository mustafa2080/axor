/**
 * Argon2 does not fail when it gets no memory: it ends the whole process, and every request in it
 * (ADR-0041). Its allocator (mimalloc) gives memory back to the system after a hash and asks for it
 * again at the next one, so any sign-in could be the fatal one. -1 = keep what it has.
 * The allocator reads this once, when the library loads: this file must be imported before it.
 */
process.env['MIMALLOC_PURGE_DELAY'] ??= '-1';
