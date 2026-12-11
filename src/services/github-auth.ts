export class GitHubAuth {
  token: string | null = null;
  setToken(t: string) { this.token = t; }
  clear() { this.token = null; }
  async validatePat(pat: string) {
    const r = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${pat}` } });
    if (!r.ok) throw new Error('Invalid PAT');
    this.token = pat;
    return r.json();
  }
}
export const githubAuth = new GitHubAuth();