#!/bin/sh
# A hosted disk may belong to root. Take it over while we still can, then run the app as the ordinary "node" user.
set -e
if [ "$(id -u)" = 0 ]; then
  chown -R node:node "$(dirname "$DB_PATH")"
  exec setpriv --reuid=node --regid=node --init-groups node src/server.ts
fi
exec node src/server.ts
