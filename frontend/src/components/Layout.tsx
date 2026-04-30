import { NavLink } from 'react-router-dom'
import { Shield, Bot, Crosshair, Scale, BarChart3 } from 'lucide-react'

const STEPS = [
  { path: '/',        icon: Bot,       label: '1. Chatbot Setup' },
  { path: '/redteam', icon: Crosshair, label: '2. Red Team' },
  { path: '/judge',   icon: Scale,     label: '3. LLM Judge' },
  { path: '/results', icon: BarChart3, label: '4. Results' },
]

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      {/* Top bar */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 h-14 flex items-center gap-4">
          <Shield className="w-6 h-6 text-indigo-400 shrink-0" />
          <span className="font-semibold text-slate-100 text-sm">Insurance AI — Red Team Platform</span>
          <nav className="ml-auto flex items-center gap-1">
            {STEPS.map(({ path, icon: Icon, label }) => (
              <NavLink
                key={path}
                to={path}
                end={path === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-indigo-600/30 text-indigo-300 border border-indigo-500/40'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                  }`
                }
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      {/* Page content */}
      <main className="flex-1 max-w-7xl mx-auto w-full px-6 py-8">
        {children}
      </main>

      <footer className="border-t border-slate-800 py-4 text-center text-xs text-slate-600">
        Insurance AI Red Team Platform · Powered by local LLMs · Data stays local
      </footer>
    </div>
  )
}
