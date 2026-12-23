export interface BibEntry {key:string;from:number;to:number;}
/** The bibliography entry around a position, found by matching its braces. */
export function bibEntryAt(text:string,pos:number):BibEntry|undefined {
  for(const match of text.matchAll(/^[ \t]*@([A-Za-z]+)[ \t]*\{[ \t]*([^\s,{}]+)[ \t]*,/gm)) {
    if(/^(string|preamble|comment)$/i.test(match[1]))continue;
    const from=match.index!+match[0].indexOf('@');if(from>pos)return undefined;
    let depth=0,to=text.length;
    for(let at=text.indexOf('{',from);at<text.length;at++) {
      if(text[at]==='\\'){at++;continue;}
      if(text[at]==='{')depth++;else if(text[at]==='}'&&--depth===0){to=at+1;break;}
    }
    if(pos<=to)return {key:match[2],from,to};
  }
  return undefined;
}
