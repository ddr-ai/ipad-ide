export type FileLanguage =
  | 'html'
  | 'css'
  | 'javascript'
  | 'json'
  | 'markdown'
  | 'rust'
  | 'cpp'
  | 'python'
  | 'go'
  | 'php'
  | 'lua'
  | 'text';

export interface IdeFile {
  id: string;
  name: string;
  language: FileLanguage;
  content: string;
  loaded: boolean;
  originalContent?: string;
  isNew?: boolean;
  updatedAt: number;
}

export interface GitHubRepoMeta {
  owner: string;
  repo: string;
  fullName: string;
  branch: string;
  htmlUrl?: string;
  private?: boolean;
}

export interface IdeProject {
  id: string;
  name: string;
  files: IdeFile[];
  deletedPaths: string[];
  activeFileId: string;
  openFileIds: string[];
  github?: GitHubRepoMeta;
  updatedAt: number;
}

export interface GitHubUser {
  login: string;
  name: string | null;
  avatarUrl: string;
}

export interface GitHubRepoSummary {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  description: string;
  defaultBranch: string;
  updatedAt?: string;
  htmlUrl: string;
}

export type ViewMode = 'split' | 'editor' | 'preview';
export type PreviewDevice = 'full' | 'ipad' | 'mobile';
export type ThemeMode = 'light' | 'dark';

export interface ConsoleEntry {
  id: string;
  level: 'log' | 'warn' | 'error' | 'info';
  message: string;
  timestamp: string;
}

export function inferLanguage(filename: string): FileLanguage {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'css';
  if (
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx')
  ) {
    return 'javascript';
  }
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  if (lower.endsWith('.rs')) return 'rust';
  if (
    lower.endsWith('.cpp') ||
    lower.endsWith('.cc') ||
    lower.endsWith('.cxx') ||
    lower.endsWith('.c') ||
    lower.endsWith('.h') ||
    lower.endsWith('.hpp') ||
    lower.endsWith('.hh') ||
    lower.endsWith('.hxx')
  ) {
    return 'cpp';
  }
  if (lower.endsWith('.py') || lower.endsWith('.pyw') || lower.endsWith('.pyi')) return 'python';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.php') || lower.endsWith('.phtml')) return 'php';
  if (lower.endsWith('.lua')) return 'lua';
  return 'text';
}
