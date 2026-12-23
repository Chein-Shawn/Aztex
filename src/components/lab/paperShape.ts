// The shape of a lifted page and the text beneath it; no drawing here.
/** Bends a flat sheet over a cylinder, starting at its lower right corner. */
export function curl(flat:ArrayLike<number>,out:{[index:number]:number},width:number,height:number,amount:number) {
  const length=Math.hypot(width,height),ux=-width/length,uy=height/length,cx=width/2,cy=-height/2;
  const fold=amount*length*.5,radius=width*.085;
  for(let i=0;i<flat.length;i+=3){
    const x=flat[i],y=flat[i+1],along=(x-cx)*ux+(y-cy)*uy,past=fold-along;
    let move=0,z=0;
    if(past>0){
      const angle=past/radius;
      if(angle<Math.PI){move=past-radius*Math.sin(angle);z=radius*(1-Math.cos(angle));}
      else{move=past+(past-Math.PI*radius);z=2*radius;}
    }
    out[i]=x+ux*move;out[i+1]=y+uy*move;out[i+2]=z;
  }
}

// Draws the first lines of a template the way the editor colours them.
export function sourceLines(source:string,columns:number,rows:number):{text:string;kind:string}[][] {
  const lines:string[]=[];
  for(const line of source.replace(/\r/g,'').split('\n')){
    if(!line.trim()&&!lines[lines.length-1]?.trim())continue;
    for(let at=0;at===0||at<line.length;at+=columns)lines.push(line.slice(at,at+columns));
    if(lines.length>=rows)break;
  }
  return lines.slice(0,rows).map(line=>/^\s*%/.test(line)?[{text:line,kind:'comment'}]:
    [...line.matchAll(/\\[A-Za-z@]+\*?|[{}[\]$&]+|[^\\{}[\]$&]+|\\./g)].map(([text])=>({text,kind:/^\\/.test(text)?'command':/^[{}[\]$&]/.test(text)?'bracket':'text'})));
}
