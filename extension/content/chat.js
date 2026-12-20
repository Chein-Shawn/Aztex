// Injected into a chat tab to ask one question and read one answer.
// Returns the assistant's reply as plain text.
async function runChatTurn(selectors, prompt) {
  const pick = list => list.map(s => document.querySelector(s)).find(Boolean);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  const deadline = Date.now() + 60000;
  let composer;
  while (!(composer = pick(selectors.composer))) {
    if (Date.now() > deadline) throw new Error('Could not find the message box. Open the chat and sign in first.');
    await wait(500);
  }

  const before = pick(selectors.turns) ? document.querySelectorAll(selectors.turns.join(',')).length : 0;

  composer.focus();
  if (composer.tagName === 'TEXTAREA' || composer.tagName === 'INPUT') {
    const setter = Object.getOwnPropertyDescriptor(composer.constructor.prototype, 'value').set;
    setter.call(composer, prompt);
    composer.dispatchEvent(new Event('input', {bubbles: true}));
  } else {
    // A contenteditable composer only registers text inserted the way a person types it.
    document.execCommand('selectAll', false, null);
    document.execCommand('insertText', false, prompt);
    composer.dispatchEvent(new InputEvent('input', {bubbles: true, inputType: 'insertText', data: prompt}));
  }

  await wait(300);
  const send = pick(selectors.send);
  if (send && !send.disabled) send.click();
  else composer.dispatchEvent(new KeyboardEvent('keydown', {bubbles: true, key: 'Enter', code: 'Enter', keyCode: 13, which: 13}));

  // The reply is finished when its text stops growing for two seconds.
  const replyDeadline = Date.now() + 240000;
  let text = '', stableSince = 0;
  for (;;) {
    await wait(700);
    const turns = document.querySelectorAll(selectors.turns.join(','));
    if (turns.length > before) {
      const latest = (turns[turns.length - 1].innerText || '').trim();
      if (latest && latest === text) {
        if (!stableSince) stableSince = Date.now();
        if (Date.now() - stableSince > 2000) return text;
      } else {
        text = latest;
        stableSince = 0;
      }
    }
    if (Date.now() > replyDeadline) {
      if (text) return text;
      throw new Error('The chat did not answer in time.');
    }
  }
}
