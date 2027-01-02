#!/bin/sh
# Checks database.rules.json against the real Firebase project in config.js with throwaway accounts.
cd "$(dirname "$0")/.." || exit 1
K=$(sed -n "s/.*apiKey: '\([^']*\)'.*/\1/p" config.js); D=$(sed -n "s/.*databaseURL: '\([^']*\)'.*/\1/p" config.js); D=${D%/}
[ -n "$K" ] && [ -n "$D" ] || { echo "config.js is empty"; exit 1; }
IT=https://identitytoolkit.googleapis.com/v1/accounts
new() { curl -s -m 15 -H 'Content-Type: application/json' -d '{"returnSecureToken":true}' "$IT:signUp?key=$K" | tr -d '\n '; }
pick() { printf %s "$1" | sed -n "s/.*\"$2\":\"\([^\"]*\)\".*/\1/p"; }
A=$(new); B=$(new); TA=$(pick "$A" idToken); TB=$(pick "$B" idToken); UA=$(pick "$A" localId); UB=$(pick "$B" localId)
[ -n "$TA" ] && [ -n "$TB" ] || { echo "Anonymous sign-in failed: $A"; exit 1; }
G=$(LC_ALL=C tr -dc 'A-HJ-NP-Z2-9' < /dev/urandom | head -c 8); fail=0
t() { # name, expected status, method, path, token, body
  if [ -n "$6" ]; then s=$(curl -s -m 15 -o /dev/null -w '%{http_code}' -X "$3" -d "$6" "$D/groups/$4.json?auth=$5"); else s=$(curl -s -m 15 -o /dev/null -w '%{http_code}' -X "$3" "$D/groups/$4.json?auth=$5"); fi
  [ "$s" = "$2" ] && echo "ok   $1" || { echo "FAIL $1: got $s, expected $2"; fail=1; }
}
t "no access without sign-in"        401 GET   "$G/members" ""
t "cannot list groups"               401 GET   "" "$TA"
t "no member before creation"        401 PUT   "$G/members/$UA" "$TA" '"Anna"'
t "bad group code refused"           401 PUT   "kurz/created" "$TA" '{".sv":"timestamp"}'
t "create group"                     200 PUT   "$G/created" "$TA" '{".sv":"timestamp"}'
t "cannot create twice"              401 PUT   "$G/created" "$TB" '{".sv":"timestamp"}'
t "cannot delete group"              401 DELETE "$G" "$TA"
t "join"                             200 PUT   "$G/members/$UA" "$TA" '"Anna"'
t "cannot rename somebody else"      401 PUT   "$G/members/$UA" "$TB" '"X"'
t "entry only as member"             401 PUT   "$G/days/d1/$UB" "$TB" '{"s":3,"t":1}'
t "second member joins"              200 PUT   "$G/members/$UB" "$TB" '"Ben"'
t "upload like the app"              200 PATCH "$G" "$TA" "{\"days/d1/$UA\":{\"s\":4,\"n\":\"Hallo\",\"h\":true,\"t\":1},\"days/d50/$UA\":{\"s\":null,\"n\":null,\"h\":true,\"t\":1}}"
t "hidden before own rating"         401 GET   "$G/days/d1" "$TB"
t "hidden single entry"              401 GET   "$G/days/d1/$UA" "$TB"
t "note without stars"               200 PUT   "$G/days/d1/$UB" "$TB" '{"n":"x","h":false,"t":1}'
t "still hidden without stars"       401 GET   "$G/days/d1" "$TB"
t "six stars refused"                401 PUT   "$G/days/d1/$UB" "$TB" '{"s":6,"t":1}'
t "day 51 refused"                   401 PUT   "$G/days/d51/$UB" "$TB" '{"s":5,"t":1}'
t "unknown field refused"            401 PUT   "$G/days/d1/$UB" "$TB" '{"s":5,"t":1,"x":1}'
t "own rating"                       200 PUT   "$G/days/d1/$UB" "$TB" '{"s":5,"h":true,"t":1}'
t "visible after own rating"         200 GET   "$G/days/d1" "$TB"
t "cannot change others' entry"      401 PUT   "$G/days/d1/$UA" "$TB" '{"s":1,"t":2}'
t "heard mark hidden from strangers"    401 GET   "$G/heard/d1" ""
t "set own heard mark"               200 PUT   "$G/heard/d2/$UA" "$TA" "true"
t "heard mark visible without rating" 200 GET  "$G/heard/d2" "$TB"
t "cannot set others' heard mark"    401 PUT   "$G/heard/d2/$UA" "$TB" "true"
t "only true allowed"                401 PUT   "$G/heard/d2/$UB" "$TB" "5"
L=$(head -c 5000 /dev/zero | tr "\0" x)
t "long note accepted"               200 PUT   "$G/days/d1/$UB" "$TB" "{\"s\":5,\"n\":\"$L\",\"t\":1}"
t "overlong note refused"            401 PUT   "$G/days/d1/$UB" "$TB" "{\"s\":5,\"n\":\"$L$L\",\"t\":1}"
t "leave (A)"                        200 PATCH "$G" "$TA" "{\"members/$UA\":null,\"heard/d2/$UA\":null,\"days/d1/$UA\":null,\"days/d50/$UA\":null}"
t "leave (B)"                        200 PATCH "$G" "$TB" "{\"members/$UB\":null,\"days/d1/$UB\":null}"
for T in "$TA" "$TB"; do curl -s -m 15 -o /dev/null -H 'Content-Type: application/json' -d "{\"idToken\":\"$T\"}" "$IT:delete?key=$K"; done
[ $fail = 0 ] && echo "All rules work. (Empty test group $G remains.)"; exit $fail
