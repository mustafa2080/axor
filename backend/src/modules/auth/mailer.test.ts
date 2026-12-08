import { describe, expect, it } from 'vitest';
import type { MailMessage } from './mailer.js';
import { createConsoleMailer } from './mailer.js';

describe('console mail transport', () => {
  it('hands the message to the sink and sends nothing anywhere', async () => {
    const seen: MailMessage[] = [];
    const mailer = createConsoleMailer({ nodeEnv: 'development', sink: (message) => seen.push(message) });
    const message: MailMessage = { to: 'someone@alpha.test', template: 'email_verify', link: 'http://localhost/app#/verify-email?token=x' };
    await mailer.send(message);
    expect(seen).toEqual([message]);
  });

  it('refuses to exist in production', () => {
    expect(() => createConsoleMailer({ nodeEnv: 'production', sink: () => {} })).toThrow(/production/);
  });
});
