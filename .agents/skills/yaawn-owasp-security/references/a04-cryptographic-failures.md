# A04:2025 — Cryptographic Failures

**Rank:** #4 (moved down two positions)

Failures related to the lack of cryptography, insufficiently strong cryptography, leaking of cryptographic keys, and related errors.

## You are vulnerable if

- Old or weak cryptographic algorithms or protocols are used by default or in older code
- Default crypto keys are in use, weak keys are generated, keys are re-used, or proper key management and rotation is missing
- Crypto keys are checked into source code repositories
- Encryption is not enforced (missing security headers/directives)
- The received server certificate and trust chain are not properly validated
- Initialization vectors are ignored, reused, or not generated sufficiently secure; insecure modes like ECB are in use
- Passwords are used as cryptographic keys without a password-based key derivation function
- Randomness is not designed for cryptographic requirements, or has been seeded predictably
- Deprecated hash functions (MD5, SHA1) or non-cryptographic hash functions are used
- Cryptographic error messages or side channel information are exploitable (e.g. padding oracle attacks)
- The cryptographic algorithm can be downgraded or bypassed

## How to prevent (OWASP)

- Classify and label data processed, stored, or transmitted
- Store the most sensitive keys in a hardware or cloud-based HSM
- Use well-trusted implementations of cryptographic algorithms
- Don't store sensitive data unnecessarily — discard it or use tokenization/truncation
- Encrypt all sensitive data at rest
- Use up-to-date, strong standard algorithms, protocols, and keys with proper key management
- Encrypt all data in transit with TLS >= 1.2 with forward secrecy; enforce HSTS
- Disable caching for responses containing sensitive data
- Do not use unencrypted protocols (FTP, STARTTLS)
- Store passwords using Argon2, yescrypt, scrypt, or PBKDF2-HMAC-SHA-512
- IVs must be appropriate for the mode; never reuse an IV with a fixed key
- Always use authenticated encryption, not just encryption
- Keys must be generated cryptographically randomly
- Avoid deprecated functions: MD5, SHA1, CBC mode, PKCS#1 v1.5
- Prepare for post-quantum cryptography (PQC) — high-risk systems safe by end of 2030

## Design phase — silently check and bake in

- Sensitive data: bake in classification and encryption at rest + in transit.
- Password handling: bake in Argon2/scrypt/bcrypt/PBKDF2 with salt and work factor.
- Encryption: bake in AES-GCM or ChaCha20-Poly1305 (authenticated encryption).
- Randomness: bake in CSPRNG — never `Math.random()`.
- Keys/secrets: bake in environment variables or secret manager — never in source code.
- Data in transit: bake in TLS >= 1.2 and HSTS.
- Caching: bake in `Cache-Control: no-store` for sensitive responses.

## Design phase — escalate when

The proposal requires a key management infrastructure decision (HSM, KMS provider) — propose the standard option and ask for confirmation.

## Implementation checks

- No deprecated algorithms: no MD5, SHA1, DES, RC4, ECB mode, PKCS#1 v1.5
- Passwords hashed with Argon2, scrypt, bcrypt, or PBKDF2-HMAC-SHA-512 — with salt and adequate work factor
- No hard-coded keys, IVs, or secrets in source code
- Encryption uses authenticated encryption (AES-GCM, ChaCha20-Poly1305)
- IVs/nonces are unique per encryption operation — never reused with the same key
- Randomness uses a CSPRNG (`crypto.randomBytes`, `crypto.getRandomValues`, `SecureRandom`) — never `Math.random()`
- TLS >= 1.2 enforced; HSTS header set
- Sensitive data at rest is encrypted; sensitive responses use `Cache-Control: no-store`
- No sensitive data in URLs (query strings, path params)

## Key CWEs

CWE-327 (Broken/Risky Algorithm), CWE-331 (Insufficient Entropy), CWE-338 (Weak PRNG), CWE-321 (Hard-coded Key), CWE-326 (Inadequate Encryption Strength), CWE-759 (Hash without Salt), CWE-916 (Insufficient Computational Effort)
