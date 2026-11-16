// Small helpers for building pages. Data is ALWAYS put in with textContent
// (never innerHTML), so a title like "<script>" is shown as plain text.

// el('p', { className: 'note', text: 'Hello' }, [childNode, 'more text'])
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') node.textContent = value;
    else if (key === 'className') node.className = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) {
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

// The ONE place that turns whole cents into text. 250000 -> "₦2,500"
export function formatPrice(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new TypeError('Price must be a whole number of cents, 0 or more');
  }
  const digits = cents % 100 === 0 ? 0 : 2;
  const naira = new Intl.NumberFormat('en-NG', { minimumFractionDigits: digits, maximumFractionDigits: 2 }).format(cents / 100);
  return `₦${naira}`;
}

// Event times are UTC text. People in Lagos read them in Lagos time.
export function formatDate(iso) {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' }).format(new Date(iso));
}
