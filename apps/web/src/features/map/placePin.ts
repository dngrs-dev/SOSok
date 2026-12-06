/**
 * Map pin for a searched address: a red pin with the address on a label
 * above it. Plain DOM, used as a MapLibre `Marker` element on the resident
 * map and on the HQ map.
 */
export function placePin(label: string): HTMLElement {
  const root = document.createElement('div');
  root.className = 'place-pin';
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', label);
  const text = document.createElement('span');
  text.className = 'place-pin__label';
  text.textContent = label;
  root.append(text);
  root.insertAdjacentHTML(
    'beforeend',
    '<svg class="place-pin__icon" viewBox="0 0 24 32" width="30" height="40" aria-hidden="true">' +
      '<path d="M12 0C5.4 0 0 5.3 0 11.9 0 20.8 12 32 12 32s12-11.2 12-20.1C24 5.3 18.6 0 12 0Z"/>' +
      '<circle cx="12" cy="12" r="4.5"/></svg>',
  );
  return root;
}
