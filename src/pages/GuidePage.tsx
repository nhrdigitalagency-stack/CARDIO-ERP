import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

interface Guide {
  id: string;
  title: string;
}

export function GuidePage() {
  const [guides, setGuides] = useState<Guide[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<Guide[]>('/api/guide')
      .then((items) => { if (active) setGuides(items); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold text-[#073B70] dark:text-sky-100">Guide</h1>
      {error && <p role="alert">Impossible de charger les guides.</p>}
      {!error && !guides && <p role="status">Chargement des guides…</p>}
      <div className="grid gap-5 md:grid-cols-2">
        {guides?.map(({ id, title }) => (
          <article key={id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <h2 className="font-semibold">{title}</h2>
            <video className="aspect-video w-full rounded-lg bg-slate-950" controls playsInline preload="none" aria-label={title}>
              <source src={`/api/guide/${id}.mp4`} type="video/mp4" />
              <track kind="captions" src={`/api/guide/${id}.vtt`} srcLang="fr" label="Français" />
            </video>
          </article>
        ))}
      </div>
    </section>
  );
}
