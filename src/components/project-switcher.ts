import { LitElement, html, css } from 'lit';
import { customElement } from 'lit/decorators.js';
@customElement('project-switcher')
export class ProjectSwitcher extends LitElement {
  static styles = css`:host{display:block;}`;
  render() { return html`<select><option>repo</option></select>`; }
}