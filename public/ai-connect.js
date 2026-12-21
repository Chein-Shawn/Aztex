// OAuth code relay only. The opener validates state/PKCE and owns the key.
(()=>{
  const params=new URLSearchParams(location.search);
  const code=params.get('code'),state=params.get('state'),error=params.get('error');
  history.replaceState(null,'',location.pathname);
  const status=document.querySelector('#status');
  if(!state||state.length>256||(!code&&!error)){status.textContent='這個登入回覆已失效。請回到報告，重新按「登入並連接」。';return;}
  const value={type:'aztex-openrouter-code',state,code:code?.slice(0,4096),error:Boolean(error)};
  if(window.opener)window.opener.postMessage(value,location.origin);
  if(typeof BroadcastChannel!=='undefined'){const channel=new BroadcastChannel('aztex-ai-auth');channel.postMessage(value);channel.close();}
  status.textContent=error?'已取消連接。報告仍保留在原本的分頁。':'正在返回報告。若此視窗沒有自動關閉，請切回原本的 Aztex 分頁。';
})();
