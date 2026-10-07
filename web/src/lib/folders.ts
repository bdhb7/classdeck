import type { Folder } from '../api/client';

/** Folders in display order (each root followed by its subfolders), with depth for indentation. */
export function folderTree(folders: Folder[]) {
  const roots = folders.filter((f) => !f.parentId);
  const out: (Folder & { depth: number })[] = [];
  for (const r of roots) {
    out.push({ ...r, depth: 0 });
    for (const c of folders.filter((f) => f.parentId === r.id)) out.push({ ...c, depth: 1 });
  }
  return out;
}

export function folderPath(folders: Folder[], id: string | null | undefined) {
  const f = folders.find((x) => x.id === id);
  if (!f) return '';
  const parent = folders.find((x) => x.id === f.parentId);
  return parent ? `${parent.name} › ${f.name}` : f.name;
}
