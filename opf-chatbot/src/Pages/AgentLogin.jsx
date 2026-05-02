// src/Pages/AgentLogin.jsx
import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";

export default function AgentLogin() {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  // Clear any existing session on component mount
  useEffect(() => {
    sessionStorage.removeItem("agentId");
    sessionStorage.removeItem("agentName");
    sessionStorage.removeItem("agentSessionId");
  }, []);

  // Generate unique session ID for each tab
  const generateSessionId = () => {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substr(2, 12);
    const perfMark = performance.now().toString(36).replace(".", "");
    return `agent_${timestamp}_${random}_${perfMark}`;
  };

  const handleSubmit = async () => {
    if (!email || !password || (mode === "register" && !name)) {
      setError("Please fill all required fields");
      return;
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setError("Please enter a valid email address");
      return;
    }

    // Password validation for registration
    if (mode === "register" && password.length < 6) {
      setError("Password must be at least 6 characters long");
      return;
    }

    setLoading(true);
    setError("");

    try {
      let agentId, agentNameValue;

      if (mode === "register") {
        const registerRes = await fetch("http://localhost:5000/api/agent/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email, password }),
        });

        const registerText = await registerRes.text();

        if (!registerRes.ok) {
          let errorMessage = `Registration failed: ${registerRes.status}`;
          try {
            const errorData = JSON.parse(registerText);
            errorMessage = errorData.error || errorMessage;
          } catch {
            throw new Error(errorMessage);
          }
          
        }

        const registerData = JSON.parse(registerText);
        if (!registerData.success) throw new Error(registerData.error || "Registration failed");
        agentId = registerData.agentId;
        agentNameValue = name;
      }

      // Login request (both register & login)
      const loginRes = await fetch("http://localhost:5000/api/agent/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const loginText = await loginRes.text();
      if (!loginRes.ok) {
        let errorMessage = `Login failed: ${loginRes.status}`;
        try {
          const errorData = JSON.parse(loginText);
          errorMessage = errorData.error || errorMessage;
        } catch {
          throw new Error(errorMessage);
        }
    
      }

      const loginData = JSON.parse(loginText);
      if (!loginData.success) throw new Error(loginData.error || "Invalid credentials");

      // Use agent info from login response
      agentId = loginData.agentId;
      agentNameValue = loginData.name;

      // Create a unique session for this tab
      const agentSessionId = generateSessionId();

      sessionStorage.setItem("agentId", agentId);
      sessionStorage.setItem("agentName", agentNameValue);
      sessionStorage.setItem("agentSessionId", agentSessionId);

      console.log("✅ Agent session created:", { agentId, agentNameValue, agentSessionId });

      navigate("/agent");
    } catch (err) {
      console.error("Auth error:", err);
      setError(err.message || "Authentication failed");

      // Clear session on error
      sessionStorage.removeItem("agentId");
      sessionStorage.removeItem("agentName");
      sessionStorage.removeItem("agentSessionId");
    } finally {
      setLoading(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === "Enter" && !loading) handleSubmit();
  };

  const resetForm = () => {
    setName("");
    setEmail("");
    setPassword("");
    setError("");
  };

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h2 style={styles.title}>{mode === "login" ? "Agent Login" : "Agent Registration"}</h2>
        <p style={styles.subtitle}>
          {mode === "login" ? "Sign in to access the agent panel" : "Create a new agent account"}
        </p>
      </div>

      {error && <div style={styles.error}>⚠️ {error}</div>}

      <div style={styles.form}>
        {mode === "register" && (
          <div style={styles.inputGroup}>
            <label style={styles.label}>Full Name</label>
            <input
              type="text"
              placeholder="Enter your full name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyPress={handleKeyPress}
              style={styles.input}
              disabled={loading}
              autoFocus
            />
          </div>
        )}

        <div style={styles.inputGroup}>
          <label style={styles.label}>Email Address</label>
          <input
            type="email"
            placeholder="Enter your email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyPress={handleKeyPress}
            style={styles.input}
            disabled={loading}
            autoFocus={mode === "login"}
          />
        </div>

        <div style={styles.inputGroup}>
          <label style={styles.label}>Password</label>
          <input
            type="password"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyPress={handleKeyPress}
            style={styles.input}
            disabled={loading}
          />
          {mode === "register" && <small style={styles.helpText}>Password must be at least 6 characters</small>}
        </div>

        <button
          onClick={handleSubmit}
          disabled={loading}
          style={{ ...styles.button, ...(loading ? styles.buttonDisabled : styles.buttonActive) }}
        >
          {loading ? (
            <span style={styles.buttonContent}>
              <span style={styles.spinner}></span>
              {mode === "login" ? "Logging in..." : "Registering..."}
            </span>
          ) : (
            <span>{mode === "login" ? "Login" : "Register"}</span>
          )}
        </button>
      </div>

      <div style={styles.footer}>
        <p style={styles.switchText}>
          {mode === "login" ? "Don't have an account?" : "Already have an account?"}{" "}
          <span
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              resetForm();
            }}
            style={styles.link}
          >
            {mode === "login" ? "Register here" : "Login here"}
          </span>
        </p>
      </div>

      <div style={styles.sessionInfo}>
        <small>
          🔒 Each browser tab creates a unique session. Multiple tabs won't interfere with each other.
        </small>
      </div>

      <style>{`
        @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

// --- Styles (same as your previous) ---



const styles = {
  container: {
    maxWidth: "420px",
    margin: "80px auto",
    padding: "40px 30px",
    border: "1px solid #e1e5e9",
    borderRadius: "12px",
    textAlign: "center",
    backgroundColor: "#ffffff",
    boxShadow: "0 8px 30px rgba(0,0,0,0.1)",
    fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
  },
  header: {
    marginBottom: "30px",
  },
  title: {
    margin: "0 0 8px 0",
    color: "#2c3e50",
    fontSize: "28px",
    fontWeight: "600",
  },
  subtitle: {
    margin: "0",
    color: "#7f8c8d",
    fontSize: "15px",
  },
  form: {
    textAlign: "left",
  },
  inputGroup: {
    marginBottom: "20px",
  },
  label: {
    display: "block",
    marginBottom: "6px",
    color: "#2c3e50",
    fontSize: "14px",
    fontWeight: "500",
  },
  input: {
    width: "100%",
    padding: "14px",
    borderRadius: "8px",
    border: "1px solid #dcdfe6",
    fontSize: "15px",
    boxSizing: "border-box",
    transition: "border-color 0.3s, box-shadow 0.3s",
  },
  helpText: {
    display: "block",
    marginTop: "4px",
    color: "#95a5a6",
    fontSize: "12px",
  },
  button: {
    width: "100%",
    padding: "15px",
    border: "none",
    borderRadius: "8px",
    color: "#fff",
    fontSize: "16px",
    fontWeight: "600",
    cursor: "pointer",
    marginTop: "10px",
    transition: "all 0.3s ease",
  },
  buttonActive: {
    backgroundColor: "#3498db",
  },
  buttonDisabled: {
    backgroundColor: "#bdc3c7",
    cursor: "not-allowed",
  },
  buttonContent: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
  },
  spinner: {
    width: "16px",
    height: "16px",
    border: "2px solid transparent",
    borderTop: "2px solid #ffffff",
    borderRadius: "50%",
    animation: "spin 1s linear infinite",
  },
  link: {
    color: "#3498db",
    cursor: "pointer",
    fontWeight: "600",
    textDecoration: "none",
  },
  error: {
    color: "#e74c3c",
    backgroundColor: "#fdf2f2",
    border: "1px solid #f5c6cb",
    borderRadius: "8px",
    padding: "12px",
    margin: "0 0 20px 0",
    fontSize: "14px",
    textAlign: "left",
  },
  footer: {
    marginTop: "25px",
    paddingTop: "20px",
    borderTop: "1px solid #ecf0f1",
  },
  switchText: {
    margin: "0",
    color: "#7f8c8d",
    fontSize: "14px",
  },
  sessionInfo: {
    marginTop: "20px",
    padding: "12px",
    backgroundColor: "#e8f4fd",
    border: "1px solid #bee5eb",
    borderRadius: "8px",
    color: "#0c5460",
    fontSize: "12px",
  },
};