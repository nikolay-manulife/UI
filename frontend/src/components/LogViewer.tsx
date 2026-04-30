import { useEffect, useRef } from 'react'
import { CheckCircle, XCircle, Clock, Loader2 } from 'lucide-react'

interface Props {
  logs: string[]
  status?: 'pending' | 'running' | 'done' | 'error'
  title?: string
  maxHeight?: string
}

export default function LogViewer({ logs, status, title, maxHeight = 'h-72' }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs.length])

  const statusIcon = () => {
    switch (status) {
      case 'done':    return <CheckCircle className="w-4 h-4 text-green-400" />
      case 'error':   return <XCircle    className="w-4 h-4 text-red-400" />
      case 'running': return <Loader2    className="w-4 h-4 text-indigo-400 animate-spin" />
      default:        return <Clock      className="w-4 h-4 text-slate-500" />
    }
  }

  return (
    <div className="rounded-xl overflow-hidden border border-slate-800">
      {title && (
        <div className="flex items-center gap-2 px-4 py-2 bg-slate-800 border-b border-slate-700">
          {statusIcon()}
          <span className="text-xs font-mono text-slate-300">{title}</span>
          {status && (
            <span className={`ml-auto text-xs font-medium uppercase ${
              status === 'done'    ? 'text-green-400'  :
              status === 'error'   ? 'text-red-400'    :
              status === 'running' ? 'text-indigo-400' :
              'text-slate-500'
            }`}>{status}</span>
          )}
        </div>
      )}
      <div className={`bg-slate-950 font-mono text-xs p-4 ${maxHeight} overflow-y-auto`}>
        {logs.length === 0 ? (
          <span className="text-slate-600">No output yet…</span>
        ) : (
          logs.map((line, i) => (
            <div
              key={i}
              className={`whitespace-pre-wrap leading-5 ${
                line.includes('ERROR') || line.includes('✗') ? 'text-red-400' :
                line.includes('Done') || line.includes('✓') ? 'text-green-400' :
                line.includes('[Garak]')   ? 'text-cyan-400'   :
                line.includes('[PyRIT]')   ? 'text-purple-400' :
                line.includes('[Redteam]') ? 'text-amber-400'  :
                line.includes('[Judge]')   ? 'text-indigo-400' :
                'text-slate-300'
              }`}
            >
              {line}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
