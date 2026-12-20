// Injected into a chat tab to ask one question and read one answer.
// Returns the assistant's reply as plain text.
// Hands a file to the page the way a person dropping it would. Chat sites accept
// a real file input or a drop on the composer; both are tried, newest first.
async function attachFile(composer, file) {
  const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
  const transfer = new DataTransfer();
  transfer.items.add(file);
  for (const input of inputs) {
    if (input.disabled) continue;
    try {
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', {bubbles: true}));
      return true;
    } catch {}
  }
  const drop = new DataTransfer();
  drop.items.add(file);
  for (const type of ['dragenter', 'dragover', 'drop']) {
    composer.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer: drop}));
  }
  return false;
}

async function runChatTurn(selectors, prompt, attachment) {
  const pick = list => list.map(s => document.querySelector(s)).find(Boolean);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  const deadline = Date.now() + 60000;
  let composer;
  while (!(composer = pick(selectors.composer))) {
    if (Date.now() > deadline) throw new Error('Could not find the message box. Open the chat and sign in first.');
    await wait(500);
  }

  const before = pick(selectors.turns) ? document.querySelectorAll(selectors.turns.join(',')).length : 0;

  if (attachment) {
    const bytes = Uint8Array.from(atob(attachment.base64), c => c.charCodeAt(0));
    const file = new File([bytes], attachment.name, {type: 'application/pdf'});
    composer.focus();
    await attachFile(composer, file);
    // Uploads need a moment before the composer will send.
    await wait(4000);
  }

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

  // Knowing when the reply is finished is the whole difficulty. Text that stops
  // growing is not enough on its own: a model pauses mid-answer to think, and a
  // two second lull inside a long code block looks exactly like the end. Every
  // one of these chats shows a stop button while it is generating, so that is
  // the authority; the settle window is only the fallback for when the stop
  // button cannot be found, and it is long enough to sit through a pause.
  const generating = () => Boolean(pick(selectors.stop || []));
  const replyDeadline = Date.now() + 240000;
  let text = '', best = '', stableSince = 0, sawGenerating = false;

  for (;;) {
    await wait(700);
    const streaming = generating();
    if (streaming) sawGenerating = true;

    const turns = document.querySelectorAll(selectors.turns.join(','));
    if (turns.length > before) {
      // Take the longest of the new turns, not simply the last: some sites put
      // a reasoning panel after the answer, and an empty one would win.
      for (let i = before; i < turns.length; i++) {
        const candidate = (turns[i].innerText || '').trim();
        if (candidate.length > (text || '').length) text = candidate;
      }
      if (text.length > best.length) best = text;
    }

    if (text && text === best && !streaming) {
      if (!stableSince) stableSince = Date.now();
      // Once the stop button has been seen and is gone, the answer is complete.
      const settled = sawGenerating ? 1200 : 6000;
      if (Date.now() - stableSince > settled) return best;
    } else {
      stableSince = 0;
    }

    if (Date.now() > replyDeadline) {
      // A long answer that is still arriving is worth more than an error.
      if (best) return best;
      throw new Error('The chat did not answer in time.');
    }
  }
}
