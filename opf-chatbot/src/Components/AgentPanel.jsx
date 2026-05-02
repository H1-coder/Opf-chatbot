// src/Pages/AgentPanel.jsx - Fixed useEffect dependencies
import React, { useState, useEffect, useRef } from "react";
import { io } from "socket.io-client";

// Safe storage access
const getStorageItem = (key) => {
  try {
    return sessionStorage.getItem(key);
  } catch (err) {
    console.warn("Storage access failed:", err);
    return null;
  }
};

function AgentPanel() {
  const socketRef = useRef(null); // ✅ CRITICAL: Socket per component instance
  const agentInfoRef = useRef(null); // ✅ Ref to access agentInfo without dependency issues
  const [activeChats, setActiveChats] = useState({});
  const [waitingQueue, setWaitingQueue] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [agentInfo, setAgentInfo] = useState({
    agentId: null,
    agentName: null,
    agentSessionId: null
  });

  // Load agent info from sessionStorage
  useEffect(() => {
    const agentId = getStorageItem("agentId");
    const agentName = getStorageItem("agentName");
    const agentSessionId = getStorageItem("agentSessionId");

    if (!agentId || !agentSessionId) {
      console.error("No agent ID or session ID found in sessionStorage");
      return;
    }

    const info = {
      agentId,
      agentName,
      agentSessionId
    };
    
    agentInfoRef.current = info;
    setAgentInfo(info);

    console.log("Agent session loaded:", {
      agentId,
      agentName,
      agentSessionId,
      source: "sessionStorage"
    });
  }, []);

  // Socket connection and event listeners - FIXED DEPENDENCIES
  useEffect(() => {
    // ✅ Use ref instead of dependency to avoid infinite reconnects
    const agentInfo = agentInfoRef.current;
    
    if (!agentInfo || !agentInfo.agentId || !agentInfo.agentSessionId) {
      return;
    }

    const { agentId, agentName, agentSessionId } = agentInfo;

    // ✅ CRITICAL FIX: Create isolated socket per agent instance
    if (!socketRef.current) {
      // FORCE UNIQUE socket by passing sessionId as query param
      // This ensures socket.io doesn't pool/reuse connections
      socketRef.current = io("http://localhost:5000", {
        query: { 
          agentSessionId: agentSessionId,  // Make each socket unique
          timestamp: Date.now()             // Extra uniqueness
        },
        forceNew: true,                      // Force new connection, don't reuse
        multiplex: false,                    // CRITICAL: Disable socket.io pooling completely
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        transports: ["websocket"]
      });
      console.log(`🔌 Created new socket instance: ${socketRef.current.id}`);
      console.log(`   Session ID: ${agentSessionId}`);
    }

    const socket = socketRef.current;

    // ✅ Wait for socket to actually connect before emitting agent_connected
    const handleConnect = () => {
      console.log(`✅ Socket connected: ${socket.id}`);
      
      // NOW emit agent_connected after socket is ready
      socket.emit("agent_connected", {
        agentId: agentId,
        sessionId: agentSessionId,
        agentName: agentName
      });
      
      console.log(`🟢 Agent ${agentId} connected with unique session ${agentSessionId}`);
      console.log(`   Socket ID: ${socket.id}`);
    };


    socket.on("connect", handleConnect);

    // Listen for queue_status
    const handleQueueStatus = (data) => {
      console.log("Queue status received:", data);
      setWaitingQueue(data.users || []);
    };

    // Listen for active chats updates (AGENT-SPECIFIC)
    const handleActiveChatsUpdate = (data) => {
      console.log("Active chats update received:", data);
      setActiveChats(data.activeChats || {});
      
      // If selected user is no longer in active chats, deselect it
      if (selectedUser && !data.activeChats[selectedUser]) {
        setSelectedUser(null);
      }
    };

    // Listen for new messages from users
    const handleNewUserMessage = (data) => {
      console.log("New user message:", data);
      
      const userId = data?.userId;
      const text = data?.text || 'No message content';
      const name = data?.name || `User#${userId}`;
      
      if (!userId) {
        console.error("No user ID in new_user_message");
        return;
      }

      // Update messages for this user
      setActiveChats(prev => ({
        ...prev,
        [userId]: {
          ...prev[userId],
          name: prev[userId]?.name || name,
          messages: [
            ...(prev[userId]?.messages || []),
            { sender: "user", text, timestamp: new Date() }
          ]
        }
      }));

      // Auto-scroll to bottom or show notification for new message
      if (selectedUser === userId) {
        console.log(`New message in active chat from ${name}: ${text}`);
      }
    };

    // Listen for successful user claim
    const handleUserClaimed = (data) => {
      console.log("User claimed event:", data);
      
      const userId = data?.userId;
      const name = data?.name || `User#${userId}`;
      
      if (!userId) {
        console.error("No user ID in user_claimed event");
        return;
      }

      console.log(`✅ Successfully claimed user ${userId}`);
      
      // Remove from waiting queue
      setWaitingQueue(prev => prev.filter(user => user.id !== userId));
      
      // Add to active chats with empty messages array
      setActiveChats(prev => ({
        ...prev,
        [userId]: {
          name: name,
          messages: [],
          joinedAt: new Date()
        }
      }));

      // Auto-select this user
      setSelectedUser(userId);
    };

    // Listen for claim failures
    const handleClaimFailed = (data) => {
      console.log("Claim failed:", data);
      alert(`Failed to claim user: ${data.reason || "Unknown error"}`);
    };

    // Listen for user disconnections
    const handleUserDisconnected = (data) => {
      const userId = data?.userId;
      if (userId) {
        console.log(`User ${userId} disconnected`);
        
        // Remove from active chats
        setActiveChats(prev => {
          const newChats = { ...prev };
          delete newChats[userId];
          return newChats;
        });
        
        if (selectedUser === userId) {
          setSelectedUser(null);
        }
      }
    };

    // Set up all event listeners
    socket.on("queue_status", handleQueueStatus);
    socket.on("active_chats_update", handleActiveChatsUpdate);
    socket.on("new_user_message", handleNewUserMessage);
    socket.on("user_claimed", handleUserClaimed);
    socket.on("claim_failed", handleClaimFailed);
    socket.on("user_disconnected", handleUserDisconnected);

    // Cleanup on unmount
    return () => {
      socket.off("connect", handleConnect);
      socket.off("queue_status", handleQueueStatus);
      socket.off("active_chats_update", handleActiveChatsUpdate);
      socket.off("new_user_message", handleNewUserMessage);
      socket.off("user_claimed", handleUserClaimed);
      socket.off("claim_failed", handleClaimFailed);
      socket.off("user_disconnected", handleUserDisconnected);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Empty dependency - connect only ONCE on mount, use refs to avoid issues

  // Claim a user from waiting queue
  const claimUser = (userId) => {
    const { agentId, agentSessionId } = agentInfo;
    
    if (!agentId || !agentSessionId || !userId) {
      console.error("Cannot claim user: missing agent info or userId");
      return;
    }
    
    console.log(`Agent ${agentId} claiming user ${userId}`);
    socketRef.current?.emit("claim_user", { 
      userId, 
      agentSessionId: agentSessionId 
    });
  };

  // Send reply to user
  const sendReply = () => {
    if (!selectedUser || !replyText.trim()) {
      console.error("Cannot send reply: missing selected user or reply text");
      return;
    }

    const { agentSessionId } = agentInfo;
    
    if (!agentSessionId) {
      console.error("No agent session ID found");
      return;
    }

    const messageData = {
      userId: selectedUser,
      agentSessionId: agentSessionId,
      text: replyText.trim()
    };

    console.log("Sending reply:", messageData);
    socketRef.current?.emit("agent_to_user", messageData);

    // Update local chat state immediately
    setActiveChats(prev => ({
      ...prev,
      [selectedUser]: {
        ...prev[selectedUser],
        messages: [
          ...(prev[selectedUser].messages || []),
          { sender: "agent", text: replyText.trim(), timestamp: new Date() }
        ]
      }
    }));

    setReplyText("");
  };

  // Format message timestamp
  const formatTime = (timestamp) => {
    if (!timestamp) return '';
    const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  // End chat with user
  const endChat = (userId) => {
    if (window.confirm("Are you sure you want to end this chat?")) {
      // Remove from local state first for immediate UI update
      setActiveChats(prev => {
        const newChats = { ...prev };
        delete newChats[userId];
        return newChats;
      });
      
      if (selectedUser === userId) {
        setSelectedUser(null);
      }
      
      // Notify server that chat ended
      const { agentSessionId } = agentInfo;
      socketRef.current?.emit("end_chat", { userId, agentSessionId });
    }
  };

  const { agentId, agentName, agentSessionId } = agentInfo;

  if (!agentId || !agentSessionId) {
    return (
      <div style={{ padding: "20px", textAlign: "center" }}>
        <h2>Access Denied</h2>
        <p>Please log in as an agent to access this panel.</p>
        <p><small>Session not found. Please login again.</small></p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", height: "100vh", fontFamily: "Arial, sans-serif" }}>
      {/* Sidebar - Waiting Queue & Active Chats */}
      <div style={{ 
        width: "350px", 
        borderRight: "1px solid #ddd", 
        padding: "20px",
        backgroundColor: "#f8faf8ff",
        display: "flex",
        flexDirection: "column"
      }}>
        <div style={{ marginBottom: "20px" }}>
          <h3 style={{ margin: "0 0 10px 0", color: "#333" }}>
            Welcome, {agentName || 'Agent'}!
          </h3>
          <p style={{ margin: 0, color: "#666", fontSize: "14px" }}>
            Agent ID: {agentId}
          </p>
          <p style={{ margin: "5px 0 0 0", color: "#888", fontSize: "12px" }}>
            Session: {agentSessionId.substring(0, 12)}...
          </p>
          <p style={{ margin: "2px 0 0 0", color: "#28a745", fontSize: "11px", fontWeight: "bold" }}>
            ✓ Connected to Live Queue
          </p>
        </div>

        <div style={{ marginBottom: "30px" }}>
          <h4 style={{ 
            margin: "0 0 15px 0", 
            color: "#333",
            display: "flex",
            alignItems: "center",
            gap: "8px"
          }}>
            Waiting Queue 
            <span style={{ 
              backgroundColor: waitingQueue.length > 0 ? "#dc3545" : "#6c757d", 
              color: "white", 
              borderRadius: "12px", 
              padding: "2px 8px", 
              fontSize: "12px" 
            }}>
              {waitingQueue.length}
            </span>
          </h4>
          <div style={{ 
            maxHeight: "200px", 
            overflowY: "auto",
            border: "1px solid #e0e0e0",
            borderRadius: "8px",
            backgroundColor: "white"
          }}>
            {waitingQueue.length === 0 ? (
              <div style={{ padding: "15px", textAlign: "center", color: "#666" }}>
                No users waiting
              </div>
            ) : (
              waitingQueue.map(user => (
                <div
                  key={user.id}
                  style={{
                    padding: "12px",
                    borderBottom: "1px solid #f0f0f0",
                    cursor: "pointer",
                    backgroundColor: "white",
                    transition: "background-color 0.2s",
                    position: "relative"
                  }}
                  onClick={() => claimUser(user.id)}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = "#e3f2fd";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "white";
                  }}
                >
                  <strong style={{ color: "#1976d2" }}>{user.name}</strong>
                  <br />
                  <small style={{ color: "#666" }}>User ID: {user.id}</small>
                  <div style={{
                    position: "absolute",
                    top: "8px",
                    right: "8px",
                    width: "8px",
                    height: "8px",
                    backgroundColor: "#28a745",
                    borderRadius: "50%",
                    animation: "pulse 1.5s infinite"
                  }}></div>
                </div>
              ))
            )}
          </div>
        </div>

        <div>
          <h4 style={{ 
            margin: "0 0 15px 0", 
            color: "#333",
            display: "flex",
            alignItems: "center",
            gap: "8px"
          }}>
            Active Chats
            <span style={{ 
              backgroundColor: Object.keys(activeChats).length > 0 ? "#28a745" : "#6c757d", 
              color: "white", 
              borderRadius: "12px", 
              padding: "2px 8px", 
              fontSize: "12px" 
            }}>
              {Object.keys(activeChats).length}
            </span>
          </h4>
          <div style={{ 
            flex: 1,
            overflowY: "auto",
            border: "1px solid #e0e0e0",
            borderRadius: "8px",
            backgroundColor: "white"
          }}>
            {Object.keys(activeChats).length === 0 ? (
              <div style={{ padding: "15px", textAlign: "center", color: "#666" }}>
                No active chats
              </div>
            ) : (
              Object.keys(activeChats).map(userId => (
                <div
                  key={userId}
                  style={{
                    padding: "12px",
                    borderBottom: "1px solid #f0f0f0",
                    cursor: "pointer",
                    backgroundColor: selectedUser === userId ? "#e8f5e8" : "white",
                    transition: "background-color 0.2s",
                    position: "relative"
                  }}
                  onClick={() => setSelectedUser(userId)}
                  onMouseEnter={(e) => {
                    if (selectedUser !== userId) {
                      e.currentTarget.style.backgroundColor = "#f5f5f5";
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (selectedUser !== userId) {
                      e.currentTarget.style.backgroundColor = "white";
                    }
                  }}
                >
                  <strong style={{ color: "#2e7d32" }}>{activeChats[userId].name}</strong>
                  <br />
                  <small style={{ color: "#666" }}>
                    {activeChats[userId].messages && activeChats[userId].messages.length > 0 
                      ? `${activeChats[userId].messages.length} messages`
                      : 'No messages yet'
                    }
                  </small>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      endChat(userId);
                    }}
                    style={{
                      position: "absolute",
                      top: "8px",
                      right: "8px",
                      background: "none",
                      border: "none",
                      color: "#dc3545",
                      cursor: "pointer",
                      fontSize: "12px",
                      padding: "2px 6px"
                    }}
                    title="End Chat"
                  >
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Chat Area */}
      <div style={{ 
        flex: 1, 
        display: "flex", 
        flexDirection: "column",
        backgroundColor: "white"
      }}>
        {selectedUser && activeChats[selectedUser] ? (
          <>
            <div style={{ 
              borderBottom: "1px solid #ddd", 
              padding: "20px",
              backgroundColor: "#f8f9fa",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center"
            }}>
              <div>
                <h4 style={{ margin: 0, color: "#333" }}>
                  Chat with {activeChats[selectedUser].name}
                </h4>
                <small style={{ color: "#666" }}>
                  User ID: {selectedUser} • {activeChats[selectedUser].messages?.length || 0} messages
                </small>
              </div>
              <button
                onClick={() => endChat(selectedUser)}
                style={{
                  backgroundColor: "#dc3545",
                  color: "white",
                  border: "none",
                  padding: "8px 16px",
                  borderRadius: "6px",
                  cursor: "pointer",
                  fontSize: "14px"
                }}
              >
                End Chat
              </button>
            </div>

            <div style={{ 
              flex: 1, 
              overflowY: "auto", 
              padding: "20px",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              background: "linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%)"
            }}>
              {activeChats[selectedUser].messages && activeChats[selectedUser].messages.length > 0 ? (
                activeChats[selectedUser].messages.map((msg, index) => (
                  <div
                    key={index}
                    style={{
                      display: "flex",
                      justifyContent: msg.sender === "agent" ? "flex-end" : "flex-start",
                      marginBottom: "10px"
                    }}
                  >
                    <div
                      style={{
                        maxWidth: "70%",
                        padding: "12px 16px",
                        borderRadius: "18px",
                        backgroundColor: msg.sender === "agent" ? "#007bff" : "#ffffff",
                        color: msg.sender === "agent" ? "white" : "#333",
                        boxShadow: "0 2px 5px rgba(0,0,0,0.1)",
                        position: "relative",
                        border: msg.sender === "user" ? "1px solid #e0e0e0" : "none"
                      }}
                    >
                      <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                        {msg.text}
                      </div>
                      <div style={{
                        fontSize: "11px",
                        opacity: 0.7,
                        marginTop: "4px",
                        textAlign: msg.sender === "agent" ? "right" : "left"
                      }}>
                        {formatTime(msg.timestamp)} • {msg.sender}
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div style={{ 
                  textAlign: "center", 
                  color: "#666", 
                  marginTop: "50px" 
                }}>
                  <p>No messages yet. Start the conversation!</p>
                </div>
              )}
            </div>

            <div style={{ 
              padding: "20px", 
              borderTop: "1px solid #ddd",
              backgroundColor: "#f8f9fa"
            }}>
              <div style={{ display: "flex", gap: "10px", alignItems: "flex-end" }}>
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Type your reply..."
                  style={{ 
                    flex: 1, 
                    padding: "12px",
                    borderRadius: "8px",
                    border: "1px solid #ddd",
                    outline: "none",
                    resize: "none",
                    fontSize: "14px",
                    minHeight: "60px",
                    fontFamily: "inherit",
                    lineHeight: "1.4"
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendReply();
                    }
                  }}
                />
                <button 
                  onClick={sendReply}
                  disabled={!replyText.trim()}
                  style={{
                    padding: "12px 24px",
                    backgroundColor: replyText.trim() ? "#007bff" : "#ccc",
                    color: "white",
                    border: "none",
                    borderRadius: "8px",
                    cursor: replyText.trim() ? "pointer" : "not-allowed",
                    fontSize: "14px",
                    fontWeight: "bold",
                    height: "60px"
                  }}
                >
                  Send
                </button>
              </div>
            </div>
          </>
        ) : (
          <div style={{ 
            textAlign: "center", 
            marginTop: "100px", 
            color: "#666" 
          }}>
            <h3>Select a user to start chatting</h3>
            <p>Claim a user from the waiting queue or select an active chat</p>
            <div style={{ marginTop: "20px", fontSize: "14px", color: "#888" }}>
              <p><strong>Queue Status:</strong> {waitingQueue.length} users waiting</p>
              <p><strong>Active Chats:</strong> {Object.keys(activeChats).length}</p>
              <p><strong>Status:</strong> <span style={{color: '#28a745'}}>Connected to live queue</span></p>
            </div>
          </div>
        )}
      </div>

      {/* Add CSS for pulse animation */}
      <style>{`
        @keyframes pulse {
          0% { opacity: 1; }
          50% { opacity: 0.5; }
          100% { opacity: 1; }
        }
      `}</style>
    </div>
  );
}

export default AgentPanel;