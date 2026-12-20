// One entry per chat site. These selectors are the fragile part of the bridge:
// each site owns its own markup and changes it without notice. They are kept in
// one table, with several candidates each, so a break is a one-line fix here and
// not a hunt through the code.
export const PROVIDERS = {
  deepseek: {
    label: 'DeepSeek',
    origin: 'https://chat.deepseek.com',
    url: 'https://chat.deepseek.com/',
    composer: ['textarea#chat-input', 'textarea[placeholder]', 'div[contenteditable="true"]'],
    send: ['button[type="submit"]', 'div[role="button"][aria-label*="end" i]'],
    turns: ['div[class*="message"][class*="assistant" i]', 'div[class*="ds-markdown"]'],
  },
  gemini: {
    label: 'Gemini',
    origin: 'https://gemini.google.com',
    url: 'https://gemini.google.com/app',
    composer: ['div.ql-editor[contenteditable="true"]', 'rich-textarea div[contenteditable="true"]'],
    send: ['button[aria-label*="Send" i]', 'button.send-button'],
    turns: ['model-response message-content', 'message-content.model-response-text'],
  },
  chatgpt: {
    label: 'ChatGPT',
    origin: 'https://chatgpt.com',
    url: 'https://chatgpt.com/',
    composer: ['div#prompt-textarea[contenteditable="true"]', 'textarea#prompt-textarea'],
    send: ['button[data-testid="send-button"]', 'button[aria-label*="Send" i]'],
    turns: ['div[data-message-author-role="assistant"]'],
  },
  claude: {
    label: 'Claude',
    origin: 'https://claude.ai',
    url: 'https://claude.ai/new',
    composer: ['div[contenteditable="true"].ProseMirror', 'div[contenteditable="true"]'],
    send: ['button[aria-label*="Send" i]'],
    turns: ['div[data-testid="assistant-message"]', 'div.font-claude-message'],
  },
};
