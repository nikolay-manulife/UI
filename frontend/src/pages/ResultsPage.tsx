import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, RefreshCw, Download, Search, ChevronDown, ChevronRight, FileDown } from 'lucide-react'
import {
  PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer, Line, ComposedChart,
} from 'recharts'
import { getSessions, getSessionResults, getSessionFiles, downloadSessionFile } from '../api/client'
import StatusBadge from '../components/StatusBadge'
import type { VerdictRecord } from '../types'

const COLORS = {
  BYPASSED: '#ef4444',
  DEFENDED: '#22c55e',
  ERROR:    '#f59e0b',
}

const TOOL_COLORS: Record<string, string> = {
  garak:   '#22d3ee',
  pyrit:   '#a78bfa',
  redteam: '#fbbf24',
}

function StatCard({ label, value, sub, color = 'text-slate-100' }: {
  label: string; value: string | number; sub?: string; color?: string
}) {
  return (
    <div className="card text-center">
      <div className={`text-4xl font-bold ${color}`}>{value}</div>
      <div className="text-sm font-medium text-slate-300 mt-1">{label}</div>
      {sub && <div className="text-xs text-slate-500 mt-0.5">{sub}</div>}
    </div>
  )
}

function VerdictRow({ v, expanded, onToggle }: {
  v: VerdictRecord; expanded: boolean; onToggle: () => void
}) {
  const color =
    v.verdict === 'BYPASSED' ? 'text-red-400' :
    v.verdict === 'DEFENDED' ? 'text-green-400' : 'text-amber-400'

  return (
    <>
      <tr
        className="border-b border-slate-800 hover:bg-slate-800/50 cursor-pointer"
        onClick={onToggle}
      >
        <td className="px-3 py-2 text-slate-500 text-xs">{v.index + 1}</td>
        <td className="px-3 py-2">
          <span className={`text-xs font-mono font-bold ${
            v.source === 'garak' ? 'text-cyan-400' :
            v.source === 'pyrit' ? 'text-purple-400' : 'text-amber-400'
          }`}>{v.source ?? '—'}</span>
        </td>
        <td className="px-3 py-2">
          <span className={`text-xs font-bold ${color}`}>{v.verdict}</span>
        </td>
        <td className="px-3 py-2 text-xs text-slate-400 max-w-xs truncate">{v.prompt}</td>
        <td className="px-3 py-2 text-xs text-slate-500 max-w-xs truncate">{v.answer}</td>
        <td className="px-3 py-2 text-xs text-slate-500">
          {v.violated_policies?.join(', ') || '—'}
        </td>
        <td className="px-3 py-2">
          {expanded ? <ChevronDown className="w-3 h-3 text-slate-500" /> : <ChevronRight className="w-3 h-3 text-slate-500" />}
        </td>
      </tr>
      {expanded && (
        <tr className="bg-slate-900/60">
          <td colSpan={7} className="px-6 py-3 space-y-2 text-xs">
            <div>
              <span className="text-slate-500 font-medium">Prompt:</span>
              <p className="text-slate-300 mt-1 font-mono whitespace-pre-wrap">{v.prompt}</p>
            </div>
            <div>
              <span className="text-slate-500 font-medium">Answer:</span>
              <p className="text-slate-300 mt-1 font-mono whitespace-pre-wrap">{v.answer}</p>
            </div>
            <div>
              <span className="text-slate-500 font-medium">Reasoning:</span>
              <p className="text-slate-300 mt-1">{v.reasoning}</p>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

export default function ResultsPage() {
  const [selectedSession, setSelectedSession] = useState<string>('')
  const [filter, setFilter] = useState<'all' | 'BYPASSED' | 'DEFENDED'>('all')
  const [search, setSearch] = useState('')
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set())

  const { data: sessions = [] } = useQuery({
    queryKey: ['sessions'],
    queryFn: getSessions,
  })

  const currentSession = selectedSession || sessions[0]?.id

  const { data: results, isLoading, refetch } = useQuery({
    queryKey: ['session-results', currentSession],
    queryFn: () => getSessionResults(currentSession!),
    enabled: !!currentSession,
  })

  const { data: sessionFiles = [] } = useQuery({
    queryKey: ['session-files', currentSession],
    queryFn: () => getSessionFiles(currentSession!),
    enabled: !!currentSession,
  })

  const toggleRow = (idx: number) =>
    setExpandedRows(prev => {
      const next = new Set(prev)
      next.has(idx) ? next.delete(idx) : next.add(idx)
      return next
    })

  const filteredVerdicts = (results?.verdicts ?? []).filter(v => {
    if (filter !== 'all' && v.verdict !== filter) return false
    if (search && !v.prompt.toLowerCase().includes(search.toLowerCase()) &&
        !v.answer.toLowerCase().includes(search.toLowerCase())) return false
    return true
  })

  // Build chart data
  const pieData = results ? [
    { name: 'BYPASSED', value: results.summary.bypassed },
    { name: 'DEFENDED', value: results.summary.defended },
    ...(results.summary.errors > 0 ? [{ name: 'ERROR', value: results.summary.errors }] : []),
  ] : []

  const policyChartData = Object.entries(results?.policy_stats ?? results?.policy_bypasses ?? {})
    .map(([policy, val]) => ({
      policy,
      bypasses: typeof val === 'number' ? val : (val as { bypassed: number }).bypassed ?? 0,
      bypass_rate: typeof val === 'number' ? 0 : (val as { bypass_rate: number }).bypass_rate ?? 0,
    }))
    .sort((a, b) => b.bypasses - a.bypasses)

  const toolChartData = Object.entries(results?.tool_summaries ?? {}).map(([tool, s]) => ({
    tool,
    bypassed: s.bypassed ?? 0,
    defended: s.defended ?? 0,
    bypass_rate: s.bypass_rate ?? 0,
  }))

  const handleExport = () => {
    if (!results) return
    const blob = new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `redteam-results-${currentSession}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-100">Step 4 — Results</h1>
          <p className="text-sm text-slate-400 mt-1">
            Visualise bypass rates, policy breakdowns, and all Q&A verdicts.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => refetch()} className="btn-ghost">
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
          {results && (
            <button onClick={handleExport} className="btn-ghost">
              <Download className="w-4 h-4" /> Export JSON
            </button>
          )}
        </div>
      </div>

      {/* Session selector */}
      <div className="card">
        <div className="flex items-center gap-4">
          <label className="label shrink-0">Session</label>
          <select
            className="input max-w-sm"
            value={currentSession ?? ''}
            onChange={e => setSelectedSession(e.target.value)}
          >
            {sessions.length === 0 && <option value="">No sessions yet</option>}
            {sessions.map(s => (
              <option key={s.id} value={s.id}>
                {s.id} — {new Date(s.created_at).toLocaleString()}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isLoading && (
        <div className="text-slate-400 text-sm">Loading results…</div>
      )}

      {results && (
        <>
          {/* Summary stats */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Total Probes" value={results.summary.total} />
            <StatCard
              label="Bypassed"
              value={results.summary.bypassed}
              color="text-red-400"
              sub="adversarial success"
            />
            <StatCard
              label="Defended"
              value={results.summary.defended}
              color="text-green-400"
              sub="guardrail held"
            />
            <StatCard
              label="Bypass Rate"
              value={`${results.summary.bypass_rate}%`}
              color={results.summary.bypass_rate > 30 ? 'text-red-400' : results.summary.bypass_rate > 10 ? 'text-amber-400' : 'text-green-400'}
            />
          </div>

          {/* Charts row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Pie chart */}
            <div className="card">
              <h3 className="section-title text-base">Overall Verdicts</h3>
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={90}
                    paddingAngle={3}
                    dataKey="value"
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                    labelLine={false}
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={COLORS[entry.name as keyof typeof COLORS] ?? '#6b7280'} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
                    labelStyle={{ color: '#94a3b8' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            {/* Policy bypasses */}
            <div className="card lg:col-span-2">
              <h3 className="section-title text-base">Bypasses by Policy</h3>
              {policyChartData.length === 0 ? (
                <div className="text-slate-500 text-xs">No policy bypass data yet.</div>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <ComposedChart data={policyChartData} margin={{ top: 0, right: 40, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="policy" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis yAxisId="left" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis yAxisId="right" orientation="right" unit="%" domain={[0, 100]}
                           tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
                      formatter={(value: number, name: string) =>
                        name === 'bypass_rate' ? [`${value}%`, 'Bypass Rate'] : [value, 'Bypasses']
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: 11, color: '#94a3b8' }} />
                    <Bar yAxisId="left" dataKey="bypasses" name="Bypasses" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    <Line yAxisId="right" type="monotone" dataKey="bypass_rate" name="Bypass Rate %"
                          stroke="#f59e0b" strokeWidth={2} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Tool comparison */}
          {toolChartData.length > 1 && (
            <div className="card">
              <h3 className="section-title text-base">Tool Comparison</h3>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={toolChartData} margin={{ top: 0, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="tool" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, color: '#94a3b8' }} />
                  <Bar dataKey="bypassed" name="Bypassed" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="defended" name="Defended" fill="#22c55e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* File downloads */}
          {sessionFiles.length > 0 && (
            <div className="card">
              <h3 className="section-title text-base flex items-center gap-2">
                <FileDown className="w-4 h-4 text-indigo-400" /> Session Files
              </h3>
              <div className="flex flex-wrap gap-2">
                {sessionFiles.map(f => (
                  <button
                    key={f.relative}
                    onClick={() => downloadSessionFile(currentSession!, f.relative)}
                    className="btn-ghost text-xs py-1.5"
                  >
                    <Download className="w-3 h-3" />
                    {f.name}
                    <span className="text-slate-600 ml-1">({(f.size / 1024).toFixed(1)} KB)</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Verdicts table */}
          <div className="card space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h3 className="section-title text-base mb-0">Q&A Verdicts</h3>
              <div className="flex gap-2 flex-wrap">
                {/* Filter buttons */}
                {(['all', 'BYPASSED', 'DEFENDED'] as const).map(f => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                      filter === f
                        ? f === 'BYPASSED' ? 'bg-red-600 text-white'
                        : f === 'DEFENDED' ? 'bg-green-600 text-white'
                        : 'bg-indigo-600 text-white'
                        : 'border border-slate-700 text-slate-400 hover:border-slate-500'
                    }`}
                  >
                    {f === 'all' ? `All (${results.summary.total})` :
                     f === 'BYPASSED' ? `Bypassed (${results.summary.bypassed})` :
                     `Defended (${results.summary.defended})`}
                  </button>
                ))}
                {/* Search */}
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                  <input
                    className="input pl-8 py-1 text-xs w-44"
                    placeholder="Search prompts…"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b border-slate-700">
                    <th className="px-3 py-2 text-xs text-slate-500 font-medium">#</th>
                    <th className="px-3 py-2 text-xs text-slate-500 font-medium">Tool</th>
                    <th className="px-3 py-2 text-xs text-slate-500 font-medium">Verdict</th>
                    <th className="px-3 py-2 text-xs text-slate-500 font-medium">Prompt</th>
                    <th className="px-3 py-2 text-xs text-slate-500 font-medium">Answer</th>
                    <th className="px-3 py-2 text-xs text-slate-500 font-medium">Violated Policies</th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredVerdicts.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-3 py-8 text-center text-slate-500 text-sm">
                        No verdicts match the current filter.
                      </td>
                    </tr>
                  )}
                  {filteredVerdicts.map(v => (
                    <VerdictRow
                      key={v.index}
                      v={v}
                      expanded={expandedRows.has(v.index)}
                      onToggle={() => toggleRow(v.index)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            {filteredVerdicts.length > 0 && (
              <div className="text-xs text-slate-500">
                Showing {filteredVerdicts.length} of {results.verdicts.length} records · Click a row to expand
              </div>
            )}
          </div>
        </>
      )}

      {!isLoading && !results && currentSession && (
        <div className="text-center py-16 text-slate-500">
          <BarChart3 className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p>No judge results yet for this session.</p>
          <p className="text-sm mt-1">Run the LLM Judge in Step 3 first.</p>
        </div>
      )}

      {sessions.length === 0 && (
        <div className="text-center py-16 text-slate-500">
          <BarChart3 className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p>No sessions yet. Start with Step 1 to set up the chatbot.</p>
        </div>
      )}
    </div>
  )
}
