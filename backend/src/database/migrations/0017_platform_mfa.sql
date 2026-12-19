CREATE TABLE `user_mfa` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`sealed_secret` varchar(255) NOT NULL,
	`confirmed_at` datetime(3),
	`last_used_step` int,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `user_mfa_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_mfa_user_uq` UNIQUE(`user_id`)
);
--> statement-breakpoint
CREATE TABLE `user_recovery_codes` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`code_hash` char(64) NOT NULL,
	`used_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `user_recovery_codes_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_recovery_codes_user_hash_uq` UNIQUE(`user_id`,`code_hash`)
);
--> statement-breakpoint
ALTER TABLE `user_mfa` ADD CONSTRAINT `user_mfa_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_recovery_codes` ADD CONSTRAINT `user_recovery_codes_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `user_recovery_codes_user_idx` ON `user_recovery_codes` (`user_id`,`used_at`);