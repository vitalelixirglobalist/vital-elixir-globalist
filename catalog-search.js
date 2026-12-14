/* Shared inline catalogue search. No external requests beyond the existing catalogue. */
(function () {
  'use strict';
  let cataloguePromise;
  const normalize = value => String(value ?? '').trim().toLowerCase();
  function loadCatalogue() {
    if (!cataloguePromise) {
      cataloguePromise = fetch('products-data.json', { cache: 'no-store' })
        .then(response => {
          if (!response.ok) throw new Error('Catalogue unavailable');
          return response.json();
        })
        .then(data => {
          if (!Array.isArray(data)) throw new Error('Invalid catalogue');
          return data;
        })
        .catch(error => { cataloguePromise = null; throw error; });
    }
    return cataloguePromise;
  }
  function matches(product, query, category = 'all') {
    const term = normalize(query);
    return (category === 'all' || product.category === category) &&
      [product.name, product.brand, product.category].some(value => normalize(value).includes(term));
  }
  function suggestions(products, query, category = 'all') {
    if (!normalize(query)) return [];
    return products.filter(product => String(product.manager_key ?? '').trim() &&
      matches(product, query, category)).slice(0, 10);
  }
  function productUrl(product) {
    return '/product-details?mk=' + encodeURIComponent(String(product.manager_key).trim());
  }
  function mount(input, category) {
    const host = input.closest('.catalog-search-host');
    const panel = host.querySelector('.catalog-search-suggestions');
    const status = host.querySelector('.catalog-search-status');
    let revision = 0, active = -1, options = [];
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', panel.id);
    input.setAttribute('aria-expanded', 'false');
    function close() {
      revision++;
      active = -1;
      options = [];
      panel.hidden = true;
      panel.replaceChildren();
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      status.textContent = '';
    }
    function open() {
      panel.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }
    function message(text) {
      const item = document.createElement('div');
      item.className = 'catalog-search-message';
      item.textContent = text;
      panel.replaceChildren(item);
      options = [];
      active = -1;
      input.removeAttribute('aria-activedescendant');
      status.textContent = text;
      open();
    }
    async function refresh() {
      const query = input.value.trim();
      if (!query) { close(); return; }
      const request = ++revision;
      const chosenCategory = category.value;
      message('Loading suggestions…');
      try {
        const products = await loadCatalogue();
        if (request !== revision || input.value.trim() !== query || category.value !== chosenCategory) return;
        const results = suggestions(products, query, chosenCategory);
        if (!results.length) { message('No matches found. Try another name.'); return; }
        options = results.map((product, index) => {
          const link = document.createElement('a');
          link.id = panel.id + '-option-' + index;
          link.className = 'catalog-search-option';
          link.href = productUrl(product);
          link.setAttribute('role', 'option');
          link.setAttribute('aria-selected', 'false');
          link.tabIndex = -1;
          const name = document.createElement('span');
          name.className = 'catalog-search-name';
          name.textContent = product.name;
          link.appendChild(name);
          if (product.category) {
            const badge = document.createElement('small');
            badge.className = 'catalog-search-category';
            badge.textContent = product.category;
            link.appendChild(badge);
          }
          return link;
        });
        active = -1;
        panel.replaceChildren(...options);
        status.textContent = options.length + ' suggestions available.';
        open();
      } catch (error) {
        if (request === revision) message('Suggestions unavailable. Please try again.');
      }
    }
    function select(index) {
      active = index;
      options.forEach((option, i) => option.setAttribute('aria-selected', String(i === active)));
      input.setAttribute('aria-activedescendant', options[active].id);
      options[active].scrollIntoView({ block: 'nearest' });
    }
    input.addEventListener('input', refresh);
    input.addEventListener('focus', refresh);
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape') { close(); return; }
      if (event.key === 'Tab') { close(); return; }
      if (panel.hidden || !options.length) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const next = active === -1
          ? (event.key === 'ArrowDown' ? 0 : options.length - 1)
          : (active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
        select(next);
      } else if (event.key === 'Enter' && active >= 0) {
        event.preventDefault();
        window.location.assign(options[active].href);
      }
    });
    category.addEventListener('change', close);
    document.addEventListener('pointerdown', event => { if (!host.contains(event.target)) close(); });
    input.addEventListener('blur', event => {
      if (!host.contains(event.relatedTarget) && !panel.matches(':hover')) close();
    });
  }
  window.vegCatalogSearch = { loadCatalogue, matches, suggestions, productUrl };
  function init() {
    [['searchBar', 'categoryFilter'], ['detailSearchBar', 'detailCategoryFilter']].forEach(([inputId, categoryId]) => {
      const input = document.getElementById(inputId);
      const category = document.getElementById(categoryId);
      if (input && category) mount(input, category);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
