-- Search and filters on the lists (ADR-0068). Two new indexes, no table or column change, so the
-- previous app version does not notice them.
-- The staff subscriptions list for one system, newest first.
CREATE INDEX `subscriptions_product_created_idx` ON `subscriptions` (`product_id`,`created_at`,`id`);
--> statement-breakpoint
-- Staff search a request by the words of its subject. Drizzle cannot declare a FULLTEXT index, so
-- this one is written by hand and asserted by support-plans.integration.test.ts (like 0011).
CREATE FULLTEXT INDEX `support_tickets_subject_ft` ON `support_tickets` (`subject`);
