const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { verifySignature, planEvent, priceKey } = require('../netlify/lib/onepay');

const sign = (secret, body, t) => 't=' + t + ',v1=' + crypto.createHmac('sha256', secret).update(t + '.' + body).digest('hex');

test('accepts a correctly signed event and rejects tampering, a wrong salt and a replay', () => {
  const body = '{"id":"evt_1","type":"invoice.paid"}', now = 1764652900;
  assert.equal(verifySignature('salt', body, sign('salt', body, 1764652812), now), true);
  assert.equal(verifySignature('salt', body + ' ', sign('salt', body, 1764652812), now), false);
  assert.equal(verifySignature('other', body, sign('salt', body, 1764652812), now), false);
  assert.equal(verifySignature('salt', body, sign('salt', body, 1764652812), now + 400), false);
  assert.equal(verifySignature('salt', body, '', now), false);
  assert.equal(verifySignature('', body, sign('', body, 1764652812), now), false);
});

test('price lookup keys follow the plan and period', () => {
  assert.equal(priceKey('business', 'annual'), 'pos_business_yearly');
  assert.equal(priceKey('starter', 'monthly'), 'pos_starter_monthly');
});

const NOW = '2026-12-16T10:00:00.000Z';
const sub = { id: 'sub_1', metadata: { uid: 'u1', tier: 'pro', cycle: 'annual' } };

test('a paid invoice marks the business paid until the invoice period end and records the payment', () => {
  const r = planEvent({ type: 'invoice.paid', data: { object: { id: 'in_9', subscription: 'sub_1', period_end: 1798000000, amount_paid: 18000000 } } }, sub, {}, NOW);
  assert.equal(r.uid, 'u1');
  assert.equal(r.patch.posPaid, true);
  assert.equal(r.patch.posSubscriptionStatus, 'active');
  assert.equal(r.patch.posNextPaymentDue, new Date(1798000000 * 1000).toISOString());
  assert.equal(r.patch.posBillingCycle, 'annual');
  assert.deepEqual([r.payment.id, r.payment.amountLkr, r.payment.status, r.payment.tier], ['onepay-in_9', 180000, 'verified', 'pro']);
});

test('a paid invoice keeps a Test account a Test account', () => {
  const r = planEvent({ type: 'invoice.paid', data: { object: { id: 'in_9', period_end: 1798000000 } } }, sub, { posAccountStatus: 'test' }, NOW);
  assert.equal(r.patch.posAccountStatus, 'test');
});

test('checkout completion links the subscription and replaces an older one', () => {
  const ev = { type: 'checkout.session.completed', data: { object: { mode: 'subscription', subscription: 'sub_2', customer: 'cus_1', metadata: { uid: 'u1', cycle: 'monthly' } } } };
  const r = planEvent(ev, null, { posOnepaySubscriptionId: 'sub_1' }, NOW);
  assert.equal(r.patch.posOnepaySubscriptionId, 'sub_2');
  assert.equal(r.cancelSubscription, 'sub_1');
  assert.equal(r.patch.posPaid, undefined); // access comes from the paid invoice, not from the redirect
  assert.equal(planEvent(ev, null, { posOnepaySubscriptionId: 'sub_2' }, NOW).cancelSubscription, '');
  assert.equal(planEvent({ ...ev, data: { object: { ...ev.data.object, mode: 'setup' } } }, null, {}, NOW), null);
});

test('a declined renewal marks it past due; the end of a replaced subscription changes nothing', () => {
  const profile = { posOnepaySubscriptionId: 'sub_1', posPaid: true };
  assert.equal(planEvent({ type: 'invoice.payment_failed', data: { object: { id: 'in_1' } } }, sub, profile, NOW).patch.posSubscriptionStatus, 'past_due');
  const ended = { type: 'customer.subscription.deleted', data: { object: sub } };
  assert.equal(planEvent(ended, null, profile, NOW).patch.posPaid, false);
  assert.equal(planEvent(ended, null, { posOnepaySubscriptionId: 'sub_2' }, NOW), null);
});

test('other events are ignored', () => {
  assert.equal(planEvent({ type: 'customer.created', data: { object: {} } }, null, {}, NOW), null);
  assert.equal(planEvent({ type: 'invoice.paid', data: { object: { id: 'x' } } }, { id: 's', metadata: {} }, {}, NOW), null);
});

const inv = { status: 'unpaid', tier: 'business' };
const authEv = (type) => ({ type, data: { object: { id: 'auth_1', amount: 750000, onepay_transaction_id: 'T1', metadata: { uid: 'u1', invoice: 'INV-1' } } } });

test('an authorized invoice payment is captured; a captured one marks the invoice paid and extends access once', () => {
  assert.equal(planEvent(authEv('authorization.authorized'), null, {}, NOW, inv).capture, 'auth_1');
  const r = planEvent(authEv('authorization.captured'), null, { posNextPaymentDue: '2027-01-10T00:00:00.000Z', posBillingCycle: 'monthly' }, NOW, inv);
  assert.equal(r.invoiceUpdate.fields.status, 'paid');
  assert.equal(r.patch.posNextPaymentDue, '2027-02-10T00:00:00.000Z'); // a month on from the current due date, which is still ahead
  assert.equal(r.payment.amountLkr, 7500);
  assert.equal(planEvent(authEv('authorization.captured'), null, {}, NOW, { ...inv, status: 'paid' }), null); // a repeated event changes nothing
  assert.equal(planEvent(authEv('authorization.authorized'), null, {}, NOW, null), null); // not a dashboard invoice
});

test('a saved card turns auto pay on; payment events settle or release the invoice', () => {
  const now = '2027-01-10T04:00:00.000Z';
  const saved = planEvent({ type: 'checkout.session.completed', data: { object: { mode: 'setup', customer: 'cus_1', payment_method: 'tok_1', metadata: { uid: 'u1', autopay: '1' } } } }, null, {}, now);
  assert.deepEqual([saved.uid, saved.patch.posAutopay, saved.patch.posAutopayCustomerId, saved.patch.posAutopayMethod], ['u1', true, 'cus_1', 'tok_1']);
  assert.equal(planEvent({ type: 'checkout.session.completed', data: { object: { mode: 'setup', customer: 'c', payment_method: 't', metadata: { uid: 'u1' } } } }, null, {}, now), null); // not an auto pay card
  const inv = { status: 'unpaid', period: 'monthly', periodEnd: '2027-02-10', tier: 'starter' };
  const paid = planEvent({ type: 'payment.succeeded', data: { object: { id: 'pay_1', amount: 550000, metadata: { uid: 'u1', invoice: 'A' } } } }, null, { posPaid: true }, now, inv);
  assert.deepEqual([paid.invoiceUpdate.fields.status, paid.invoiceUpdate.fields.paidBy, paid.payment.amountLkr, paid.patch.posNextPaymentDue], ['paid', 'auto pay', 5500, '2027-02-09T18:30:00.000Z']);
  assert.equal(planEvent({ type: 'payment.succeeded', data: { object: { id: 'pay_1', amount: 1, metadata: { uid: 'u1', invoice: 'A' } } } }, null, {}, now, { ...inv, status: 'paid' }), null);
  const failed = planEvent({ type: 'payment.failed', data: { object: { decline_code: 'card_declined', metadata: { uid: 'u1', invoice: 'A' } } } }, null, {}, now);
  assert.deepEqual([failed.invoiceUpdate.id, failed.invoiceUpdate.fields.autopayRef], ['A', '']);
});
