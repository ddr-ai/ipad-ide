export type FileLanguage = 'html' | 'css' | 'javascript' | 'json' | 'markdown' | 'text';

export interface IdeFile {
  id: string;
  name: string;
  language: FileLanguage;
  content: string;
  updatedAt: number;
}

export interface IdeProject {
  id: string;
  name: string;
  files: IdeFile[];
  activeFileId: string;
  openFileIds: string[];
  updatedAt: number;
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
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.jsx')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  return 'text';
}
