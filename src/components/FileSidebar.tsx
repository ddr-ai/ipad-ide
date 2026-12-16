import React, { useState } from 'react';
import {
  FileCode2,
  FileText,
  Plus,
  Search,
  Trash2,
  Download,
  Pencil,
  Check,
  X,
  FolderGit2,
  FolderPlus,
  GitBranch,
  ArrowDownToLine,
} from 'lucide-react';
import { IdeFile, IdeProject } from '../types/ide';

interface FileSidebarProps {
  project: IdeProject | null;
  onRequestImportRepo: () => void;
  onRequestCreateRepo: () => void;
  onSelectFile: (fileId: string) => void;
  onCreateFile: (name: string) => void;
  onRenameFile: (fileId: string, newName: string) => void;
  onDeleteFile: (fileId: string) => void;
  onExportProject: () => void;
  onCloseProject: () => void;
}

function FileIcon({ file }: { file: IdeFile }) {
  if (
    file.language === 'html' ||
    file.language === 'css' ||
    file.language === 'javascript' ||
    file.language === 'rust' ||
    file.language === 'cpp' ||
    file.language === 'python' ||
    file.language === 'go' ||
    file.language === 'php' ||
    file.language === 'lua'
  ) {
    return <FileCode2 className="w-4 h-4 shrink-0 text-slate-400 dark:text-slate-500" />;
  }
  return <FileText className="w-4 h-4 shrink-0 text-slate-400 dark:text-slate-500" />;
}

export const FileSidebar: React.FC<FileSidebarProps> = ({
  project,
  onRequestImportRepo,
  onRequestCreateRepo,
  onSelectFile,
  onCreateFile,
  onRenameFile,
  onDeleteFile,
  onExportProject,
  onCloseProject,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreatingFile, setIsCreatingFile] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [renamingFileId, setRenamingFileId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Empty Project Tree state before any repository is imported or created
  if (!project) {
    return (
      <aside className="w-64 shrink-0 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 select-none">
        <div className="px-3.5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Project Tree
          </span>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center p-5 text-center space-y-4">
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No project open
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Import an existing GitHub repository or create a new one to populate your project tree.
            </p>
          </div>

          <div className="w-full space-y-2">
            <button
              type="button"
              onClick={onRequestImportRepo}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>Import Repo</span>
            </button>

            <button
              type="button"
              onClick={onRequestCreateRepo}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Create Repo</span>
            </button>
          </div>
        </div>
      </aside>
    );
  }

  const filteredFiles = project.files.filter((file) =>
    file.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  const handleCreateFileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFileName.trim().replace(/^\/+/, '');
    if (!trimmed) return;
    onCreateFile(trimmed);
    setNewFileName('');
    setIsCreatingFile(false);
  };

  const handleRenameSubmit = (e: React.FormEvent, fileId: string) => {
    e.preventDefault();
    const trimmed = renameValue.trim().replace(/^\/+/, '');
    if (trimmed) {
      onRenameFile(fileId, trimmed);
    }
    setRenamingFileId(null);
  };

  return (
    <aside className="w-64 shrink-0 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 select-none">
      {/* Project Header */}
      <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Project Tree
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRequestImportRepo}
              className="min-h-[28px] px-2 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition-colors"
              title="Import another GitHub repository"
            >
              <FolderGit2 className="w-3.5 h-3.5" />
              <span>Import</span>
            </button>
            <button
              type="button"
              onClick={onRequestCreateRepo}
              className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Create new GitHub repository"
              aria-label="Create new GitHub repository"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {project.github ? project.github.fullName : project.name}
          </div>
          {project.github && (
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              <GitBranch className="w-3 h-3 shrink-0" />
              <span className="truncate">{project.github.branch}</span>
              <span aria-hidden="true">·</span>
              <span>{project.github.private ? 'Private' : 'Public'}</span>
            </div>
          )}
        </div>
      </div>

      {/* Files Section */}
      <div className="flex-1 min-h-0 flex flex-col p-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Files
          </span>
          <button
            type="button"
            onClick={() => setIsCreatingFile((prev) => !prev)}
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="New file"
            aria-label="New file"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="relative mb-2">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter files"
            className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {isCreatingFile && (
          <form onSubmit={handleCreateFileSubmit} className="mb-2 flex items-center gap-1.5">
            <input
              type="text"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="src/app.js"
              autoFocus
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              className="p-1.5 rounded-md bg-blue-600 text-white hover:bg-blue-700"
              aria-label="Add file"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsCreatingFile(false)}
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Cancel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto ide-scroll space-y-1">
          {filteredFiles.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
              {project.files.length === 0 ? 'Repository is empty — add a file' : 'No matching files'}
            </div>
          ) : (
            filteredFiles.map((file) => {
              const isSelected = file.id === project.activeFileId;
              const isRenaming = renamingFileId === file.id;
              const isDirty =
                Boolean(file.isNew) ||
                (file.loaded &&
                  file.originalContent !== undefined &&
                  file.content !== file.originalContent);

              if (isRenaming) {
                return (
                  <form
                    key={file.id}
                    onSubmit={(e) => handleRenameSubmit(e, file.id)}
                    className="flex items-center gap-1 py-1"
                  >
                    <input
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      autoFocus
                      onBlur={() => setRenamingFileId(null)}
                      className="flex-1 min-w-0 px-2 py-1 text-xs rounded border border-blue-500 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </form>
                );
              }

              return (
                <div
                  key={file.id}
                  className={`group flex items-center justify-between gap-1.5 rounded-md px-2.5 min-h-[38px] text-xs transition-colors ${
                    isSelected
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectFile(file.id)}
                    className="flex items-center gap-2 flex-1 min-w-0 text-left py-1.5"
                    title={file.name}
                  >
                    <FileIcon file={file} />
                    <span className="truncate">{file.name}</span>
                    {isDirty && (
                      <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400 shrink-0">
                        M
                      </span>
                    )}
                  </button>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingFileId(file.id);
                        setRenameValue(file.name);
                      }}
                      className="p-1.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      title="Rename file"
                      aria-label={`Rename ${file.name}`}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    {project.files.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteFile(file.id)}
                        className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        title="Delete file"
                        aria-label={`Delete ${file.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom Workspace Utilities */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
        <button
          type="button"
          onClick={onExportProject}
          className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Export
        </button>
        <button
          type="button"
          onClick={onCloseProject}
          className="min-h-[38px] px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          Close
        </button>
      </div>
    </aside>
  );
};
