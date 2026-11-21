// Generates an RSA key pair for a stable unpacked-extension ID.
// Prints the PUBLIC key (for VITE_EXTENSION_PUBLIC_KEY) and the derived extension ID.
// The private key is written to ./extension-key.pem (git-ignored). Never commit it.
import { generateKeyPairSync, createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const der = publicKey.export({ type: 'spki', format: 'der' });
writeFileSync('extension-key.pem', privateKey.export({ type: 'pkcs8', format: 'pem' }));
const id = [...createHash('sha256').update(der).digest('hex').slice(0, 32)]
  .map((h) => String.fromCharCode('a'.charCodeAt(0) + parseInt(h, 16))).join('');
console.log('VITE_EXTENSION_PUBLIC_KEY=' + der.toString('base64'));
console.log('Extension ID: ' + id);
