/**
 * Browser speech adapter with injectable platform/callbacks. Read only visible text
 * supplied by the caller; ignore late completion/error events after cancellation.
 */
export function createCardReader({ platform = globalThis, onChange = () => {}, onError = () => {}, requestRemotePermission = () => true } = {}) {
  const supported = typeof platform.SpeechSynthesisUtterance === 'function'
    && typeof platform.speechSynthesis?.speak === 'function'
    && typeof platform.speechSynthesis?.cancel === 'function';
  let current = null;
  const approvedVoices = new Set();

  /** Cancel active speech and notify controls; safe when idle or unsupported. */
  function stop() {
    if (!current) return;
    current = null;
    platform.speechSynthesis.cancel();
    onChange(false);
  }

  /** Start a visible-side utterance, or stop the current one; missing voices fall back. */
  function toggle(text, lang, { readingSpeed = 1, voiceURI = '' } = {}) {
    if (current) { stop(); return; }
    if (!supported || !text.trim()) return;
    try {
      const utterance = new platform.SpeechSynthesisUtterance(text);
      if (lang) utterance.lang = lang;
      utterance.rate = readingSpeed;
      const voice = platform.speechSynthesis.getVoices?.().find(item => item.voiceURI === voiceURI);
      const permissionKey = voice?.voiceURI || 'browser-default';
      if (voice?.localService !== true && !approvedVoices.has(permissionKey)) {
        if (!requestRemotePermission(voice)) return;
        approvedVoices.add(permissionKey);
      }
      if (voice) { utterance.voice = voice; utterance.lang = voice.lang; }
      const finish = error => {
        if (current !== utterance) return;
        current = null;
        onChange(false);
        if (error) onError();
      };
      utterance.onend = () => finish(false);
      utterance.onerror = () => finish(true);
      platform.speechSynthesis.cancel();
      current = utterance;
      onChange(true);
      platform.speechSynthesis.speak(utterance);
    } catch {
      current = null;
      onChange(false);
      onError();
    }
  }

  return { supported, get speaking() { return current !== null; }, toggle, stop };
}
