#!/bin/sh
# Creates the two AXOR database users the first time the MariaDB volume is initialised.
# NOT run by the reviewer; test before use. Mounted by docker-compose.example.yml; on a plain
# server, run the same statements once as root.
#
#   axor_app      what the API signs in as: rows only. It cannot create, alter or drop a table,
#                 so a flaw in the API cannot change the schema or read other databases.
#   axor_migrate  used only while running migrations: may change tables in this one database.
set -eu
: "${DB_APP_PASSWORD:?DB_APP_PASSWORD is required}"
: "${DB_MIGRATE_PASSWORD:?DB_MIGRATE_PASSWORD is required}"
: "${MARIADB_ROOT_PASSWORD:?MARIADB_ROOT_PASSWORD is required}"
DB="${MARIADB_DATABASE:-axor}"

# Passwords are passed as session variables, never pasted into the SQL text.
mariadb --protocol=socket -uroot -p"${MARIADB_ROOT_PASSWORD}" <<SQL
SET @app = '$(printf '%s' "$DB_APP_PASSWORD" | sed "s/'/''/g")';
SET @mig = '$(printf '%s' "$DB_MIGRATE_PASSWORD" | sed "s/'/''/g")';
EXECUTE IMMEDIATE CONCAT('CREATE USER IF NOT EXISTS ''axor_app''@''%'' IDENTIFIED BY ', QUOTE(@app));
EXECUTE IMMEDIATE CONCAT('CREATE USER IF NOT EXISTS ''axor_migrate''@''%'' IDENTIFIED BY ', QUOTE(@mig));
GRANT SELECT, INSERT, UPDATE, DELETE ON \`${DB}\`.* TO 'axor_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES ON \`${DB}\`.* TO 'axor_migrate'@'%';
FLUSH PRIVILEGES;
SQL
