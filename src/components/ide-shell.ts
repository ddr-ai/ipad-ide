import { LitElement, html, css } from 'lit';
import { customElement } from 'lit/decorators.js';

@customElement('ide-shell')
export class IdeShell extends LitElement {
  static styles = css`
    :host { display:block; height:100dvh; }
    .shell { display:grid; grid-template-rows:44px minmax(0,1fr) 28px; height:100%; }
    header { background:#333; display:flex; align-items:center; padding:0 12px; gap:8px; }
    main { display:grid; grid-template-columns:240px minmax(0,1fr); min-height:0; }
    aside { background:#252526; border-right:1px solid #3c3c3c; overflow:auto; padding:8px; }
    .editor { background:#1e1e1e; overflow:auto; padding:8px; }
    footer { background:#007acc; color:#fff; display:flex; align-items:center; padding:0 12px; font-size:12px; }
  `;
  render() {
    return html`
      <div class="shell">
        <header><strong>iPad IDE</strong></header>
        <main>
          <aside id="explorer">File Explorer</aside>
          <div class="editor" id="editor">Editor area — open a file</div>
        </main>
        <footer>Ready</footer>
      </div>
    `;
  }
}