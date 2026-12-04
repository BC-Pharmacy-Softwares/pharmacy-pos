const ShopSync = (() => {
  const DEFAULT_URL = 'https://www.pill4.me';
  const STATUS_KEY = 'pos_shop_sync_status';
  let running = false;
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
      const items = DB.getShopProducts(url);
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
      }
      return saveStatus(true, `${recorded} new orders, ${sent} products sent, ${hidden} products hidden.`);
    } catch (error) {
      return saveStatus(false, error.message);
    } finally {
      running = false;
    }
  }

  function saveStatus(ok, message) {
    const result = { ok, message, at: new Date().toISOString() };
    localStorage.setItem(STATUS_KEY, JSON.stringify(result));
    if (!ok) console.warn('[Website shop]', message);
    window.dispatchEvent(new Event('shop-sync-status'));
    return result;
  }

  function start() {
    if (!timer && window.electronAPI?.shopRequest) timer = setInterval(run, 300000);
  }

  return { DEFAULT_URL, shopUrl, status, run, start };
})();
