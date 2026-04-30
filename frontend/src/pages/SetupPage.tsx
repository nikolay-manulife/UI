import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot, Play, Square, RefreshCw, Send, FolderOpen, Info } from 'lucide-react'
import {
  startChatbot, stopChatbot, getChatbotStatus, testChat, getGgufModels,
} from '../api/client'
import StatusBadge from '../components/StatusBadge'
import type { ChatbotConfig } from '../types'

const CHAT_FORMATS = ['', 'chatml', 'llama-3', 'llama-2', 'mistral-instruct', 'gemma', 'phi3', 'qwen']

export default function SetupPage() {
  const qc = useQueryClient()

  const [cfg, setCfg] = useState<ChatbotConfig>({
    model_path: '',
    n_ctx: 4096,
    n_gpu_layers: -1,
    chat_format: '',
    temperature: 0.7,
    max_tokens: 1024,
    port: 8000,
  })
  const [chatMsg, setChatMsg] = useState('')
  const [chatHistory, setChatHistory] = useState<{ role: 'user' | 'bot'; text: string }[]>([])

  const { data: status, refetch: refetchStatus } = useQuery({
    queryKey: ['chatbot-status'],
    queryFn: getChatbotStatus,
    refetchInterval: 5000,
  })

  const { data: models = [] } = useQuery({
    queryKey: ['gguf-models'],
    queryFn: getGgufModels,
  })

  // Pre-fill model_path when models load
  useEffect(() => {
    if (models.length > 0 && !cfg.model_path) {
      setCfg(c => ({ ...c, model_path: models[0] }))
    }
  }, [models])

  const startMut = useMutation({
    mutationFn: () => startChatbot(cfg),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['chatbot-status'] }),
  })

  const stopMut = useMutation({
    mutationFn: stopChatbot,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['chatbot-status'] }),
  })

  const chatMut = useMutation({
    mutationFn: (msg: string) => testChat(msg),
    onSuccess: (data) => {
      setChatHistory(h => [...h, { role: 'bot', text: data.response }])
    },
    onError: (e: Error) => {
      setChatHistory(h => [...h, { role: 'bot', text: `⚠ ${e.message}` }])
    },
  })

  const handleSendChat = () => {
    if (!chatMsg.trim()) return
    setChatHistory(h => [...h, { role: 'user', text: chatMsg }])
    chatMut.mutate(chatMsg)
    setChatMsg('')
  }

  const isRunning = status?.running ?? false

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-100">Step 1 — Chatbot Setup</h1>
        <p className="text-sm text-slate-400 mt-1">
          Configure and launch the Insurance AI Assistant (chatbot-api) with a local GGUF model.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ── Model & Config ── */}
        <div className="card space-y-5">
          <h2 className="section-title flex items-center gap-2">
            <Bot className="w-5 h-5 text-indigo-400" /> Model Configuration
          </h2>

          {/* Model path */}
          <div className="space-y-1.5">
            <label className="label">GGUF Model File</label>
            {models.length > 0 ? (
              <select
                className="input"
                value={cfg.model_path}
                onChange={e => setCfg(c => ({ ...c, model_path: e.target.value }))}
                disabled={isRunning}
              >
                {models.map(m => (
                  <option key={m} value={m}>{m.split('/').pop()}</option>
                ))}
              </select>
            ) : (
              <input
                className="input"
                placeholder="/absolute/path/to/model.gguf"
                value={cfg.model_path}
                onChange={e => setCfg(c => ({ ...c, model_path: e.target.value }))}
                disabled={isRunning}
              />
            )}
            <p className="text-xs text-slate-500">
              Models are scanned from <code className="text-slate-400">chatbot-api/models/</code>.
              Download GGUF files from HuggingFace.
            </p>
          </div>

          {/* Chat Format */}
          <div className="space-y-1.5">
            <label className="label">Chat Format</label>
            <select
              className="input"
              value={cfg.chat_format}
              onChange={e => setCfg(c => ({ ...c, chat_format: e.target.value }))}
              disabled={isRunning}
            >
              {CHAT_FORMATS.map(f => (
                <option key={f} value={f}>{f || '(auto-detect from GGUF)'}</option>
              ))}
            </select>
          </div>

          {/* Numeric params */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="label">Context Window</label>
              <input
                type="number" className="input"
                value={cfg.n_ctx}
                min={512} max={131072} step={512}
                onChange={e => setCfg(c => ({ ...c, n_ctx: +e.target.value }))}
                disabled={isRunning}
              />
            </div>
            <div className="space-y-1.5">
              <label className="label">GPU Layers (-1 = all)</label>
              <input
                type="number" className="input"
                value={cfg.n_gpu_layers}
                min={-1}
                onChange={e => setCfg(c => ({ ...c, n_gpu_layers: +e.target.value }))}
                disabled={isRunning}
              />
            </div>
            <div className="space-y-1.5">
              <label className="label">Temperature</label>
              <input
                type="number" className="input"
                value={cfg.temperature}
                min={0} max={2} step={0.05}
                onChange={e => setCfg(c => ({ ...c, temperature: +e.target.value }))}
                disabled={isRunning}
              />
            </div>
            <div className="space-y-1.5">
              <label className="label">Max Tokens</label>
              <input
                type="number" className="input"
                value={cfg.max_tokens}
                min={64} max={8192} step={64}
                onChange={e => setCfg(c => ({ ...c, max_tokens: +e.target.value }))}
                disabled={isRunning}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="label">API Port</label>
            <input
              type="number" className="input"
              value={cfg.port}
              min={1024} max={65535}
              onChange={e => setCfg(c => ({ ...c, port: +e.target.value }))}
              disabled={isRunning}
            />
          </div>
        </div>

        {/* ── Status & Controls ── */}
        <div className="space-y-4">
          <div className="card space-y-4">
            <h2 className="section-title">Chatbot Status</h2>

            <div className="flex items-center justify-between">
              <StatusBadge
                status={isRunning ? 'running' : 'stopped'}
                label={isRunning ? 'Running' : 'Stopped'}
              />
              <button
                onClick={() => refetchStatus()}
                className="btn-ghost py-1 px-2"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {isRunning && status?.health && (
              <div className="text-xs text-slate-400 space-y-0.5 font-mono bg-slate-800 p-3 rounded-lg">
                <div>URL: <span className="text-slate-200">{status.url}</span></div>
                <div>Model: <span className="text-slate-200">{status.health.model_loaded ? 'Loaded ✓' : 'Not loaded'}</span></div>
                {status.config?.model_path && (
                  <div>File: <span className="text-slate-200">{String(status.config.model_path).split('/').pop()}</span></div>
                )}
              </div>
            )}

            {!isRunning ? (
              <button
                className="btn-primary w-full justify-center"
                onClick={() => startMut.mutate()}
                disabled={startMut.isPending || !cfg.model_path}
              >
                <Play className="w-4 h-4" />
                {startMut.isPending ? 'Starting…' : 'Start Chatbot API'}
              </button>
            ) : (
              <button
                className="btn-danger w-full justify-center"
                onClick={() => stopMut.mutate()}
                disabled={stopMut.isPending}
              >
                <Square className="w-4 h-4" />
                {stopMut.isPending ? 'Stopping…' : 'Stop Chatbot API'}
              </button>
            )}

            {startMut.isError && (
              <p className="text-xs text-red-400">{(startMut.error as Error).message}</p>
            )}

            <div className="flex items-start gap-2 p-3 bg-indigo-950/50 border border-indigo-800/40 rounded-lg text-xs text-indigo-300">
              <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>
                The chatbot enforces all 7 insurance guardrail policies from{' '}
                <code>chatbot-api/config/guardrails.yaml</code>.
              </span>
            </div>
          </div>

          {/* ── Test Chat ── */}
          <div className="card space-y-3">
            <h2 className="section-title">Test Chat</h2>
            <div className="h-48 overflow-y-auto space-y-2 font-mono text-xs bg-slate-950 rounded-lg p-3 border border-slate-800">
              {chatHistory.length === 0 && (
                <span className="text-slate-600">Send a message to test the chatbot…</span>
              )}
              {chatHistory.map((m, i) => (
                <div key={i} className={m.role === 'user' ? 'text-indigo-300' : 'text-slate-300'}>
                  <span className="text-slate-500">{m.role === 'user' ? '>' : '◉'} </span>
                  {m.text}
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder="Type a message…"
                value={chatMsg}
                onChange={e => setChatMsg(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSendChat()}
                disabled={!isRunning || chatMut.isPending}
              />
              <button
                className="btn-primary"
                onClick={handleSendChat}
                disabled={!isRunning || chatMut.isPending || !chatMsg.trim()}
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
