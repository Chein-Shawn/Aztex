import type {ReactNode} from 'react';
import type {PaperItem} from './Papers';
import Papers from './Papers';

/** The top of the home page: a title, its actions, and pages lying on a desk. */
export default function HomeDesk({title,text,actions,children}:{title:string;text?:string;actions?:ReactNode;children?:ReactNode}) {
  return <section className='az-desk' aria-label={title}>
    <div className='az-desk-head'><div><h1>{title}</h1>{text&&<p>{text}</p>}</div>{actions&&<div className='az-desk-actions'>{actions}</div>}</div>
    {children}
  </section>;
}
export function ReportCards({items,busy,moving,onOpen}:{items:PaperItem[];busy:boolean;moving:boolean;onOpen(index:number):void}) {
  return <div className='az-report-cards'><Papers items={items} busy={busy} moving={moving} oneClick onOpen={onOpen}/></div>;
}
