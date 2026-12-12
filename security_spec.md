# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **PII Isolation**: User emails, phone numbers, and verification documents (`/users/{userId}` and `/verificationRequests/{userId}`) are strictly readable only by the document owner (`request.auth.uid == userId`) or a verified platform admin.
2. **Self-Verification Prevention**: A user cannot self-assign `verificationStatus: "verified"` in `/users/{userId}`, `status: "verified"` in `/verificationRequests/{userId}`, or `ownerVerified: true` on `/properties/{propertyId}` unless `/users/{uid}` is already verified by an admin.
3. **Photo & Size Bounds**: Every property listing must contain 1 to 5 bounded photo strings (`<= 180,000` chars each) and bounded text lengths to prevent Denial-of-Wallet 1MB payload abuse.
4. **Bookmark Integrity**: A `/users/{userId}/saved/{propertyId}` document can only be created or deleted by `userId` and must reference an existing `/properties/{propertyId}` document.
5. **Immutable Ownership & Server Timestamps**: `ownerId`, `userId`, and `createdAt`/`submittedAt` cannot be changed after creation, and timestamps must equal `request.time`.
6. **Automatic Document-Driven Property Status (`Available`, `Booked`, `Sold`)**: New listings always start as `Available`. For `Sale` properties, a listing transitions to `Booked` when `/properties/{propertyId}/soldRecords/closing` reaches `awaiting_buyer` or `awaiting_seller`, and transitions to `Sold` atomically when `closingStatus: "completed"` with BOTH `sellerSubmitted == true` AND `buyerSubmitted == true`. For `Rent`/`PG` properties, uploading booking/agreement documents keeps status at `Booked` with bounded `rentalAgreementStart`, `rentalAgreementEnd`, `rentalAgreementMonths`, and `rentalDeposit` tracking; the owner can renew the lease or release the rental property back to `Available` once completed.
7. **Property Comments Integrity**: Comments under `/properties/{propertyId}/comments/{commentId}` must reference an existing property, bind `authorId == request.auth.uid`, enforce server timestamps (`createdAt`/`updatedAt == request.time`), prevent `authorVerified` and `isOwnerReply` spoofing, restrict edits to the comment author (`text`, `authorName`, `authorAvatar`, `updatedAt`), and restrict deletes to the comment author, property owner, or admin.
8. **Admin Sale Verification & Direct Messaging Integrity**: Only verified admins (`isAdmin()`) can set `saleVerified: true` on `/properties/{propertyId}`, set `adminVerificationStatus` to `'verified'` or `'rejected'` on `/properties/{propertyId}/soldRecords/closing`, list `/users` for analytics, or create `/adminMessages/{msgId}` documents. Users can read and mark `isRead: true` only on their own `/adminMessages/{msgId}` records.
9. **Verified-Only Buy & Sell Gate**: Only accounts whose `/users/{uid}.verificationStatus` is `'verified'` (`isDocumentVerifiedUser()`) may create or update `/properties/{propertyId}` (selling), create or update `/requests/{requestId}` (buy/visit inquiries), or submit buyer/seller closing documents under `/properties/{propertyId}/soldRecords/closing`.
10. **Rental Agreement Duration & Lease Lifecycle**: When booking or closing a `Rent` or `PG` property, `agreementStartDate`, `agreementEndDate`, and bounded `agreementMonths` (`0..120`) are validated on both `/properties/{propertyId}` and `/properties/{propertyId}/soldRecords/closing`. Only the verified property owner of a `Rent`/`PG` listing can renew agreement dates on an active lease or atomically end a lease back to `Available` alongside deleting `/soldRecords/closing`.
11. **Media Format & Full Array Validation**: Every element of `amenities[0..7]` and `photos[0..4]` is validated in rules. Base64 image fields and private KYC/closing documents require raster data URLs (`jpeg`, `jpg`, `png`, `webp`, `gif`), safe local asset paths, or `https://` URLs (`image/svg+xml`, `data:text/html`, and `javascript:` URIs are rejected).
12. **Existence Oracle, Sold Immutability & Admin Auth**: `/properties/{propertyId}/soldRecords/closing` forbids `get` reads by non-participants even when missing, owner updates are locked once a property is `Sold` (and admin-verified `Sale` closings cannot be altered by non-admins), admin notification types (`verification_update`, `admin_message`) require `isAdmin()`, and admin privileges validate `email_verified`, custom claims (`admin == true`), `/admins/{uid}`, or allowlisted verified emails.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated create on `/properties/prop1`.
2. Shadow update on `/users/{uid}` adding ghost field `isAdmin: true`.
3. Self-verification attack setting `verificationStatus: "verified"` on `/users/{uid}`.
4. Spoofed `ownerId` on `/properties/prop2` (`ownerId: "victim_uid"`).
5. Spoofed `ownerVerified: true` on `/properties/prop3` when user is `unverified`.
6. Unbounded photo array (6 photos) on `/properties/prop4`.
7. Oversized string (`2MB` description or `500KB` photo) on `/properties/prop5`.
8. Non-owner reading `/users/{otherUid}` or `/verificationRequests/{otherUid}` (PII leak).
9. Unauthenticated or non-admin `list` query on `/verificationRequests` or `/users`.
10. Client-forged timestamp (`createdAt: "2020-01-01T00:00:00Z"`) on `/properties/prop6`.
11. Orphaned bookmark write `/users/{uid}/saved/nonexistent_prop`.
12. Poisoned document ID (`../../etc/passwd` or 300-char ID) on `/properties/{id}`.
13. Seller marking a property `Booked` or `Sold` manually without uploading closing documents & payment proofs to `/properties/{propertyId}/soldRecords/closing`.
14. Unrelated third party writing to `/properties/{propertyId}/soldRecords/closing` without owning the property or holding an `Accepted`/`Completed` request.
15. Buyer overwriting seller's deed/payment fields or seller overwriting buyer's document/payment fields during two-party closing update.
16. Non-owner spoofing `isOwnerReply: true` or unverified user spoofing `authorVerified: true` on `/properties/{propertyId}/comments/{commentId}`.
17. User editing or deleting another user's comment without owning the comment or parent property.
18. Comment payload exceeding `600` characters or containing extra ghost fields on `/properties/{propertyId}/comments/{commentId}`.
19. Non-admin setting `saleVerified: true` on `/properties/{propertyId}` or `adminVerificationStatus: "verified"` on `/properties/{propertyId}/soldRecords/closing`.
20. Non-admin creating `/adminMessages/{msgId}` or reading another user's `/adminMessages/{otherMsgId}`.
21. Unverified user (`verificationStatus != "verified"`) creating a listing on `/properties/{id}`, submitting a buy/visit request on `/requests/{id}`, or writing buyer/seller closing documents on `/properties/{propertyId}/soldRecords/closing`.
22. Seller resetting a `Sale` property back to `Available` without deleting `soldRecords/closing`, or setting `agreementMonths: 999` out of bounds.
23. Uploading `data:image/svg+xml` or `javascript:` payloads in `photos[1..4]`, `avatarBase64`, or `docImageBase64`.
24. Non-participant probing `/properties/{id}/soldRecords/closing` existence, owner editing a `Sold` property, or user self-forging `type: "verification_update"` in `/notifications`.

