/**
 * Drop-in Firebase Firestore Adapter Template
 * -------------------------------------------
 * When you are ready to replace the dummy database with Firebase Firestore:
 *
 * 1. Install firebase-admin:
 *      npm install firebase-admin
 * 2. Add your service account JSON credentials to environment variables
 *    (GOOGLE_APPLICATION_CREDENTIALS or FIREBASE_PROJECT_ID).
 * 3. Implement IDatabaseAdapter methods using Firestore collections:
 *      - Users/{uid}
 *      - AttendanceSessions/{sessionId}
 *      - Attendance/{sessionId}_{studentId}   <-- Enforces 1 attendance per session atomically!
 *      - AuditLogs/{autoId}
 * 4. In server/db/index.ts, return new FirestoreDatabase() when DB_MODE === 'firestore'.
 */

import type { IDatabaseAdapter } from './adapter.ts';

export const FIRESTORE_SWAP_SNIPPET = `import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

initializeApp({ credential: applicationDefault() });
const firestore = getFirestore();

// Atomic 1-attendance-per-session document ID pattern:
const attendanceDocRef = firestore
  .collection('Attendance')
  .doc(\`\${sessionId}_\${studentId}\`);

await firestore.runTransaction(async (tx) => {
  const existing = await tx.get(attendanceDocRef);
  if (existing.exists) throw new Error('DUPLICATE_ATTENDANCE');
  tx.set(attendanceDocRef, record);
});`;

export function createFirestorePlaceholder(): IDatabaseAdapter {
  throw new Error(
    'Firestore mode is not configured yet. Set DB_MODE="dummy" or wire firebase-admin in server/db/firestoreTemplate.ts.'
  );
}
