/**
 * Simulates 10 concurrent office users tapping across different locations,
 * verifies atomic global counts, per-user personal counts, live user tracking,
 * and persistence across repeated reads.
 */

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:3000";

function assert(condition, message) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function main() {
  console.log(`Testing Ayat-e-Karima Tasbih API at ${BASE_URL}...`);

  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert(healthRes.ok, `Health check failed with ${healthRes.status}`);
  const health = await healthRes.json();
  console.log("Initial health:", health);

  const initialTotal = health.totalCount;

  // Simulate 10 colleagues from different offices
  const users = Array.from({ length: 10 }, (_, idx) => ({
    userId: `office_sim_${Date.now()}_${idx}`,
    plannedTaps: 5 + idx, // 5, 6, 7, ..., 14 => total 95 taps
  }));

  const expectedDelta = users.reduce((sum, u) => sum + u.plannedTaps, 0);

  // Fire all users concurrently, each tapping +1 one by one like real humans
  await Promise.all(
    users.map(async (user) => {
      for (let i = 0; i < user.plannedTaps; i++) {
        const res = await fetch(`${BASE_URL}/api/tap`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: user.userId, count: 1 }),
        });
        assert(res.ok, `Tap failed for ${user.userId}: ${res.status}`);
      }
      // Send heartbeat as active user
      const hbRes = await fetch(`${BASE_URL}/api/heartbeat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.userId }),
      });
      assert(hbRes.ok, `Heartbeat failed for ${user.userId}`);
    })
  );

  // Verify every single user's personal count & the exact global total
  for (const user of users) {
    const stateRes = await fetch(`${BASE_URL}/api/state?userId=${encodeURIComponent(user.userId)}`);
    assert(stateRes.ok, `State fetch failed for ${user.userId}`);
    const state = await stateRes.json();
    assert(
      state.personalCount === user.plannedTaps,
      `User ${user.userId} expected personalCount=${user.plannedTaps}, got ${state.personalCount}`
    );
    assert(
      state.totalCount === initialTotal + expectedDelta,
      `Expected totalCount=${initialTotal + expectedDelta}, got ${state.totalCount}`
    );
    assert(
      state.liveUsers >= users.length,
      `Expected liveUsers >= ${users.length}, got ${state.liveUsers}`
    );
  }

  // Verify invalid inputs are cleanly rejected
  const badRes = await fetch(`${BASE_URL}/api/tap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: "bad", count: 1 }),
  });
  assert(badRes.status === 400, `Expected 400 for short userId, got ${badRes.status}`);

  const badCountRes = await fetch(`${BASE_URL}/api/tap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: "valid_user_123456", count: 999 }),
  });
  assert(badCountRes.status === 400, `Expected 400 for count=999, got ${badCountRes.status}`);

  console.log(
    `PASS: All ${users.length} concurrent users (${expectedDelta} atomic taps) verified! Final totalCount=${initialTotal + expectedDelta}.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
