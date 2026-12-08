/**
 * Outgoing account email (ADR-0033). The service only knows this interface; which provider sends
 * the message is a deployment decision that has not been made yet, so the only implementation
 * today is the development one below.
 */
export type MailTemplate = 'password_reset' | 'email_verify' | 'renewal_reminder';

export interface MailMessage {
  to: string;
  template: MailTemplate;
  /** Built from the configured WEB_ORIGIN only, never from a request header. */
  link: string;
  /**
   * The rendered subject and plain-text body. Present for `renewal_reminder` (ADR-0051), whose
   * wording depends on the subscription; the account templates carry only the link.
   */
  subject?: string;
  text?: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/**
 * Development and test transport: hands the message to `sink` instead of sending anything (the
 * server prints it to the terminal, tests collect it). The link is a credential, so it never goes
 * through the request logger, and this transport refuses to exist in production (the environment
 * check refuses the combination too; this is the second lock).
 */
export function createConsoleMailer(options: {
  nodeEnv: string;
  sink: (message: MailMessage) => void;
}): Mailer {
  if (options.nodeEnv === 'production') {
    throw new Error('The console mail transport must not be used in production');
  }
  return {
    async send(message) {
      options.sink(message);
    },
  };
}
