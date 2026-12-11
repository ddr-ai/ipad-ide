import { LitElement, html, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { EditorView, basicSetup } from 'codemirror';
import { javascript } from '@codemirror/lang-javascript';

@customElement('editor-tab')
export class EditorTab extends LitElement {
  static styles = css`:host{display:block;height:100%;}`;
  @property() content = '';
  view: EditorView | null = null;
  firstUpdated() {
    const parent = this.shadowRoot!.querySelector('#ed') as HTMLElement;
    this.view = new EditorView({ doc: this.content, extensions: [basicSetup, javascript()], parent });
  }
  render() { return html`<div id="ed" style="height:100%"></div>`; }
}