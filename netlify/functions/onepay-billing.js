// What Settings > Billing calls for card payments (OnePay): status, start a card subscription, cancel it at the end of the period.
// The price comes from the business's plan (set by an administrator), never from the browser. Access is granted by onepay-webhook,
// not by the customer coming back to the site.
const { guard, reply, trustedLink } = require('../lib/security');
const lib = require('../lib/appwrite');
const onepay = require('../lib/onepay');
const log = require('../lib/log').createLogger('onepay-billing');

exports.handler = async function handler(event) {
  const blocked = guard(event, { name: 'onepay-billing', methods: ['POST'], limit: 30, windowMs: 600000, maxBody: 5000 });
  if (blocked) return blocked;
  try {
    const user = await lib.getUserFromEvent(event);
    if (!user || !user.id) return reply(event, 401, { ok: false, error: 'Sign in first.' });
    let body = {};
    try { body = JSON.parse(event.body || '{}'); } catch (_) { /* empty */ }
    const enabled = !!(process.env.ONEPAY_APP_TOKEN && process.env.ONEPAY_HASH_SALT);
    const action = String(body.action || 'status');
    const own = await lib.getDocument('users', user.id).catch(function() { return null; });
    const uid = lib.clean(own && own.data && own.data.ownerUid, 240) || user.id;
    const profile = uid === user.id ? (own && own.data || {}) : ((await lib.getDocument('users', uid).catch(function() { return null; })) || {}).data || {};
    const subId = profile.posOnepaySubscriptionId || '';

    if (action === 'status') return reply(event, 200, { ok: true, enabled, subscribed: !!subId, cancelAtPeriodEnd: profile.posOnepayCancelAtPeriodEnd === true });
    if (!enabled) return reply(event, 503, { ok: false, error: 'Card payments are not switched on yet. Pay by bank transfer for now.' });

    if (action === 'cancel') {
      if (!subId) return reply(event, 400, { ok: false, error: 'There is no card subscription to cancel.' });
      await onepay.api('POST', '/subscriptions/' + encodeURIComponent(subId), { cancel_at_period_end: true });
      await lib.upsertDocument('users', uid, { posOnepayCancelAtPeriodEnd: true, updatedAt: new Date().toISOString() }, true);
      log.info('cancel at period end', { uid });
      return reply(event, 200, { ok: true });
    }

    if (action === 'checkout') {
      const cycle = body.cycle === 'annual' ? 'annual' : 'monthly';
      const workspace = await lib.getDocument('users/' + uid + '/pos', 'main').catch(function() { return null; });
      const settings = workspace && workspace.data && workspace.data.payload && workspace.data.payload.settings || {};
      const tier = String(settings.plan && settings.plan.tier || 'starter').toLowerCase();
      if (onepay.TIERS.indexOf(tier) === -1) return reply(event, 400, { ok: false, error: 'This plan is arranged with our team. Contact us to pay.' });
      const email = lib.clean(user.email || profile.email, 320);
      const back = trustedLink(body.returnTo);
      if (!email || !back) return reply(event, 400, { ok: false, error: 'Could not start the card payment from here.' });
      const prices = await onepay.api('GET', '/prices?active=true&lookup_keys=' + onepay.priceKey(tier, cycle));
      const price = prices.data && prices.data[0];
      if (!price) { log.error('price missing', null, { key: onepay.priceKey(tier, cycle) }); return reply(event, 503, { ok: false, error: 'This plan is not set up for card payment yet. Contact us.' }); }
      const sep = back.indexOf('?') === -1 ? '?' : '&';
      const meta = { uid, tier, cycle };
      const session = await onepay.api('POST', '/checkout/sessions', {
        mode: 'subscription', customer_email: email, line_items: [{ price: price.id, quantity: 1 }],
        success_url: back + sep + 'card=done&session_id={CHECKOUT_SESSION_ID}', cancel_url: back + sep + 'card=cancelled',
        metadata: meta, subscription_data: { metadata: meta }
      });
      log.info('checkout started', { uid, tier, cycle });
      return reply(event, 200, { ok: true, url: session.url });
    }
    return reply(event, 400, { ok: false, error: 'Unknown action.' });
  } catch (error) {
    log.error('billing request failed', error);
    return reply(event, error.statusCode === 503 ? 503 : 502, { ok: false, error: 'The card payment service could not be reached. Please try again.' });
  }
};
