import { API_BASE } from './config.js';

export const sessionKey = 'token:' + API_BASE;

export async function request(path, method = 'GET', body, signal) {
  const headers = {};
  const secured = path.startsWith('/urls');
  if (secured)
    headers.Authorization = 'Bearer ' + sessionStorage.getItem(sessionKey);
  if (body) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(API_BASE + path, {
      method,
      headers,
      body: JSON.stringify(body),
      signal,
    });
  } catch {
    throw new Error(
      'Cannot reach the server. Check your connection and try again.',
    );
  }
  if (response.status === 401 && secured && !signal.aborted) {
    sessionStorage.setItem('expired', 'yes');
    sessionStorage.removeItem(sessionKey);
    location.reload();
    throw new Error('Session expired. Please sign in again.');
  }
  if (!response.ok) {
    const messages = {
      400: 'Check the values and try again.',
      401: 'Incorrect username or password.',
      404: 'Monitor not found. Refresh the list.',
      409: secured
        ? 'Limit reached. Each account can have 20 monitors.'
        : 'Username already taken.',
    };
    throw new Error(
      messages[response.status] ||
        'Server error (' + response.status + '). Please retry.',
    );
  }
  return response.json();
}
