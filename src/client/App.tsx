import { Link, Navigate, Route, Routes } from "react-router";
import { AgentDetail } from "./pages/AgentDetail";
import { AgentList } from "./pages/AgentList";
import { NewAgent } from "./pages/NewAgent";

export function App() {
  return (
    <div className="shell">
      <header className="mast">
        <Link className="brand" to="/">
          <span className="mark" aria-hidden="true">
            <span className="mark-outer" />
            <span className="mark-inner" />
          </span>
          <span className="brand-copy">
            <span className="brand-name">Cloud Agent</span>
            <span className="brand-aside">One computer for each agent</span>
          </span>
        </Link>
        <span className="filament" aria-hidden="true" />
      </header>
      <main>
        <Routes>
          <Route path="/" element={<AgentList />} />
          <Route path="/new" element={<NewAgent />} />
          <Route path="/agents/:id" element={<AgentDetail />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
