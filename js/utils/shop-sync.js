const ShopSync = (() => {
  const DEFAULT_URL = 'https://www.pill4.me';
  const STATUS_KEY = 'pos_shop_sync_status';
  const SYNC_MS = 300000;
  /* The website's Sync now button only takes effect when the POS next checks
     in, so this interval is how long an admin waits for it. It is also what
     the website reads as "POS online", which is why the check-in runs even
     when the five-minute schedule is off. */
  const CHECK_IN_MS = 30000;
  let running = false;
  let pending = false;
  let checkingIn = false;
  let lastCheckIn = null;
  let timer;

  function shopUrl(value) {
    const url = new URL(value || DEFAULT_URL);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('Enter an HTTPS shop URL with no path.');
    }
    return url.origin;
  }

  function status() {
    try { return JSON.parse(localStorage.getItem(STATUS_KEY)); }
    catch { return null; }
  }

  function orderDate(order) {
    // Transaction reports compare local date strings, including during an active shift.
    const date = new Date(order.created_at);
    const safeText = (value, max) => typeof value === 'string' && value.length > 0 &&
      value.length <= max && !/[<>&\x00-\x1f]/.test(value);
    const money = value => Number.isSafeInteger(value) && value >= 0;
    if (!safeText(order.id, 128) || !safeText(order.order_no, 80) || order.status !== 'paid' ||
        !['pickup', 'ship'].includes(order.fulfillment) || Number.isNaN(date.getTime()) ||
        !['subtotal_cents', 'discount_cents', 'shipping_cents', 'tax_cents', 'total_cents'].every(key => money(order[key])) ||
        !Array.isArray(order.lines) || !order.lines.length ||
        !order.lines.every(line => line && typeof line.name === 'string' && line.name.trim() &&
          line.name.length <= 500 && Number.isSafeInteger(line.qty) && line.qty > 0 &&
          money(line.unit_cents) && money(line.qty * line.unit_cents) && typeof line.gst === 'boolean' &&
          (line.upc == null || safeText(line.upc, 80)) &&
          (line.pos_id === null || (Number.isSafeInteger(line.pos_id) && line.pos_id > 0 &&
            ['catalog', 'custom'].includes(line.pos_source))))) {
      throw new Error('The website returned an invalid paid order.');
    }
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
  }

  async function run({ manual = false } = {}) {
    if (running) return { message: 'Website sync is already running.' };
    running = true;
    let recorded = 0;
    let sent = 0;
    let hidden = 0;
    let photos = 0;
    let photoFails = 0;
    let photosAsked = 0;
    try {
      const config = await Config.getAll();
      if (!manual && config.shop_enabled !== true) return { message: 'Automatic website sync is off.' };
      if (!config.shop_key) throw new Error('Enter the website sync key first.');
      const url = shopUrl(config.shop_url);
      const request = async (operation, body) => {
        const result = await window.electronAPI.shopRequest(url, config.shop_key, operation, body);
        if (result.error) throw new Error(result.error);
        return result.data;
      };
      const acknowledged = new Set();
      while (true) {
        const data = await request('orders');
        if (!Array.isArray(data?.orders) || data.orders.length > 50) throw new Error('Invalid order response.');
        if (!data.orders.length) break;
        const ids = new Set();
        for (const order of data.orders) {
          if (!order || typeof order !== 'object' || acknowledged.has(order.id)) throw new Error('The website returned an order after acknowledgment.');
          const date = orderDate(order);
          if (DB.recordWebOrder({
            ...order,
            lines: order.lines.map(line => ({ ...line, name: line.name.replace(/[<>&]/g, ' ').trim() || 'Website item' })),
            clover_payment_id: typeof order.clover_payment_id === 'string' &&
              /^[\w-]{1,128}$/.test(order.clover_payment_id) ? order.clover_payment_id : null,
            last4: /^\d{4}$/.test(order.last4 || '') ? order.last4 : null,
          }, date)) recorded++;
          ids.add(order.id);
        }
        if (!(await DB.flush())) throw new Error('Could not save website orders to disk. Sync will retry.');
        const ack = await request('ack', { ids: [...ids] });
        if (ack?.ok !== true) throw new Error('The website did not confirm order acknowledgment.');
        for (const id of ids) acknowledged.add(id);
      }
      const items = await DB.getShopProducts(url);
      /* The website names the photos it is still missing in each products
         response. One photo that will not go must not fail the sync — the
         website asks for it again on every cycle until it lands, so there is
         nothing here to remember. */
      const uploaded = new Set();
      const byKey = new Map(items.filter(item => item.photo_hash)
        .map(item => [`${item.source}:${item.id}`, item]));
      const uploadPhotos = async needed => {
        if (!Array.isArray(needed)) return;
        for (const want of needed) {
          const key = `${want?.source}:${want?.id}`;
          if (uploaded.has(key)) continue;
          const item = byKey.get(key);
          if (!item) {
            // Not a photo this cycle offered — a stale request, not a failure of ours.
            console.warn('[Website shop] photo asked for but not sent this cycle:', key);
            continue;
          }
          uploaded.add(key);
          photosAsked++;
          try {
            let jpeg = DB.getProductPhoto(item.source, item.id);
            if (jpeg === null) throw new Error('The photo was removed before it could be sent.');
            /* Every photo the POS stores is already inside this cap, so this is
               a guard, not a step: a photo from an older install (or one over
               the website's 3 MB limit) is shrunk rather than refused. The hash
               stays the one sent with the product, so the website does not ask
               again for a photo it already has. */
            if (jpeg.length > Photo.MAX_CHARS) jpeg = await Photo.recompress(jpeg);
            const result = await request('photo',
              { source: item.source, id: item.id, photo_hash: item.photo_hash, jpeg });
            if (result?.ok !== true) throw new Error('The website did not accept the photo.');
            photos++;
          } catch (error) {
            photoFails++;
            console.warn('[Website shop] photo', key, error.message);
          }
        }
      };
      for (let offset = 0; offset < items.length; offset += 500) {
        const batch = items.slice(offset, offset + 500);
        // Track attempted listings before sending, including when the response is lost.
        DB.rememberShopListings(url, batch, false);
        if (!(await DB.flush())) throw new Error('Could not save listing history. Sync will retry.');
        const result = await request('products', { items: batch });
        if (result?.ok !== true || result.errors?.length) throw new Error(
          `The website rejected a product batch${Array.isArray(result?.errors) ? ` (${result.errors.length} errors)` : ''}.`);
        DB.rememberShopListings(url, batch, true);
        if (!(await DB.flush())) throw new Error('Could not save the website listing result. Sync will retry.');
        sent += batch.filter(item => item.sync).length;
        hidden += batch.filter(item => !item.sync).length;
        await uploadPhotos(result.need_photos);
      }
      return saveStatus(true, `${recorded} new orders, ${sent} products sent, ${hidden} products hidden.` +
        (photosAsked ? ` ${photos} photo${photos === 1 ? '' : 's'} uploaded, ${photoFails} failed.` : ''));
    } catch (error) {
      return saveStatus(false, error.message);
    } finally {
      running = false;
      /* Drained here rather than in requestSync so that a cycle the website
         asked for is still run when the sync it waited on was started by the
         five-minute timer or by the Sync now button. */
      if (pending) requestSync();
    }
  }

  /* The website's Sync now button reaches the POS through checkIn(). A request
     that lands mid-sync must never start a second one — two cycles at once
     would re-send orders the first has not acknowledged yet — so it queues
     exactly one more cycle, however many times it is asked for. */
  async function requestSync() {
    pending = true;
    if (running) return;
    while (pending) {
      pending = false;
      await run({ manual: true });
    }
  }

  /* Checks in with the website. A failed check-in is not an event: no popup,
     no saved sync status, nothing that can stop the till. It is recorded in
     memory so Settings can say whether the website's button will work. */
  async function checkIn() {
    if (checkingIn) return lastCheckIn;
    checkingIn = true;
    try {
      const config = await Config.getAll();
      if (!config.shop_key) return (lastCheckIn = null);
      const url = shopUrl(config.shop_url);
      const result = await window.electronAPI.shopRequest(url, config.shop_key, 'poll');
      if (result.error) throw new Error(result.error);
      const wanted = result.data?.sync === true;
      saveCheckIn(true, wanted ? 'The website asked for a sync.' : 'The website is reachable.');
      if (wanted) await requestSync();
    } catch (error) {
      saveCheckIn(false, error.message);
    } finally {
      checkingIn = false;
    }
    return lastCheckIn;
  }

  function saveCheckIn(ok, message) {
    const changed = lastCheckIn?.ok !== ok;
    lastCheckIn = { ok, message, at: new Date().toISOString() };
    /* Only on a change: an open Settings page must not re-render twice a minute. */
    if (changed) window.dispatchEvent(new Event('shop-sync-status'));
  }

  function saveStatus(ok, message) {
    const result = { ok, message, at: new Date().toISOString() };
    localStorage.setItem(STATUS_KEY, JSON.stringify(result));
    if (!ok) console.warn('[Website shop]', message);
    window.dispatchEvent(new Event('shop-sync-status'));
    return result;
  }

  function start() {
    if (timer || !window.electronAPI?.shopRequest) return;
    timer = setInterval(run, SYNC_MS);
    setInterval(checkIn, CHECK_IN_MS);
  }

  return { DEFAULT_URL, CHECK_IN_MS, shopUrl, status, run, requestSync, checkIn,
    lastCheckIn: () => lastCheckIn, start };
})();
