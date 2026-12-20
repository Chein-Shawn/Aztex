// TeX reports errors in its own 1978 vocabulary: "Undefined control sequence",
// "Missing $ inserted", "Runaway argument". Each line is accurate and tells a
// report author nothing. This turns the common ones into what went wrong and
// what to do about it, and says when Aztex can repair it without asking anyone.
import {t} from '@/i18n';
import {PACKAGE_FOR_NAME} from './latexQuickFix';
import type {ParsedError} from '../../plugins/loggers/latex_visualizer/parser';

export interface ErrorHelp {
  /** What happened, in the reader's terms. */
  explain:string;
  /** What to do next. Omitted when the explanation already says it. */
  hint?:string;
  /** A package that would define the missing name, when there is one. */
  packageName?:string;
  /** True when latexQuickFix can repair this without an AI account. */
  mechanical?:boolean;
}

const commandIn=(text:string):string|undefined=>text.match(/\\([a-zA-Z@]+)/)?.[1];

export function explainLatexError(error:Pick<ParsedError,'message'|'fullMessage'|'lineContent'>):ErrorHelp|undefined {
  const text=`${error.fullMessage||''}\n${error.message||''}`;
  const source=error.lineContent||'';

  const undefinedEnvironment=text.match(/Environment ([a-zA-Z*]+) undefined/);
  if(undefinedEnvironment) {
    const packageName=PACKAGE_FOR_NAME[undefinedEnvironment[1]];
    return {
      explain:t('The document uses {{directive}} but no loaded package defines that environment.',{directive:`\\begin{${undefinedEnvironment[1]}}`}),
      hint:packageName?t('Add {{directive}}.',{directive:`\\usepackage{${packageName}}`}):t('Check the environment name for a typo, or load the package that defines it.'),
      packageName,mechanical:Boolean(packageName),
    };
  }

  if(/Undefined control sequence/.test(text)) {
    const name=commandIn(source)||commandIn(text);
    const packageName=name?PACKAGE_FOR_NAME[name]:undefined;
    return {
      explain:name?t('TeX does not know the command {{command}}.',{command:`\\${name}`}):t('TeX met a command that is not defined anywhere.'),
      hint:packageName?t('{{command}} comes from the {{pkg}} package. Add {{directive}}.',{command:`\\${name}`,pkg:packageName,directive:`\\usepackage{${packageName}}`})
        :t('It is either a typo, or the package that defines it is not loaded.'),
      packageName,mechanical:Boolean(packageName),
    };
  }

  const mismatch=text.match(/\\begin\{([^}]+)\}.*?ended by \\end\{([^}]+)\}/s);
  if(mismatch) {
    return {
      explain:t('{{opened}} is closed by {{closed}}; the two do not match.',{opened:`\\begin{${mismatch[1]}}`,closed:`\\end{${mismatch[2]}}`}),
      hint:t('Change {{closed}} to {{opened}}, or check for an \\end missing in between.',{opened:`\\end{${mismatch[1]}}`,closed:`\\end{${mismatch[2]}}`}),
      mechanical:true,
    };
  }

  const missingFile=text.match(/File ['`]([^'"]+?)'? not found/);
  if(missingFile) {
    const name=missingFile[1];
    return {
      explain:t('The file {{name}} was not found.',{name}),
      hint:/\.(sty|cls)$/.test(name)
        ? t('That is a package or document class. The TeX distribution bundled with Aztex does not carry it: use another package, or upload {{name}} with the report.',{name})
        : t('Check the name, the extension and the folder, and that the file is uploaded to this report.'),
    };
  }

  if(/Missing \$ inserted/.test(text)) {
    return {
      explain:t('A symbol that only works in maths mode appears in ordinary text.'),
      hint:t('Usually _ ^ or a command like \\alpha outside $ … $. To print an underscore itself, write \\_.'),
    };
  }

  if(/Missing \} inserted|Missing \{ inserted|Too many \}/.test(text)) {
    return {
      explain:t('The braces do not pair up.'),
      hint:t('Count the { and } near this line; there must be as many of each.'),
    };
  }

  if(/Runaway argument/.test(text)) {
    return {
      explain:t('An argument was never closed, so TeX read on to the next blank line or the end of the file.'),
      hint:t('Look back at the nearest command and check its { has a matching }.'),
    };
  }

  if(/Missing \\begin\{document\}/.test(text)) {
    return {
      explain:t('Something that prints appears before \\begin{document}.'),
      hint:t('The preamble takes settings such as \\usepackage and \\newcommand only. Move ordinary text after \\begin{document}.'),
    };
  }

  const unicode=text.match(/Unicode character (.+?) \(/);
  if(unicode) {
    return {
      explain:t('The current font or encoding cannot print the character {{char}}.',{char:unicode[1]}),
      hint:t('For Chinese, Japanese or Korean, switch the engine to XeLaTeX and load \\usepackage{fontspec}.'),
    };
  }

  if(/Citation .* undefined/.test(text)) {
    return {
      explain:t('The citation key is not in the bibliography.'),
      hint:t('Check the key exists in the .bib file and that the document has \\bibliography or \\addbibresource. Citations usually settle only on a second compile.'),
    };
  }

  if(/Reference .* undefined/.test(text)) {
    return {
      explain:t('The label that \\ref points at does not exist.'),
      hint:t('Check there is a \\label spelled the same way. Cross references need a second compile.'),
    };
  }

  if(/perhaps a missing \\item/.test(text)) {
    return {
      explain:t('A list environment contains text that belongs to no \\item.'),
      hint:t('Inside itemize, enumerate or description every piece of text must follow an \\item.'),
    };
  }

  if(/Missing number, treated as zero/.test(text)) {
    return {
      explain:t('Somewhere a number was expected and none was given.'),
      hint:t('Check a length or counter on this line, such as \\vspace{} or \\setcounter missing its value or unit.'),
    };
  }

  const packageError=text.match(/Package ([a-zA-Z@-]+) Error: (.+)/);
  if(packageError) {
    return {
      explain:t('The {{pkg}} package reported: {{detail}}',{pkg:packageError[1],detail:packageError[2].split('\n')[0].trim()}),
      hint:t('That is the package\u2019s own check, usually a wrong option or usage. See the {{pkg}} documentation.',{pkg:packageError[1]}),
    };
  }

  if(/Emergency stop|Fatal error occurred/.test(text)) {
    return {
      explain:t('TeX stopped because it could not carry on.'),
      hint:t('The real cause is usually the first error above. Fix that one first.'),
    };
  }

  if(/Overfull \\hbox/.test(text)) {
    return {
      explain:t('A line of text runs past the page width.'),
      hint:t('This does not break the build. It is usually a long word or URL that cannot be hyphenated; \\usepackage{microtype} or a manual \\- helps.'),
    };
  }
  if(/Underfull \\hbox/.test(text)) {
    return {
      explain:t('A line of text is stretched too loosely.'),
      hint:t('This does not break the build; it is a spacing notice.'),
    };
  }

  return undefined;
}
