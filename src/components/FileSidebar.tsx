import React, { useState } from 'react';
import {
  FileCode2,
  FileText,
  FolderPlus,
  Plus,
  Search,
  Trash2,
  Download,
  RotateCcw,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import { IdeFile, IdeProject } from '../types/ide';

interface FileSidebarProps {
  projects: IdeProject[];
  activeProject: IdeProject;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string) => void;
  onDeleteProject: (projectId: string) => void;
  onSelectFile: (fileId: string) => void;
  onCreateFile: (name: string) => void;
  onRenameFile: (fileId: string, newName: string) => void;
  onDeleteFile: (fileId: string) => void;
  onExportProject: () => void;
  onResetWorkspace: () => void;
}

function FileIcon({ file }: { file: IdeFile }) {
  if (file.language === 'html' || file.language === 'css' || file.language === 'javascript') {
    return <FileCode2 className="w-4 h-4 shrink-0 text-slate-400 dark:text-slate-500" />;
  }
  return <FileText className="w-4 h-4 shrink-0 text-slate-400 dark:text-slate-500" />;
}

export const FileSidebar: React.FC<FileSidebarProps> = ({
  projects,
  activeProject,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onSelectFile,
  onCreateFile,
  onRenameFile,
  onDeleteFile,
  onExportProject,
  onResetWorkspace,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreatingFile, setIsCreatingFile] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [renamingFileId, setRenamingFileId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const filteredFiles = activeProject.files.filter((file) =>
    file.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  const handleCreateFileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFileName.trim();
    if (!trimmed) return;
    onCreateFile(trimmed);
    setNewFileName('');
    setIsCreatingFile(false);
  };

  const handleCreateProjectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newProjectName.trim();
    if (!trimmed) return;
    onCreateProject(trimmed);
    setNewProjectName('');
    setIsCreatingProject(false);
  };

  const handleRenameSubmit = (e: React.FormEvent, fileId: string) => {
    e.preventDefault();
    const trimmed = renameValue.trim();
    if (trimmed) {
      onRenameFile(fileId, trimmed);
    }
    setRenamingFileId(null);
  };

  return (
    <aside className="w-64 shrink-0 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 select-none">
      {/* Projects Section */}
      <div className="p-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Projects
          </span>
          <button
            type="button"
            onClick={() => setIsCreatingProject((prev) => !prev)}
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="New project"
            aria-label="New project"
          >
            <FolderPlus className="w-4 h-4" />
          </button>
        </div>

        {isCreatingProject && (
          <form onSubmit={handleCreateProjectSubmit} className="mb-2 flex items-center gap-1.5">
            <input
              type="text"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="Project name"
              autoFocus
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              className="p-1.5 rounded-md bg-blue-600 text-white hover:bg-blue-700"
              aria-label="Create project"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsCreatingProject(false)}
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Cancel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        )}

        <div className="space-y-1 max-h-36 overflow-y-auto ide-scroll">
          {projects.map((project) => {
            const isActive = project.id === activeProject.id;
            return (
              <div
                key={project.id}
                className={`group flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectProject(project.id)}
                  className="flex-1 text-left truncate"
                >
                  {project.name}
                </button>
                {projects.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteProject(project.id)}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-opacity"
                    title="Delete project"
                    aria-label={`Delete ${project.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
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
              placeholder="e.g. utils.js"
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
              No matching files
            </div>
          ) : (
            filteredFiles.map((file) => {
              const isSelected = file.id === activeProject.activeFileId;
              const isRenaming = renamingFileId === file.id;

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
                  >
                    <FileIcon file={file} />
                    <span className="truncate">{file.name}</span>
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
                    {activeProject.files.length > 1 && (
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
          onClick={onResetWorkspace}
          className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          title="Restore starter projects"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>
    </aside>
  );
};
