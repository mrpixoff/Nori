#!/bin/bash
# Ensure a persistent local code-signing identity exists before building.
# Reusing one identity keeps macOS TCC permissions (mic, accessibility, screen
# recording) across rebuilds of /Applications/Nori.app.
set -euo pipefail

IDENTITY="Nori Local Sign"
KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"

if security find-identity -v -p codesigning 2>/dev/null | grep -q "\"$IDENTITY\""; then
  echo "[signing] using existing identity: $IDENTITY"
  exit 0
fi

echo "[signing] creating persistent identity: $IDENTITY"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/nori-sign.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

cat > "$TMP/openssl.cnf" <<'EOF'
[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=Nori Local Sign
O=Nori
[ext]
basicConstraints=critical,CA:false
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
subjectKeyIdentifier=hash
EOF

/usr/bin/openssl req -new -newkey rsa:2048 -nodes -x509 -days 3650 \
  -config "$TMP/openssl.cnf" -keyout "$TMP/key.pem" -out "$TMP/cert.pem" >/dev/null 2>&1
/usr/bin/openssl pkcs12 -export -out "$TMP/identity.p12" \
  -inkey "$TMP/key.pem" -in "$TMP/cert.pem" \
  -passout pass:nori -name "$IDENTITY" >/dev/null 2>&1

security import "$TMP/identity.p12" -k "$KEYCHAIN" -P nori \
  -T /usr/bin/codesign -T /usr/bin/security -T /usr/bin/productsign >/dev/null

# Trust the self-signed cert for code signing on this Mac.
security add-trusted-cert -r trustRoot -k "$KEYCHAIN" "$TMP/cert.pem"

if ! security find-identity -v -p codesigning 2>/dev/null | grep -q "\"$IDENTITY\""; then
  echo "[signing] error: identity was imported but is not valid for code signing" >&2
  exit 1
fi
echo "[signing] identity ready: $IDENTITY"
