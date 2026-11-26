#!/bin/bash
# Security check for the read-only note route. Run with the app up and FELIX_DIR set. Prints PASS/FAIL per case.
B=${1:-http://127.0.0.1:3000}
t() { c=$(curl -s -o /dev/null -w "%{http_code}" "${@:2}"); [ "$c" = "$1" ] && echo "PASS $c ${*: -1}" || echo "FAIL got $c want $1: ${*: -1}"; }
t 200 "$B/api/knowledge/note?path=people/me.md"
t 404 "$B/api/knowledge/note?path=../.env"
t 404 "$B/api/knowledge/note?path=../CLAUDE.md"
t 404 "$B/api/knowledge/note?path=swify/memory/../../CLAUDE.md"
t 404 "$B/api/knowledge/note?path=..%2F..%2Fetc%2Fpasswd"
t 404 "$B/api/knowledge/note?path="
t 403 -H "Host: evil.com" "$B/api/knowledge/graph"
