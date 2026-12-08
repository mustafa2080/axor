-- Round 5 (ADR-0047, ADR-0049, ADR-0051): company contact fields and the staff note (all nullable, so the
-- previous app version does not notice them), the marker table for renewal reminders, and three
-- indexes for the renewals list, the company timeline and "last seen". Expand-only: nothing existing changes.
CREATE TABLE `renewal_reminders` (
	`id` char(36) NOT NULL,
	`subscription_id` char(36) NOT NULL,
	`lead_days` int unsigned NOT NULL,
	`period_end` datetime(3) NOT NULL,
	`sent_at` datetime(3) NOT NULL,
	CONSTRAINT `renewal_reminders_id` PRIMARY KEY(`id`),
	CONSTRAINT `renewal_reminders_once_uq` UNIQUE(`subscription_id`,`lead_days`,`period_end`)
);
--> statement-breakpoint
ALTER TABLE `tenants` ADD `contact_email` varchar(320);--> statement-breakpoint
ALTER TABLE `tenants` ADD `contact_phone` varchar(32);--> statement-breakpoint
ALTER TABLE `tenants` ADD `city` varchar(100);--> statement-breakpoint
ALTER TABLE `tenants` ADD `address` varchar(300);--> statement-breakpoint
ALTER TABLE `tenants` ADD `commercial_registration_no` varchar(50);--> statement-breakpoint
ALTER TABLE `tenants` ADD `staff_note` varchar(2000);--> statement-breakpoint
ALTER TABLE `renewal_reminders` ADD CONSTRAINT `renewal_reminders_subscription_id_subscriptions_id_fk` FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `renewal_reminders_sent_at_idx` ON `renewal_reminders` (`sent_at`);--> statement-breakpoint
CREATE INDEX `refresh_sessions_user_created_idx` ON `refresh_sessions` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `subscription_events_tenant_created_idx` ON `subscription_events` (`tenant_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `subscriptions_period_end_idx` ON `subscriptions` (`current_period_end`,`id`,`status`,`product_id`);
