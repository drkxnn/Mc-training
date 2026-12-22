import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ThemeToggle } from './ThemeToggle';
import { trainingGroups } from '../core/registry/moduleRegistry';
import { useAppStore } from '../core/storage/appStore';
import { Dialog, Icon } from '../core/ui/HubElements';
import type { AppPageId, NavigationTarget } from '../core/types';

export interface ShellProps {
  activeTarget: NavigationTarget;
  onNavigate: (target: NavigationTarget) => void;
  children: ReactNode;
}

type Page = { id: AppPageId; label: string; icon: ComponentProps<typeof Icon>['name'] };
const pages: Page[] = [
  { id: 'community', label: 'Community', icon: 'group' },
  { id: 'playlists', label: 'Playlists', icon: 'list' },
  { id: 'replays', label: 'Replays', icon: 'video' },
  { id: 'settings', label: 'Einstellungen', icon: 'settings' },
  { id: 'diagnostics', label: 'Diagnostics', icon: 'diagnostics' },
];

function Brand() {
  return <div className="trainer-brand">
    <img alt="" width="34" height="34" src="./trainer-mark.svg" />
    <h1>MC Trainer <span>1.8.9</span></h1>
    <ThemeToggle compact />
  </div>;
}

function Navigation({ activeTarget, onNavigate }: Omit<ShellProps, 'children'>) {
  const developerMode = useAppStore(s => s.settings.developerMode);
  function page({ id, label, icon }: Page) {
    const current = activeTarget.type === 'page' && activeTarget.pageId === id;
    return <button key={id} type="button" className="nav-page" aria-current={current ? 'page' : undefined}
      onClick={() => onNavigate({ type: 'page', pageId: id })}>
      <Icon name={icon} size={17} />{label}
    </button>;
  }
  return <nav className="main-nav" aria-label="Hauptnavigation">
    {page({ id: 'dashboard', label: 'Dashboard', icon: 'home' })}
    {trainingGroups.map(({ dimension, modules }) => <section key={dimension}>
      <h2><Icon name={dimension === '3d' ? 'cube' : 'keyboard'} size={17} />
        {dimension === '3d' ? '3D-Training' : '2D-Drills'}</h2>
      <ul>{modules.map(module => {
        const current = activeTarget.type === 'module' && activeTarget.moduleId === module.id;
        return <li key={module.id}><button type="button" aria-current={current ? 'page' : undefined}
          onClick={() => onNavigate({ type: 'module', moduleId: module.id })}>{module.name}</button></li>;
      })}</ul>
    </section>)}
    <div className="nav-tools">{pages.filter(p => developerMode || p.id !== 'diagnostics').map(page)}</div>
  </nav>;
}

export function Shell({ activeTarget, onNavigate, children }: ShellProps) {
  const [drawer, show] = useState(false);
  const main = useRef<HTMLElement>(null);
  const previous = useRef(activeTarget);
  useLayoutEffect(() => {
    if (previous.current === activeTarget) return;
    previous.current = activeTarget;
    window.scrollTo({ top: 0, behavior: 'instant' });
    main.current?.focus({ preventScroll: true });
  }, [activeTarget]);
  function navigate(target: NavigationTarget) {
    show(false);
    onNavigate(target);
  }
  const nav = <Navigation activeTarget={activeTarget} onNavigate={navigate} />;
  return <div className="app-shell">
    <a className="skip-nav" href="#content">Zum Inhalt</a>
    <aside className="sidebar"><Brand />{nav}</aside>
    <header className="mobile-header">
      <button type="button" aria-expanded={drawer} aria-label="Navigation öffnen"
        className="icon-btn" onClick={() => show(true)}><Icon name="menu" size={22} /></button>
      <Brand />
    </header>
    {drawer && <Dialog title="Navigation" close={() => show(false)} className="mobile-drawer">
      <div className="dialog-body">{nav}</div>
    </Dialog>}
    <main id="content" className="app-content" ref={main} tabIndex={-1}>{children}</main>
  </div>;
}
