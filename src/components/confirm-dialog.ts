import { LitElement, html, css } from 'lit';
import { customElement } from 'lit/decorators.js';
@customElement('confirm-dialog')
export class ConfirmDialog extends LitElement {
  static styles = css`:host{display:block;}`;
  render() { return html`<div>Confirm</div>`; }
}