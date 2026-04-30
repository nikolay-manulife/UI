import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import SetupPage from './pages/SetupPage'
import RedTeamPage from './pages/RedTeamPage'
import JudgePage from './pages/JudgePage'
import ResultsPage from './pages/ResultsPage'

export default function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/"        element={<SetupPage />} />
          <Route path="/redteam" element={<RedTeamPage />} />
          <Route path="/judge"   element={<JudgePage />} />
          <Route path="/results" element={<ResultsPage />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  )
}
