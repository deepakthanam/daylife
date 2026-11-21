#!/usr/bin/env bash
# Day In Life - Firebase / Google Cloud setup. Run in Google Cloud Shell. Safe to re-run.
# Creates: enabled APIs, Firebase on the project, a Firebase Web App, Firestore (default) DB,
# an App Check debug token (dev only). Prints the values for .env.development.local.
# Steps that have no public CLI/API (AI Logic "Get started", Google sign-in provider,
# Chrome-extension OAuth client) are printed at the end as console steps.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-fbailogic26vrt-3030}"
FIRESTORE_LOCATION="${FIRESTORE_LOCATION:-nam5}"   # e.g. eur3 for Europe. Cannot be changed later.
APP_NAME="DAYLIFE"
FB="https://firebase.googleapis.com/v1beta1"

gcloud config set project "$PROJECT_ID" >/dev/null
TOKEN="$(gcloud auth print-access-token)"
api() { # METHOD URL [JSON] -> JSON body on stdout; non-JSON responses are wrapped as {"error":{...}}
  local body
  body="$(curl -sS -X "$1" "$2" -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $PROJECT_ID" \
    -H "Content-Type: application/json" ${3:+-d "$3"})" || body=""
  if jq -e . >/dev/null 2>&1 <<<"$body"; then echo "$body"
  else jq -n --arg m "$(head -c 300 <<<"$body")" --arg u "$2" '{error:{message:("Non-JSON response from " + $u + ": " + $m)}}'
  fi
}
die_on_error() { # JSON -> exits with the API's message if it is an error
  if jq -e '.error' >/dev/null <<<"$1"; then echo "ERROR: $(jq -r '.error.message // .error' <<<"$1")" >&2; exit 1; fi
}
wait_op() { # poll a Firebase Management long-running operation
  local r
  [ -n "${1:-}" ] && [ "$1" != "null" ] || { echo "ERROR: no operation name returned" >&2; exit 1; }
  for _ in $(seq 1 40); do
    r="$(api GET "$FB/$1")"; die_on_error "$r"
    if [ "$(jq -r '.done // false' <<<"$r")" = "true" ]; then die_on_error "$r"; echo "$r"; return 0; fi
    sleep 3
  done
  echo "Timed out waiting for $1" >&2; return 1
}

echo "== 1/5 Enabling APIs"
gcloud services enable \
  firebase.googleapis.com firebasevertexai.googleapis.com generativelanguage.googleapis.com \
  firebaseappcheck.googleapis.com firestore.googleapis.com \
  identitytoolkit.googleapis.com securetoken.googleapis.com firebaseinstallations.googleapis.com \
  firebaseremoteconfig.googleapis.com firebaseremoteconfigrealtime.googleapis.com \
  gmail.googleapis.com calendar-json.googleapis.com tasks.googleapis.com apikeys.googleapis.com

echo "== 2/5 Firebase on the project"
PROJ="$(api GET "$FB/projects/$PROJECT_ID")"
if jq -e '.projectId' >/dev/null <<<"$PROJ"; then
  echo "Already a Firebase project."
else
  echo "Not yet a Firebase project ($(jq -r '.error.message // "unknown"' <<<"$PROJ")). Adding Firebase..."
  RES="$(api POST "$FB/projects/$PROJECT_ID:addFirebase" '{}')"
  if jq -e '.error.status == "ALREADY_EXISTS"' >/dev/null <<<"$RES"; then echo "Already a Firebase project."
  else die_on_error "$RES"; wait_op "$(jq -r '.name' <<<"$RES")" >/dev/null && echo "Firebase added."
  fi
fi

echo "== 3/5 Firebase Web App"
APPS="$(api GET "$FB/projects/$PROJECT_ID/webApps")"; die_on_error "$APPS"
APP_ID="$(jq -r --arg n "$APP_NAME" '[.apps[]? | select(.displayName==$n and .state=="ACTIVE")][0].appId // empty' <<<"$APPS")"
if [ -z "$APP_ID" ]; then
  RES="$(api POST "$FB/projects/$PROJECT_ID/webApps" "{\"displayName\":\"$APP_NAME\"}")"; die_on_error "$RES"
  APP_ID="$(wait_op "$(jq -r '.name' <<<"$RES")" | jq -r '.response.appId')"
fi
echo "App ID: $APP_ID"
CFG="$(api GET "$FB/projects/$PROJECT_ID/webApps/$APP_ID/config")"; die_on_error "$CFG"

echo "== 4/5 Firestore (default) database"
if gcloud firestore databases describe --database='(default)' >/dev/null 2>&1; then
  echo "Firestore already exists."
else
  gcloud firestore databases create --database='(default)' --location="$FIRESTORE_LOCATION" --type=firestore-native
fi

echo "== 5/5 App Check debug token (development builds only)"
TOKEN_FILE="$HOME/.daylife-appcheck-debug-token"
if [ -s "$TOKEN_FILE" ]; then
  DEBUG_TOKEN="$(cat "$TOKEN_FILE")"; echo "Reusing existing token."
else
  DEBUG_TOKEN="$(cat /proc/sys/kernel/random/uuid)"
  RES="$(api POST "https://firebaseappcheck.googleapis.com/v1/projects/$PROJECT_ID/apps/$APP_ID/debugTokens" \
    "{\"displayName\":\"daylife-dev\",\"token\":\"$DEBUG_TOKEN\"}")"
  if jq -e '.name' >/dev/null <<<"$RES"; then
    (umask 077; echo "$DEBUG_TOKEN" > "$TOKEN_FILE"); echo "Registered."
  else
    echo "Could not register debug token: $(jq -r '.error.message' <<<"$RES")" >&2; DEBUG_TOKEN=""
  fi
fi

ENV_OUT="$HOME/daylife.env.development.local"
jq -r --arg tok "$DEBUG_TOKEN" '
  "VITE_FIREBASE_API_KEY=\(.apiKey)",
  "VITE_FIREBASE_AUTH_DOMAIN=\(.authDomain // "")",
  "VITE_FIREBASE_PROJECT_ID=\(.projectId)",
  "VITE_FIREBASE_STORAGE_BUCKET=\(.storageBucket // "")",
  "VITE_FIREBASE_MESSAGING_SENDER_ID=\(.messagingSenderId // "")",
  "VITE_FIREBASE_APP_ID=\(.appId)",
  "VITE_AI_BACKEND=googleai",
  "VITE_AI_AGENT_PLATFORM_LOCATION=us-central1",
  "VITE_AI_CLOUD_MODEL=gemini-3.5-flash-lite",
  "VITE_GOOGLE_OAUTH_CLIENT_ID=",
  "VITE_EXTENSION_PUBLIC_KEY=",
  "VITE_APPCHECK_DEBUG_TOKEN=\($tok)"' <<<"$CFG" > "$ENV_OUT"
chmod 600 "$ENV_OUT"

cat <<EOF

================ .env.development.local (also saved to $ENV_OUT) ================
$(cat "$ENV_OUT")
==================================================================================
Copy this into the repo as .env.development.local (git-ignored). NEVER commit the debug token.

Remaining console steps (no public CLI for these):
 1. https://console.firebase.google.com/project/$PROJECT_ID/ailogic
    -> Get started -> Gemini Developer API. Firebase keeps the Gemini key server-side;
       do NOT put a Gemini API key in the extension.
 2. https://console.firebase.google.com/project/$PROJECT_ID/authentication/providers
    -> Get started -> Google -> Enable -> Save.
 3. Chrome-extension OAuth client (needed for Sign in + Gmail/Calendar/Tasks):
    a) locally: node scripts/gen-extension-key.mjs  -> public key + extension ID
    b) https://console.cloud.google.com/auth/overview?project=$PROJECT_ID
       Branding + Audience (External, Testing, add yourself as a test user)
    c) Clients -> Create client -> Chrome extension -> Item ID = the extension ID
    d) put the client ID and public key in .env.development.local
 4. Optional, after cloud AI works: App Check -> APIs -> Firebase AI Logic -> Enforce.
EOF
