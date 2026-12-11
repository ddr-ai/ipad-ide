import './styles/global.css';
import './components/ide-shell.ts';

(async () => {
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch {}
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/ipad-ide/sw.js').catch(()=>{});
})();