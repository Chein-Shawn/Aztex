// One entry per chat site. These selectors are the fragile part of the bridge:
// each site owns its own markup and changes it without notice. They are kept in
// one table, with several candidates each, so a break is a one-line fix here and
// not a hunt through the code.
//
// `stop` matches the button the site shows while it is generating. It is what
// tells the bridge the answer is finished; without it the bridge has to guess
// from text that has stopped growing, which cuts long answers off at a pause.
export const PROVIDERS = {
  deepseek: {
    label: 'DeepSeek',
    origin: 'https://chat.deepseek.com',
    url: 'https://chat.deepseek.com/',
    composer: ['textarea#chat-input', 'textarea[placeholder]', 'div[contenteditable="true"]'],
    send: ['button[type="submit"]', 'div[role="button"][aria-label*="end" i]'],
    turns: ['div[class*="message"][class*="assistant" i]', 'div[class*="ds-markdown"]'],
    stop: ['div[class*="stop"]', 'button[aria-label*="Stop" i]', 'div[role="button"][aria-label*="stop" i]'],
  },
  gemini: {
    label: 'Gemini',
    origin: 'https://gemini.google.com',
    url: 'https://gemini.google.com/app',
    composer: ['div.ql-editor[contenteditable="true"]', 'rich-textarea div[contenteditable="true"]'],
    send: ['button[aria-label*="Send" i]', 'button.send-button'],
    turns: ['model-response message-content', 'message-content.model-response-text'],
    stop: ['button[aria-label*="Stop" i]', 'button.stop-icon', 'mat-icon[data-mat-icon-name="stop"]'],
  },
  chatgpt: {
    label: 'ChatGPT',
    origin: 'https://chatgpt.com',
    url: 'https://chatgpt.com/',
    composer: ['div#prompt-textarea[contenteditable="true"]', 'textarea#prompt-textarea'],
    send: ['button[data-testid="send-button"]', 'button[aria-label*="Send" i]'],
    turns: ['div[data-message-author-role="assistant"]'],
    stop: ['button[data-testid="stop-button"]', 'button[aria-label*="Stop" i]'],
  },
  claude: {
    label: 'Claude',
    origin: 'https://claude.ai',
    url: 'https://claude.ai/new',
    composer: ['div[contenteditable="true"].ProseMirror', 'div[contenteditable="true"]'],
    send: ['button[aria-label*="Send" i]'],
    turns: ['div[data-testid="assistant-message"]', 'div.font-claude-message'],
    stop: ['button[aria-label*="Stop" i]', 'button[data-testid="stop-button"]'],
  },
};
