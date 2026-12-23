// Daily billing run: creates the invoice that is due (5 days before its due date) for every POS account, and refreshes the warning and lock dates.
// Only accounts that could need an invoice today are opened, so the run stays short. The same step also runs when a customer opens Billing & Payments.
const lib = require('../lib/appwrite');
const billing = require('../lib/billing-cycle');
const onepay = require('../lib/onepay');
const log = require('../lib/log').createLogger('billing-scheduled');

const isPosOwner = function(d) { return !d.ownerUid && (d.posEnabled === true || d.posPlan === 'pos' || d.plan === 'pos' || d.currentPlan === 'pos' || /(^|-)pos($|-)/i.test(String(d.product || ''))); };

exports.handler = async function handler() {
  const today = billing.slDay(Date.now());
  const rows = await lib.queryDocuments('users', { fetchLimit: 5000 });
  let created = 0, charged = 0, failed = 0;
  for (const row of rows) {
    if (!isPosOwner(row.data || {}) || !billing.enabled(row.data) || !(billing.nextStart(row.data, today) || row.data.posAutopay === true)) continue;
    try {
      if (await billing.ensure(lib, row.id)) created += 1;
      if (process.env.ONEPAY_APP_TOKEN) charged += await billing.autopay(lib, onepay.api, row.id);
    } catch (e) { failed += 1; log.error('billing run failed for an account', e, { uid: row.id }); }
  }
  log.info('billing run done', { created, charged, failed });
  return { statusCode: 200, body: JSON.stringify({ ok: true, created, charged, failed }) };
};
