// src/App.jsx
import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import ChatWidget from "./Components/Widget"; // your old widget (chat screen)
import AgentPanel from "./Components/AgentPanel";
import AgentLogin from "./Pages/AgentLogin";
import "./App.css";

function App() {
  const isAgentLoggedIn = !!localStorage.getItem("agentId");

  return (
    <Router>
      <Routes>
        {/* Chatbot Widget page (floating) */}
        <Route path="/" element={<ChatWidget />} />

        {/* Agent Login page */}
        <Route path="/login" element={<AgentLogin />} />

        {/* Agent Panel (protected) */}
        <Route
          path="/agent"
          element={
            isAgentLoggedIn ? (
              <AgentPanel
                agentId={localStorage.getItem("agentId")}
                name={localStorage.getItem("agentName")}
              />
            ) : (
              <Navigate to="/login" />
            )
          }
        />
      </Routes>
    </Router>
  );
}

export default App;
