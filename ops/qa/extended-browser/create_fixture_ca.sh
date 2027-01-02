#!/usr/bin/env bash
# One disposable CA for this CI job's loopback HTTPS fixture. No account certs.
set -euo pipefail
umask 077
out=${1:?ephemeral TLS directory required}
mkdir -p "$out"
if [[ -e "$out/root.key" || -e "$out/root.crt" || -e "$out/leaf.key" || -e "$out/leaf.crt" ]]; then
  echo 'Refusing to overwrite existing fixture TLS credentials' >&2; exit 2
fi
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 1 \
  -subj '/CN=Horizon CI Ephemeral Loopback Root' \
  -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' \
  -addext 'keyUsage=critical,keyCertSign,cRLSign' \
  -keyout "$out/root.key" -out "$out/root.crt" 2>"$out/keygen.log"
openssl req -new -newkey rsa:2048 -nodes -sha256 \
  -subj '/CN=127.0.0.1' -keyout "$out/leaf.key" -out "$out/leaf.csr" 2>>"$out/keygen.log"
cat > "$out/leaf.ext" <<'EXT'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:127.0.0.1
EXT
openssl x509 -req -sha256 -days 1 -in "$out/leaf.csr" -CA "$out/root.crt" -CAkey "$out/root.key" -CAcreateserial -out "$out/leaf.crt" -extfile "$out/leaf.ext" 2>>"$out/keygen.log"
openssl verify -CAfile "$out/root.crt" -verify_ip 127.0.0.1 "$out/leaf.crt"
# Root private key is no longer needed; never copy any private key to the trust store/artifact.
rm -f "$out/root.key" "$out/leaf.csr" "$out/root.srl" "$out/leaf.ext" "$out/keygen.log"
