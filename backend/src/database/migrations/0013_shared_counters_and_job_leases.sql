-- Shared state for more than one API instance (ADR-0040): counters behind the sign-in throttles and
-- the auth rate limit, and one lease row per periodic job. New tables only; nothing existing changes.
CREATE TABLE `job_leases` (
	`name` varchar(64) NOT NULL,
	`holder` varchar(64) NOT NULL,
	`leased_until` datetime(3) NOT NULL,
	`last_started_at` datetime(3) NOT NULL,
	`last_finished_at` datetime(3) NOT NULL,
	CONSTRAINT `job_leases_name` PRIMARY KEY(`name`)
);
--> statement-breakpoint
CREATE TABLE `shared_counters` (
	`bucket` varchar(40) NOT NULL,
	`counter_key` char(64) NOT NULL,
	`hits` int unsigned NOT NULL,
	`reset_at` datetime(3) NOT NULL,
	`strikes` int unsigned NOT NULL DEFAULT 0,
	`strikes_forget_at` datetime(3) NOT NULL,
	CONSTRAINT `shared_counters_bucket_counter_key_pk` PRIMARY KEY(`bucket`,`counter_key`)
);
--> statement-breakpoint
CREATE INDEX `shared_counters_forget_at_idx` ON `shared_counters` (`strikes_forget_at`);