import { useMemo } from 'react';
import { Wifi, ShieldAlert } from 'lucide-react';
import { useConfig } from '../api/hooks';
import { externalHosts, isAllowed } from '../lib/external';

export function ExternalWarning({ html }: { html: string }) {
  const { data: cfg } = useConfig();
  const hosts = useMemo(() => externalHosts(html), [html]);
  if (!hosts.length || !cfg) return null;
  const blocked = hosts.filter((h) => !isAllowed(h, cfg.cdnAllowlist));
  return (
    <div className="space-y-2 text-sm">
      <div className="flex gap-2.5 rounded-xl bg-warn-soft px-3.5 py-2.5 text-warn-text" role="status">
        <Wifi className="mt-0.5 size-4.5 shrink-0" />
        <p>
          <b>Needs internet:</b> this lesson loads files from {hosts.join(', ')}. Check the classroom Wi‑Fi before class.
        </p>
      </div>
      {blocked.length > 0 && (
        <div className="flex gap-2.5 rounded-xl bg-danger-soft px-3.5 py-2.5 text-danger" role="alert">
          <ShieldAlert className="mt-0.5 size-4.5 shrink-0" />
          <p>
            <b>Will be blocked:</b> {blocked.join(', ')} {blocked.length > 1 ? 'are' : 'is'} not on the allowed list, so parts of the lesson may not work. Ask
            your administrator to allow {blocked.length > 1 ? 'them' : 'it'}, or ask the AI to use cdn.jsdelivr.net instead.
          </p>
        </div>
      )}
    </div>
  );
}
