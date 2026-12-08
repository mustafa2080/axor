-- Company search by word (ADR-0035). Drizzle cannot declare a FULLTEXT index, so this migration is
-- written by hand and the index is asserted by query-plans.integration.test.ts.
-- The first FULLTEXT index on an InnoDB table rebuilds the table once (it adds a hidden FTS_DOC_ID column).
CREATE FULLTEXT INDEX `tenants_name_ft` ON `tenants` (`name`);
