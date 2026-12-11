import { LitElement, html, css } from 'lit';
import { customElement } from 'lit/decorators.js';
@customElement('file-explorer')
export class FileExplorer extends LitElement {
  static styles = css`:host{display:block;padding:8px;}`;
  render() { return html`<div>Files</div>`; }
}