const test = require('node:test');
const assert = require('node:assert/strict');
const b = require('../netlify/lib/billing-cycle');

test('the next billing date is the next 10th', () => {
  assert.equal(b.nextTenth('2026-12-24'), '2027-01-10');
  assert.equal(b.nextTenth('2026-12-10'), '2027-01-10');
  assert.equal(b.nextTenth('2026-01-05'), '2026-01-10');
});

test('a part-month bill is package x days / 30, rounded to a whole number', () => {
  const p = b.periodFor('2026-12-24', 'monthly');
  assert.deepEqual([p.periodEnd, p.days, p.partial], ['2027-01-10', 17, true]);
  assert.equal(b.periodAmount(5500, p), 3117); // 3116.67
  assert.equal(b.periodAmount(1000, { partial: true, days: 17 }), 567); // 566.67
  assert.equal(b.periodAmount(5500, b.periodFor('2027-01-10', 'monthly')), 5500); // starting on the 10th is a full month
  assert.equal(b.periodAmount(5500, b.periodFor('2026-12-11', 'monthly')), 5500); // 30 days
});

test('yearly bills run a year from the start date', () => {
  const p = b.periodFor('2026-12-24', 'annual');
  assert.deepEqual([p.periodStart, p.periodEnd], ['2026-12-24', '2027-12-24']);
});

test('builds the invoice with tax and a stable number', () => {
  const inv = b.buildInvoice('uid12345', { plan: { tier: 'business' }, invoiceTax: { enabled: true, rate: 10 } }, 'monthly', '2026-12-24', '2026-12-19T00:00:00Z');
  assert.equal(inv.number, 'INV-POS-UID123-20261224');
  assert.deepEqual([inv.lines[0].price, inv.tax.amount, inv.amount], [4250, 425, 4675]); // 7500 x 17 / 30
  assert.deepEqual([inv.periodStart, inv.periodEnd, inv.dueDate, inv.status], ['2026-12-24', '2027-01-10', '2026-12-24', 'unpaid']);
  assert.equal(b.buildInvoice('u', { plan: { tier: 'enterprise' } }, 'monthly', '2026-12-10', ''), null); // quoted plans are not billed automatically
  assert.equal(b.buildInvoice('u', { plan: { tier: 'pro', exceptionAmount: 12000 } }, 'annual', '2026-12-10', '').amount, 12000);
});

test('an invoice is due to be made 5 days before it starts, once, for accounts that can be billed', () => {
  const trial = { posInvoiceBilling: true, posTrialEnd: '2026-12-24T10:00:00+05:30', posPaid: false };
  assert.equal(b.nextStart(trial, '2026-12-18'), '');
  assert.equal(b.nextStart(trial, '2026-12-19'), '2026-12-24');
  const paid = { posInvoiceBilling: true, posPaid: true, posNextPaymentDue: b.dayStartIso('2027-01-10') };
  assert.equal(b.nextStart(paid, '2027-01-04'), '');
  assert.equal(b.nextStart(paid, '2027-01-05'), '2027-01-10'); // invoiced on the 5th, due on the 10th
  assert.equal(b.nextStart({ ...paid, posAccountPaused: true }, '2027-01-08'), '');
  assert.equal(b.nextStart({ ...paid, posAccountStatus: 'test' }, '2027-01-08'), '');
  assert.equal(b.nextStart({ ...paid, posOnepaySubscriptionId: 'sub_1', posSubscriptionStatus: 'active' }, '2027-01-08'), ''); // card auto-renew bills itself
  assert.equal(b.nextStart({ ...paid, posOnepaySubscriptionId: 'sub_1', posSubscriptionStatus: 'past_due' }, '2027-01-08'), '2027-01-10');
});

test('the POS locks 5 days after the oldest unpaid invoice was due; relief moves the lock later', () => {
  const unpaid = [{ number: 'B', status: 'unpaid', dueDate: '2027-02-10', amount: 100 }, { number: 'A', status: 'unpaid', dueDate: '2027-01-10', amount: 4675 }, { number: 'C', status: 'paid', dueDate: '2026-12-10', amount: 9 }];
  const f = b.lockFields(unpaid);
  assert.equal(f.posBillingInvoice, 'A');
  assert.equal(f.posBillingAmount, 4775);
  assert.equal(f.posBillingLockAt, '2027-01-14T18:30:00.000Z'); // the 15th, 00:00 in Sri Lanka
  assert.equal(b.lockFields(unpaid, '2027-01-20T00:00:00.000Z').posBillingLockAt, '2027-01-20T00:00:00.000Z');
  assert.equal(b.lockFields([{ status: 'paid', dueDate: '2027-01-10' }]).posBillingLockAt, '');
});

// an in-memory stand-in for netlify/lib/appwrite.js
function fakeLib(docs) {
  const key = (path, id) => path + '|' + id;
  return {
    docs,
    getDocument: async (path, id) => (docs.has(key(path, id)) ? { id, data: docs.get(key(path, id)) } : null),
    upsertDocument: async (path, id, data) => { docs.set(key(path, id), Object.assign({}, docs.get(key(path, id)), data)); },
    queryDocuments: async (path) => [...docs.entries()].filter(([k]) => k.startsWith(path + '|')).map(([k, data]) => ({ id: k.slice(path.length + 1), data }))
  };
}

test('the billing run makes one invoice, warns and locks, and a payment moves the account on', async () => {
  const docs = new Map([
    ['users|u1', { posInvoiceBilling: true, posPaid: true, posNextPaymentDue: b.dayStartIso('2027-01-10'), posBillingCycle: 'monthly' }],
    ['users/u1/pos|main', { payload: { settings: { plan: { tier: 'starter' } } } }]
  ]);
  const lib = fakeLib(docs);
  const on5th = Date.parse('2027-01-05T04:00:00Z');
  const inv = await b.ensure(lib, 'u1', on5th);
  assert.equal(inv.amount, 5500);
  assert.equal(await b.ensure(lib, 'u1', on5th + 86400000), null); // not made twice
  let u = docs.get('users|u1');
  assert.deepEqual([u.posBillingInvoice, u.posBillingAmount], [inv.number, 5500]);
  assert.equal(u.posBillingLockAt, b.dayStartIso('2027-01-15'));
  // paid: access runs to the end of the invoice's period and the warning clears
  await lib.upsertDocument('users/u1/posInvoices', inv.number, { status: 'paid' });
  await b.settle(lib, 'u1', { ...inv, status: 'paid' });
  u = docs.get('users|u1');
  assert.equal(u.posNextPaymentDue, b.dayStartIso('2027-02-10'));
  assert.equal(u.posBillingLockAt, '');
  // the next bill is made on 5 Feb
  assert.equal((await b.ensure(lib, 'u1', Date.parse('2027-02-05T04:00:00Z'))).periodStart, '2027-02-10');
});

test('a bank transfer confirmed by an administrator pays the oldest unpaid invoice', async () => {
  const docs = new Map([['users|u2', { posInvoiceBilling: true, posPaid: true, posNextPaymentDue: b.dayStartIso('2027-01-10') }], ['users/u2/posInvoices|X', { number: 'X', status: 'unpaid', dueDate: '2027-01-10', periodEnd: '2027-02-10', period: 'monthly', amount: 5500 }]]);
  await b.settleOldest(fakeLib(docs), 'u2', 'admin');
  assert.equal(docs.get('users/u2/posInvoices|X').status, 'paid');
  assert.equal(docs.get('users|u2').posNextPaymentDue, b.dayStartIso('2027-02-10'));
});

test('auto pay charges due invoices once, to the saved card; a declined charge is tried again', async () => {
  const docs = new Map([
    ['users|u3', { posInvoiceBilling: true, posAutopay: true, posAutopayCustomerId: 'cus_1', posAutopayMethod: 'tok_1' }],
    ['users/u3/posInvoices|A', { number: 'A', status: 'unpaid', dueDate: '2027-01-10', amount: 5500 }],
    ['users/u3/posInvoices|B', { number: 'B', status: 'unpaid', dueDate: '2027-02-10', amount: 5500 }]
  ]);
  const lib = fakeLib(docs), calls = [];
  const api = async (m, path, body, key) => { calls.push({ path, body, key }); return { id: 'pay_1', status: 'pending' }; };
  const on10th = Date.parse('2027-01-10T04:00:00Z');
  assert.equal(await b.autopay(lib, api, 'u3', on10th), 1); // B is not due yet
  assert.deepEqual([calls[0].path, calls[0].body.amount, calls[0].body.customer, calls[0].body.payment_method, calls[0].body.metadata], ['/payments', 550000, 'cus_1', 'tok_1', { uid: 'u3', invoice: 'A' }]);
  assert.equal(await b.autopay(lib, api, 'u3', on10th + 86400000), 0); // a charge is under way: never charged twice
  docs.get('users/u3/posInvoices|A').autopayRef = ''; // payment.failed released it
  const declined = async () => ({ id: 'pay_2', status: 'declined', decline_code: 'insufficient_funds' });
  assert.equal(await b.autopay(lib, declined, 'u3', on10th + 2 * 86400000), 0);
  assert.equal(docs.get('users/u3/posInvoices|A').autopayDecline, 'insufficient_funds');
  assert.equal(await b.autopay(lib, api, 'u3', on10th + 3 * 86400000), 1); // next day: tried again
  assert.equal(await b.autopay(lib, api, 'nobody-has-no-card', on10th), 0);
});

test('with the switch off nothing is invoiced, locked or charged, and an old unpaid invoice does not lock the POS', async () => {
  const off = { posPaid: true, posNextPaymentDue: b.dayStartIso('2027-01-10'), posAutopay: true, posAutopayCustomerId: 'c', posAutopayMethod: 't', posBillingLockAt: '2027-01-01T00:00:00Z' };
  assert.equal(b.nextStart(off, '2027-01-08'), '');
  assert.equal(b.enabled(off), false);
  const docs = new Map([['users|u4', off], ['users/u4/posInvoices|X', { number: 'X', status: 'unpaid', dueDate: '2026-12-01', amount: 5500, periodEnd: '2027-02-10' }], ['users/u4/pos|main', { payload: { settings: { plan: { tier: 'starter' } } } }]]);
  const lib = fakeLib(docs);
  assert.equal(await b.ensure(lib, 'u4', Date.parse('2027-01-08T04:00:00Z')), null);
  assert.equal(docs.get('users|u4').posBillingLockAt, ''); // an earlier lock date is cleared
  let called = 0;
  assert.equal(await b.autopay(lib, async () => { called += 1; return {}; }, 'u4', Date.parse('2027-01-12T04:00:00Z')), 0);
  assert.equal(called, 0);
  await b.settleOldest(lib, 'u4', 'admin');
  assert.equal(docs.get('users/u4/posInvoices|X').status, 'unpaid');
  assert.equal(docs.get('users|u4').posNextPaymentDue, b.dayStartIso('2027-01-10')); // dates untouched
});
