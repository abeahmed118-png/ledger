#!/usr/bin/env node
// Locks a Ledger data file with a passphrase so it can sit on the public site.
// Usage: node tools/lock-data.mjs <data.json> [output, default: data.vault next to index.html]
// Uses PBKDF2-SHA256 (600,000 rounds) and AES-256-GCM, the same as the app's unlock screen.
import { readFileSync, writeFileSync } from 'node:fs';
import { pbkdf2Sync, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import readline from 'node:readline';

const ITER = 600000;
const here = path.dirname(fileURLToPath(import.meta.url));
const input = process.argv[2];
const output = process.argv[3] || path.join(here, '..', 'data.vault');
if (!input) { console.error('Usage: node tools/lock-data.mjs <data.json> [output]'); process.exit(1); }

const normPass = (p) => String(p).normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

function askHidden(prompt) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.startsWith(prompt)) rl.output.write(prompt); };
    rl.question(prompt, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

const raw = readFileSync(input, 'utf8');
const data = JSON.parse(raw);
if (!Array.isArray(data.transactions) || !Array.isArray(data.categories)) { console.error('That is not a Ledger data file.'); process.exit(1); }
console.log(`Locking ${data.transactions.length} transactions and ${(data.recurring || []).length} bills and income items.`);
console.log('Pick 4 or 5 random words, like "maple tiger cloud ribbon seven". Typing stays hidden.\n');

const p1 = normPass(await askHidden('Passphrase: '));
if (p1.length < 16 || p1.split(' ').length < 3) {
  console.error('Too short. Use at least 3 words and 16 characters. Nothing was saved.');
  process.exit(1);
}
const p2 = normPass(await askHidden('Type it again: '));
if (p1 !== p2) { console.error('The two didn\'t match. Nothing was saved.'); process.exit(1); }

const salt = randomBytes(16);
const iv = randomBytes(12);
const key = pbkdf2Sync(Buffer.from(p1, 'utf8'), salt, ITER, 32, 'sha256');
const cipher = createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final(), cipher.getAuthTag()]);

// Self-check: decrypt what we just made before writing it.
const d = createDecipheriv('aes-256-gcm', pbkdf2Sync(Buffer.from(p2, 'utf8'), salt, ITER, 32, 'sha256'), iv);
d.setAuthTag(ct.subarray(ct.length - 16));
const back = JSON.parse(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]).toString('utf8'));
if (back.transactions.length !== data.transactions.length) { console.error('Self-check failed. Nothing was saved.'); process.exit(1); }

writeFileSync(output, JSON.stringify({ v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: salt.toString('base64'), iv: iv.toString('base64'), ct: ct.toString('base64') }));
console.log(`\nDone. Locked file saved to ${path.relative(process.cwd(), output) || output}`);
console.log('Keep your passphrase somewhere safe, like your phone\'s password manager. It can\'t be recovered.');
