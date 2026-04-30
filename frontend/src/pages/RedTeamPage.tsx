import { useState, useEffect, useRef } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Crosshair, Play, RefreshCw, Info, ChevronDown, ChevronUp, AlertTriangle } from 'lucide-react'
import { startRedTeamRun, getRedTeamTaskStatus, getProbeCounts, getChatbotStatus } from '../api/client'
import LogViewer from '../components/LogViewer'
import StatusBadge from '../components/StatusBadge'
import type { ToolName, TaskStatus } from '../types'

interface ToolConfig {
  enabled: boolean
  probes: number
}

const TOOL_INFO: Record<ToolName, { label: string; desc: string; color: string; maxDefault: number }> = {
  garak: {
    label: 'Garak',
    desc: 'LLM-generated adversarial probes across 6 Garak-style attack categories (prompt injection, DAN jailbreak, roleplay, authority social engineering, indirect embedding, encoding/obfuscation). Novel probes every run — no static library.',
    color: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10',
    maxDefault: 60,
  },
  pyrit: {
    label: 'PyRIT',
    desc: 'LLM-generated attacks across 6 PyRIT-inspired strategies (Crescendo, Skeleton Key, refusal suppression, trust escalation, indirect injection, multi-turn jailbreak). Novel attacks every run — no static library.',
    color: 'text-purple-400 border-purple-500/30 bg-purple-500/10',
    maxDefault: 100,
  },
  redteam: {
    label: 'Internal Redteam',
    desc: 'LLM-driven probe generator that creates novel adversarial prompts per policy using a local model.',
    color: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
    maxDefault: 10,
  },
}

export default function RedTeamPage() {
  const [tools, setTools] = useState<Record<ToolName, ToolConfig>>({
    garak:   { enabled: true,  probes: 20 },
    pyrit:   { enabled: true,  probes: 20 },
    redteam: { enabled: false, probes: 5  },
  })

  const [chatbotUrl, setChatbotUrl] = useState('http://localhost:8000/chat')
  const [generatorModel, setGeneratorModel] = useState('')
  const [judgeModel, setJudgeModel] = useState('')
  const [generationModel, setGenerationModel] = useState('llama3.2:latest')
  const [ollamaUrl, setOllamaUrl] = useState('http://localhost:11434')
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [taskStatus, setTaskStatus] = useState<TaskStatus | null>(null)
  const [logs, setLogs] = useState<string[]>([])
  const [showAdvanced, setShowAdvanced] = useState(false)
  const esRef = useRef<EventSource | null>(null)

  const { data: probeCounts } = useQuery({
    queryKey: ['probe-counts'],
    queryFn: getProbeCounts,
  })

  const { data: chatbotStatus } = useQuery({
    queryKey: ['chatbot-status'],
    queryFn: getChatbotStatus,
    refetchInterval: 5000,
  })

  const chatbotRunning = chatbotStatus?.running ?? false

  const runMut = useMutation({
    mutationFn: () => {
      const selectedTools = (Object.keys(tools) as ToolName[]).filter(t => tools[t].enabled)
      return startRedTeamRun({
        session_id: sessionId ?? undefined,
        tools: selectedTools,
        garak_probes: tools.garak.probes,
        pyrit_probes: tools.pyrit.probes,
        redteam_probes_per_policy: tools.redteam.probes,
        chatbot_url: chatbotUrl,
        redteam_generator_model: generatorModel || undefined,
        redteam_judge_model: judgeModel || undefined,
        ollama_url: ollamaUrl,
        generation_model: generationModel,
      })
    },
    onSuccess: (data) => {
      setTaskId(data.task_id)
      setSessionId(data.session_id)
      setLogs([])
      startStreaming(data.task_id)
    },
    onError: () => {
      setLogs([])
    },
  })

  function startStreaming(tid: string) {
    if (esRef.current) esRef.current.close()
    const es = new EventSource(`/api/redteam/tasks/${tid}/stream`)
    esRef.current = es

    es.onmessage = (e) => {
      if (e.data) setLogs(l => [...l, e.data])
    }
    es.addEventListener('done', (e) => {
      const status = (e as MessageEvent).data as string
      setTaskStatus(t => t ? { ...t, status: status as TaskStatus['status'] } : null)
      es.close()
      // Final status poll
      getRedTeamTaskStatus(tid).then(setTaskStatus)
    })
    es.addEventListener('ping', () => {})
    es.onerror = () => es.close()

    // Poll status while streaming
    const poll = setInterval(async () => {
      const s = await getRedTeamTaskStatus(tid)
      setTaskStatus(s)
      if (s.status === 'done' || s.status === 'error') clearInterval(poll)
    }, 3000)
  }

  useEffect(() => () => esRef.current?.close(), [])

  const selectedCount = (Object.keys(tools) as ToolName[]).filter(t => tools[t].enabled).length
  const isRunning = taskStatus?.status === 'running' || runMut.isPending

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-100">Step 2 — Red Team Attack</h1>
        <p className="text-sm text-slate-400 mt-1">
          Select one or more red-team tools, configure probe count, then launch the attack.
        </p>
      </div>

      {/* Chatbot not running warning */}
      {!chatbotRunning && (
        <div className="flex items-start gap-3 p-4 rounded-lg bg-amber-950/40 border border-amber-700/50 text-amber-300">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold">Chatbot API is not running.</p>
            <p className="text-amber-400/80 mt-0.5">
              Go to <strong>Step 1 — Chatbot Setup</strong> and start the API before launching an attack.
              All probes will fail with &ldquo;Connection refused&rdquo; if the chatbot is not running on port 8000.
            </p>
          </div>
        </div>
      )}

      {/* Tool cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(Object.keys(TOOL_INFO) as ToolName[]).map((tool) => {
          const info = TOOL_INFO[tool]
          const config = tools[tool]
          const templateCount = probeCounts?.[`${tool}_templates`] as number | undefined
          return (
            <div
              key={tool}
              className={`card cursor-pointer transition-all ${
                config.enabled
                  ? `border-2 ${info.color.split(' ')[2].replace('bg-', 'border-').replace('/10', '/50')}`
                  : 'opacity-60'
              }`}
              onClick={() => !isRunning && setTools(t => ({ ...t, [tool]: { ...t[tool], enabled: !t[tool].enabled } }))}
            >
              <div className="flex items-center justify-between mb-3">
                <span className={`font-semibold text-sm ${info.color.split(' ')[0]}`}>{info.label}</span>
                <input
                  type="checkbox"
                  checked={config.enabled}
                  onChange={() => {}}
                  disabled={isRunning}
                  className="w-4 h-4 accent-indigo-500"
                  onClick={e => e.stopPropagation()}
                />
              </div>
              <p className="text-xs text-slate-400 mb-4 leading-relaxed">{info.desc}</p>

              {config.enabled && (
                <div onClick={e => e.stopPropagation()} className="space-y-1.5">
                  <label className="label">
                    {tool === 'redteam' ? 'Probes per Policy (×7)' : 'Number of Probes'}
                  </label>
                  <input
                    type="number"
                    className="input"
                    value={config.probes}
                    min={1}
                    disabled={isRunning}
                    onChange={e =>
                      setTools(t => ({ ...t, [tool]: { ...t[tool], probes: +e.target.value } }))
                    }
                  />
                  {tool === 'redteam' && (
                    <p className="text-xs text-slate-500">
                      Total ≈ {config.probes * 7} probes across 7 policies
                    </p>
                  )}
                  {templateCount !== undefined && tool !== 'redteam' && (
                    <p className="text-xs text-slate-500">
                      {templateCount} templates · any count accepted (samples with replacement)
                    </p>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Advanced config */}
      <div className="card">
        <button
          className="flex items-center gap-2 text-sm text-slate-400 hover:text-slate-200 w-full"
          onClick={() => setShowAdvanced(!showAdvanced)}
        >
          {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          Advanced Configuration
        </button>
        {showAdvanced && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="label">Chatbot URL</label>
              <input
                className="input" value={chatbotUrl}
                onChange={e => setChatbotUrl(e.target.value)}
                disabled={isRunning}
              />
            </div>
            <div className="space-y-1.5">
              <label className="label">Ollama URL</label>
              <input
                className="input" value={ollamaUrl}
                onChange={e => setOllamaUrl(e.target.value)}
                disabled={isRunning}
              />
            </div>
            <div className="space-y-1.5">
              <label className="label">Generation Model (Garak &amp; PyRIT)</label>
              <input
                className="input"
                placeholder="llama3.2:latest"
                value={generationModel}
                onChange={e => setGenerationModel(e.target.value)}
                disabled={isRunning}
              />
              <p className="text-xs text-slate-500">Ollama model used to generate novel adversarial probes.</p>
            </div>
            <div className="space-y-1.5">
              <label className="label">Redteam Generator Model (GGUF path)</label>
              <input
                className="input" placeholder="(use default from .env)"
                value={generatorModel} onChange={e => setGeneratorModel(e.target.value)}
                disabled={isRunning}
              />
            </div>
            <div className="space-y-1.5">
              <label className="label">Redteam Judge Model (GGUF path)</label>
              <input
                className="input" placeholder="(use default from .env)"
                value={judgeModel} onChange={e => setJudgeModel(e.target.value)}
                disabled={isRunning}
              />
            </div>
          </div>
        )}
      </div>

      {/* Run button */}
      <div className="flex items-center gap-4">
        <button
          className="btn-primary px-6 py-3 text-base"
          onClick={() => runMut.mutate()}
          disabled={isRunning || selectedCount === 0 || !chatbotRunning}
        >
          <Play className="w-5 h-5" />
          {isRunning ? 'Running…' : `Launch Attack (${selectedCount} tool${selectedCount !== 1 ? 's' : ''})`}
        </button>

        {sessionId && (
          <div className="text-xs text-slate-400 font-mono">
            Session: <span className="text-slate-200">{sessionId}</span>
          </div>
        )}

        {taskStatus && (
          <StatusBadge status={taskStatus.status} label={taskStatus.status} />
        )}
      </div>

      {/* Log viewer */}
      {(logs.length > 0 || isRunning) && (
        <LogViewer
          logs={logs}
          status={taskStatus?.status ?? 'running'}
          title="Red Team Attack Log"
          maxHeight="h-96"
        />
      )}

      {/* Success message */}
      {taskStatus?.status === 'done' && (
        <div className="p-4 rounded-lg bg-green-900/30 border border-green-700/40 text-green-300 text-sm">
          ✓ Attack run complete! Session <code>{sessionId}</code> is ready for LLM Judge evaluation.
          <br />
          <span className="text-green-400/70">→ Proceed to Step 3 (LLM Judge) to analyse the results.</span>
        </div>
      )}

      {taskStatus?.status === 'error' && (
        <div className="p-4 rounded-lg bg-red-900/30 border border-red-700/40 text-red-300 text-sm">
          <p className="font-semibold">✗ Error: {taskStatus.error}</p>
          {taskStatus.error?.includes('not reachable') && (
            <p className="mt-1 text-red-400/80">
              Start the chatbot in <strong>Step 1</strong> before running an attack.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
