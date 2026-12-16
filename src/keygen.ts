/**
 * Prints a new VI_KEYRING value (X25519 + ML-KEM-768 private keys). Put it in .env or your
 * secret store. Keep it safe: whoever has it and the data file can read the stored keys.
 * Replacing it makes every stored key unreadable; members then have to /connect again.
 */
import { generateKeyring } from "./account/seal.js";

const { keyring, value } = generateKeyring();
process.stdout.write(`VI_KEYRING=${value}\n`);
process.stderr.write(`Keyring ${keyring.id} generated. Store it as a secret; do not commit it.\n`);
