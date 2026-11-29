export const optionKey = label => label.normalize('NFC').toLowerCase();

export function parsePickOptions(source) {
  if (source.length > 10000) throw new Error('Use up to 10,000 characters in the options field.');
  const seen = new Set(); const options = [];
  for (const line of source.split(/\r?\n/)) {
    const label = line.trim(); if (!label) continue;
    if (label.length > 120) throw new Error('Keep each option to 120 characters or fewer.');
    const key = optionKey(label);
    if (!seen.has(key)) { seen.add(key); options.push({ key, label }); }
  }
  if (options.length > 50) throw new Error('Use no more than 50 distinct options.');
  return options;
}

const randomWord = () => {
  if (!globalThis.crypto?.getRandomValues) throw new Error('Random selection is unavailable in this browser. Try a browser with cryptographic randomness support.');
  return crypto.getRandomValues(new Uint32Array(1))[0];
};

/** Independent equal-chance draws. Reject the incomplete bucket at the top of uint32. */
export function pickOption(options, excluded = new Set(), draw = randomWord) {
  const enabled = options.filter(option => !excluded.has(option.key));
  if (enabled.length < 2) throw new Error('Include at least two distinct options to make a pick.');
  const limit = Math.floor(0x100000000 / enabled.length) * enabled.length;
  let value;
  do {
    value = draw();
    if (!Number.isInteger(value) || value < 0 || value >= 0x100000000) throw new Error('Random selection failed. Please try again.');
  } while (value >= limit);
  return enabled[value % enabled.length];
}
