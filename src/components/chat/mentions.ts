// "@name" in the chat. GitHub names are letters, digits and hyphens.
const NAME='[A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9])?';
/** What is being typed after an @ just before the cursor, if anything. */
export function mentionBefore(text:string,cursor:number):{from:number;query:string}|undefined {
  const match=/(?:^|[\s(（，。、：:])@([A-Za-z0-9_-]*)$/.exec(text.slice(0,cursor));
  return match?{from:cursor-match[1].length-1,query:match[1]}:undefined;
}
export function matchingMembers(members:string[],query:string):string[] {
  const wanted=query.toLowerCase(),starts=(name:string)=>name.toLowerCase().startsWith(wanted);
  return members.filter(name=>name.toLowerCase().includes(wanted)).sort((a,b)=>Number(starts(b))-Number(starts(a))||a.localeCompare(b)).slice(0,6);
}
/** The members named in a message, in their own spelling. */
export function mentioned(text:string,members:string[]):string[] {
  const names=new Set([...text.matchAll(new RegExp(`(?<![\\w@])@(${NAME})`,'g'))].map(match=>match[1].toLowerCase()));
  return members.filter(name=>names.has(name.toLowerCase()));
}
/** Shows the named members in bold; everything else stays as it was written. */
export const boldMentions=(text:string,names:string[]=[])=>names.reduce((result,name)=>result.replace(new RegExp(`(?<![\\w@*])@${name.replace(/[^\w-]/g,'')}(?![\\w-])`,'gi'),found=>`**${found}**`),text);
