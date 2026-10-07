import { useRef, useState, type DragEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ClipboardPaste, FileUp, Upload } from 'lucide-react';
import { useSaveLesson, useUploadLesson } from '../api/hooks';
import { LessonEditor } from '../components/LessonEditor';
import { Alert, Button, Segmented } from '../components/ui';

export function NewLessonPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'upload' ? 'upload' : 'paste';
  const navigate = useNavigate();
  const save = useSaveLesson();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-2xl font-bold">New lesson</h1>
        <Segmented
          label="How to add the lesson"
          value={tab}
          onChange={(t) => setParams(t === 'upload' ? { tab: 'upload' } : {}, { replace: true })}
          options={[
            { value: 'paste', label: <span className="flex items-center gap-1.5"><ClipboardPaste className="size-4" /> Paste code</span> },
            { value: 'upload', label: <span className="flex items-center gap-1.5"><Upload className="size-4" /> Upload file</span> },
          ]}
        />
      </div>
      {tab === 'paste' ? (
        <LessonEditor
          initial={{ title: '', html: '', displayMode: 'responsive' }}
          saving={save.isPending}
          error={save.error?.message}
          onSave={(v) => save.mutate(v, { onSuccess: ({ id }) => navigate(`/lessons/${id}`, { replace: true }) })}
        />
      ) : (
        <UploadBox />
      )}
    </div>
  );
}

function UploadBox() {
  const upload = useUploadLesson();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [localError, setLocalError] = useState('');

  const handle = (file?: File) => {
    setLocalError('');
    if (!file) return;
    if (!/\.html?$/i.test(file.name)) return setLocalError('Please choose an .html file. (ZIP lessons are coming in the next update.)');
    upload.mutate(file, { onSuccess: ({ id }) => navigate(`/lessons/${id}`, { replace: true }) });
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    handle(e.dataTransfer.files[0]);
  };

  return (
    <div className="space-y-4">
      {(localError || upload.error) && <Alert>{localError || upload.error?.message}</Alert>}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={`flex flex-col items-center gap-4 rounded-3xl border-2 border-dashed px-6 py-20 text-center transition-colors ${
          over ? 'border-brand bg-brand-soft' : 'border-border bg-surface'
        }`}
      >
        <FileUp className="size-12 text-brand" />
        <div>
          <p className="text-lg font-semibold">Drop your .html file here</p>
          <p className="mt-1 text-muted">or</p>
        </div>
        <Button size="lg" onClick={() => input.current?.click()} disabled={upload.isPending}>
          {upload.isPending ? 'Uploading…' : 'Choose a file'}
        </Button>
        <input ref={input} type="file" accept=".html,.htm,text/html" className="hidden" onChange={(e) => handle(e.target.files?.[0])} />
      </div>
    </div>
  );
}
