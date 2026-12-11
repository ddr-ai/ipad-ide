import { LitElement, html, css } from 'lit';
import { customElement } from 'lit/decorators.js';
import { pyodideManager } from '../services/pyodide-manager.ts';
@customElement('python-repl-panel')
export class PythonReplPanel extends LitElement {
  static styles = css`:host{display:block;padding:8px;}`;
  code = 'print("Hello")';
  out = '';
  run() {
    const w = pyodideManager.exec(this.code);
    w.onmessage = (e: any) => { if (e.data.type === 'result') this.out = e.data.value; if (e.data.type === 'error') this.out = e.data.message; this.requestUpdate(); };
  }
  reset() { pyodideManager.reset(); this.out='reset'; this.requestUpdate(); }
  render() { return html`<textarea .value=${this.code} @input=${(e:any)=>this.code=e.target.value} style="width:100%;height:120px"></textarea><button @click=${()=>this.run()}>Run</button><button @click=${()=>this.reset()}>Reset Runtime</button><pre>${this.out}</pre>`; }
}