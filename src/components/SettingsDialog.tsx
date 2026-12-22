import { MAX_WORKERS, useApp, type Settings } from '../store/useApp';
import { Modal } from './ui';

function Range({ label, hint, value, min, max, onChange }: { label: string; hint: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <label className="block">
      <span className="flex justify-between text-sm font-medium"><span>{label}</span><span>{value}</span></span>
      <input type="range" className="my-2 w-full accent-accent" min={min} max={max} value={value} disabled={min === max} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="block text-xs leading-relaxed text-dim">{hint}</span>
    </label>
  );
}

const TOGGLES: [keyof Settings, string][] = [
  ['live', 'Analyze the current position live'],
  ['showArrow', 'Show best move arrow'],
  ['showBadges', 'Show move labels on the board'],
  ['showThreats', 'Outline pieces that can be won'],
  ['showDests', 'Show legal moves'],
];

export function SettingsDialog() {
  const { settings, setSettings, set, status } = useApp();
  const busy = status === 'running';
  return (
    <Modal title="Analysis settings" onClose={() => set({ dialog: null })}>
      <div className="space-y-5">
        {busy && <p className="rounded-md bg-raised px-3 py-2 text-sm">Changes to depth, lines and engines apply to the next analysis.</p>}
        <Range label="Engine depth" min={8} max={24} value={settings.depth} onChange={(depth) => setSettings({ depth })}
          hint={settings.depth <= 11 ? 'Fast. Finds blunders, can miss deeper tactics.' : settings.depth <= 16 ? 'Balanced. Good for almost every game.' : settings.depth <= 19 ? 'Thorough. Clearly slower.' : 'Very slow for whole games. Better for single positions.'} />
        <Range label="Engine lines (MultiPV)" min={2} max={5} value={settings.multiPv} onChange={(multiPv) => setSettings({ multiPv })}
          hint="Candidate moves shown per position. At least two are needed to tell whether a move was the only good one." />
        <Range label="Engines in parallel" min={1} max={MAX_WORKERS} value={Math.min(settings.workers, MAX_WORKERS)} onChange={(workers) => setSettings({ workers })}
          hint="More engines finish a game sooner and use more of your processor. Results stay the same." />
        <div className="space-y-1 pt-1">
          {TOGGLES.map(([k, l]) => (
            <label key={k} className="flex cursor-pointer items-center justify-between py-1.5 text-sm">
              {l}<input type="checkbox" className="size-4 accent-accent" checked={settings[k] as boolean} onChange={(e) => setSettings({ [k]: e.target.checked })} />
            </label>
          ))}
        </div>
      </div>
    </Modal>
  );
}
