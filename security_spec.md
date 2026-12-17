# Madrasati Firestore Security Specification

## 1. Data Invariants & Role-Based Access Control (RBAC)
1. **Owner & Admin Isolation**: Every `SchoolVault` (`/vaults/{vaultId}`) belongs strictly to an authenticated, email-verified user (`ownerId == request.auth.uid`) or the bootstrapped verified admin (`ae694181@gmail.com`).
2. **Role-Based School Scopes (`/schools/{schoolId}/records/{recordId}`)**:
   - `school_admin` / platform admin: Full CRUD across `/schools/{schoolId}` and `/schools/{schoolId}/records/{recordId}` and membership management in `/schools/{schoolId}/members/{memberUid}`.
   - `accountant`: Read school records (`kind != 'user'`), create/update/delete strictly financial records (`kind in ['tuitionAccount', 'tuitionPayment', 'tuitionDiscount']`).
   - `teacher`: Read academic & class records (`kind != 'user'`), write strictly teaching records (`kind in ['grade', 'post', 'homeworkCheck', 'attendance', 'exam', 'libraryFile']`) authored by `request.auth.uid`, and cannot publish school-wide announcements.
   - `student`: Read only school-wide academic items (`class`, `section`, `post`, `exam`, `schedule`, `calendarEvent`, `poll`, `libraryFile`) or records matching their own `studentId`; update strictly own `notification`, `readReceipt`, `savedPost`, or `homeworkSubmission`.
   - `parent`: Read-only access to school-wide academic items and linked child's `studentId` records; update strictly read status on own child's `notification` or `readReceipt`.
3. **Master Gate Relational Sync**: Every `/vaults/{vaultId}/items/{itemId}` and `/schools/{schoolId}/records/{recordId}` operation validates parent document existence and ownership/role membership.
4. **Immutable Ownership & Creation Timestamps**: `ownerId` and `createdAt` can never be changed on update (`incoming().ownerId == existing().ownerId`, `incoming().createdAt == existing().createdAt`).
5. **Server Timestamp Integrity**: `createdAt == request.time` on creation and `updatedAt == request.time` on create/update.
6. **No JSON Strings & Bounded Native Maps**: Records are stored as native Firestore Maps (`payload is map`) with strict key/size constraints and allowlisted `kind` enum values including `homeworkCheck` and `tuitionDiscount`.
7. **Zero PII Leakage**: No collection permits blanket `isSignedIn()` reads or list queries without evaluating ownership or school role membership.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read or write on `/vaults/v1`, `/vaults/v1/items/i1`, or `/schools/s1/records/r1`.
2. Unverified email (`email_verified == false`) attempting to create or read `/vaults/{uid}`, `/schools/{schoolId}`, or `/admins/{uid}`.
3. Spoofed admin attempting to create `/admins/{uid}` with a non-admin email.
4. Cross-tenant read (`get` or `list`) of another user's `/vaults/{otherUid}` or another school's `/schools/{otherSchoolId}/records`.
5. Identity spoofing: creating `/vaults/{uid}` with `ownerId != request.auth.uid` or `/schools/{schoolId}/members/{otherUid}` as non-admin.
6. Privilege escalation: `student` or `parent` writing a `grade`, `tuitionPayment`, or self-promoting `role: 'school_admin'` inside `/schools/{schoolId}/members/{uid}`.
7. Accountant attempting to write non-financial records (`kind == 'grade'` or `kind == 'user'`).
8. Teacher attempting to create/modify `tuitionPayment` or delete `user` credentials.
9. Shadow update: modifying `ownerId`, `kind`, `recordId`, or `createdAt` inside `update`.
10. Client timestamp spoofing: passing a manual date instead of `request.time` for `createdAt` or `updatedAt`.
11. Path variable poisoning: attempting to write a document ID > 128 chars or containing invalid symbols (`../`, spaces).
12. Ghost/shadow field injection on create: adding unexpected fields outside schema allowlist.
