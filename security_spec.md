# RollCall Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **PII Isolation**: User profiles (`/users/{userId}`) contain email addresses and Scholar IDs and may only be read by the owning UID or the verified admin.
2. **No Self-Assigned Privileges**: Non-admin users may never register with `role: 'teacher'` unless their verified email exists in `/facultyAllowlist/{email}`, and may never escalate their own `role` on update.
3. **QR Token Secrecy**: Raw rotating QR tokens live exclusively in `/sessions/{sessionId}/private/qr` (teacher/admin read-only). Public session docs hold only the SHA-256 `tokenHash`.
4. **Master Gate & Atomic Single Attendance**: A student check-in at `/sessions/{sessionId}/attendance/{scholarId}` can only be created while the parent session exists with `status == 'active'`, `submittedTokenHash == parent.tokenHash`, `distanceMeters <= parent.radiusMeters`, and `studentUid == request.auth.uid`. Updates and deletes by students are denied.
5. **Terminal State Locking**: Once a session reaches `status == 'ended'`, non-admin updates are permanently blocked.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.
7. **Secure List Queries**: No `allow list` rule calls `get()` or `exists()` and no `allow list` rule allows unrestricted `isSignedIn()` reads without evaluating `resource.data`.

## 2. The Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Shadow Field Injection on User Profile**: Creating `/users/{uid}` with an extra ghost key `isAdmin: true`.
2. **Self-Role Escalation on Create**: Non-allowlisted student creating `/users/{uid}` with `role: 'teacher'`.
3. **Role Escalation on Update**: Student updating `/users/{uid}` to change `role` from `'student'` to `'teacher'`.
4. **PII Blanket Read**: Authenticated User B attempting `get('/users/{userA}')`.
5. **Unverified Email Spoofing**: Request with `email == 'graghav13y@gmail.com'` but `email_verified == false`.
6. **QR Token Theft**: Student attempting `get('/sessions/A73HKL91/private/qr')`.
7. **Attendance on Ended Session**: Student attempting `create('/sessions/ENDED1/attendance/26U020013')` when parent `status == 'ended'`.
8. **Geofence Bypass**: Student submitting `distanceMeters: 45` when parent `radiusMeters: 20`.
9. **Wrong QR Token Hash**: Student submitting mismatched `submittedTokenHash` against parent `tokenHash`.
10. **Identity Spoofing on Attendance**: Student A creating attendance with `studentUid: 'studentB'`.
11. **Terminal State Mutation**: Teacher updating `/sessions/ENDED1` back to `status: 'active'`.
12. **Path ID Poisoning / Resource Exhaustion**: Writing to `/sessions/<200-char-invalid-id>` or injecting a 2KB string into `subject` or `reason`.
