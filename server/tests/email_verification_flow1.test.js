import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DB_TYPE = 'sqlite';
process.env.TEST_DATABASE_URL = 'sqlite::memory:';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.RESEND_API_KEY = 're_test_verif';

const { initDb, query } = await import('../db.js');
const { issueOwnerEmailVerification, consumeOwnerEmailVerification } = await import('../services/emailVerification.js');

await initDb();

test('Flow 1 email verification: issue, 60s cooldown, daily limit, consume, replay & email-change guard', async () => {
  const sentUrls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    const match = String(body.html || '').match(/token=([a-f0-9]+)/i);
    if (match) sentUrls.push(match[1]);
    return new Response(JSON.stringify({ id: 'em_test_1' }), { status: 200 });
  };

  try {
    const restoRes = await query(
      `INSERT INTO restaurants (name, slug, phone, owner_email, email_verified)
       VALUES ($1, $2, $3, $4, 0) RETURNING id`,
      ['Verify Bistro', `verify-bistro-${Date.now()}`, '9811112233', 'owner@verifybistro.com']
    );
    const restoId = restoRes[0]?.id || restoRes.lastInsertRowid;

    // 1. Issue first verification email
    const first = await issueOwnerEmailVerification({
      restaurantId: restoId,
      email: 'owner@verifybistro.com',
      businessName: 'Verify Bistro',
      appBaseUrl: 'https://www.touchqr.in'
    });
    assert.equal(first.sent, true);
    assert.equal(sentUrls.length, 1);

    // 2. Immediate second attempt hits 60s cooldown
    const second = await issueOwnerEmailVerification({
      restaurantId: restoId,
      email: 'owner@verifybistro.com',
      businessName: 'Verify Bistro'
    });
    assert.equal(second.sent, false);
    assert.equal(second.status, 429);
    assert.equal(second.error, 'VERIFICATION_COOLDOWN');

    // 3. Consume valid token marks restaurant email_verified = 1
    const rawToken = sentUrls[0];
    const verified = await consumeOwnerEmailVerification(rawToken);
    assert.equal(verified.ok, true);
    assert.equal(verified.email, 'owner@verifybistro.com');

    const rRows = await query('SELECT email_verified, email_verified_at FROM restaurants WHERE id = $1', [restoId]);
    assert.equal(Number(rRows[0].email_verified), 1);
    assert.ok(rRows[0].email_verified_at);

    // 4. Replay is rejected
    const replay = await consumeOwnerEmailVerification(rawToken);
    assert.equal(replay.ok, false);
    assert.equal(replay.error, 'TOKEN_ALREADY_USED');

    // 5. Backdate existing tokens and test email-change mismatch + 5/day cap
    await query(
      "UPDATE email_verification_tokens SET created_at = '2020-01-01T00:00:00.000Z' WHERE restaurant_id = $1",
      [restoId]
    );
    const third = await issueOwnerEmailVerification({
      restaurantId: restoId,
      email: 'owner@verifybistro.com',
      businessName: 'Verify Bistro'
    });
    assert.equal(third.sent, true);

    // Change restaurant owner_email -> old token must fail with EMAIL_CHANGED
    await query("UPDATE restaurants SET owner_email = 'new@verifybistro.com', email_verified = 0 WHERE id = $1", [restoId]);
    const mismatch = await consumeOwnerEmailVerification(sentUrls[1]);
    assert.equal(mismatch.ok, false);
    assert.equal(mismatch.error, 'EMAIL_CHANGED');

    // 6. Seed 5 tokens within last 24h (older than 60s) -> hits DAILY_VERIFICATION_LIMIT
    const twoMinAgo = new Date(Date.now() - 120 * 1000).toISOString();
    await query('DELETE FROM email_verification_tokens WHERE restaurant_id = $1', [restoId]);
    for (let i = 0; i < 5; i += 1) {
      await query(
        'INSERT INTO email_verification_tokens (restaurant_id, email, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)',
        [restoId, 'new@verifybistro.com', `hash_${i}_${Date.now()}`, new Date(Date.now() + 3600000).toISOString(), twoMinAgo]
      );
    }
    const capped = await issueOwnerEmailVerification({
      restaurantId: restoId,
      email: 'new@verifybistro.com',
      businessName: 'Verify Bistro'
    });
    assert.equal(capped.sent, false);
    assert.equal(capped.status, 429);
    assert.equal(capped.error, 'DAILY_VERIFICATION_LIMIT');
  } finally {
    globalThis.fetch = origFetch;
  }
});
