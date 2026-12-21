import { useAppStore } from '../core/storage/appStore';

export function ThemeToggle() {
  const dark = useAppStore(s => s.settings.theme === 'dark');
  const update = useAppStore(s => s.updateSettings);
  return (
    <button type="button" role="switch" aria-checked={dark}
      className="flex items-center gap-3 rounded border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
      onClick={() => update({ theme: dark ? 'light' : 'dark' })}>
      Dunkelmodus
      <span aria-hidden="true" className={`w-8 rounded-full p-0.5 ${dark ? 'bg-blue-600' : 'bg-neutral-500'}`}>
        <span className={`block size-3 rounded-full bg-[#fff] transition-transform motion-reduce:transition-none ${dark ? 'translate-x-4' : ''}`} />
      </span>
    </button>
  );
}
