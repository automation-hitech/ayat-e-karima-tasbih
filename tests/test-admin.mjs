const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:3098";

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function main() {
  // 1. User taps 3 times
  const tapRes = await fetch(`${BASE_URL}/api/tap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: "admin_test_user_01", count: 3 }),
  });
  assert(tapRes.ok, "Tap failed");
  const afterTap = await tapRes.json();
  assert(afterTap.totalCount >= 3, `Expected total >= 3, got ${afterTap.totalCount}`);

  // 2. Admin bulk adds +100
  const bulkRes = await fetch(`${BASE_URL}/api/admin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "bulk_add", amount: 100 }),
  });
  assert(bulkRes.ok, "Bulk add failed");
  const afterBulk = await bulkRes.json();
  assert(
    afterBulk.totalCount === afterTap.totalCount + 100,
    `Expected total=${afterTap.totalCount + 100}, got ${afterBulk.totalCount}`
  );

  // 3. Admin resets all to zero
  const resetRes = await fetch(`${BASE_URL}/api/admin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reset" }),
  });
  assert(resetRes.ok, "Reset failed");
  const afterReset = await resetRes.json();
  assert(afterReset.totalCount === 0, `Expected total=0, got ${afterReset.totalCount}`);
  assert(afterReset.liveUsers === 0, `Expected liveUsers=0, got ${afterReset.liveUsers}`);
  assert(
    afterReset.resetVersion > afterBulk.resetVersion,
    `Expected resetVersion to increment (${afterBulk.resetVersion} -> ${afterReset.resetVersion})`
  );

  // 4. Verify user state reflects resetVersion & 0 personalCount
  const stateRes = await fetch(`${BASE_URL}/api/state?userId=admin_test_user_01`);
  const state = await stateRes.json();
  assert(state.totalCount === 0 && state.personalCount === 0, "State not zeroed after reset");
  assert(state.resetVersion === afterReset.resetVersion, "resetVersion mismatch");

  console.log("PASS: Admin bulk_add (+100) and live reset-to-zero verified!", afterReset);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
