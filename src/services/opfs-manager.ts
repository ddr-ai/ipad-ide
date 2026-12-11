export class OpfsManager {
  async root() { return navigator.storage.getDirectory(); }
  async writeFile(path: string, content: string) {
    const root = await this.root();
    const parts = path.split('/').filter(Boolean);
    let dir: any = root;
    for (let i=0;i<parts.length-1;i++) dir = await dir.getDirectoryHandle(parts[i], { create: true });
    const fh = await dir.getFileHandle(parts[parts.length-1], { create: true });
    const w = await fh.createWritable();
    await w.write(content);
    await w.close();
  }
  async readFile(path: string) {
    const root = await this.root();
    const parts = path.split('/').filter(Boolean);
    let dir: any = root;
    for (let i=0;i<parts.length-1;i++) dir = await dir.getDirectoryHandle(parts[i]);
    const fh = await dir.getFileHandle(parts[parts.length-1]);
    const f = await fh.getFile();
    return f.text();
  }
  async list(path='') {
    const root = await this.root();
    const parts = path.split('/').filter(Boolean);
    let dir: any = root;
    for (const p of parts) dir = await dir.getDirectoryHandle(p);
    const out: string[] = [];
    for await (const [name] of dir.entries()) out.push(name);
    return out;
  }
}
export const opfs = new OpfsManager();