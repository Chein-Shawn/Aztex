import {useRef,useState,useSyncExternalStore} from 'react';
import {useTranslation} from 'react-i18next';
import Popover from '../common/Popover';
import {THEMES,chooseTheme,subscribeTheme,themeChoice} from '../../services/themeChoice';

/** Picks one of the themes. Each row is drawn in the colours it stands for. */
export default function ThemeMenu() {
  const {t}=useTranslation(),[open,setOpen]=useState(false),anchor=useRef<HTMLButtonElement>(null);
  const current=useSyncExternalStore(subscribeTheme,themeChoice);
  return <>
    <button ref={anchor} type='button' className='button az-theme-trigger' aria-haspopup='menu' aria-expanded={open} aria-label={t('Theme')} title={t('Theme')} onClick={()=>setOpen(value=>!value)}>
      <svg width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.8' aria-hidden='true'><circle cx='12' cy='12' r='9'/><path d='M12 3a9 9 0 0 1 0 18z' fill='currentColor' stroke='none'/></svg>
    </button>
    <Popover anchor={anchor} open={open} onClose={()=>{setOpen(false);anchor.current?.focus();}} className='az-theme-menu' spacing={8} clampHeight>
      <div role='menu' aria-label={t('Theme')} ref={menu=>{(menu?.querySelector('[aria-checked=true]') as HTMLElement|null)?.focus({preventScroll:true});}} onKeyDown={event=>{
        const step=({ArrowDown:1,ArrowUp:-1} as Record<string,number>)[event.key];if(!step)return;event.preventDefault();
        const rows=[...event.currentTarget.querySelectorAll('button')];rows[(rows.indexOf(document.activeElement as HTMLButtonElement)+step+rows.length)%rows.length].focus();
      }}>{THEMES.map(theme=><button type='button' role='menuitemradio' aria-checked={current===theme.id} key={theme.id} onClick={()=>chooseTheme(theme.id)}>
        {theme.id==='system'?<span className='az-theme-sample is-both' aria-hidden='true'><i data-theme-variant='light'>A</i><i data-theme-variant='dark'>A</i></span>:<span className='az-theme-sample' aria-hidden='true'><i data-theme-variant={theme.id}>A</i></span>}
        {t(theme.name)}
      </button>)}</div>
    </Popover>
  </>;
}
