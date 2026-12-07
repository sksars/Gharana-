# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **PII Isolation**: User emails, phone numbers, and verification documents (`/users/{userId}` and `/verificationRequests/{userId}`) are strictly readable only by the document owner (`request.auth.uid == userId`) or a verified platform admin.
2. **Self-Verification Prevention**: A user cannot self-assign `verificationStatus: "verified"` in `/users/{userId}`, `status: "verified"` in `/verificationRequests/{userId}`, or `ownerVerified: true` on `/properties/{propertyId}` unless `/users/{uid}` is already verified by an admin.
3. **Photo & Size Bounds**: Every property listing must contain 1 to 5 bounded photo strings (`<= 180,000` chars each) and bounded text lengths to prevent Denial-of-Wallet 1MB payload abuse.
4. **Bookmark Integrity**: A `/users/{userId}/saved/{propertyId}` document can only be created or deleted by `userId` and must reference an existing `/properties/{propertyId}` document.
5. **Immutable Ownership & Server Timestamps**: `ownerId`, `userId`, and `createdAt`/`submittedAt` cannot be changed after creation, and timestamps must equal `request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated create on `/properties/prop1`.
2. Shadow update on `/users/{uid}` adding ghost field `isAdmin: true`.
3. Self-verification attack setting `verificationStatus: "verified"` on `/users/{uid}`.
4. Spoofed `ownerId` on `/properties/prop2` (`ownerId: "victim_uid"`).
5. Spoofed `ownerVerified: true` on `/properties/prop3` when user is `unverified`.
6. Unbounded photo array (6 photos) on `/properties/prop4`.
7. Oversized string (`2MB` description or `500KB` photo) on `/properties/prop5`.
8. Non-owner reading `/users/{otherUid}` or `/verificationRequests/{otherUid}` (PII leak).
9. Unauthenticated or non-admin `list` query on `/verificationRequests`.
10. Client-forged timestamp (`createdAt: "2020-01-01T00:00:00Z"`) on `/properties/prop6`.
11. Orphaned bookmark write `/users/{uid}/saved/nonexistent_prop`.
12. Poisoned document ID (`../../etc/passwd` or 300-char ID) on `/properties/{id}`.
