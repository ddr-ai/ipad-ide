import { LitElement, html, css } from 'lit';
import { customElement } from 'lit/decorators.js';
@customElement('project-creator')
export class ProjectCreator extends LitElement {
  static styles = css`:host{display:block;padding:8px;}`;
  render() { return html`<div>New Project</div>`; }
}