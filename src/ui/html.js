/**
 * Escape plain text for HTML text nodes and quoted attribute values in templates.
 * This is not a sanitizer for arbitrary HTML, URLs, JavaScript or CSS. Prefer
 * textContent when no markup is needed, and validate image URLs separately.
 */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
