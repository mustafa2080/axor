-- ADR-0048: a staff account created by a platform owner must set its own password before it can do
-- anything else. Expand-only: NOT NULL with a DEFAULT, so the previous app version (which does not
-- know the column) keeps inserting users, and every existing account starts as false.
ALTER TABLE `users` ADD `must_change_password` boolean DEFAULT false NOT NULL;
