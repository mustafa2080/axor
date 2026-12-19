-- ADR-0063: one-time codes that open a linked system (CAPRINA first). A new table only, so the
-- previous app version does not notice it. Only the SHA-256 of each code is stored.
CREATE TABLE `system_sign_in_codes` (
	`id` char(36) NOT NULL,
	`code_hash` char(64) NOT NULL,
	`user_id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`product_id` char(36) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`used_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `system_sign_in_codes_id` PRIMARY KEY(`id`),
	CONSTRAINT `system_sign_in_codes_code_hash_uq` UNIQUE(`code_hash`)
);
--> statement-breakpoint
ALTER TABLE `system_sign_in_codes` ADD CONSTRAINT `system_sign_in_codes_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `system_sign_in_codes` ADD CONSTRAINT `system_sign_in_codes_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `system_sign_in_codes` ADD CONSTRAINT `system_sign_in_codes_product_id_products_id_fk` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `system_sign_in_codes_expires_at_idx` ON `system_sign_in_codes` (`expires_at`);