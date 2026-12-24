# DialBridge Security Specification

## Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`private`, `callLogs`, `dndNumbers`) is strictly isolated to `request.auth.uid == userId` (or a verified bootstrap/admin account).
2. Unverified email tokens (`email_verified != true`) are denied on writes and admin checks.
3. PII (`email`) is isolated inside `/users/{userId}/private/info` and never readable by other users.
4. `ownerId` and `createdAt` are immutable after creation; timestamps must equal `request.time`.
5. No shadow/ghost fields are accepted on `create` (`hasAll` + `hasOnly`) or `update` (`affectedKeys().hasOnly(...)`).
6. All document IDs match `^[a-zA-Z0-9_\-]+$` with max length 128 on single-document operations.
7. `/admins/{userId}` documents cannot be written from client SDKs to prevent privilege escalation.

## Dirty Dozen Adversarial Payloads (Must All Be Rejected)
1. **Unauthenticated read** of `/users/u1` → `PERMISSION_DENIED`.
2. **Cross-user read** of `/users/u1/private/info` by `u2` → `PERMISSION_DENIED`.
3. **Cross-user list** of `/users/u1/callLogs` by `u2` → `PERMISSION_DENIED`.
4. **Shadow field on create** (`/users/u1` with extra `isAdmin: true`) → `PERMISSION_DENIED`.
5. **Identity spoofing** (`/users/u1/callLogs/c1` with `ownerId: "u2"` by `u1`) → `PERMISSION_DENIED`.
6. **Client-spoofed timestamp** (`/users/u1` with `createdAt: "2020-01-01"`) → `PERMISSION_DENIED`.
7. **Unverified admin email spoof** (`email: "findcityhome99@gmail.com", email_verified: false`) → `PERMISSION_DENIED`.
8. **Poisoned document ID** (`/users/u1/dndNumbers/bad id with spaces`) → `PERMISSION_DENIED`.
9. **Oversized string** (`roomLabel` of 200 characters) → `PERMISSION_DENIED`.
10. **Invalid enum value** (`callLogs` with `direction: "sideways"`) → `PERMISSION_DENIED`.
11. **Immutable field update** (changing `ownerId` or `createdAt` on `/users/u1`) → `PERMISSION_DENIED`.
12. **Self-assigned admin write** (client write to `/admins/u1`) → `PERMISSION_DENIED`.
