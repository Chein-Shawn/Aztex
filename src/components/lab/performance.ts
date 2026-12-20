// Local-only UX measurements. No report names, source, account IDs or telemetry.
const ACTIVE='aztex-open-measurement',HISTORY='aztex-local-performance-v1';
export function startOpenMeasurement(kind:'template'|'upload'){sessionStorage.setItem(ACTIVE,JSON.stringify({kind,started:performance.timeOrigin+performance.now()}));}
export function recordEditable(){
  try{const value=JSON.parse(sessionStorage.getItem(ACTIVE)||'null');if(!value)return;sessionStorage.removeItem(ACTIVE);const ms=Math.round(performance.timeOrigin+performance.now()-value.started);if(ms<0||ms>3600000)return;
    const sample={kind:value.kind,editableMs:ms,at:Date.now()},history=JSON.parse(localStorage.getItem(HISTORY)||'[]');localStorage.setItem(HISTORY,JSON.stringify([...history,sample].slice(-30)));document.documentElement.dataset.azEditableMs=String(ms);
  }catch{/* Measurement must never prevent editing. */}
}
