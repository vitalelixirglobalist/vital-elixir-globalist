const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const adminPricing = require('../admin-dashboard-pricing.js');

// Load the exact same published pricing engine used in customer cart.html.
const windowContext = {};
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, '..', 'pricing-v2.js'), 'utf8'),
  { window: windowContext },
  { filename: 'pricing-v2.js' }
);
const engine = windowContext.vitalPricingV2;
const catalogue = [
  { manager_key: 'P1001', name: 'Medicine A',
    composition: 'Ingredient A',
    packaging: { label: '10 Tablets/Strip', pack_unit: 'strip', units_per_pack: 10, packs_per_box: 10 },
    pricing_v2: { price_per_pack_cents: 1000 } },
  { manager_key: 'P1002', name: 'Medicine B',
    composition: 'Ingredient B',
    packaging: { label: '10 Tablets/Strip', pack_unit: 'strip', units_per_pack: 10, packs_per_box: 10 },
    pricing_v2: { price_per_pack_cents: 1300 } }
];
const item = (managerKey, packCount) =>
  ({ pricingMode: 'v2', managerKey, packCount, name: managerKey, selectedQuantity: packCount * 10 });

test('one new cart: original published per-pack prices and one shipping charge', async () => {
  const result = await adminPricing.estimateCart(
    [item('P1001', 2), item('P1002', 2)], catalogue, engine
  );
  assert.equal(result.status, 'ready');
  assert.equal(result.mode, 'v2');
  assert.equal(result.merchandiseUsd, 46);
  assert.equal(result.shippingUsd, 35);
  assert.equal(result.finalUsd, 81);
  assert.deepEqual(Array.from(result.lines, x => x.amountUsd), [20, 26]);
  assert.deepEqual(Array.from(result.lines, x => x.managerKey), ['P1001', 'P1002']);
  assert.deepEqual(Array.from(result.lines, line => result.items.find(item => item.managerKey === line.managerKey)?.managerKey), ['P1001', 'P1002']);
});

test('shipping tier comes from whole cart, not from each item', async () => {
  const result = await adminPricing.estimateCart(
    [item('P1001', 50), item('P1002', 50)], catalogue, engine
  );
  assert.equal(result.status, 'ready');
  assert.equal(result.merchandiseUsd, 1150);
  assert.equal(result.shippingUsd, 45); // 5 + 5 physical boxes
  assert.equal(result.finalUsd, 1195);
});

test('unknown V2 product never shows an invented zero quotation', async () => {
  const result = await adminPricing.estimateCart([item('P9999', 1)], catalogue, engine);
  assert.equal(result.status, 'unavailable');
  assert.equal(result.finalUsd, undefined);
});

test('legacy cart calls customer private quote service rather than old browser formula', async () => {
  const saved = [{ managerKey: 'P1001', selectedQuantity: 10, name: 'Medicine A' }];
  let called = false;
  const result = await adminPricing.estimateCart(saved, catalogue, engine, async incoming => {
    called = incoming === saved;
    return { merchandiseUsd: 22, shippingUsd: 35, finalUsd: 57 };
  });
  assert.equal(called, true);
  assert.equal(result.status, 'ready');
  assert.equal(result.mode, 'legacy');
  assert.equal(result.finalUsd, 57);
});

test('mixed cart explicitly requires reselection', async () => {
  const result = await adminPricing.estimateCart(
    [item('P1001', 1), { managerKey: 'P1002', selectedQuantity: 10 }], catalogue, engine
  );
  assert.equal(result.status, 'unavailable');
  assert.equal(result.mode, 'mixed');
});

test('empty carts do not receive a shipping charge', async () => {
  const result = await adminPricing.estimateCart([], catalogue, engine);
  assert.equal(result.status, 'empty');
});
