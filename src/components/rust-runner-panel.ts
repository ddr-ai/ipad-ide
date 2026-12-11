import { LitElement, html, css } from 'lit';
import { customElement } from 'lit/decorators.js';
import { runRust } from '../services/rust-runner.ts';
@customElement('rust-runner-panel')
export class RustRunnerPanel extends LitElement {
  static styles = css`:host{display:block;padding:8px;}`;
  code = 'fn main(){println!("Hello");}';
  out = '';
  async run() { const r: any = await runRust(this.code); this.out = r.stdout || r.stderr || JSON.stringify(r); this.requestUpdate(); }
  render() { return html`<textarea .value=${this.code} @input=${(e:any)=>this.code=e.target.value} style="width:100%;height:120px"></textarea><button @click=${()=>this.run()}>Run</button><pre>${this.out}</pre>`; }
}