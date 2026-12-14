/* Shared catalogue rate copying: same published pricing and mobile clipboard fallback on both pages. */
(function () {
  'use strict';
// Identify the correct medication unit from the pack.
function getShareUnit(variant) {
  const pack = String(variant.pack || '').trim();

  const rules = [
    { regex: /\b(tablets?|tabs?)\b/i, unit: 'Tablet' },
    { regex: /\b(capsules?|caps?)\b/i, unit: 'Capsule' },
    { regex: /\b(tubes?)\b/i, unit: 'Tube' },
    { regex: /\b(vials?)\b/i, unit: 'Vial' },
    { regex: /\b(ampoules?|ampules?|ampo)\b/i, unit: 'Ampoule' },
    { regex: /\b(sachets?)\b/i, unit: 'Sachet' },
    { regex: /\b(kwikpens?|solostar\s*pens?|pens?)\b/i, unit: 'Pen' },
    { regex: /\b(inhalers?)\b/i, unit: 'Inhaler' },
    { regex: /\b(syringes?)\b/i, unit: 'Syringe' },
    { regex: /\b(bottles?)\b/i, unit: 'Bottle' }
  ];

  for (const rule of rules) {
    if (rule.regex.test(pack)) return rule.unit;
  }

  return null;
}

function getShareQuantityLabel(variant) {
  const quantity = Number(variant.quantity);
  const pack = String(variant.pack || '').trim();

  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('Invalid product quantity.');
  }

  const unit = getShareUnit(variant);

  if (unit) {
    return `${quantity} ${quantity === 1 ? unit : unit + 's'}`;
  }

  // If the pack type is unknown, preserve its description.
  return `${quantity} (${pack || 'quantity'})`;
}

/***************************************************************
 * MOBILE COPY FALLBACK
 * Shows selectable text if clipboard access is blocked
 ***************************************************************/

function showShareCopyFallback(text) {

  const dialog = document.createElement('div');

 dialog.className =
  'fixed inset-0 bg-black/60 flex items-center ' +
  'justify-center p-4';

dialog.style.zIndex = '2147483646';

  const panel = document.createElement('div');

  panel.className =
    'bg-white rounded-2xl p-5 w-full max-w-lg shadow-2xl';

  const heading = document.createElement('h3');

  heading.className = 'text-lg font-bold mb-2';
  heading.textContent = 'Copy product rates';

  const description = document.createElement('p');

  description.className = 'text-sm text-slate-600 mb-3';
  description.textContent =
    'Automatic copying was blocked. Select the text below to copy it.';

  const textarea = document.createElement('textarea');

  textarea.value = text;
  textarea.readOnly = true;
  textarea.className =
    'w-full h-64 border rounded-lg p-3 text-sm';

  const closeButton = document.createElement('button');

  closeButton.type = 'button';
  closeButton.textContent = 'Close';
  closeButton.className =
    'mt-3 px-5 py-2 rounded-lg bg-slate-900 text-white';

  closeButton.onclick = function() {
    dialog.remove();
  };

  panel.append(
    heading,
    description,
    textarea,
    closeButton
  );

  dialog.appendChild(panel);
  document.body.appendChild(dialog);

  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, text.length);
}


/***************************************************************
 * MAIN SHARE BUTTON FUNCTION
 ***************************************************************/

function copyProductRates(selectedProduct, selectedV2Selector, getSelectedCurrency, getRegionalPriceData, showToast) {

  const isV2 = Boolean(
    selectedProduct &&
    window.vitalPricingV2?.isReady(selectedProduct)
  );

  if (
    !selectedProduct ||
    (!isV2 && (
      !Array.isArray(selectedProduct.variants) ||
      !selectedProduct.variants.length
    ))
  ) {
    showToast('Product is still loading.');
    return;
  }

  try {

    // Copy the same currency the visitor is looking at.
    const currency = getSelectedCurrency();
    const formatShareAmount = (amount) => `${formatSharePrice(amount)} ${currency}`;

    let rateLines;
    let perUnitSummary = '';

    if (isV2) {

      // V2 prices belong to whole physical packs, not old price tiers.
      // Keep sharing the published quantity presets, plus the current
      // custom quantity when it is not already one of those presets.
      const packaging = selectedProduct.packaging;
      const unitsPerPack = Number(packaging.units_per_pack);
      const maxPacks = window.vitalPricingV2.maxPacks(selectedProduct);
      const selectedPacks = selectedV2Selector.getSelection();

      const presetPacks = (selectedProduct.display_quantities || [])
        .map(units => Number(units) / unitsPerPack)
        .filter(packs =>
          Number.isInteger(packs) &&
          packs > 0 &&
          packs <= maxPacks
        );

      const packCounts = [...new Set([...presetPacks, selectedPacks])]
        .sort((a, b) => a - b);

      const packUnit = String(packaging.pack_unit || 'pack').trim().toLowerCase();
      const unit = getShareUnit({ pack: packaging.label });
      const perUnitLabel = unit
        ? (unit === 'Tablet' || unit === 'Capsule' ? 'pill' : unit.toLowerCase())
        : null;

      rateLines = packCounts.map(packs => {
        const units = packs * unitsPerPack;
        const priceUsd = window.vitalPricingV2.price(selectedProduct, packs);
        const price = window.pricingEngine.convertUsdToCurrency(priceUsd, currency);
        const quantityLabel = getShareQuantityLabel({
          quantity: units,
          pack: packaging.label
        });
        const packLabel = `${packs} ${packs === 1 ? packUnit : packUnit + 's'}`;
        // Show the per-unit price only once, above all quantity options.
        if (perUnitLabel && !perUnitSummary) {
          perUnitSummary = `(${formatShareAmount(price / units)} per ${perUnitLabel})`;
        }

        return `${quantityLabel} (${packLabel}) for ${formatShareAmount(price)}`;
      });

    } else {

      // Preserve the existing legacy sharing behaviour.
      rateLines = selectedProduct.variants.map(function(variant) {
        const price = Number(getRegionalPriceData(variant).buyWithUs);

        if (!Number.isFinite(price) || price <= 0) {
          throw new Error('A product price is unavailable.');
        }

        const quantityLabel = getShareQuantityLabel(variant);
        const quantity = Number(variant.quantity);
        const unit = getShareUnit(variant);
        const perUnitLabel = unit
          ? (unit === 'Tablet' || unit === 'Capsule' ? 'pill' : unit.toLowerCase())
          : null;

        // Keep the existing regional currency conversion; move the unit
        // price above the quantity list instead of repeating it per row.
        if (perUnitLabel && !perUnitSummary) {
          perUnitSummary = `(${formatShareAmount(price / quantity)} per ${perUnitLabel})`;
        }

        return `${quantityLabel} for ${formatShareAmount(price)}`;
      });

    }

    const managerKey = encodeURIComponent(
      selectedProduct.manager_key
    );

    const productUrl =
      `https://vitalelixirglobalist.com/product-details?mk=${managerKey}`;

    // Use the product's published packaging label as-is (for example,
    // "10 Capsules/Strip" or "10 Tablets/Strip"). This is independent of
    // the visitor's selected currency and does not change price calculations.
    const packSizeLabel = String(
      selectedProduct.packaging?.label ||
      selectedProduct.variants?.[0]?.pack ||
      ''
    ).trim();
    const shareDetailsLine =
      perUnitSummary + (packSizeLabel ? `(${packSizeLabel})` : '');

    const shareText =
      `Cost for ${selectedProduct.name}\n` +
      (shareDetailsLine ? `${shareDetailsLine}\n` : '') +
      `\n${rateLines.join('\n')}` +
      `\n\nShipping and Documentation charges start from ${formatShareAmount(window.pricingEngine.convertUsdToCurrency(35, currency))}` +
      '\n(Add many Composition & Shipping remains same)\nWithin the same shipping tier; charges vary by total box count.' +
      `\n\nvisit web - ${productUrl}`;


    /***********************************************************
     * COPY IMMEDIATELY ON CLICK
     * Synchronous fallback supports more mobile browsers.
     ***********************************************************/

    const textArea = document.createElement('textarea');

    textArea.value = shareText;
    textArea.setAttribute('readonly', '');

    textArea.style.position = 'fixed';
    textArea.style.top = '0';
    textArea.style.left = '0';
    textArea.style.width = '1px';
    textArea.style.height = '1px';
    textArea.style.opacity = '0';

    document.body.appendChild(textArea);

    textArea.focus();
    textArea.select();
    textArea.setSelectionRange(0, shareText.length);

    let copied = false;

    try {
      copied = document.execCommand('copy');
    } finally {
      document.body.removeChild(textArea);
    }

    if (copied) {

      showToast('✓ Text copied successfully!');
      return;
    }


    /***********************************************************
     * MODERN CLIPBOARD API FALLBACK
     ***********************************************************/

    if (
      navigator.clipboard &&
      navigator.clipboard.writeText
    ) {

      navigator.clipboard.writeText(shareText)
        .then(function() {

          showToast('✓ Text copied successfully!');

        })
        .catch(function(error) {

          console.error(
            'Clipboard access blocked:',
            error
          );

          showShareCopyFallback(shareText);

        });

    } else {

      showShareCopyFallback(shareText);

    }

  } catch (error) {

    console.error(
      'Unable to copy product rates:',
      error
    );

    showToast(
      error.message || 'Unable to copy product rates.'
    );

  }
}


function formatSharePrice(value) {

  const number = Number(value);

  if (!Number.isFinite(number)) {
    throw new Error('Invalid product price.');
  }

  return Number.isInteger(number)
    ? String(number)
    : number.toFixed(2);
}



window.vegShareRates = { copy: copyProductRates };
})();
