import { githubAuth } from './github-auth.ts';

export class GitHubApi {
  private h() { return { Authorization: `Bearer ${githubAuth.token}`, Accept: 'application/vnd.github+json' }; }
  async user() { return (await fetch('https://api.github.com/user', { headers: this.h() })).json(); }
  async createRepo(name: string, private_: boolean) {
    return (await fetch('https://api.github.com/user/repos', { method:'POST', headers:{...this.h(),'Content-Type':'application/json'}, body: JSON.stringify({ name, private: private_ }) })).json();
  }
  async getTree(owner: string, repo: string, branch='main') {
    const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`, { headers: this.h() });
    return r.json();
  }
  async getFile(owner: string, repo: string, path: string) {
    const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, { headers: this.h() });
    const j = await r.json();
    return atob(j.content || '');
  }
}
export const githubApi = new GitHubApi();