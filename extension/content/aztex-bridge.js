// Runs on the Aztex page. The page and the extension cannot call each other
// directly, so this relays window messages to the service worker and back.
//
// It accepts messages only from the page it is running in, and only the two
// kinds below. It never reads the page, never touches its storage, and never
// sends anything anywhere except to this extension's own service worker.
const TAG = 'aztex-ai-extension';

window.addEventListener('message', event => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.channel !== 'aztex-ai' || typeof data.id !== 'string') return;
  if (data.type !== 'ping' && data.type !== 'repair') return;
  chrome.runtime.sendMessage({type: data.type, payload: data.payload}, reply => {
    const error = chrome.runtime.lastError;
    window.postMessage({channel: TAG, id: data.id, reply: error ? {error: error.message} : reply}, window.location.origin);
  });
});

// Tell the page the bridge is here, both now and whenever it asks again.
window.postMessage({channel: TAG, type: 'ready'}, window.location.origin);
