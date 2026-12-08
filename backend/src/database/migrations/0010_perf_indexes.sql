-- destructive-approved: only drops refresh_sessions_user_id_idx and refresh_sessions_family_id_idx, each a strict prefix of a new index created above it (the user_id foreign key keeps an index); no data is touched.
-- Performance review indexes (ADR-0035). The new indexes are created first so the foreign key on refresh_sessions.user_id always has an index.
CREATE INDEX `refresh_sessions_user_live_idx` ON `refresh_sessions` (`user_id`,`revoked_at`,`expires_at`);--> statement-breakpoint
CREATE INDEX `refresh_sessions_family_live_idx` ON `refresh_sessions` (`family_id`,`revoked_at`,`created_at`);--> statement-breakpoint
CREATE INDEX `tenants_name_idx` ON `tenants` (`name`,`id`);--> statement-breakpoint
DROP INDEX `refresh_sessions_user_id_idx` ON `refresh_sessions`;--> statement-breakpoint
DROP INDEX `refresh_sessions_family_id_idx` ON `refresh_sessions`;
