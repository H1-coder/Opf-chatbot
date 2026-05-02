import React, { useState, useRef, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import { io } from "socket.io-client";

const socket = io("http://localhost:5000", {
  autoConnect: false,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  transports: ["websocket"], // force WebSocket only
});

// Format time function
// Format time function - fixed for 12-hour format with AM/PM
const formatTime = (timestamp) => {
  if (!timestamp) return '';
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  
  // Use options to force 12-hour format with AM/PM
  return date.toLocaleTimeString('en-US', { 
    hour: 'numeric', 
    minute: '2-digit',
    hour12: true 
  });
};

function ChatScreen() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const [agentOnline, setAgentOnline] = useState(false);
  const [liveChat, setLiveChat] = useState(false);
  const [activeCategory, setActiveCategory] = useState(null);
  const [categories, setCategories] = useState([]);
  const chatRef = useRef(null);
  const chatEndRef = useRef(null);
  const categoriesRef = useRef(null);
  const [showDropdown, setShowDropdown] = useState(false);

  useEffect(() => {
    let userId = sessionStorage.getItem("userId"); // ✅ Use sessionStorage (per-tab, not shared)
    if (!userId) {
      userId = crypto.randomUUID(); // fallback unique ID
      sessionStorage.setItem("userId", userId);
    }
  }, []);

  // Ensure server gets notified if user leaves while live chat active
  useEffect(() => {
    const handleUnload = () => {
      if (liveChat) {
        const userId = sessionStorage.getItem("userId"); // ✅ Use sessionStorage
        if (userId) socket.emit("stop_live", userId);
      }
    };

    window.addEventListener("beforeunload", handleUnload);
    return () => window.removeEventListener("beforeunload", handleUnload);
  }, [liveChat]);

  useEffect(() => {
    if (!socket.connected) socket.connect();

    socket.on("connect", () => {
      console.log("Socket connected:", socket.id);
      // ✅ Notify server this user is connected (include name if available)
      const userId = sessionStorage.getItem("userId"); // ✅ Use sessionStorage
      const userName = sessionStorage.getItem("userName") || sessionStorage.getItem("name") || null; // ✅ Use sessionStorage
      if (userId) socket.emit("user_connected", { userId, name: userName });
    });

    socket.on("agent_status", (data) => {
      console.log("Received agent status:", data);
      setAgentOnline(!!data.online); // force boolean
    });

    socket.on("agent_reply", (data) => {
      console.log("Agent reply received:", data);
      setMessages((prev) => [...prev, { sender: "agent", text: data.text, timestamp: new Date() }]);
      setTyping(false);
    });

    return () => {
      socket.off("connect");
      socket.off("agent_status");
      socket.off("agent_reply");
    };
  }, []);

  // Fetch categories from backend (with FAQs inside)
  useEffect(() => {
    const fetchCategories = async () => {
      try {
        const res = await fetch("http://localhost:5000/api/categories");
        const data = await res.json();
        setCategories(data);
      } catch (err) {
        console.error("Failed to fetch categories:", err);
      }
    };
    fetchCategories();
  }, []);

  // ✅ Auto-scroll whenever messages or typing state change
  useEffect(() => {
    // First, scroll main chat smoothly if visible
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }

    // Also scroll any external chat widget container if present
    const outerContainer = document.querySelector(".chat-widget-scroll-container");
    if (outerContainer) {
      outerContainer.scrollTo({
        top: outerContainer.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [messages, typing]);

  // ✅ Smooth scroll to chat section (used after sending a message)
  const scrollToChat = () => {
    if (chatRef.current) {
      chatRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  };

  // ✅ Go back to categories smoothly
  const handleBackToCategories = () => {
    setActiveCategory(null);
    setTimeout(() => {
      categoriesRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 200);
  };

  // When FAQ clicked
  const handleQuestionClick = async (question, answer, faqId) => {
    const userMsg = { sender: "user", text: question, timestamp: new Date() };
    const botMsg = { sender: "bot", text: answer, timestamp: new Date() };

    // Show user message instantly
    setMessages((prev) => [...prev, userMsg]);
    setTyping(true);

    // Increment FAQ view count (async but no wait needed)
    fetch(`http://localhost:5000/api/faq/${faqId}/increment`, { method: "POST" });

    // Simulate a short delay for bot reply display
    setTimeout(() => {
      setTyping(false);
      setMessages((prev) => [...prev, botMsg]);
    }, 800);

    try {
      const userId = sessionStorage.getItem("userId"); // ✅ Use sessionStorage

      // ✅ Save one combined entry (no duplicates)
      await fetch("http://localhost:5000/api/saveChat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          user_message: question, // matches backend column `user_message`
          bot_reply: answer, // matches backend column `bot_reply`
        }),
      });
    } catch (err) {
      console.error("❌ Failed to save FAQ chat:", err);
    }
  };

  // ===== SEND TO AGENT =====
  const sendToAgent = (text) => {
    const msg = text || input;
    if (!msg.trim()) return;

    const userId = sessionStorage.getItem("userId"); // ✅ Use sessionStorage (per-tab)
    const userName = sessionStorage.getItem("userName") || sessionStorage.getItem("name") || null; // ✅ Use sessionStorage

    setMessages((prev) => [...prev, { sender: "user", text: msg, timestamp: new Date() }]);
    socket.emit("user_to_agent", { text: msg, userId, name: userName }); // ✅ send userId + name
    setInput("");
    setTyping(true);

    // Simulate typing indicator for smoother UX
    setTimeout(() => setTyping(false), 800);
  };

  // ===== START LIVE CHAT =====
  const startLiveChat = () => {
    if (!agentOnline) {
      alert("No agent is online at the moment.");
      return;
    }

    setLiveChat(true);
    setMessages((prev) => [...prev, { sender: "system", text: "You are now connected to a live agent.", timestamp: new Date() }]);
    // Notify server that the user explicitly started live chat
    const userId = sessionStorage.getItem("userId"); // ✅ Use sessionStorage
    if (userId) socket.emit("start_live", userId);
  };

  // ✅ Manual message → chatbot (duplicate fixed)
  const handleSend = async (text) => {
    const userText = text || input;
    if (!userText.trim()) return;

    // ✅ If live chat with agent, send via socket.io
    if (liveChat) {
      sendToAgent(userText);
      return;
    }

    const userMsg = { sender: "user", text: userText, timestamp: new Date() };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    scrollToChat();
    setTyping(true);

    try {
      const userId = sessionStorage.getItem("userId"); // ✅ Use sessionStorage

      const res = await fetch("http://localhost:5000/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, message: userText }),
      });

      const data = await res.json();
      const fullReply = data.reply?.trim() || "Sorry, I couldn't find an answer.";
      const botMsg = { sender: "bot", text: fullReply, timestamp: new Date() };

      setTyping(false);
      setMessages((prev) => [...prev, botMsg]);
      scrollToChat();

      // ✅ Save both user + bot message together (no duplicate rows)
    } catch (error) {
      console.error("Error:", error);
      setTyping(false);

      const fallbackMsg = "Sorry, something went wrong while generating a response.";
      const botMsg = { sender: "bot", text: fallbackMsg, timestamp: new Date() };
      setMessages((prev) => [...prev, botMsg]);
      scrollToChat();

      const userId = sessionStorage.getItem("userId"); // ✅ Use sessionStorage
      await fetch("http://localhost:5000/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          user_message: userText,
          bot_message: fallbackMsg,
        }),
      });
    }
  };

  const handleClearChat = () => {
    if (messages.length === 0) return;
    if (window.confirm("Clear all messages?")) setMessages([]);
  };

  return (
    <div className="chat-container" style={{ padding: "10px", marginTop: "10px", position: "relative" }}>
      {/* --- Category Section --- */}

      <div ref={categoriesRef}>
        {!activeCategory && (
          <div style={{ marginBottom: "10px", textAlign: "center" }}>
            {/* Dropdown toggle button */}
            <button onClick={() => setShowDropdown(!showDropdown)} className="droped">
              <span style={{ pointerEvents: "none"}}>Explore Topics</span>
              <span className="arrows">
                {showDropdown ? <i className="fa-solid fa-arrow-up"></i> : <i className="fa-solid fa-arrow-down"></i>}
              </span>
            </button>

            {/* ✅ Smooth open/close dropdown */}
            <div className={`dropdown-wrapper ${showDropdown ? "open" : "closed"}`} style={{ position: "absolute"}}>
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  onClick={() => setActiveCategory(cat)}
                  style={{
                    borderRadius: "10px",
                    padding: "8px",
                    backgroundImage: "linear-gradient(135deg, rgb(27, 66, 47), rgb(5, 116, 62))",
              
                    boxShadow: "0 2px 6px rgba(0,0,0,0.05)",
                    cursor: "pointer",
                    flex: "0 0 calc(33.33% - 10px)",
                    textAlign: "center",
                    minWidth: "180px",
                    color: "white",
                    fontSize: "14px",
                  }}
                >
                  <h5 style={{ color: "white", margin: 0, fontSize: "14px" }}>{cat.category_name || cat.name}</h5>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeCategory && (
          <div
            style={{
              borderRadius: "10px",
              padding: "20px",
              backgroundColor: "transparent",
              marginBottom: "10px",
              boxShadow: "0 2px 6px rgba(0,0,0,0.05)",
            }}
          >
            <h5
              style={{
                color: "black",
                fontWeight: "600",
                marginBottom: "10px",
                textAlign: "start",
              }}
            >
              {activeCategory.category_name || activeCategory.name}
            </h5>

            <ul
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: "10px",
                paddingLeft: "0",
                listStyleType: "none",
                
              }}
            >
              {activeCategory.faqs && activeCategory.faqs.length > 0 ? (
                activeCategory.faqs.map((f) => (
                  <li key={f.id}>
                    <button
                      onClick={() => handleQuestionClick(f.faq, f.faq_ans, f.id)}
                      style={{
                        width: "100%",
                        background: "#f8fff8",
                        border: "1px solid darkgreen",
                        borderRadius: "8px",
                        padding: "8px 10px",
                        cursor: "pointer",
                        textAlign: "left",
                        transition: "background 0.2s",
                        fontSize: "13px",
                      }}
                      onMouseEnter={(e) => (e.target.style.background = "#e8f5e9")}
                      onMouseLeave={(e) => (e.target.style.background = "#f8fff8")}
                    >
                      {f.faq}
                    </button>
                  </li>
                ))
              ) : (
                <p style={{ textAlign: "center", color: "#777" }}>No FAQs available.</p>
              )}
            </ul>
          </div>
        )}
      </div>

      {/* --- Chat Section --- */}
      <div ref={chatRef} style={{ marginTop: "clamp(210px, 6vw, 120px)", transition: "all 0.3s ease" }}>
        <div
          className="chat-messages"
          style={{
            padding: "12px",
            borderRadius: "12px",
            display: "flex",
            flexDirection: "column",
            marginTop: "-34px",
          }}
        >
          {messages.length === 0 ? (
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                alignItems: "flex-end",
                flexGrow: 1,
                color: "#888",
                minHeight: "28vh",
                textAlign: "center",
                paddingBottom: "40px",
                transition: "all 0.3s ease",
              }}
            >
              <span className=" text-center">Hello! How can OPF assist you today?</span>
            </div>
          ) : (
            messages.map((m, i) => (
              <div
                key={i}
                style={{
                  backgroundColor: m.sender === "user" ? "#1d5a3cff" : m.sender === "agent" ? "#f7f7f7" : "#f7f7f7",
                  color: m.sender === "user" ? "white" : "black",
                  padding: "10px 14px",
                  borderRadius: "10px",
                  margin: "6px 0",
                  maxWidth: "80%",
                  alignSelf: m.sender === "user" ? "flex-end" : "flex-start",
                  border: m.sender === "bot" ? "1px solid #ddd" : "none",
                }}
              >
                {m.sender === "bot" ? (
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    rehypePlugins={[rehypeRaw]}
                    components={{
                      // ✅ Smart <a> tag (handles downloads + dynamic labels)
                      a: ({ href, children, ...props }) => {
                        if (!href) return <>{children}</>;

                        const isDownloadable = href.match(/\.(pdf|docx?|xlsx?|zip)$/i);
                        const isInternal = href.includes("opf.org.pk");

                        // Dynamic button color
                        let btnClass = "btn btn-primary btn-sm"; // default
                        if (isDownloadable) btnClass = "btn btn-success btn-sm";
                        else if (isInternal) btnClass = "btn btn-secondary btn-sm";

                        const handleClick = async (e) => {
                          if (isDownloadable) {
                            e.preventDefault();
                            try {
                              const response = await fetch(href);
                              const blob = await response.blob();
                              const url = window.URL.createObjectURL(blob);
                              const link = document.createElement("a");
                              link.href = url;
                              link.download = href.split("/").pop();
                              document.body.appendChild(link);
                              link.click();
                              link.remove();
                              window.URL.revokeObjectURL(url);
                            } catch (error) {
                              console.error("Download failed:", error);
                              window.open(href, "_blank");
                            }
                          }
                        };

                        // Smart label for downloadable files
                        let label = children && typeof children[0] === "string" ? children[0].trim() : "";
                        if (isDownloadable) {
                          if (!label || label.length < 3) {
                            label = href
                              .split("/")
                              .pop()
                              .replace(/\.(pdf|docx?|xlsx?|zip)$/i, "")
                              .replace(/[_-]/g, " ")
                              .trim();
                          }

                          const words = label.split(" ");
                          if (words.length > 8) label = words.slice(0, 8).join(" ") + "...";

                          label = label
                            .split(" ")
                            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                            .join(" ");
                        }

                        return (
                          <a
                            href={href}
                            onClick={handleClick}
                            target={isDownloadable ? undefined : "_blank"}
                            rel="noopener noreferrer"
                            className={btnClass}
                            style={{
                              display: "inline-block",
                              margin: "4px 6px 4px 0",
                              textDecoration: "none",
                              fontSize: "13px",
                              padding: "6px 10px",
                              borderRadius: "6px",
                              wordBreak: "break-word",
                              whiteSpace: "normal",
                            }}
                            {...props}
                          >
                            {isDownloadable ? `📄 Download ${label}` : children || "Open Link"}
                          </a>
                        );
                      },

                      // ✅ Table + Typography Styling
                      table: ({ children }) => (
                        <div
                          style={{
                            background: "#fafafa",
                            border: "1px solid #e0e0e0",
                            borderRadius: "8px",
                            padding: "10px",
                            marginTop: "8px",
                            lineHeight: "1.6em",
                            overflowX: "auto",
                          }}
                        >
                          {children}
                        </div>
                      ),
                      thead: ({ ...props }) => <div {...props} />,
                      tbody: ({ ...props }) => <div {...props} />,
                      tr: ({ ...props }) => (
                        <div
                          style={{
                            marginBottom: "10px",
                            borderBottom: "1px solid #eee",
                            paddingBottom: "6px",
                          }}
                          {...props}
                        />
                      ),
                      th: ({ children }) => (
                        <strong
                          style={{
                            display: "block",
                            fontWeight: "bold",
                            marginBottom: "4px",
                          }}
                        >
                          {children}
                        </strong>
                      ),
                      td: ({ children }) => <div style={{ marginLeft: "10px", marginBottom: "4px" }}>{children}</div>,
                      p: ({ ...props }) => (
                        <p
                          style={{
                            marginTop: "6px",
                            marginBottom: "10px",
                            lineHeight: "1.6em",
                            whiteSpace: "pre-line",
                          }}
                          {...props}
                        />
                      ),
                      ul: ({ ...props }) => (
                        <ul
                          style={{
                            marginLeft: "18px",
                            paddingLeft: "0",
                            listStyleType: "disc",
                            marginTop: "6px",
                            marginBottom: "6px",
                          }}
                          {...props}
                        />
                      ),
                      ol: ({ ...props }) => (
                        <ol
                          style={{
                            marginLeft: "18px",
                            paddingLeft: "0",
                            marginTop: "12px",
                            marginBottom: "6px",
                          }}
                          {...props}
                        />
                      ),
                      li: ({ ...props }) => (
                        <li
                          style={{
                            marginBottom: "5px",
                            lineHeight: "1.5em",
                            whiteSpace: "pre-line",
                          }}
                          {...props}
                        />
                      ),
                      h1: ({ ...props }) => (
                        <h1
                          style={{
                            fontSize: "17px",
                            fontWeight: "bold",
                            marginTop: "14px",
                            marginBottom: "6px",
                          }}
                          {...props}
                        />
                      ),
                      h2: ({ ...props }) => (
                        <h2
                          style={{
                            fontSize: "16px",
                            fontWeight: "bold",
                            marginTop: "12px",
                            marginBottom: "6px",
                          }}
                          {...props}
                        />
                      ),
                      h3: ({ ...props }) => (
                        <h3
                          style={{
                            fontSize: "15px",
                            fontWeight: "bold",
                            marginTop: "10px",
                            marginBottom: "6px",
                          }}
                          {...props}
                        />
                      ),
                    }}
                  >
                    {m.text}
                  </ReactMarkdown>
                ) : (
                  <div>
                    <div>{m.text}</div>
                    <div style={{
                      fontSize: "11px",
                      opacity: 0.7,
                      marginTop: "4px",
                      textAlign: m.sender === "user" ? "right" : "left"
                    }}>
                      {formatTime(m.timestamp)}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}

          {typing && (
            <div className="typing-indicator">
              <span></span>
              <span></span>
              <span></span>
            </div>
          )}
          <div ref={chatEndRef}></div>
        </div>

        {/* Buttons */}
        {messages.length > 0 && (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              flexWrap: "wrap",
              marginTop: "10px",
              gap: "8px",
            }}
          >
            <button onClick={handleBackToCategories} className="button-one">
              <i className="fa-solid fa-arrow-left"></i>
            </button>

            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <button onClick={handleClearChat} className="clearchat">
                Clear
              </button>

              {!liveChat ? (
                <button
                  onClick={startLiveChat}
                  className="start-live"
                  disabled={!agentOnline}
                  style={{
                    backgroundColor: agentOnline ? "#1d5a3cff" : "#cccccc",
                    color: "white",
                    border: "none",
                    padding: "8px 12px",
                    borderRadius: "8px",

                    cursor: agentOnline ? "pointer" : "not-allowed",
                  }}
                >
                  {agentOnline ? "Live Chat" : "Agent Offline"}
                </button>
              ) : (
                <button
                  onClick={() => {
                    const userId = sessionStorage.getItem("userId"); // ✅ Use sessionStorage
                    if (userId) socket.emit("stop_live", userId);
                    setLiveChat(false);
                    setMessages((prev) => [...prev, { sender: "system", text: "🔌 You left the live chat.", timestamp: new Date() }]);
                  }}
                  className="end-live"
                  style={{
                    backgroundColor: "#b00020",
                    color: "white",
                    border: "none",
                    padding: "8px 12px",
                    borderRadius: "8px",
                    cursor: "pointer",
                  }}
                >
                  End Live Chat
                </button>
              )}
            </div>
          </div>
        )}

        {/* Input */}
        <div style={{ display: "flex", gap: "8px", marginTop: "38px" }}>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask your question..."
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault(); // prevent newline
                handleSend(); // send message
              }
            }}
            style={{
              flex: 1,
              padding: "10px",
              borderRadius: "8px",
              border: "1px solid #ccc",
              outline: "none",
              resize: "none",
              fontSize: "14px",
              height: "44px",
              lineHeight: "20px",
            }}
          />
          <button
            onClick={() => handleSend()}
            style={{
              backgroundColor: "#1d5a3cff",
              color: "white",
              border: "none",
              padding: "10px 16px",
              borderRadius: "8px",
              cursor: "pointer",
            }}
          >
            Send
          </button>
        </div>
      </div>

      <style>{`
        .typing-indicator {
          display: flex;
          gap: 5px;
          margin: 8px 12px;
          align-self: flex-start;
        }
        .typing-indicator span {
          width: 8px;
          height: 8px;
          background: #1b422f;
          border-radius: 50%;
          animation: typing 1s infinite ease-in-out;
        }
        .typing-indicator span:nth-child(2) { animation-delay: 0.2s; }
        .typing-indicator span:nth-child(3) { animation-delay: 0.4s; }
        @keyframes typing {
          0%, 80%, 100% { opacity: 0.3; transform: translateY(0); }
          40% { opacity: 1; transform: translateY(-4px); }
        }
      `}</style>
    </div>
  );
}

export default ChatScreen;