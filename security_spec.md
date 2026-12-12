# Firestore Security Specification

## 1. Data Invariants
1. **Admin-Only Exam Management**: Only verified admins (`isAdmin()` checking `/admins/{uid}` or bootstrapped verified email `ananta.base@gmail.com`) may create, update, publish/unpublish, or delete `/exams/{examId}` and `/exams/{examId}/questions/{questionId}` documents.
2. **Public Exam Visibility Gate**: Unauthenticated examinees and non-admin visitors may ONLY `get` or `list` `/exams/{examId}` documents where `isPublished == true`, and may ONLY read `/exams/{examId}/questions/{questionId}` when the parent `/exams/{examId}` document has `isPublished == true` (Master Gate).
3. **Immutable Ownership & Timestamps**: `id`, `ownerUid`, and `createdAt` cannot be altered after creation; `createdAt` and `updatedAt` must strictly equal `request.time`.
4. **Strict Payload & Boundary Validation**: IDs must match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), all strings and lists are size-bounded, `options` has exactly 4 strings, and ghost/shadow fields are rejected via `keys().hasOnly(...)` + `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Exam Create**: Unauthenticated user sends valid `Exam` payload to `/exams/exam_1`.
2. **Unverified Email Admin Spoof**: Signed-in user with `email: "ananta.base@gmail.com"` and `email_verified: false` tries to create `/exams/exam_1`.
3. **Non-Admin Exam Delete**: Signed-in verified user (`other@example.com`) tries to delete `/exams/exam_1`.
4. **Shadow Field Injection on Create**: Admin creates `/exams/exam_1` with extra ghost field `isVerified: true`.
5. **Shadow Field Injection on Update**: Admin updates `/exams/exam_1` attempting to mutate `ownerUid` or add `extraField`.
6. **ID Poisoning**: Admin creates `/exams/bad..id$with%spaces` or 200-char ID.
7. **Client Timestamp Forgery**: Admin sends `createdAt` set to a past client timestamp instead of `request.time`.
8. **Unpublished Exam Read by Public**: Unauthenticated student reads `/exams/draft_exam` where `isPublished == false`.
9. **Orphan Question Read (Master Gate)**: Unauthenticated student reads `/exams/draft_exam/questions/q_1` when parent `/exams/draft_exam` is unpublished.
10. **Orphan Question Create**: Admin creates `/exams/nonexistent/questions/q_1` without parent exam existing after batch (`existsAfter`).
11. **Oversized/Poisoned Options List**: Admin creates `/exams/exam_1/questions/q_1` with 2 options instead of 4, or `options[0]` as a boolean.
12. **Privilege Escalation on `/admins`**: Signed-in user attempts to create `/admins/{theirUid}` to grant themselves admin role.
