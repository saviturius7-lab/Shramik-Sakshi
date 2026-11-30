/**
 * Shramik Sakshi Core Verification Suite
 * Minimal high-signal tests covering auth/lock verification, wage accounting, and replica convergence.
 */

import { attendanceSubmissionSchema } from '../src/services/validators.js';
import { calculateWorkerSummary } from '../src/services/storage.js';
import { hashUserPin, verifyUserPin, verifyAdminPasswordOffline } from '../src/services/offlineAuth.js';
import { createAppSessionToken, verifyAppSessionToken } from '../src/middleware/auth.js';
import { mergeReplicaSnapshots } from '../src/services/replicaMerge.js';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, error: err.message });
    console.error(`  ✗ ${name}: ${err.message}`);
  }
}

async function runSuite() {
  console.log('\n======================================================');
  console.log('SHRAMIK SAKSHI CORE VERIFICATION SUITE');
  console.log('======================================================\n');

  // Test 1: Cryptographic Offline Auth, Admin Lock & Session Token Integrity
  await runTest('1. Offline PIN hashing, Admin lock rejection, and HMAC session verification', async () => {
    const pinHash = await hashUserPin('4829');
    assert((await verifyUserPin('4829', pinHash)) === true, 'Valid worker PIN must verify offline');
    assert((await verifyUserPin('0000', pinHash)) === false, 'Invalid worker PIN must be rejected');

    assert((await verifyAdminPasswordOffline('WRONG_PASS')) === false, 'Wrong admin passcode must fail');

    const token = createAppSessionToken({
      uid: 'user-worker-1',
      email: 'worker1@labor.local',
      role: 'worker',
      phoneNumber: '+919876543210',
      name: 'Rameshwar Yadav',
    });
    const verified = verifyAppSessionToken(token);
    assert(verified !== null && verified.phoneNumber === '+919876543210', 'Signed token must verify cleanly');
    assert(verifyAppSessionToken(token.slice(0, -4) + 'XXXX') === null, 'Tampered token must fail');
  });

  // Test 2: Statutory Attendance Validation, Wage Accounting & Peer Replica Convergence
  await runTest('2. Attendance validation, unique workday accounting, and decentralized replica convergence', () => {
    const parsed = attendanceSubmissionSchema.parse({
      phone: '+919876543210',
      latitude: 13.0312,
      longitude: 77.5165,
      siteName: 'Peenya Industrial Area, Bengaluru',
      hoursWorked: 8,
      agreedWage: 700,
    });
    assert(parsed.phoneNumber === '+919876543210', 'Phone must normalize to E.164');

    const summary = calculateWorkerSummary('+919876543210', [
      {
        id: '1',
        phone_number: '+919876543210',
        date: '2026-11-05',
        created_at: '2026-11-05T08:00:00Z',
        actual_wage_earned: 700,
        amount_paid: 300,
      },
      {
        id: '2',
        phone_number: '+919876543210',
        date: '2026-11-05',
        created_at: '2026-11-05T17:00:00Z',
        actual_wage_earned: 700,
        amount_paid: 400,
      },
    ] as any);
    assert(summary.totalDays === 1, 'Multiple punches on the same date count as 1 unique workday');
    assert(summary.outstandingAmount === 700, 'Outstanding wage balance must subtract paid amounts');

    const nodeA: any = {
      nodeId: 'NODE-A',
      lamportClock: 2,
      events: [
        {
          eventId: 'ev_1',
          type: 'WORKER_REGISTERED',
          originNodeId: 'NODE-A',
          hlcTimestamp: '2026-11-30T08:00:00.000Z',
          lamportClock: 2,
          actorRole: 'worker',
          payload: {},
          eventHash: 'abc',
        },
      ],
      workers: [{ id: 'W1', name: 'Ramesh', phoneNumber: '+919800011122', trade: 'Mason', dailyWage: 700, worksite: 'Site A', registeredAt: '2026-11-30T08:00:00.000Z' }],
      logs: [],
      offers: [],
      holds: [],
      disputes: [],
    };
    const nodeB: any = {
      nodeId: 'NODE-B',
      lamportClock: 4,
      events: [
        {
          eventId: 'ev_1',
          type: 'WORKER_REGISTERED',
          originNodeId: 'NODE-A',
          hlcTimestamp: '2026-11-30T08:00:00.000Z',
          lamportClock: 2,
          actorRole: 'worker',
          payload: {},
          eventHash: 'abc',
        },
        {
          eventId: 'ev_2',
          type: 'ATTENDANCE_PUNCH',
          originNodeId: 'NODE-B',
          hlcTimestamp: '2026-11-30T08:30:00.000Z',
          lamportClock: 4,
          actorRole: 'worker',
          payload: {},
          eventHash: 'def',
        },
      ],
      workers: [{ id: 'W2', name: 'Meena', phoneNumber: '+919800033344', trade: 'Helper', dailyWage: 600, worksite: 'Site B', registeredAt: '2026-11-30T08:10:00.000Z' }],
      logs: [],
      offers: [],
      holds: [],
      disputes: [],
    };

    const { merged, newEventsCount } = mergeReplicaSnapshots(nodeA, nodeB, true);
    assert(merged.events.length === 2, 'Duplicate replica events must deduplicate');
    assert(newEventsCount === 1, 'Only unseen peer events should be counted as new');
    assert(merged.workers.length === 2, 'Both nodes’ workers must converge');
  });

  console.log('\n------------------------------------------------------');
  const allPassed = results.every((r) => r.passed);
  console.log(`TOTAL TESTS: ${results.length} | PASSED: ${results.filter((r) => r.passed).length} | FAILED: ${results.filter((r) => !r.passed).length}`);
  console.log('------------------------------------------------------\n');

  if (!allPassed) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
