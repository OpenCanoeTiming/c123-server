/**
 * The one place that builds a request to live (#493; CONTRACTS §8.1, §8.3): the base address, the `X-API-Key` that is the event's scope,
 * a JSON body on a `PUT`. The `fetch` is injected.
 */
import type { PushDescriptor } from './types.js';

/** Where live is and the key it knows this event by. */
export interface LiveConfig {
  baseUrl: string;
  apiKey: string;
}

/** Sends one push; resolves with the response, rejects on a network error or when `signal` aborts. */
export function sendPush(
  fetchFn: typeof fetch,
  config: LiveConfig,
  push: PushDescriptor,
  signal: AbortSignal,
): Promise<Response> {
  const headers: Record<string, string> = { 'X-API-Key': config.apiKey, Accept: 'application/json' };
  const init: RequestInit = { method: push.method, headers, signal };
  if (push.method === 'PUT') {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(push.body);
  }
  return fetchFn(`${config.baseUrl.replace(/\/+$/, '')}${push.path}`, init);
}
