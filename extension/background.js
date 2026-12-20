import {PROVIDERS} from './providers.js';

// Only the Aztex page may ask this extension to do anything.
const ALLOWED = /^https:\/\/www\.vocaldive\.com\/AzTex\/|^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;

async function chatTab(provider) {
  const existing = await chrome.tabs.query({url: `${provider.origin}/*`});
  if (existing.length) return existing[0];
  const created = await chrome.tabs.create({url: provider.url, active: false});
  await new Promise(resolve => {
    const done = (tabId, info) => {
      if (tabId === created.id && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(done);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(done);
  });
  return created;
}

async function repair({provider: name, prompt, pdf}) {
  const provider = PROVIDERS[name];
  if (!provider) throw new Error(`Unknown AI provider: ${name}`);
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Nothing to ask.');
  const tab = await chatTab(provider);
  const target = {tabId: tab.id};
  // The driver is injected first so the call below can reach runChatTurn.
  await chrome.scripting.executeScript({target, files: ['content/chat.js']});
  const [result] = await chrome.scripting.executeScript({
    target,
    func: (selectors, text, attachment) => runChatTurn(selectors, text, attachment),
    args: [{composer: provider.composer, send: provider.send, turns: provider.turns, stop: provider.stop || []}, prompt, pdf || null],
  });
  if (typeof result?.result !== 'string' || !result.result.trim()) throw new Error('The chat returned nothing readable.');
  return {reply: result.result, provider: name};
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const url = sender.tab?.url || '';
  if (!ALLOWED.test(url)) {
    respond({error: 'This extension only answers the Aztex report editor.'});
    return false;
  }
  if (message?.type === 'ping') {
    respond({ready: true, version: chrome.runtime.getManifest().version, providers: Object.keys(PROVIDERS)});
    return false;
  }
  if (message?.type === 'repair') {
    repair(message.payload || {}).then(respond, error => respond({error: error.message}));
    return true;
  }
  respond({error: 'Unsupported request.'});
  return false;
});
