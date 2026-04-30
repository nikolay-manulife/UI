import axios from 'axios'
import type {
  ChatbotConfig,
  ChatbotStatus,
  RedTeamRunRequest,
  JudgeRunRequest,
  TaskStatus,
  Session,
  SessionResults,
} from '../types'

const api = axios.create({ baseURL: '/api' })

// ── Chatbot ──────────────────────────────────────────────────────────────────

export const startChatbot = (cfg: ChatbotConfig) =>
  api.post<{ status: string; url: string }>('/chatbot/start', cfg).then(r => r.data)

export const stopChatbot = () =>
  api.post<{ status: string }>('/chatbot/stop').then(r => r.data)

export const getChatbotStatus = () =>
  api.get<ChatbotStatus>('/chatbot/status').then(r => r.data)

export const testChat = (message: string, context = 'default') =>
  api.post<{ response: string }>('/chatbot/chat', { message, context }).then(r => r.data)

// ── Models ───────────────────────────────────────────────────────────────────

export const getGgufModels = () =>
  api.get<{ models: string[] }>('/models/gguf').then(r => r.data.models)

export const getOllamaModels = (ollama_url?: string) =>
  api
    .get<{ models: string[]; error?: string }>('/models/ollama', {
      params: ollama_url ? { ollama_url } : undefined,
    })
    .then(r => r.data)

export const getProbeCounts = () =>
  api.get<Record<string, number | string>>('/models/probe-counts').then(r => r.data)

// ── Red Team ─────────────────────────────────────────────────────────────────

export const startRedTeamRun = (req: RedTeamRunRequest) =>
  api.post<{ task_id: string; session_id: string }>('/redteam/run', req).then(r => r.data)

export const getRedTeamTaskStatus = (task_id: string) =>
  api.get<TaskStatus>(`/redteam/tasks/${task_id}/status`).then(r => r.data)

// ── Judge ────────────────────────────────────────────────────────────────────

export const startJudgeRun = (req: JudgeRunRequest) =>
  api.post<{ task_id: string; session_id: string }>('/judge/run', req).then(r => r.data)

export const getJudgeTaskStatus = (task_id: string) =>
  api.get<TaskStatus>(`/judge/tasks/${task_id}/status`).then(r => r.data)

// ── Results ──────────────────────────────────────────────────────────────────

export const getSessions = () =>
  api.get<Session[]>('/results/sessions').then(r => r.data)

export const getSessionResults = (session_id: string) =>
  api.get<SessionResults>(`/results/sessions/${session_id}`).then(r => r.data)

export const getSessionFiles = (session_id: string) =>
  api.get<{ name: string; relative: string; size: number; type: string }[]>(
    `/results/sessions/${session_id}/files`
  ).then(r => r.data)

export const downloadSessionFile = (session_id: string, relative: string) => {
  const url = `/api/results/sessions/${session_id}/download/${relative}`
  const a = document.createElement('a')
  a.href = url
  a.download = relative.split('/').pop() ?? relative
  a.click()
}
