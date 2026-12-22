import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';

const paths = {
  settings: 'M10 3 11 1h2l1 2 2 .8 2.2-.6 2.6 2.6-.6 2.2.8 2 2 1v2l-2 1-.8 2 .6 2.2-2.6 2.6-2.2-.6-2 .8-1 2h-2l-1-2-2-.8-2.2.6-2.6-2.6.6-2.2-.8-2-2-1v-2l2-1 .8-2-.6-2.2 2.6-2.6 2.2.6Z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  close: 'M5 5l14 14M19 5 5 19',
  play: 'M6 4v16l13-8Z',
  restart: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  back: 'M20 12H4m7-7-7 7 7 7',
  next: 'm9 5 7 7-7 7',
  link: 'M9 15l6-6m-2-3 2-2a4 4 0 1 1 6 6l-4 4a4 4 0 0 1-6 0m0 4-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0',
  copy: 'M8 8h12v13H8zM4 16H3V3h12v1',
  trash: 'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15m-9 4v7m4-7v7',
  add: 'M5 12h14M12 5v14',
  save: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  moon: 'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0',
  target: 'M21 12a9 9 0 1 1-9-9m4 9a4 4 0 1 1-4-4m0 4L22 2m-5 5h4m-4 0V3',
  undo: 'M8 4 3 9l5 5M3 9h12a6 6 0 0 1 0 12h-4',
  redo: 'M16 4l5 5-5 5m5-5H9a6 6 0 0 0 0 12h4',
  panel: 'M3 4h18v16H3zM15 4v16',
  upload: 'M12 16V3L7 8m5-5 5 5M4 15v6h16v-6',
  focus: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6m12-3a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  diagnostics: 'M2 12h5l3-9 4 18 3-9h5',
  menu: 'M4 6h16M4 12h16M4 18h16',
  home: 'm3 10 9-7 9 7v11h-7v-7h-4v7H3z',
  group: 'M15 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2M18 4a4 4 0 0 1 0 7m2 3a5 5 0 0 1 3 5',
  list: 'M4 5h16M4 11h10M4 17h7m5-4v8l6-4Z',
  video: 'M3 5h18v14H3zM10 9l5 3-5 3Z',
  cube: 'm12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  keyboard: 'M2 5h20v14H2zM6 9h.5m3 0h.5m4 0h.5m3 0h.5M6 12h.5m3 0h.5m4 0h.5m3 0h.5M8 15h8',
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

export function Dialog({ title, children, close, className = '', dismissible = true }: {
  title: string; children: ReactNode; close: () => void; className?: string; dismissible?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={ref} aria-labelledby={titleId} className={'hub-dialog ' + className}
    onCancel={e => { e.preventDefault(); if (dismissible) close(); }}
    onClick={e => { if (dismissible && e.target === e.currentTarget) close(); }}>
    <div className="dialog-content">
      <header className="dialog-heading">
        <h2 id={titleId}>{title}</h2>
        {dismissible && <button className="icon-btn" type="button" aria-label="Schließen" onClick={close}><Icon name="close" /></button>}
      </header>
      {children}
    </div>
  </dialog>;
}

export function PreviewRow({ title, description, preview, tags, start, edit, editLabel = 'Einstellungen', actions }: {
  title: string; description: string; preview: ReactNode; tags: readonly string[];
  start: () => void; edit: () => void; editLabel?: string; actions?: ReactNode;
}) {
  return <article className="mode-row">
    <div className="mode-image">{preview}</div>
    <div className="mode-copy">
      <h3><button type="button" onClick={start} aria-label={title + ' starten'}>{title}</button></h3>
      <p>{description}</p>
      <div className="mode-tags">{tags.map(tag => <span key={tag}>{tag}</span>)}</div>
    </div>
    <div className="mode-actions">
      <button type="button" className="icon-btn" aria-label={editLabel + ' · ' + title} title={editLabel}
        onClick={e => { e.stopPropagation(); edit(); }}><Icon name="settings" size={20} /></button>
      {actions}
    </div>
  </article>;
}
