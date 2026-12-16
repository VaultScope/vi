/**
 * Encryption at rest for members' VaultScope API keys.
 *
 * Hybrid post-quantum scheme: every record gets a fresh AES-256-GCM key derived from two
 * shared secrets, one from ML-KEM-768 (NIST FIPS 203, quantum-safe) and one from an
 * ephemeral X25519 exchange (elliptic curve). An attacker has to break both to read a key.
 * The combiner binds both ciphertexts and both public keys (like X-Wing), and the AES-GCM
 * associated data binds the record to its Discord user, so a sealed key copied to another
 * user's row does not decrypt.
 *
 * Record format: `vi1.<keyId>.<x25519 ephemeral pub>.<ml-kem ciphertext>.<nonce>.<ciphertext+tag>`
 * (base64url parts). `keyId` names the keyring that sealed it, so a wrong keyring fails clearly.
 */
import {
    createCipheriv,
    createDecipheriv,
    createHash,
    createPrivateKey,
    createPublicKey,
    decapsulate,
    diffieHellman,
    encapsulate,
    generateKeyPairSync,
    hkdfSync,
    randomBytes,
    type KeyObject,
} from "node:crypto";

const VERSION = "vi1";
const LABEL = Buffer.from("VaultScope Vi api-key seal v1");
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export class SealError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "SealError";
    }
}

export interface Keyring {
    /** Short fingerprint of both public keys; stored in every record. */
    readonly id: string;
    readonly x25519Private: KeyObject;
    readonly x25519Public: KeyObject;
    /** Raw 32-byte X25519 public key. */
    readonly x25519PublicRaw: Buffer;
    readonly mlkemPrivate: KeyObject;
    readonly mlkemPublic: KeyObject;
}

const b64 = (b: Buffer): string => b.toString("base64url");
const unb64 = (s: string): Buffer => Buffer.from(s, "base64url");

function rawX25519(pub: KeyObject): Buffer {
    const x = pub.export({ format: "jwk" }).x;
    if (!x) throw new SealError("X25519 public key has no raw form");
    return unb64(x);
}

function x25519FromRaw(raw: Buffer): KeyObject {
    if (raw.length !== 32) throw new SealError("bad X25519 public key length");
    return createPublicKey({ key: { kty: "OKP", crv: "X25519", x: b64(raw) }, format: "jwk" });
}

function buildKeyring(x25519Private: KeyObject, mlkemPrivate: KeyObject): Keyring {
    if (x25519Private.asymmetricKeyType !== "x25519") throw new SealError("first keyring part is not an X25519 key");
    if (mlkemPrivate.asymmetricKeyType !== "ml-kem-768") throw new SealError("second keyring part is not an ML-KEM-768 key");
    const x25519Public = createPublicKey(x25519Private);
    const mlkemPublic = createPublicKey(mlkemPrivate);
    const x25519PublicRaw = rawX25519(x25519Public);
    const id = createHash("sha256")
        .update(x25519PublicRaw)
        .update(mlkemPublic.export({ format: "der", type: "spki" }))
        .digest()
        .subarray(0, 8)
        .toString("hex");
    return { id, x25519Private, x25519Public, x25519PublicRaw, mlkemPrivate, mlkemPublic };
}

/** Parses `VI_KEYRING` (`v1.<x25519 pkcs8>.<ml-kem-768 pkcs8>`, base64url DER). */
export function parseKeyring(value: string): Keyring {
    const parts = value.trim().split(".");
    if (parts.length !== 3 || parts[0] !== "v1") throw new SealError("VI_KEYRING must look like v1.<x25519>.<ml-kem-768>");
    try {
        const x = createPrivateKey({ key: unb64(parts[1]!), format: "der", type: "pkcs8" });
        const k = createPrivateKey({ key: unb64(parts[2]!), format: "der", type: "pkcs8" });
        return buildKeyring(x, k);
    } catch (error) {
        if (error instanceof SealError) throw error;
        throw new SealError("VI_KEYRING could not be read");
    }
}

/** A new keyring and its `VI_KEYRING` value (used by `npm run keygen` and tests). */
export function generateKeyring(): { keyring: Keyring; value: string } {
    const x = generateKeyPairSync("x25519").privateKey;
    const k = generateKeyPairSync("ml-kem-768").privateKey;
    const value = ["v1", b64(x.export({ format: "der", type: "pkcs8" })), b64(k.export({ format: "der", type: "pkcs8" }))].join(".");
    return { keyring: buildKeyring(x, k), value };
}

/** Combines both shared secrets into one AES-256 key, binding both ciphertexts and public keys. */
function deriveKey(mlkemSecret: Buffer, x25519Secret: Buffer, mlkemCiphertext: Buffer, ephemeralPub: Buffer, ring: Keyring): Buffer {
    const salt = createHash("sha256").update(mlkemCiphertext).update(ephemeralPub).update(ring.x25519PublicRaw).digest();
    return Buffer.from(hkdfSync("sha256", Buffer.concat([mlkemSecret, x25519Secret]), salt, LABEL, 32));
}

function aad(subject: string): Buffer {
    return Buffer.from(`${VERSION}:${subject}`);
}

/** Encrypts `plaintext` for `subject` (the Discord user ID). */
export function seal(plaintext: string, subject: string, ring: Keyring): string {
    const { sharedKey: mlkemSecret, ciphertext: mlkemCiphertext } = encapsulate(ring.mlkemPublic);
    const ephemeral = generateKeyPairSync("x25519");
    const ephemeralPub = rawX25519(ephemeral.publicKey);
    const x25519Secret = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: ring.x25519Public });
    const key = deriveKey(mlkemSecret, x25519Secret, mlkemCiphertext, ephemeralPub, ring);
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(aad(subject));
    const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
    key.fill(0);
    return [VERSION, ring.id, b64(ephemeralPub), b64(mlkemCiphertext), b64(nonce), b64(body)].join(".");
}

/** Decrypts a record sealed for `subject`; throws SealError if it was changed, moved or sealed with another keyring. */
export function open(record: string, subject: string, ring: Keyring): string {
    const parts = record.split(".");
    if (parts.length !== 6 || parts[0] !== VERSION) throw new SealError("unknown record format");
    const [, keyId, eph, ct, nonceText, bodyText] = parts as [string, string, string, string, string, string];
    if (keyId !== ring.id) throw new SealError("record was sealed with another keyring");
    const ephemeralPub = unb64(eph);
    const mlkemCiphertext = unb64(ct);
    const nonce = unb64(nonceText);
    const body = unb64(bodyText);
    if (nonce.length !== NONCE_BYTES || body.length <= TAG_BYTES) throw new SealError("record is truncated");
    try {
        const mlkemSecret = decapsulate(ring.mlkemPrivate, mlkemCiphertext);
        const x25519Secret = diffieHellman({ privateKey: ring.x25519Private, publicKey: x25519FromRaw(ephemeralPub) });
        const key = deriveKey(mlkemSecret, x25519Secret, mlkemCiphertext, ephemeralPub, ring);
        const decipher = createDecipheriv("aes-256-gcm", key, nonce);
        decipher.setAAD(aad(subject));
        decipher.setAuthTag(body.subarray(body.length - TAG_BYTES));
        const plain = Buffer.concat([decipher.update(body.subarray(0, body.length - TAG_BYTES)), decipher.final()]);
        key.fill(0);
        return plain.toString("utf8");
    } catch (error) {
        if (error instanceof SealError) throw error;
        throw new SealError("record could not be decrypted");
    }
}
