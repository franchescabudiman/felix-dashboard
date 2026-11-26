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
# Phase 3: write routes need POST + JSON + same origin; reads stay loopback-only.
O="Origin: ${B}"; J="Content-Type: application/json"
t 403 -H "Host: evil.com" "$B/api/approvals"
t 403 -H "Host: evil.com" "$B/api/watch"
t 403 -X POST -H "$J" -d '{"id":"x","decision":"approved"}' "$B/api/approvals/decide"
t 403 -X POST -H "$J" -H "Origin: http://evil.com" -d '{"id":"x","decision":"approved"}' "$B/api/approvals/decide"
t 403 -X POST -H "Content-Type: text/plain" -H "$O" -d '{"id":"x","decision":"approved"}' "$B/api/approvals/decide"
t 403 -X POST -H "$J" -H "$O" -H "Sec-Fetch-Site: cross-site" -d '{"message":"hi","conversationId":"c"}' "$B/api/agent/ask"
t 403 -X POST -H "$J" -d '{"url":"https://x"}' "$B/api/calendar/link"
t 403 -X POST -H "$J" -d '{"name":"a","prompt":"b","schedule":"daily 07:00"}' "$B/api/schedules"
t 405 "$B/api/approvals/decide"
t 400 -X POST -H "$J" -H "$O" -d '{"id":"../../etc","decision":"approved"}' "$B/api/approvals/decide"
t 400 -X POST -H "$J" -H "$O" -d '{"id":"B-x","decision":"maybe"}' "$B/api/approvals/decide"
t 404 -X POST -H "$J" -H "$O" -d '{"id":"B-nope","decision":"approved"}' "$B/api/approvals/decide"
t 400 "$B/api/approvals/details?id=..%2F..%2Fetc"
t 400 -X POST -H "$J" -H "$O" -d '{"name":"a","prompt":"b","schedule":"* * * * *"}' "$B/api/schedules"
t 400 -X POST -H "$J" -H "$O" -d '{"url":"file:///etc/passwd"}' "$B/api/calendar/link"
t 400 -X POST -H "$J" -H "$O" -d 'not json' "$B/api/agent/ask"
