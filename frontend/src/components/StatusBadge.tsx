interface Props {
  status: 'running' | 'stopped' | 'loading' | 'done' | 'error' | 'pending' | string
  label?: string
}

const STYLES: Record<string, string> = {
  running: 'bg-green-500/20 text-green-400 border-green-500/30',
  done:    'bg-green-500/20 text-green-400 border-green-500/30',
  stopped: 'bg-slate-700/50 text-slate-400 border-slate-600',
  error:   'bg-red-500/20  text-red-400   border-red-500/30',
  pending: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  loading: 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30',
}

export default function StatusBadge({ status, label }: Props) {
  const cls = STYLES[status] ?? 'bg-slate-700/50 text-slate-400 border-slate-600'
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${
        status === 'running' || status === 'loading' ? 'animate-pulse bg-current' : 'bg-current opacity-60'
      }`} />
      {label ?? status}
    </span>
  )
}
