import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sendEmail,
  isEmailConfigured,
  getConfiguredEmailProviders,
  resetEmailProviderCooldowns
} from '../services/emailService.js';

const ENV_KEYS = [
  'RESEND_API_KEY',
  'BREVO_API_KEY',
  'MAILJET_API_KEY',
  'MAILJET_SECRET_KEY',
  'EMAIL_PROVIDER_ORDER',
  'EMAIL_FROM'
];

function withCleanEnv(fn) {
  return async () => {
    const backup = {};
    for (const k of ENV_KEYS) backup[k] = process.env[k];
    const origFetch = globalThis.fetch;
    resetEmailProviderCooldowns();
    for (const k of ENV_KEYS) delete process.env[k];
    try {
      await fn();
    } finally {
      globalThis.fetch = origFetch;
      resetEmailProviderCooldowns();
      for (const k of ENV_KEYS) {
        if (backup[k] === undefined) delete process.env[k];
        else process.env[k] = backup[k];
      }
    }
  };
}

test('returns skipped cleanly when no email provider is configured', withCleanEnv(async () => {
  assert.equal(isEmailConfigured(), false);
  const res = await sendEmail({ to: 'owner@example.com', subject: 'Test', html: '<p>Hi</p>' });
  assert.equal(res.sent, false);
  assert.equal(res.skipped, true);
  assert.equal(res.reason, 'NO_EMAIL_PROVIDER_CONFIGURED');
}));

test('isEmailConfigured detects single secondary provider (Brevo or Mailjet)', withCleanEnv(async () => {
  process.env.BREVO_API_KEY = 'xkeysib-test';
  assert.equal(isEmailConfigured(), true);
  assert.deepEqual(getConfiguredEmailProviders(), ['brevo']);

  delete process.env.BREVO_API_KEY;
  process.env.MAILJET_API_KEY = 'mj-key';
  assert.equal(isEmailConfigured(), false); // needs secret too
  process.env.MAILJET_SECRET_KEY = 'mj-secret';
  assert.equal(isEmailConfigured(), true);
  assert.deepEqual(getConfiguredEmailProviders(), ['mailjet']);
}));

test('fails over Resend (429 quota) -> Brevo and cools down Resend on next send', withCleanEnv(async () => {
  process.env.RESEND_API_KEY = 're_test';
  process.env.BREVO_API_KEY = 'xkeysib-test';
  process.env.EMAIL_FROM = 'TouchQR <billing@touchqr.in>';

  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    if (url.includes('resend.com')) {
      return new Response(JSON.stringify({ message: 'Daily quota exceeded' }), { status: 429 });
    }
    return new Response(JSON.stringify({ messageId: 'brevo-123' }), { status: 201 });
  };

  const first = await sendEmail({ to: 'a@test.com', subject: 'Invoice', html: '<p>Paid</p>' });
  assert.equal(first.sent, true);
  assert.equal(first.provider, 'brevo');
  assert.equal(first.id, 'brevo-123');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.sender.email, 'billing@touchqr.in');
  assert.equal(calls[1].body.sender.name, 'TouchQR');

  // Second call should skip cooled-down Resend and hit Brevo directly
  const second = await sendEmail({ to: 'b@test.com', subject: 'Reset', html: '<p>Link</p>' });
  assert.equal(second.sent, true);
  assert.equal(second.provider, 'brevo');
  assert.equal(calls.length, 3);
}));

test('fails over Resend (throw) -> Brevo (500) -> Mailjet (200)', withCleanEnv(async () => {
  process.env.RESEND_API_KEY = 're_test';
  process.env.BREVO_API_KEY = 'xkeysib-test';
  process.env.MAILJET_API_KEY = 'mj-key';
  process.env.MAILJET_SECRET_KEY = 'mj-sec';

  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    if (url.includes('resend.com')) throw new Error('Network timeout');
    if (url.includes('brevo.com')) return new Response(JSON.stringify({ message: 'Upstream error' }), { status: 500 });
    return new Response(JSON.stringify({ Messages: [{ Status: 'success', To: [{ MessageID: 98765 }] }] }), { status: 200 });
  };

  const res = await sendEmail({ to: 'owner@test.com', subject: 'Alert', html: '<b>Hello</b>' });
  assert.equal(res.sent, true);
  assert.equal(res.provider, 'mailjet');
  assert.equal(res.id, '98765');
  assert.equal(urls.length, 3);
}));

test('respects EMAIL_PROVIDER_ORDER and still attempts last-resort delivery if all in cooldown', withCleanEnv(async () => {
  process.env.RESEND_API_KEY = 're_test';
  process.env.BREVO_API_KEY = 'xkeysib-test';
  process.env.EMAIL_PROVIDER_ORDER = 'brevo,resend';

  assert.deepEqual(getConfiguredEmailProviders(), ['brevo', 'resend']);

  let mode = 'fail429';
  globalThis.fetch = async (url) => {
    if (mode === 'fail429') return new Response(JSON.stringify({ message: 'rate limit' }), { status: 429 });
    return new Response(JSON.stringify({ messageId: 'recovered-1' }), { status: 200 });
  };

  const failed = await sendEmail({ to: 'x@test.com', subject: 'S', html: '<p>x</p>' });
  assert.equal(failed.sent, false);
  assert.equal(failed.attempts.length, 2);

  // Even though both providers are in cooldown, critical email still tries them
  mode = 'ok';
  const recovered = await sendEmail({ to: 'x@test.com', subject: 'S', html: '<p>x</p>' });
  assert.equal(recovered.sent, true);
  assert.equal(recovered.provider, 'brevo');
}));
