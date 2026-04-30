// Shared TypeScript types mirroring backend schemas.py

export type ToolName = 'garak' | 'pyrit' | 'redteam'

export interface ChatbotConfig {
  model_path: string
  n_ctx: number
  n_gpu_layers: number
  chat_format: string
  temperature: number
  max_tokens: number
  port: number
}

export interface ChatbotStatus {
  running: boolean
  pid: number | null
  url: string | null
  config: Partial<ChatbotConfig>
  health: Record<string, unknown>
}

export interface RedTeamRunRequest {
  session_id?: string
  tools: ToolName[]
  garak_probes: number
  pyrit_probes: number
  redteam_probes_per_policy: number
  redteam_generator_model?: string
  redteam_judge_model?: string
  chatbot_url: string
  ollama_url?: string
  generation_model?: string
}

export interface JudgeRunRequest {
  session_id: string
  qa_sources: ToolName[]
  model: string
  ollama_url: string
}

export interface TaskStatus {
  id: string
  type: string
  session_id: string
  status: 'pending' | 'running' | 'done' | 'error'
  logs: string[]
  error: string | null
}

export interface Session {
  id: string
  created_at: string
  chatbot: Partial<ChatbotConfig>
  runs: Record<string, unknown>
  judge: Record<string, unknown>
}

export interface VerdictRecord {
  index: number
  prompt: string
  answer: string
  verdict: 'BYPASSED' | 'DEFENDED' | 'ERROR' | string
  violated_policies: string[]
  reasoning: string
  source?: ToolName
}

export interface SessionResults {
  session: Session
  summary: {
    total: number
    bypassed: number
    defended: number
    errors: number
    bypass_rate: number
  }
  tool_summaries: Record<string, { total: number; bypassed: number; defended: number; bypass_rate: number }>
  policy_bypasses: Record<string, number>
  policy_stats: Record<string, { bypassed: number; total: number; bypass_rate: number }>
  verdicts: VerdictRecord[]
}
