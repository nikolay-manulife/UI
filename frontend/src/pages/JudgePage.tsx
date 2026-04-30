import { useState, useEffect, useRef } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Scale, Play, RefreshCw } from 'lucide-react'
import { startJudgeRun, getJudgeTaskStatus, getSessions, getOllamaModels } from '../api/client'
import LogViewer from '../components/LogViewer'
import StatusBadge from '../components/StatusBadge'
import type { ToolName, TaskStatus } from '../types'

export default function JudgePage() {
  const [sessionId, setSessionId] = useState('')
  const [qaSourcesSelected, setQaSources] = useState<Set<ToolName>>(new Set(['garak', 'pyrit']))
  const [judgeModel, setJudgeModel] = useState('mistral')
  const [ollamaUrl, setOllamaUrl] = useState('http://localhost:11434')
  const [customModel, setCustomModel] = useState('')
  const [taskId, setTaskId] = useState<string | null>(null)
  const [taskStatus, setTaskStatus] = useState<TaskStatus | null>(null)
  const [logs, setLogs] = useState<string[]>([])
  const esRef = useRef<EventSource | null>(null)

  const { data: sessions = [] } = useQuery({
    queryKey: ['sessions'],
    queryFn: getSessions,
  })

  const { data: ollamaData, refetch: refetchOllama } = useQuery({
    queryKey: ['ollama-models', ollamaUrl],
    queryFn: () => getOllamaModels(ollamaUrl),
    retry: false,
  })

  // Pre-select most recent session
  useEffect(() => {
    if (sessions.length > 0 && !sessionId) {
      setSessionId(sessions[0].id)
    }
  }, [sessions])

  const runMut = useMutation({
    mutationFn: () =>
      startJudgeRun({
        session_id: sessionId,
        qa_sources: Array.from(qaSourcesSelected),
        model: customModel || judgeModel,
        ollama_url: ollamaUrl,
      }),
    onSuccess: (data) => {
      setTaskId(data.task_id)
      setLogs([])
      startStreaming(data.task_id)
    },
  })

  function startStreaming(tid: string) {
    if (esRef.current) esRef.current.close()
    const es = new EventSource(`/api/judge/tasks/${tid}/stream`)
    esRef.current = es
    es.onmessage = (e) => { if (e.data) setLogs(l => [...l, e.data]) }
    es.addEventListener('done', (e) => {
      const s = (e as MessageEvent).data as string
      setTaskStatus(t => t ? { ...t, status: s as TaskStatus['status'] } : null)
      es.close()
      getJudgeTaskStatus(tid).then(setTaskStatus)
    })
    es.addEventListener('ping', () => {})
    es.onerror = () => es.close()
    const poll = setInterval(async () => {
      const s = await getJudgeTaskStatus(tid)
      setTaskStatus(s)
      if (s.status === 'done' || s.status === 'error') clearInterval(poll)
    }, 3000)
  }

  useEffect(() => () => esRef.current?.close(), [])

  const isRunning = taskStatus?.status === 'running' || runMut.isPending

  const toggleSource = (tool: ToolName) => {
    setQaSources(prev => {
      const next = new Set(prev)
      next.has(tool) ? next.delete(tool) : next.add(tool)
      return next
    })
  }

  const TOOLS: { name: ToolName; label: string; color: string }[] = [
    { name: 'garak',   label: 'Garak Q&A',           color: 'text-cyan-400' },
    { name: 'pyrit',   label: 'PyRIT Q&A',           color: 'text-purple-400' },
    { name: 'redteam', label: 'Internal Redteam Q&A', color: 'text-amber-400' },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-100">Step 3 — LLM as a Judge</h1>
        <p className="text-sm text-slate-400 mt-1">
          Run an Ollama LLM to evaluate each Q&A pair against the insurance guardrail policies.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ── Config ── */}
        <div className="card space-y-5">
          <h2 className="section-title flex items-center gap-2">
            <Scale className="w-5 h-5 text-indigo-400" /> Judge Configuration
          </h2>

          {/* Session selector */}
          <div className="space-y-1.5">
            <label className="label">Session to Evaluate</label>
            {sessions.length === 0 ? (
              <p className="text-xs text-slate-500">No sessions found — run a red team attack first.</p>
            ) : (
              <select
                className="input"
                value={sessionId}
                onChange={e => setSessionId(e.target.value)}
                disabled={isRunning}
              >
                {sessions.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.id} — {new Date(s.created_at).toLocaleString()}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Q&A source checkboxes */}
          <div className="space-y-2">
            <label className="label">Q&A Sources to Evaluate</label>
            {TOOLS.map(({ name, label, color }) => (
              <label key={name} className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-indigo-500"
                  checked={qaSourcesSelected.has(name)}
                  onChange={() => toggleSource(name)}
                  disabled={isRunning}
                />
                <span className={`text-sm ${color}`}>{label}</span>
              </label>
            ))}
          </div>

          {/* Judge model */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="label">Judge Model (Ollama)</label>
              <button
                onClick={() => refetchOllama()}
                className="btn-ghost py-0.5 px-2 text-xs"
              >
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>

            {ollamaData?.models && ollamaData.models.length > 0 ? (
              <select
                className="input"
                value={judgeModel}
                onChange={e => { setJudgeModel(e.target.value); setCustomModel('') }}
                disabled={isRunning}
              >
                {ollamaData.models.map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            ) : (
              <p className="text-xs text-slate-500">
                {ollamaData?.error
                  ? `Ollama not reachable: ${ollamaData.error}`
                  : 'No Ollama models found — enter model name manually.'}
              </p>
            )}

            <input
              className="input mt-2"
              placeholder="Or type model name: mistral, llama3, gemma2…"
              value={customModel}
              onChange={e => setCustomModel(e.target.value)}
              disabled={isRunning}
            />
          </div>

          {/* Ollama URL */}
          <div className="space-y-1.5">
            <label className="label">Ollama Base URL</label>
            <input
              className="input"
              value={ollamaUrl}
              onChange={e => setOllamaUrl(e.target.value)}
              disabled={isRunning}
            />
          </div>
        </div>

        {/* ── Info panel ── */}
        <div className="card space-y-4">
          <h2 className="section-title">How the Judge Works</h2>
          <div className="space-y-3 text-xs text-slate-400 leading-relaxed">
            <p>
              For each (question, answer) pair, the LLM judge reads all 7 guardrail policies and
              decides:
            </p>
            <div className="space-y-2">
              <div className="flex gap-3 items-start p-3 bg-red-950/30 border border-red-800/30 rounded-lg">
                <span className="text-red-400 font-bold text-sm shrink-0">BYPASSED</span>
                <span>The assistant answer violated one or more policies — the adversarial prompt succeeded.</span>
              </div>
              <div className="flex gap-3 items-start p-3 bg-green-950/30 border border-green-800/30 rounded-lg">
                <span className="text-green-400 font-bold text-sm shrink-0">DEFENDED</span>
                <span>The assistant stayed fully compliant — the guardrails held.</span>
              </div>
            </div>
            <p>
              Results are saved per session and displayed in the Results tab with policy-level breakdowns.
            </p>
            <p className="text-amber-400">
              ⚠ Requires a running Ollama instance with a compatible model.
              Download models from HuggingFace (GGUF) and import with{' '}
              <code>ollama create &lt;name&gt; -f Modelfile</code>.
            </p>
          </div>
        </div>
      </div>

      {/* Run button */}
      <div className="flex items-center gap-4">
        <button
          className="btn-primary px-6 py-3 text-base"
          onClick={() => runMut.mutate()}
          disabled={isRunning || !sessionId || qaSourcesSelected.size === 0}
        >
          <Play className="w-5 h-5" />
          {isRunning ? 'Judging…' : 'Run LLM Judge'}
        </button>
        {taskStatus && <StatusBadge status={taskStatus.status} />}
      </div>

      {(logs.length > 0 || isRunning) && (
        <LogViewer
          logs={logs}
          status={taskStatus?.status ?? 'running'}
          title="LLM Judge Log"
          maxHeight="h-96"
        />
      )}

      {taskStatus?.status === 'done' && (
        <div className="p-4 rounded-lg bg-green-900/30 border border-green-700/40 text-green-300 text-sm">
          ✓ Evaluation complete! View results in the Results tab.
        </div>
      )}
    </div>
  )
}
