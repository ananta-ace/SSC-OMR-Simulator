/**
 * Security Rule Verification Matrix for Firestore Rules (Phase 0 TDD)
 * Maps each "Dirty Dozen" payload in security_spec.md to the rule gate that rejects it.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  enforcingGate: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Exam Create',
    targetPath: '/exams/exam_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'isAdmin() requires request.auth != null',
  },
  {
    id: 2,
    name: 'Unverified Email Admin Spoof',
    targetPath: '/exams/exam_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Non-Admin Exam Delete',
    targetPath: '/exams/exam_1',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'allow delete requires isAdmin()',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Create',
    targetPath: '/exams/exam_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'isValidExam() enforces data.keys().hasOnly(...)',
  },
  {
    id: 5,
    name: 'Shadow / Immutable Field Injection on Update',
    targetPath: '/exams/exam_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'affectedKeys().hasOnly(...) & ownerUid immutability check',
  },
  {
    id: 6,
    name: 'ID Poisoning',
    targetPath: '/exams/bad..id$with%spaces',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'isValidId(examId) enforces ^[a-zA-Z0-9_\\-]+$ and <= 128 chars',
  },
  {
    id: 7,
    name: 'Client Timestamp Forgery',
    targetPath: '/exams/exam_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 8,
    name: 'Unpublished Exam Read by Public',
    targetPath: '/exams/draft_exam',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'allow get requires existing().isPublished == true || isAdmin()',
  },
  {
    id: 9,
    name: 'Orphan Question Read (Master Gate)',
    targetPath: '/exams/draft_exam/questions/q_1',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'isParentPublished(examId) checks get(/exams/$(examId)).data.isPublished == true',
  },
  {
    id: 10,
    name: 'Orphan Question Create',
    targetPath: '/exams/nonexistent/questions/q_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'existsAfter(/databases/$(database)/documents/exams/$(examId))',
  },
  {
    id: 11,
    name: 'Oversized / Poisoned Options List',
    targetPath: '/exams/exam_1/questions/q_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'isValidExamQuestion() validates options.size() == 4 and each element is bounded string',
  },
  {
    id: 12,
    name: 'Privilege Escalation on /admins',
    targetPath: '/admins/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'match /admins/{userId} sets allow list, create, update, delete: if false',
  },
];
