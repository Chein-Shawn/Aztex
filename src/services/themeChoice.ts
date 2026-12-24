// Which theme the reader chose on this device. The home page and the editor share it.
// The colours are in src/styles/themes.css.
export const THEMES=[
  {id:'system',name:'Match this device',isDark:false},
  {id:'light',name:'Light',isDark:false},
  {id:'dark',name:'Dark',isDark:true},
  {id:'high_contrast',name:'High contrast',isDark:true},
  {id:'paper',name:'Warm paper',isDark:false},
  {id:'color_safe',name:'Color-blind friendly',isDark:false},
];
const KEY='aztex-theme';
// Themes that were offered before, and the nearest one now.
const RETIRED:Record<string,string>={monokai:'dark',tomorrow_night_blue:'dark',nord:'dark',solarized_light:'paper',atom_light:'light',deuteranopia:'color_safe',protanopia:'color_safe',tritanopia:'color_safe'};
export const knownTheme=(value:unknown):string|undefined=>{
  const id=RETIRED[String(value)]||String(value);
  return THEMES.some(theme=>theme.id===id)?id:undefined;
};

// The editor used to keep the theme in the settings of each account.
function earlier():string|undefined {
  const user=localStorage.getItem('texlyre-current-user');
  for(const key of [user&&`texlyre-user-${user}-settings`,'texlyre-settings']) {
    if(!key)continue;
    try{const found=knownTheme(JSON.parse(localStorage.getItem(key)||'{}')['theme-variant']);if(found)return found;}catch{/* Not readable: use the default. */}
  }
}
const listeners=new Set<()=>void>();
let choice:string|undefined;
const query=()=>typeof window.matchMedia==='function'?window.matchMedia('(prefers-color-scheme: dark)'):undefined;

export function themeChoice():string {
  if(choice)return choice;
  try{choice=knownTheme(localStorage.getItem(KEY))||earlier();}catch{/* Storage is closed: use the default. */}
  return choice??='light';
}
/** The theme on screen, with "match this device" worked out. */
export const shownTheme=()=>{const id=themeChoice();return id==='system'?query()?.matches?'dark':'light':id;};
export function applyTheme(id=shownTheme()):void {
  const theme=THEMES.find(item=>item.id===id&&id!=='system')||THEMES[1],mode=theme.isDark?'dark':'light',root=document.documentElement;
  root.setAttribute('data-theme',mode);root.setAttribute('data-theme-mode',mode);root.setAttribute('data-theme-variant',theme.id);
}
export function chooseTheme(value:unknown):void {
  const next=knownTheme(value);
  if(!next||next===themeChoice())return;
  choice=next;
  try{localStorage.setItem(KEY,next);}catch{/* It holds until the page is closed. */}
  announce();
}
function announce(){applyTheme();for(const listener of listeners)listener();}
export function subscribeTheme(listener:()=>void):()=>void {listeners.add(listener);return()=>{listeners.delete(listener);};}
export function startTheme():void {
  applyTheme();
  query()?.addEventListener?.('change',()=>{if(themeChoice()==='system')announce();});
  window.addEventListener('storage',event=>{if(event.key===KEY){choice=undefined;announce();}});
}
