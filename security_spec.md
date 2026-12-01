# UnitySub Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict PII Ownership**: `/users/{userId}` contains private PII (`email`, `phoneNumber`, `dateOfBirth`, `state`, `address`). Only the matching signed-in owner (`request.auth.uid == userId`) can `get`, `create`, or `update` their own profile. `list` and `delete` are permanently denied.
2. **Parent Gate for Preferences**: `/users/{userId}/preferences/{preferenceId}` is restricted strictly to `preferenceId == 'app'` for the matching owner, and requires that the parent `/users/{userId}` document exists.
3. **Cryptographic Phone Verification**: `phoneVerified == true` is ONLY permitted when `request.auth.token.phone_number is string && data.phoneNumber == request.auth.token.phone_number`. Users cannot self-assert `phoneVerified: true`.
4. **Email Integrity**: When authenticated with a standard (non-phone-alias) email provider, `data.email` must equal `request.auth.token.email`.
5. **No Secrets / Shadow Fields**: Passwords, PINs, NINs, balances, roles, and arbitrary ghost fields are rejected via `hasOnly` / `affectedKeys().hasOnly(...)`.
6. **Temporal & Creation Immutability**: `createdAt == request.time` on create; `createdAt == existing().createdAt` on update; `updatedAt == request.time` on every write.
7. **Admin Protection**: `/admins/{adminId}` is never client-writable; bootstrapped admin email checks strictly enforce `request.auth.token.email_verified == true`.
8. **Trusted payment records**: `/users/{uid}/virtualAccounts`, `/wallets`, and `/transactions` are owner/admin-readable and never client-writable; `/private/paymentSecurity` is not readable or writable by any browser. Payment PINs are stored only as salted scrypt hashes by authenticated callables.
9. **Purchase accounting**: A durable reference reserves the server-quoted price atomically in integer kobo. Confirmed failure refunds once; uncertain requests retain a pending debit until provider requery confirms the outcome. Google-signed service identity protects the connector purchase bridge.
10. **Deposit binding**: Crediting requires independent provider confirmation of the session, destination account, NGN currency, and amount, followed by a durable deposit-session transaction. A session-only acknowledgement does not authorise crediting.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Profile Read**: `GET /users/uid_alice` with `auth == null` → `PERMISSION_DENIED`.
2. **Cross-User PII Read**: `GET /users/uid_bob` signed in as `uid_alice` → `PERMISSION_DENIED`.
3. **Collection Enumeration (List)**: `LIST /users` signed in as `uid_alice` → `PERMISSION_DENIED`.
4. **Shadow Field Injection (Role Escalation)**: `CREATE /users/uid_alice` including `{ role: "admin", isAdmin: true }` → `PERMISSION_DENIED`.
5. **Secret Storage Injection**: `CREATE /users/uid_alice` including `{ pin: "1234", password: "secret" }` → `PERMISSION_DENIED`.
6. **Spoofed Phone Verification**: `CREATE /users/uid_alice` with `{ phoneNumber: "+2348012345678", phoneVerified: true }` when `auth.token.phone_number` is absent → `PERMISSION_DENIED`.
7. **Spoofed Email on Email Auth**: `CREATE /users/uid_alice` with `{ email: "victim@example.com" }` when `auth.token.email == "alice@example.com"` → `PERMISSION_DENIED`.
8. **CreatedAt Tampering on Update**: `UPDATE /users/uid_alice` modifying `createdAt` → `PERMISSION_DENIED`.
9. **Client-Forged Timestamp**: `CREATE /users/uid_alice` with `updatedAt` != server `request.time` → `PERMISSION_DENIED`.
10. **Value Poisoning (Oversized String)**: `UPDATE /users/uid_alice` with `nickname` length > 24 or `displayName` length > 100 → `PERMISSION_DENIED`.
11. **Invalid Preference Document ID / Ghost Key**: `CREATE /users/uid_alice/preferences/other` or injecting `{ walletBalance: 999999 }` into `/users/uid_alice/preferences/app` → `PERMISSION_DENIED`.
12. **Profile Deletion / Admin Self-Promotion**: `DELETE /users/uid_alice` or `CREATE /admins/uid_alice` → `PERMISSION_DENIED`.
