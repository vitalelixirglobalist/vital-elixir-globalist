import { auth, db } from './firebase-config.js';
import { onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';
import { collection, doc, getDoc, getDocs, getCountFromServer, onSnapshot, updateDoc, deleteDoc } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js';

// Admin cart removal deletes only the confirmed item document; other cart records are untouched.
const el = id => document.getElementById(id);
const root = el('adminRoot');
const status = el('authStatus');
const usersContainer = el('usersContainer');
const cards = new Map();
const cartStates = new Map();
const orderStates = new Map();
const clickStates = new Map();
const subscriptions = [];
const quoteSerial = new Map();
const adminPricing = window.adminDashboardPricing;
let currentSession = 0;
let catalogue = [];
let catalogueWarning = '';
let requestCount = null;
let expectedUsers = 0;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}
function safeNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
function formatTimestamp(value) {
  const date = value?.toDate?.() || (value ? new Date(value) : null);
  return date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('en-IN', {dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(date) + ' IST'
    : 'Not recorded (older cart)';
}
function formatUsd(value) {
  return adminPricing.money(safeNumber(value));
}
function field(name, label, value, multiline = false) {
  const content = name === 'vip'
    ? '<select name="vip" class="field-input"><option value="No"' + (value === 'Yes' ? '' : ' selected') + '>Normal customer</option><option value="Yes"' + (value === 'Yes' ? ' selected' : '') + '>VIP customer</option></select>'
    : multiline
      ? '<textarea rows="2" name="' + escapeHtml(name) + '" class="field-input resize-y">' + escapeHtml(value) + '</textarea>'
      : '<input type="text" name="' + escapeHtml(name) + '" value="' + escapeHtml(value) + '" class="field-input" autocomplete="off">';
  return '<label class="min-w-0"><span class="field-label">' + escapeHtml(label) + '</span>' + content + '</label>';
}
function detailsFields(data, properties) {
  return properties.map(([key, label, multiline]) => field(key, label, data[key] || '', multiline)).join('');
}
function stopListening() {
  while (subscriptions.length) {
    try { subscriptions.pop()(); } catch (error) { console.warn('Listener cleanup failed', error); }
  }
  quoteSerial.clear();
  cards.clear();
  cartStates.clear();
  orderStates.clear();
  clickStates.clear();
}
function showError(message) {
  el('loadStatus').textContent = message;
  console.error(message);
}
function renderMetrics() {
  let cartCount = 0, itemCount = 0, quoteTotal = 0, unavailable = 0;
  for (const state of cartStates.values()) {
    if (state.count > 0) {
      cartCount++;
      itemCount += state.count;
      if (state.status === 'ready') quoteTotal += state.finalUsd;
      else unavailable++;
    }
    if (state.status === 'error') unavailable++;
  }
  let totalOrders = 0, missingOrders = false;
  for (const count of orderStates.values()) {
    if (typeof count !== 'number') missingOrders = true;
    else totalOrders += count;
  }
  el('totalUsers').textContent = String(expectedUsers);
  el('totalCarts').textContent = String(cartCount);
  el('totalCartItems').textContent = String(itemCount);
  el('totalOrders').textContent = missingOrders ? totalOrders + ' *' : String(totalOrders);
  el('totalOrders').title = missingOrders ? 'Some order collections could not be read' : 'User order documents';
  el('totalRequests').textContent = requestCount === null ? '—' : String(requestCount);
  el('totalQuotedUsd').textContent = formatUsd(quoteTotal);
  el('totalQuotedUsd').title = unavailable ? unavailable + ' carts have unavailable quotations and are excluded from this subtotal' : 'Combined quotations for active carts; not confirmed orders';
  filterUsers();
}
function filterUsers() {
  const query = el('userSearch').value.trim().toLowerCase();
  const onlyActive = el('onlyActive').checked;
  let visible = 0;
  for (const [uid, card] of cards) {
    const hasCart = (cartStates.get(uid)?.count || 0) > 0;
    const match = card.dataset.search.includes(query) && (!onlyActive || hasCart);
    card.hidden = !match;
    if (match) visible++;
  }
  el('emptyMessage').classList.toggle('hidden', visible !== 0);
}
function cartRow(name, detail, price, docId, addedAt, lastAddedAt) {
  const remove = docId
    ? '<button type="button" class="removeCartItem text-xs font-semibold text-red-700 border border-red-200 hover:bg-red-50 rounded px-2 py-1.5" data-cart-doc="' +
      escapeHtml(docId) + '" aria-label="Remove ' + escapeHtml(name) + ' from customer cart">Remove</button>'
    : '';
  return '<div class="cart-line">' +
    '<div class="min-w-0"><p class="font-semibold text-slate-800 break-words">' + escapeHtml(name) + '</p>' +
    '<p class="text-xs muted break-words">' + escapeHtml(detail) + '</p>' +
    '<p class="text-xs muted">Added: ' + escapeHtml(formatTimestamp(addedAt)) + '</p>' +
    (lastAddedAt ? '<p class="text-xs muted">Last added: ' + escapeHtml(formatTimestamp(lastAddedAt)) + '</p>' : '') + '</div>' +
    '<div class="flex flex-col items-end gap-1"><span class="font-semibold whitespace-nowrap">' +
    (price === null ? 'Price unavailable' : formatUsd(price)) + '</span>' + remove + '</div></div>';
}
function renderCart(uid) {
  const card = cards.get(uid);
  const state = cartStates.get(uid);
  if (!card || !state) return;
  const badge = card.querySelector('.cartBadge');
  const countBadge = card.querySelector('.cartCount');
  const summary = card.querySelector('.cartSummary');
  const content = card.querySelector('.cartContent');
  const cartDetails = card.querySelector('.cartDetails');
  countBadge.textContent = String(state.count || 0);
  badge.textContent = state.status === 'ready' ? formatUsd(state.finalUsd) :
    state.status === 'empty' ? 'No cart' : state.status === 'loading' ? 'Loading quote…' : 'Quote unavailable';
  badge.className = 'cartBadge shrink-0 text-xs font-bold ' + (state.status === 'ready' ? 'text-emerald-700' : 'text-amber-700');
  summary.textContent = state.status === 'ready' ? 'Cart · ' + state.count + ' item(s)' : 'Cart · ' + (state.count || 0) + ' item(s)';
  if (state.count > 0 && !card.dataset.hasShownCart) {
    cartDetails.open = true;
    card.dataset.hasShownCart = '1';
    usersContainer.prepend(card);
  }
  if (state.status === 'empty') {
    content.innerHTML = '<p class="text-xs muted py-2">No active cart items.</p>';
    return;
  }
  const items = state.items || [];
  let html = '';
  if (state.status === 'ready' && state.mode === 'v2') {
    html += state.lines.map(line => {
      const item = items.find(saved => saved.managerKey === line.managerKey);
      return cartRow(
        line.name,
        line.packCount + ' pack(s) · ' + line.units + ' units · ' + line.pack,
        line.amountUsd,
        item?.docId,
        item?.addedAt || item?.dateAdded,
        item?.lastAddedAt
      );
    }).join('');
  } else {
    html += items.map(item => cartRow(
      item.name || item.composition || 'Medicine',
      (item.pricingMode === 'v2'
        ? (item.packCount || '?') + ' pack(s)'
        : 'Qty ' + (item.selectedQuantity || item.quantity || '?')) +
      ' · ' + (item.pack || 'Pack unspecified'), null, item.docId,
      item.addedAt || item.dateAdded, item.lastAddedAt
    )).join('');
  }
  if (state.status === 'ready') {
    html += '<div class="mt-2 bg-blue-50 rounded-lg p-2.5 text-xs sm:text-sm">' +
      '<p class="text-xs text-blue-700 mb-1">' + (state.mode === 'v2'
        ? 'Published catalogue · same cart calculation as customer'
        : 'Legacy private quote service · no per-item pricing available') + '</p>' +
      '<div class="balance"><span>Medicines</span><strong>' + formatUsd(state.merchandiseUsd) + '</strong></div>' +
      '<div class="balance"><span>Shipping (once per cart)</span><strong>' + formatUsd(state.shippingUsd) + '</strong></div>' +
      '<div class="balance total"><span>Total USD</span><span>' + formatUsd(state.finalUsd) + '</span></div></div>';
  } else if (state.status === 'loading') {
    html += '<p class="text-xs text-slate-500 mt-2" role="status">Calculating the customer-equivalent quote…</p>';
  } else {
    html += '<p class="text-xs rounded-lg bg-amber-50 text-amber-800 p-2 mt-2" role="alert">Quote unavailable: ' +
      escapeHtml(state.reason || 'Check Firestore access, saved cart identity and catalogue.') +
      '. No estimated amount has been invented.</p>';
  }
  content.innerHTML = html;
}
function createCustomerCard(uid, data) {
  const card = document.createElement('article');
  card.className = 'user-card';
  card.dataset.search = [data.name, data.email, data.phone, uid].join(' ').toLowerCase();
  const crmKeys = [
    ['country', 'Country'], ['contactchannel', 'Contact channel'],
    ['customerType', 'Customer type'], ['whatsapp', 'WhatsApp number'],
    ['vip', 'VIP status (Yes / No)'], ['adminNotes', 'Admin notes', true]
  ];
  const orderKeys = [
    ['orderStatus', 'Order status'], ['trackingId', 'Live tracking ID'],
    ['courier', 'Courier'], ['orderDetails', 'Order details', true],
    ['orderedDate', 'Ordered date'], ['orderedAmount', 'Ordered amount'],
    ['invoiceNo', 'Invoice number'], ['trackingLink', 'Tracking link'],
    ['crmStaff', 'Staff allocated']
  ];
  card.innerHTML =
    '<header class="flex justify-between items-start gap-2">' +
    '<div class="min-w-0"><h2 class="font-bold text-sm sm:text-base leading-tight break-words">' + escapeHtml(data.name || 'Unnamed customer') + '</h2>' +
    '<p class="customer-contact text-xs text-slate-600 mt-1">' + escapeHtml(data.email || 'No email') + '</p>' +
    '<p class="text-xs text-slate-500 mt-0.5">' + escapeHtml(data.phone || 'No phone') + ' · ' + escapeHtml(data.role || 'customer') + '</p></div>' +
    '<div class="text-right shrink-0"><p class="cartBadge text-xs font-bold text-slate-500">Loading…</p>' +
    '<p class="text-xs text-slate-500 mt-1">Orders: <span class="orderCount">—</span></p></div></header>' +
    '<details class="cartDetails"><summary><span class="cartSummary">Cart · loading</span><span class="flex gap-2 items-center text-xs"><span class="cartCount text-slate-500">—</span><span class="chevron text-slate-400">⌄</span></span></summary>' +
    '<div class="cartContent text-sm" aria-live="polite"><p class="text-xs muted">Loading cart…</p></div><p class="cartActionStatus text-xs mt-1" role="status"></p></details>' +
    '<details><summary>Submit Request clicks <span class="clickCount text-xs muted">Loading…</span></summary><div class="clickHistory text-xs muted mt-2">Loading events…</div></details>' +
    '<form class="customerForm text-sm">' +
    '<details><summary>Contact & CRM <span class="chevron text-slate-400">⌄</span></summary>' +
    '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">' + detailsFields(data, crmKeys) + '</div></details>' +
    '<details><summary>Order management <span class="chevron text-slate-400">⌄</span></summary>' +
    '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">' + detailsFields(data, orderKeys) + '</div></details>' +
    '<div class="mt-2 flex items-center justify-between gap-2">' +
    '<span class="saveFeedback text-xs text-slate-500" role="status"></span>' +
    '<button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg px-3 py-1.5 text-xs font-semibold">Save changes</button></div></form>';
  const cartContent = card.querySelector('.cartContent');
  cartContent.addEventListener('click', async event => {
    const button = event.target.closest('button.removeCartItem');
    if (!button || !cartContent.contains(button) || button.disabled) return;
    const cartDocId = button.dataset.cartDoc;
    const state = cartStates.get(uid);
    const selected = state?.items?.find(item => item.docId === cartDocId);
    if (!selected || !cartDocId || cartDocId.includes('/')) return;
    const name = selected.name || selected.composition || 'this medicine';
    if (!window.confirm('Remove "' + name + '" from this customer\'s live cart? This cannot be undone.')) return;
    const feedback = card.querySelector('.cartActionStatus');
    button.disabled = true;
    button.textContent = 'Removing…';
    feedback.textContent = 'Removing selected item…';
    try {
      await deleteDoc(doc(db, 'users', uid, 'cart', cartDocId));
      feedback.textContent = 'Item removed. Waiting for live cart update…';
    } catch (error) {
      console.error('Admin cart item removal failed', error);
      feedback.textContent = 'Could not remove item: ' + (error.code || 'check Firestore permissions');
      button.disabled = false;
      button.textContent = 'Remove';
    }
  });
  const form = card.querySelector('.customerForm');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    const feedback = form.querySelector('.saveFeedback');
    submit.disabled = true;
    feedback.textContent = 'Saving…';
    try {
      const changes = {};
      for (const [key] of [...crmKeys, ...orderKeys]) changes[key] = form.elements.namedItem(key).value.trim();
      await updateDoc(doc(db, 'users', uid), changes);
      feedback.textContent = 'Saved';
    } catch (error) {
      console.error('Customer update failed', error);
      feedback.textContent = 'Save failed: check permissions';
    } finally { submit.disabled = false; }
  });
  cards.set(uid, card);
  usersContainer.append(card);
  return card;
}
async function fetchPublishedCatalogue() {
  const response = await fetch('./products-data.json', { cache: 'no-store' });
  if (!response.ok) throw Error('Published catalogue HTTP ' + response.status);
  const data = await response.json();
  if (!Array.isArray(data)) throw Error('Published catalogue is not an array');
  return data;
}
async function updateFromSnapshot(uid, snapshot, session) {
  if (session !== currentSession) return;
  const items = snapshot.docs.map(saved => ({ ...saved.data(), docId: saved.id }));
  const sequence = (quoteSerial.get(uid) || 0) + 1;
  quoteSerial.set(uid, sequence);
  cartStates.set(uid, { status: items.length ? 'loading' : 'empty', count: items.length, items });
  renderCart(uid);
  renderMetrics();
  if (!items.length) return;
  const legacyQuote = window.vitalQuoteApi?.requestQuote;
  const quote = await adminPricing.estimateCart(items, catalogue, window.vitalPricingV2, legacyQuote);
  if (session !== currentSession || quoteSerial.get(uid) !== sequence) return;
  if (catalogueWarning && items.some(item => item.pricingMode === 'v2') && quote.status !== 'ready') {
    quote.reason = catalogueWarning + '. ' + (quote.reason || '');
  }
  cartStates.set(uid, quote);
  renderCart(uid);
  renderMetrics();
}
async function loadDashboard() {
  const session = ++currentSession;
  stopListening();
  root.classList.remove('hidden');
  usersContainer.replaceChildren();
  el('emptyMessage').classList.add('hidden');
  el('loadStatus').textContent = 'Loading customers…';
  expectedUsers = 0;
  requestCount = null;
  catalogue = [];
  catalogueWarning = '';
  renderMetrics();
  const published = fetchPublishedCatalogue().then(value => ({ value })).catch(error => ({ error }));
  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    if (session !== currentSession) return;
    expectedUsers = usersSnap.size;
    const outcome = await published;
    if (session !== currentSession) return;
    if (outcome.error) catalogueWarning = outcome.error.message || 'Catalogue unavailable';
    else catalogue = outcome.value;
    for (const userDoc of usersSnap.docs) {
      const uid = userDoc.id;
      const card = createCustomerCard(uid, userDoc.data());
      cartStates.set(uid, { status: 'loading', count: 0, items: [] });
      orderStates.set(uid, null);
      clickStates.set(uid, []);
      const unsub = onSnapshot(collection(db, 'users', uid, 'cart'),
        snapshot => { void updateFromSnapshot(uid, snapshot, session); },
        error => {
          if (session !== currentSession) return;
          cartStates.set(uid, { status: 'error', count: 0, items: [],
            reason: 'Cart read blocked: ' + (error.code || 'permission/error') });
          renderCart(uid);
          renderMetrics();
        });
      subscriptions.push(unsub);
      void getDocs(collection(db, 'users', uid, 'orders')).then(snapshot => {
        if (session !== currentSession) return;
        orderStates.set(uid, snapshot.size);
        card.querySelector('.orderCount').textContent = String(snapshot.size);
        renderMetrics();
      }).catch(error => {
        if (session !== currentSession) return;
        orderStates.set(uid, null);
        card.querySelector('.orderCount').textContent = '—';
        renderMetrics();
        console.warn('Order read failed for a user', error.code || 'error');
      });
    }
    renderMetrics();
    el('loadStatus').textContent = expectedUsers + ' customers · cart updates are live';
    // Admin-only browser-reported click events. Never shown to customers.
    getDocs(collection(db, 'request_click_events')).then(snapshot => {
      if (session !== currentSession) return;
      const grouped = new Map();
      for (const saved of snapshot.docs) {
        const event = saved.data();
        if (event.eventType !== 'submit_request_clicked' || !cards.has(event.userId)) continue;
        if (!grouped.has(event.userId)) grouped.set(event.userId, []);
        grouped.get(event.userId).push(event.clickedAt);
      }
      for (const [uid, card] of cards) {
        const times = (grouped.get(uid) || []).sort((a,b) => (b?.seconds||0)-(a?.seconds||0));
        clickStates.set(uid, times);
        card.querySelector('.clickCount').textContent = times.length + ' click(s)';
        card.querySelector('.clickHistory').textContent = times.length
          ? times.slice(0, 20).map(formatTimestamp).join(' · ')
          : 'No recorded clicks yet';
      }
    }).catch(error => {
      if (session !== currentSession) return;
      console.warn('Click event read failed', error.code || 'error');
      for (const card of cards.values()) {
        card.querySelector('.clickCount').textContent = 'Unavailable';
        card.querySelector('.clickHistory').textContent = 'Check event rules or network';
      }
    });
    getCountFromServer(collection(db, 'medication_requests')).then(snapshot => {
      if (session !== currentSession) return;
      requestCount = snapshot.data().count;
      renderMetrics();
    }).catch(error => {
      if (session !== currentSession) return;
      console.warn('Request collection read unavailable', error.code || 'error');
      el('totalRequests').title = 'Permission or network error reading medication_requests';
    });
  } catch (error) {
    if (session !== currentSession) return;
    usersContainer.replaceChildren();
    showError('Could not load users. Check Firestore permissions and network.');
    console.error('Admin dashboard load failed', error);
  }
}
onAuthStateChanged(auth, async user => {
  const checkSession = ++currentSession;
  stopListening();
  root.classList.add('hidden');
  if (!user) {
    window.location.replace('/admin-login');
    return;
  }
  try {
    // UI guard. Actual access MUST also be restricted by deployed Firestore rules.
    const profile = await getDoc(doc(db, 'users', user.uid));
    if (checkSession !== currentSession) return;
    if (!profile.exists() || profile.data().role !== 'admin') {
      status.textContent = 'Access denied. This account does not have admin access.';
      return;
    }
    status.classList.add('hidden');
    await loadDashboard();
  } catch (error) {
    status.textContent = 'Unable to verify admin access. Check your connection and Firestore rules.';
    console.error('Admin role check failed', error);
  }
});
el('reloadBtn').addEventListener('click', () => { void loadDashboard(); });
el('userSearch').addEventListener('input', filterUsers);
el('onlyActive').addEventListener('change', filterUsers);
el('logoutBtn').addEventListener('click', async () => {
  ++currentSession;
  stopListening();
  await signOut(auth);
  window.location.replace('/admin-login');
});
