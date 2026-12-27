-- ADR-0066: company requests with their messages, platform announcements, and when a person last
-- opened their notifications. New tables and one nullable column, so the previous app version does not
-- notice them. Invitations reuse `auth_tokens` (a new purpose value, no schema change).
CREATE TABLE `announcements` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36),
	`level` varchar(20) NOT NULL,
	`title` varchar(120) NOT NULL,
	`body` varchar(1000) NOT NULL,
	`created_by` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`ends_at` datetime(3),
	CONSTRAINT `announcements_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `support_messages` (
	`id` char(36) NOT NULL,
	`ticket_id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`author_id` char(36) NOT NULL,
	`side` varchar(20) NOT NULL,
	`body` varchar(4000) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `support_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `support_tickets` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`opened_by` char(36) NOT NULL,
	`kind` varchar(20) NOT NULL,
	`subject` varchar(150) NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'open',
	`last_message_at` datetime(3) NOT NULL,
	`last_message_side` varchar(20) NOT NULL,
	`message_count` int unsigned NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `support_tickets_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `users` ADD `notifications_seen_at` datetime(3);--> statement-breakpoint
ALTER TABLE `announcements` ADD CONSTRAINT `announcements_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_messages` ADD CONSTRAINT `support_messages_ticket_id_support_tickets_id_fk` FOREIGN KEY (`ticket_id`) REFERENCES `support_tickets`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_messages` ADD CONSTRAINT `support_messages_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_messages` ADD CONSTRAINT `support_messages_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_tickets` ADD CONSTRAINT `support_tickets_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_tickets` ADD CONSTRAINT `support_tickets_opened_by_users_id_fk` FOREIGN KEY (`opened_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `announcements_tenant_created_idx` ON `announcements` (`tenant_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `announcements_created_idx` ON `announcements` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `support_messages_ticket_idx` ON `support_messages` (`ticket_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `support_tickets_tenant_last_idx` ON `support_tickets` (`tenant_id`,`last_message_at`,`id`);--> statement-breakpoint
CREATE INDEX `support_tickets_tenant_status_idx` ON `support_tickets` (`tenant_id`,`status`,`last_message_at`,`id`);--> statement-breakpoint
CREATE INDEX `support_tickets_status_last_idx` ON `support_tickets` (`status`,`last_message_at`,`id`);--> statement-breakpoint
CREATE INDEX `support_tickets_last_idx` ON `support_tickets` (`last_message_at`,`id`);