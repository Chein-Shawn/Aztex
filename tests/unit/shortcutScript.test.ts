import {SHORTCUT_SCRIPT,HELPER_URL} from '@/components/lab/shortcutScript';

describe('the line a reader pastes into a shortcut',()=>{
  test('installs nothing and needs no Terminal of its own',()=>{
    // Every path is one the ChatGPT app already provides.
    expect(SHORTCUT_SCRIPT).toContain('/Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node');
    expect(SHORTCUT_SCRIPT).not.toMatch(/npm |brew |sudo |pip /);
  });

  test('falls back to an ordinary Node when the ChatGPT app is absent',()=>{
    expect(SHORTCUT_SCRIPT).toContain('command -v node');
    expect(SHORTCUT_SCRIPT).toMatch(/Install the ChatGPT app, or Node, first/);
  });

  test('fetches the helper over https from the published location',()=>{
    expect(HELPER_URL.startsWith('https://www.vocaldive.com/AzTex/')).toBe(true);
    expect(SHORTCUT_SCRIPT).toContain(`curl -fsSL ${HELPER_URL}`);
  });

  test('opens the paired page itself, which is what makes it one click',()=>{
    // Without --open the reader has to copy a token out of a window that a
    // shortcut does not even show.
    expect(SHORTCUT_SCRIPT.trimEnd().endsWith('--open')).toBe(true);
  });

  test('the folder with a space in its name is named once, quoted, then reused',()=>{
    // "Application Support" splits into two words unquoted, which would leave
    // the helper written somewhere else and the shortcut silently useless.
    const lines=SHORTCUT_SCRIPT.split('\n');
    const literal=lines.filter(line=>line.includes('Application Support'));
    expect(literal).toEqual(['DIR="$HOME/Library/Application Support/Aztex"']);
    // Everywhere else goes through "$DIR", always quoted.
    for(const line of lines.filter(line=>line.includes('$DIR')))
      expect(line).toContain('"$DIR');
  });
});
