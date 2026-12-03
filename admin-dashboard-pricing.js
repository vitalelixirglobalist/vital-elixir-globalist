/* Shared, browser-safe admin cart quote adapter.
 * Pricing V2 comes from the same published catalogue engine as the customer cart.
 * Legacy carts use the same private quote API as the customer cart; never fall back
 * to the retired per-item final_price_* fields or add per-item shipping. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.adminDashboardPricing = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const validMoney = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const money = (value) => '$' + Number(value).toFixed(2);

  async function estimateCart(items, catalogue, v2Engine, legacyQuote) {
    const saved = Array.isArray(items) ? items : [];
    if (!saved.length) return { status: 'empty', items: [], lines: [], count: 0 };
    const v2Count = saved.filter(item => item?.pricingMode === 'v2').length;
    if (v2Count !== 0 && v2Count !== saved.length) {
      return { status: 'unavailable', mode: 'mixed', items: saved, count: saved.length,
        reason: 'Mixed legacy and V2 selections. Customer must reselect the old medicines.' };
    }

    try {
      if (v2Count === saved.length) {
        if (typeof v2Engine?.quote !== 'function') throw Error('Published pricing engine unavailable');
        const quote = v2Engine.quote(saved, catalogue);
        if (![quote.merchandiseUsd, quote.shippingUsd, quote.finalUsd].every(validMoney)) {
          throw Error('Published quotation is incomplete');
        }
        const byKey = new Map((catalogue || []).map(p => [p.manager_key, p]));
        const bySavedKey = new Map(saved.map(item => [item.managerKey, item]));
        const lines = quote.lines.map(line => {
          const product = byKey.get(line.managerKey);
          const original = bySavedKey.get(line.managerKey);
          return {
            managerKey: line.managerKey,
            name: product?.name || original?.name || line.managerKey,
            pack: product?.packaging?.label || original?.pack || 'Pack',
            packCount: line.packCount,
            units: line.units,
            amountUsd: line.medicationUsd
          };
        });
        return { status: 'ready', mode: 'v2', items: saved, count: saved.length,
          lines, merchandiseUsd: quote.merchandiseUsd,
          shippingUsd: quote.shippingUsd, finalUsd: quote.finalUsd };
      }

      if (typeof legacyQuote !== 'function') throw Error('Legacy quote service unavailable');
      const quote = await legacyQuote(saved);
      if (![quote.merchandiseUsd, quote.shippingUsd, quote.finalUsd].every(validMoney)) {
        throw Error('Legacy quotation is incomplete');
      }
      return { status: 'ready', mode: 'legacy', items: saved, count: saved.length, lines: [],
        merchandiseUsd: quote.merchandiseUsd, shippingUsd: quote.shippingUsd,
        finalUsd: quote.finalUsd };
    } catch (error) {
      return { status: 'unavailable', mode: v2Count ? 'v2' : 'legacy',
        items: saved, count: saved.length,
        reason: error?.message || 'Quotation unavailable' };
    }
  }

  return { estimateCart, money };
});
