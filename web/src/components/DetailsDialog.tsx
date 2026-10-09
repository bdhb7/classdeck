import { useEffect, useState } from 'react';
import type { Lesson } from '../api/client';
import { useConfig, useFolders, useSaveLesson, useTags } from '../api/hooks';
import { folderTree } from '../lib/folders';
import { Dialog } from './Dialog';
import { ChipToggles, TagInput } from './LabelInputs';
import { Alert, Button, Field, Input, Textarea } from './ui';

export function FolderSelect({ value, onChange, id }: { value: string | null; onChange: (v: string | null) => void; id?: string }) {
  const { data } = useFolders();
  return (
    <select
      id={id}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-[0.9375rem] focus:border-brand focus:ring-3 focus:ring-brand/20 focus:outline-none"
    >
      <option value="">No folder</option>
      {folderTree(data?.folders ?? []).map((f) => (
        <option key={f.id} value={f.id}>
          {f.depth ? '    ↳ ' : ''}
          {f.name}
        </option>
      ))}
    </select>
  );
}

/** Title, description, levels, skills, tags and folder of a lesson. */
export function DetailsDialog({ lesson, open, onClose }: { lesson: Lesson; open: boolean; onClose: () => void }) {
  const { data: cfg } = useConfig();
  const { data: tags } = useTags();
  const save = useSaveLesson(lesson.id);
  const [v, setV] = useState(() => pick(lesson));
  useEffect(() => {
    if (open) {
      setV(pick(lesson));
      save.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lesson.id]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Lesson details"
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!v.title.trim() || save.isPending}
            onClick={() => {
              // Folders belong to the owner; editors of a shared lesson don't send one.
              const { folderId, ...rest } = { ...v, title: v.title.trim() };
              save.mutate(lesson.permission === 'owner' ? { ...rest, folderId } : rest, { onSuccess: onClose });
            }}
          >
            {save.isPending ? 'Saving…' : 'Save details'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {save.error && <Alert>{save.error.message}</Alert>}
        <Field label="Title">
          <Input value={v.title} maxLength={200} onChange={(e) => setV({ ...v, title: e.target.value })} />
        </Field>
        <Field label="Description" hint="What the lesson is for, how to use it in class…">
          <Textarea rows={3} maxLength={5000} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
        </Field>
        <ChipToggles label="Level / class" options={cfg?.levels ?? []} value={v.levels} onChange={(levels) => setV({ ...v, levels })} />
        <ChipToggles label="Skills" options={cfg?.skills ?? []} value={v.skills} onChange={(skills) => setV({ ...v, skills })} />
        <TagInput value={v.tags} onChange={(t) => setV({ ...v, tags: t })} suggestions={(tags ?? []).map((t) => t.tag)} />
        {lesson.permission === 'owner' && (
          <div>
            <label htmlFor="details-folder" className="mb-2 block text-sm font-semibold">
              Folder
            </label>
            <FolderSelect id="details-folder" value={v.folderId} onChange={(folderId) => setV({ ...v, folderId })} />
          </div>
        )}
      </div>
    </Dialog>
  );
}

const pick = (l: Lesson) => ({
  title: l.title,
  description: l.description,
  levels: l.levels,
  skills: l.skills,
  tags: l.tags,
  folderId: l.folderId,
});
