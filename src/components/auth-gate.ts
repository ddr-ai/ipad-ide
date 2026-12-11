import { LitElement, html, css } from 'lit';
import { customElement } from 'lit/decorators.js';
import { githubAuth } from '../services/github-auth.ts';

@customElement('auth-gate')
export class AuthGate extends LitElement {
  static styles = css`:host{display:block;padding:2rem;}`;
  pat = '';
  render() {
    return html`
      <div>
        <h2>Sign in</h2>
        <input placeholder="Fine-grained PAT" @input=${(e:any)=>this.pat=e.target.value} />
        <button @click=${async()=>{ await githubAuth.validatePat(this.pat); this.dispatchEvent(new CustomEvent('authed')); }}>Login with PAT</button>
      </div>
    `;
  }
}