// TeX reports errors in its own 1978 vocabulary: "Undefined control sequence",
// "Missing $ inserted", "Runaway argument". Each line is accurate and tells a
// report author nothing. This turns the common ones into what went wrong and
// what to do about it, and says when Aztex can repair it without asking anyone.
import {t} from '@/i18n';
import {PACKAGE_FOR_NAME} from './latexQuickFix';
import {documentEnds,isImage,mainSource,type DoctorFile,type Problem} from './reportDoctor';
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

  if(/Extra alignment tab/.test(text))return {explain:t('This row has more & than the table has columns.'),hint:t('Add a column to the table definition, or remove one &.')};
  if(/Misplaced alignment tab/.test(text))return {explain:t('There is an & outside a table or aligned formula.'),hint:t('To print the sign itself, write \\&.')};
  if(/Double (?:sub|super)script/.test(text))return {explain:t('Two subscripts or two superscripts follow each other.'),hint:t('Group them with braces, such as x_{a_b}.')};
  if(/There's no line here to end/.test(text))return {explain:t('There is a \\\\ where no line has started.'),hint:t('Delete it. An empty line starts a new paragraph.')};
  if(/Empty `?thebibliography/.test(text))return {explain:t('The list of references is empty.'),hint:t('It fills itself once the citations and the .bib file match.')};
  const clash=text.match(/Option clash for package ([\w-]+)/);
  if(clash)return {explain:t('The {{pkg}} package is loaded twice with different options.',{pkg:clash[1]}),hint:t('Keep one of the \\usepackage lines and put all options there.')};
  const defined=text.match(/Command (\\[A-Za-z@]+) already defined/);
  if(defined)return {explain:t('{{command}} already exists, so it cannot be defined again.',{command:defined[1]}),hint:t('Use \\renewcommand, or choose another name.')};
  if(/Extra \}, or forgotten/.test(text))return {explain:t('The braces do not pair up.'),hint:t('Count the { and } near this line; there must be as many of each.')};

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

const some=(names:string[],most=12)=>names.slice(0,most).join('、')+(names.length>most?'…':'');
/** What a problem means for the reader of the report, and what to do about it. */
export function explainProblem(problem:Problem,files:DoctorFile[]=[]):ErrorHelp {
  const [name='']=problem.names;
  switch(problem.kind) {
    case 'ends-early':return {explain:t('The report ends on line {{line}}. The {{count}} lines after it are not in the PDF.',{line:problem.entry.line,count:Number(name)}),
      hint:problem.places.length>1?t('\\end{document} appears more than once. Only the last one should stay.'):t('Move this text before \\end{document}, or delete it.')};
    case 'citation':return {explain:t('{{name}} is cited, but the bibliography has no such entry, so the PDF shows [?].',{name}),hint:t('Check the spelling, or add this entry to the .bib file.')};
    case 'reference':return {explain:t('No \\label is called {{name}}, so the PDF shows ??.',{name}),hint:t('Check the spelling, or add the \\label to the figure, table or section it means.')};
    case 'label':return {explain:t('{{name}} is used as a \\label more than once, so references to it may show the wrong number.',{name}),hint:t('Give each place its own name.')};
    case 'character':return {explain:t('The font has no {{names}}, so these characters are missing from the PDF.',{names:some(problem.names)}),
      hint:/[\u2e80-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(problem.names.join(''))?t('For Chinese, add \\usepackage{xeCJK} and choose a Chinese font, then compile with XeLaTeX.'):t('Use another font, or write the character as a LaTeX command.')};
    case 'bib-entry':return {explain:t('The bibliography entry {{name}} is incomplete: {{detail}}',{name,detail:problem.messages.map(text=>text.replace(new RegExp(` in ${name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`),'')).join('、')}),hint:t('Fill in the missing field if you know it. The PDF is still complete.')};
    case 'bibliography':return {explain:t('The bibliography file cannot be read here, so this entry was skipped.'),hint:t('Look for a missing comma or brace on this line or the one before it.')};
    case 'box':if(/^Overfull hbox/.test(problem.entry.message))return {explain:t(problem.count>1?'Some lines run past the edge of the text, by up to {{mm}} mm.':'This line runs {{mm}} mm past the edge of the text.',{mm:(Number(name)*0.3515||0).toFixed(1)}),hint:t('Only the look is affected. A long word, address or formula could not be broken.')};
      return {explain:/^Underfull/.test(problem.entry.message)?t('The spacing here is looser than usual.'):t('The content here is taller than its space.'),hint:t('Only the look is affected.')};
    case 'font':return {explain:t('A font style is not available, so TeX used a similar one.'),hint:t('Only the look is affected.')};
    case 'stopped':if(!documentEnds(mainSource(files)).length)return {explain:t('\\end{document} is missing, so TeX could not finish.'),hint:t('Add \\end{document} as the last line of the report.')};
  }
  if(problem.missingFile) {
    const file=problem.missingFile;
    if(/\.bib$/i.test(file))return {explain:t('The bibliography file {{name}} is not in this report, so every citation shows [?].',{name:file}),hint:t('Check the file name, or upload it.')};
    if(isImage(file))return {explain:t('The image {{name}} is not in this report.',{name:file}),hint:t('Upload it, or correct the file name.')};
  }
  return explainLatexError(problem.entry)||{explain:problem.entry.message};
}
