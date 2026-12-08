-- destructive-approved: MODIFY only adds NOT NULL to subscription_events.to_status (same type and length); the UPDATE above it fills any NULL first, so no row is rejected, truncated or turned into an empty string.
-- Null-safety review (ADR-0038). Every subscription event ends in a status: the application has
-- always written to_status (both insert sites in subscriptions.repository.ts), but the column
-- allowed NULL, so nothing stopped a future writer from leaving it out.
-- Backfill: a NULL can only come from a row written by hand. It gets the subscription's CURRENT
-- status, the best value the database still knows (the foreign key guarantees the subscription
-- exists and subscriptions.status is NOT NULL). Without it, a NULL would fail the ALTER in strict
-- mode and silently become '' in non-strict mode.
UPDATE `subscription_events` `e` INNER JOIN `subscriptions` `s` ON `s`.`id` = `e`.`subscription_id` SET `e`.`to_status` = `s`.`status` WHERE `e`.`to_status` IS NULL;--> statement-breakpoint
ALTER TABLE `subscription_events` MODIFY COLUMN `to_status` varchar(20) NOT NULL;
