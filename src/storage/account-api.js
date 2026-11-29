/**
 * Per-page authenticated API adapter; inject fetch for tests. Keep CSRF in memory,
 * use same-origin cookies, and never automatically retry a potentially committed write.
 */
export function createAccountApi(fetcher = globalThis.fetch.bind(globalThis)) {
  let csrf = '';
  /** Transport JSON and attach status to server errors so the UI can recover appropriately. */
  async function request(path, method = 'GET', body) {
    let response;
    try {
      response = await fetcher('/api/' + path, { method, credentials: 'same-origin', cache: 'no-store', headers: {
        'Content-Type': 'application/json', 'X-Still-Request': '1', ...(csrf ? { 'X-CSRF-Token': csrf } : {})
      }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch { throw new Error('Could not reach the server. Reconnect and load the latest data before trying again.'); }
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error || 'The request failed.'), { status: response.status });
    if (result.csrf) csrf = result.csrf;
    return result;
  }
  return {
    session: () => request('session'),
    authenticate: (mode, values) => request(mode === 'register' ? 'register' : 'login', 'POST', values),
    save: (data, revision, reviewEvent) => request('data', 'PUT', { data, revision, ...(reviewEvent === undefined ? {} : { reviewEvent }) }),
    statistics: (filters = {}) => request('statistics?' + new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== undefined))),
    async logout() { await request('logout', 'POST', {}); csrf = ''; }
  };
}
