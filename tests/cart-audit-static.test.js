const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = file => fs.readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');

test('all cart entrypoints record server timestamps', () => {
  for (const file of ['products.html', 'product-details.html']) {
    const source = read(file);
    assert.match(source, /addedAt:\s*(?:window\.)?serverTimestamp\(\)/);
    assert.match(source, /lastAddedAt:\s*(?:window\.)?serverTimestamp\(\)/);
  }
  assert.match(read('cart.html'), /addedAt:\s*serverTimestamp\(\)/);
});
test('request click event and successful submission are distinct', () => {
  const source = read('cart.html');
  assert.match(source, /collection\(db, 'request_click_events'\)/);
  assert.match(source, /eventType:\s*'submit_request_clicked'/);
  assert.match(source, /clickedAt:\s*serverTimestamp\(\)/);
  assert.match(source, /createdAt:\s*serverTimestamp\(\)/);
  assert.match(source, /if \(!currentUser\)/);
});
test('admin view includes timestamps and click history', () => {
  const source = read('admin-dashboard.js');
  assert.match(source, /function formatTimestamp/);
  assert.match(source, /Submit Request clicks/);
  assert.match(source, /collection\(db, 'request_click_events'\)/);
});
test('staged rules require custom claim and profile role', () => {
  const rules = read('firestore.rules.proposed');
  assert.match(rules, /request\.auth\.token\.admin == true/);
  assert.match(rules, /\.data\.role == 'admin'/);
  assert.match(rules, /request\.resource\.data\.clickedAt == request\.time/);
  assert.match(rules, /request\.resource\.data\.createdAt == request\.time/);
  assert.doesNotMatch(rules, /allow read, write:\s*if true/);
});
