import { LitElement, html, css } from 'lit';
import { customElement } from 'lit/decorators.js';
@customElement('status-bar')
export class StatusBar extends LitElement {
  static styles = css`:host{display:block;}`;
  render() { return html`<span>Ready</span>`; }
}