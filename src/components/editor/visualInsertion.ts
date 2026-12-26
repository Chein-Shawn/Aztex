export function visualInsertion(source:string,from:number,to:number,before:string,after:string,placeholder:string,visual:boolean){
  // Comments are blanked, not removed, so positions still match the source.
  const code=source.replace(/(?<!\\)((?:\\\\)*)%[^\n]*/g,(comment,slashes)=>slashes+' '.repeat(comment.length-slashes.length));
  const begin=/\\begin\s*\{document\}/.exec(code),end=code.lastIndexOf('\\end{document}');
  // A fresh document starts with its cursor at zero. Visual actions belong in the body.
  if(visual&&begin&&(from<begin.index+begin[0].length||(end>=0&&to>end))){from=to=begin.index+begin[0].length;}
  const text=source.slice(from,to)||placeholder,insert=before+text+after;
  const changes=[{from,to,insert}];let offset=0;
  if(begin&&before.includes('\\includegraphics')&&!/\\usepackage(?:\[[^\]]*\])?\{[^}]*\bgraphicx\b[^}]*\}/.test(code)){
    const packageText='\\usepackage{graphicx}\n';changes.unshift({from:begin.index,to:begin.index,insert:packageText});if(begin.index<=from)offset=packageText.length;
  }
  return {changes,selection:{anchor:from+offset+before.length,head:from+offset+before.length+text.length}};
}
