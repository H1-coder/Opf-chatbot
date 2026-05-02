const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2");
const http = require("http");
const { Server } = require("socket.io");
const fetch = (...args) => import("node-fetch").then(({ default: fetch }) => fetch(...args));
const bcrypt = require("bcryptjs");

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});
app.use(cors());
app.use(express.json());

// =========================
// 🔹 MySQL Connection
// =========================
const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

// Optional: test pool on startup
db.getConnection((err, connection) => {
  if (err) console.error("❌ MySQL connection failed:", err);
  else {
    console.log("✅ Connected to MySQL Pool");
    connection.release();
  }
});

// =========================
// 🔹 Table Creation
// =========================
db.query(`
  CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100),
    email VARCHAR(100) UNIQUE,
    phone VARCHAR(20),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`);

db.query(`
 CREATE TABLE IF NOT EXISTS chats (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT,
    user_message TEXT,
    bot_reply TEXT,
    sender VARCHAR(20),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )
`);

db.query(`
  CREATE TABLE IF NOT EXISTS categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    sort_order INT DEFAULT 0,
    is_visible BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`);

db.query(`
  CREATE TABLE IF NOT EXISTS faqs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    category_id INT,
    question TEXT,
    answer TEXT,
    faq TEXT,
    faq_ans TEXT,
    is_visible BOOLEAN DEFAULT TRUE,
    ask_count INT DEFAULT 0,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
  )
`);

// =========================
// 🔹 Agent Table
// =========================
db.query(`
  CREATE TABLE IF NOT EXISTS agents (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    online_status BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`);

// Optional: Reset auto-increment on server start
db.query("ALTER TABLE users AUTO_INCREMENT = 1", (err) => {
  if (err) console.error("Error resetting auto-increment:", err);
  else console.log("✅ User ID auto-increment reset to 1");
});

// =========================
// 🔹 Load Predefined Data
// =========================
const dataFilePath = path.join(process.cwd(), "src", "Data", "chatData.json");
let predefinedData = [];
if (fs.existsSync(dataFilePath)) {
  predefinedData = JSON.parse(fs.readFileSync(dataFilePath, "utf8"));
  console.log(`📚 Loaded ${predefinedData.length} predefined FAQs`);
} else {
  console.warn(`⚠️ No predefined data file found at ${dataFilePath}`);
}

// =========================
// 🔹 Socket.IO Data Structures
// =========================
const agentSockets = new Map(); // { agentSessionId: { socket, agentId, agentName } }
const userSockets = new Map(); // { userId: socket }
const userNames = new Map(); // { userId: name }
const userLive = new Map(); // { userId: boolean } - tracks if user is in live chat mode
const waitingQueue = new Map(); // { userId: { name, joinedAt } } - users waiting for agents
const activeChats = new Map(); // { userId: agentSessionId } - currently active chats
const agentSessionToId = new Map(); // { agentSessionId: agentId } - reverse lookup for validation
const chatAssignmentLog = []; // Log of all assignments for debugging

// =========================
// 🔹 Queue Management Functions
// =========================
function broadcastQueueStatus() {
  const queueList = Array.from(waitingQueue.entries()).map(([userId, data]) => ({
    id: userId,
    name: data.name || `User#${userId}`,
    joinedAt: data.joinedAt
  }));

  // Broadcast to ALL connected agents
  agentSockets.forEach((agentData, sessionId) => {
    if (agentData.socket) {
      agentData.socket.emit("queue_status", { 
        users: queueList,
        queueSize: queueList.length
      });
    }
  });

  console.log(`📢 Queue Status: ${queueList.length} users waiting - [${queueList.map(u => u.name).join(', ')}]`);
}

function addUserToQueue(userId, name = null) {
  if (waitingQueue.has(userId)) {
    console.log(`ℹ️ User ${userId} already in queue`);
    return;
  }

  waitingQueue.set(userId, {
    name: name || userNames.get(userId) || `User#${userId}`,
    joinedAt: new Date()
  });

  console.log(`➕ ADDED to queue: User ${userId}. Queue size: ${waitingQueue.size}`);
  broadcastQueueStatus();
}

function removeUserFromQueue(userId) {
  if (waitingQueue.has(userId)) {
    waitingQueue.delete(userId);
    console.log(`➖ REMOVED from queue: User ${userId}. Queue size: ${waitingQueue.size}`);
    broadcastQueueStatus();
  }
}

function assignUserToAgent(userId, agentSessionId) {
  const agentData = agentSockets.get(agentSessionId);
  if (!agentData) {
    console.log(`⚠️ Agent session ${agentSessionId} not found in agentSockets`);
    console.log(`   Available sessions:`, Array.from(agentSockets.keys()));
    return false;
  }

  // Remove from waiting queue and add to active chats
  removeUserFromQueue(userId);
  activeChats.set(userId, agentSessionId);
  agentSessionToId.set(agentSessionId, agentData.agentId);
  
  // Log assignment for debugging
  chatAssignmentLog.push({
    timestamp: new Date().toISOString(),
    userId,
    agentId: agentData.agentId,
    agentName: agentData.agentName,
    agentSessionId,
    socketId: agentData.socket.id,
    action: "ASSIGNED"
  });

  console.log(`✅ SUCCESS: Agent ${agentData.agentName} (${agentData.agentId}) claimed User ${userId}`);
  console.log(`   - Session ID: ${agentSessionId}`);
  console.log(`   - Socket ID: ${agentData.socket.id}`);
  console.log(`   - New Active Chats:`, Array.from(activeChats.entries()));
  console.log(`   - Assignment Log Size: ${chatAssignmentLog.length}`);

  // Notify the claiming agent
  agentData.socket.emit("user_claimed", {
    userId,
    name: userNames.get(userId) || waitingQueue.get(userId)?.name || null
  });

  // Notify user that they are connected to an agent
  const userSocket = userSockets.get(userId);
  if (userSocket) {
    userSocket.emit("connected_to_agent", {
      agentName: agentData.agentName
    });
  }

  return true;
}

// =========================
// 🔹 User Registration
// =========================
app.post("/api/register", (req, res) => {
  const { name, email, phone } = req.body;
  if (!name || !email || !phone) return res.status(400).json({ error: "All fields required" });

  db.query("SELECT * FROM users WHERE email = ?", [email], (err, results) => {
    if (err) return res.status(500).json({ error: err });

    if (results.length > 0) {
      db.query("UPDATE users SET name=?, phone=? WHERE email=?", [name, phone, email], (err2) => {
        if (err2) return res.status(500).json({ error: err2 });
        res.json({ userId: results[0].id, message: "User updated" });
      });
    } else {
      db.query("INSERT INTO users (name,email,phone) VALUES (?,?,?)", [name, email, phone], (err2, result) => {
        if (err2) return res.status(500).json({ error: err2 });
        res.json({ userId: result.insertId, message: "User created" });
      });
    }
  });
});

// =========================
// 🔹 Save Chat
// =========================
app.post("/api/saveChat", (req, res) => {
  const { userId, user_message, bot_message, bot_reply } = req.body;
  const finalBotReply = bot_message || bot_reply || null;

  if (!userId) return res.status(400).json({ error: "userId required" });
  if (!user_message && !bot_message) return res.status(400).json({ error: "Nothing to save" });

  const sql = `
    INSERT INTO chats (user_id, user_message, bot_reply, sender)
    VALUES (?, ?, ?, ?)
  `;
  const values = [userId, user_message || null, finalBotReply || null, "bot"];

  db.query(sql, values, (err) => {
    if (err) {
      console.error("💥 DB Error in saveChat:", err);
      return res.status(500).json({ error: "Database error" });
    }
    res.json({ success: true });
  });
});

// =========================
// 🔹 Get User Chats
// =========================
app.get("/api/getChats/:userId", (req, res) => {
  db.query("SELECT * FROM chats WHERE user_id=? ORDER BY created_at ASC", [req.params.userId], (err, results) => {
    if (err) return res.status(500).json({ error: "Database error" });
    const formatted = results.map((c) =>
      c.user_message ? { sender: "user", text: c.user_message } : { sender: "bot", text: c.bot_reply }
    );
    res.json(formatted);
  });
});

// =========================
// 🔹 Increment FAQ Ask Count
// =========================
app.post("/api/faq/:id/increment", (req, res) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ error: "FAQ ID required" });

  db.query("UPDATE faqs SET ask_count = ask_count + 1 WHERE id = ?", [id], (err, result) => {
    if (err) return res.status(500).json({ error: "Database error" });
    if (result.affectedRows === 0) return res.status(404).json({ error: "FAQ not found" });
    res.json({ success: true });
  });
});

// =========================
// 🔹 Chat Route (Fuzzy + AI + DB + JSON)
// =========================
let lastWorkingKey = "primary";

app.post("/api/chat", async (req, res) => {
  try {
    const { message, userId } = req.body;
    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Invalid message format" });
    }
    if (!userId) return res.status(400).json({ error: "userId required" });

    const lower = message.toLowerCase().trim();

    // 1️⃣ Greetings
    const greetings = ["hi", "hello", "hey", "salam", "assalam", "good morning", "good evening"];
    if (greetings.some((g) => lower.startsWith(g))) {
      const greetingReply = "👋 Hello! Welcome to the OPF Support Assistant. How can I help you today?";
      db.query("INSERT INTO chats (user_id, user_message, bot_reply, sender) VALUES (?, ?, ?, ?)", [
        userId,
        message,
        greetingReply || null,
        "bot",
      ]);

      return res.json({ reply: greetingReply });
    }

    // 2️⃣ Similarity helper
    function similarity(a, b) {
      const matrix = Array.from({ length: b.length + 1 }, (_, i) => [i]);
      for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
      for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
          if (b.charAt(i - 1) === a.charAt(j - 1)) matrix[i][j] = matrix[i - 1][j - 1];
          else matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
        }
      }
      const distance = matrix[b.length][a.length];
      const maxLen = Math.max(a.length, b.length);
      return 1 - distance / maxLen;
    }

    // 3️⃣ Fuzzy search in DB + predefined JSON
    db.query("SELECT id, faq, faq_ans, question, answer FROM faqs WHERE is_visible = TRUE", async (err, faqs) => {
      if (err) return res.status(500).json({ error: "Database error" });

      let bestMatch = { score: 0, answer: null };

      // 🔹 DB FAQs
      for (const f of faqs) {
        if (!f.faq) continue;
        const score = similarity(lower, f.faq.toLowerCase());
        if (score > bestMatch.score) bestMatch = { score, answer: f.faq_ans };
      }

      // 🔹 Predefined JSON
      for (const item of predefinedData) {
        if (!item.question) continue;
        const score = similarity(lower, item.question.toLowerCase());
        if (score > bestMatch.score) bestMatch = { score, answer: item.answer };
      }

      // ✅ Similar match threshold
      if (bestMatch.score >= 0.45 && bestMatch.answer) {
        const reply = bestMatch.answer;
        db.query("INSERT INTO chats (user_id, user_message, bot_reply, sender) VALUES (?, ?, ?, ?)", [
          userId,
          message,
          reply || null,
          "bot",
        ]);

        return res.json({ reply });
      }

      // 4️⃣ Helpline Detection
      if (/helpline|contact|phone|whatsapp|complaint|call/i.test(lower)) {
        const contactReply = `
📞 **OPF Helpline & Complaint Info**

- 📱 Helpline: 0301-6572195  
- 📱 Secondary Helpline: 0306-0329901  
- ☎️ Complaint Cell: +92-51-111-040040  
- 🌐 Website: [https://opf.org.pk](https://opf.org.pk)  
- 💬 Complaint Cell: [https://opf.org.pk/service/complaint-cell/]
        `;
        db.query("INSERT INTO chats (user_id, user_message, bot_reply, sender) VALUES (?, ?, ?, ?)", [
          userId,
          message,
          contactReply,
          "bot",
        ]);
        return res.json({ reply: contactReply });
      }

      // 5️⃣ AI fallback with smart key rotation memory
      const prompt = `
You are the official chatbot assistant for the Overseas Pakistanis Foundation (OPF).
Base your answers strictly on verified OPF website content.

Relevant sources:
- Home: https://opf.org.pk/
- Complaint Cell: https://opf.org.pk/service/complaint-cell/
- Financial Aid: https://opf.org.pk/service/financial-aid/
- Foreign Employment Dues: https://opf.org.pk/service/foreign-employement-dues-compensation/
- Airport Facilitation: https://opf.org.pk/service/airport-facilitation/
- Discount Program: https://opf.org.pk/service/discount-program/
- Membership: https://opf.org.pk/membership-opf/
- Housing: https://opf.org.pk/housing-opf/
- Ambulance Services: https://opf.org.pk/service/ambulance-service/
- Educational institutes: https://opf.org.pk/opf-educational-institutions/

User question: "${message}"
If user asks for helpline, provide:
- 0301-6572195
- 0306-0329901
- Always give a suggestion after reply complete
      `;

      async function fetchAIResponse(apiKey, label) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 20000);

        try {
          const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: "openai/gpt-4o-mini",
              messages: [
                {
                  role: "system",
                  content: "You are OPF Chat Assistant. Provide accurate answers using OPF website information only.",
                },
                { role: "user", content: prompt },
              ],
              max_tokens: 600,
              temperature: 0.4,
            }),
            signal: controller.signal,
          });

          clearTimeout(timeout);
          const data = await response.json();
          if (!response.ok || !data?.choices?.length) throw new Error("API limit or invalid key");

          console.log(`✅ ${label} succeeded`);
          return data.choices[0].message.content;
        } catch (error) {
          console.warn(`⚠️ ${label} failed: ${error.message}`);
          throw error;
        }
      }

      try {
        let aiReply;
        const keys = {
          primary: { key: process.env.OPENROUTER_API_KEY_1, label: "Primary Key" },
          secondary: { key: process.env.OPENROUTER_API_KEY_2, label: "Secondary Key" },
        };

        const firstTry = lastWorkingKey === "primary" ? keys.primary : keys.secondary;
        const secondTry = lastWorkingKey === "primary" ? keys.secondary : keys.primary;

        try {
          aiReply = await fetchAIResponse(firstTry.key, firstTry.label);
          lastWorkingKey = firstTry === keys.primary ? "primary" : "secondary";
        } catch (err1) {
          console.warn(`🔄 ${firstTry.label} failed, switching...`);
          aiReply = await fetchAIResponse(secondTry.key, secondTry.label);
          lastWorkingKey = secondTry === keys.primary ? "primary" : "secondary";
        }

        db.query("INSERT INTO chats (user_id, user_message, bot_reply, sender) VALUES (?, ?, ?, ?)", [
          userId,
          message,
          aiReply || null,
          "bot",
        ]);
        return res.json({ reply: aiReply });
      } catch (aiErr) {
        console.error("💥 Both keys failed:", aiErr.message);
        const fallbackReply =
          "⚠️ The AI service is temporarily unavailable. Please try again later or contact our helpline:\n\n📞 0301-6572195\n📞 0306-0329901";
        db.query("INSERT INTO chats (user_id, user_message, bot_reply, sender) VALUES (?, ?, ?, ?)", [
          userId,
          message,
          fallbackReply || null,
          "bot",
        ]);

        return res.json({ reply: fallbackReply });
      }
    });
  } catch (error) {
    console.error("💥 General Chat error:", error);
    res.status(500).json({ error: "Server error" });
  }
});

// =========================
// 🔹 Agent Registration
// =========================
app.post("/api/agent/register", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: "All fields required" });

  const hashed = await bcrypt.hash(password, 10);
  db.query("INSERT INTO agents (name, email, password) VALUES (?, ?, ?)", [name, email, hashed], (err, result) => {
    if (err) return res.status(500).json({ error: "DB error" });
    res.json({ success: true, agentId: result.insertId });
  });
});

// =========================
// 🔹 Agent Login
// =========================
app.post("/api/agent/login", (req, res) => {
  const { email, password } = req.body;
  db.query("SELECT * FROM agents WHERE email=?", [email], async (err, results) => {
    if (err) return res.status(500).json({ error: "Database error" });
    if (results.length === 0) return res.status(401).json({ error: "Agent not found" });

    const agent = results[0];
    const match = await bcrypt.compare(password, agent.password);
    if (!match) return res.status(401).json({ error: "Invalid password" });

    db.query("UPDATE agents SET online_status=TRUE WHERE id=?", [agent.id]);
    res.json({ success: true, agentId: agent.id, name: agent.name });
  });
});

// =========================
// 🔹 DEBUG: Monitor Live Chat State
// =========================
app.get("/api/debug/chat-state", (req, res) => {
  const state = {
    timestamp: new Date().toISOString(),
    agentCount: agentSockets.size,
    activeChatsCount: activeChats.size,
    waitingQueueCount: waitingQueue.size,
    agents: Array.from(agentSockets.entries()).map(([sessionId, agentData]) => ({
      sessionId: sessionId.substring(0, 20),
      agentId: agentData.agentId,
      agentName: agentData.agentName,
      socketId: agentData.socket?.id?.substring(0, 12),
      connected: agentData.socket?.connected
    })),
    activeChats: Array.from(activeChats.entries()).map(([userId, agentSessionId]) => ({
      userId,
      agentSessionId: agentSessionId.substring(0, 20),
      agentExists: agentSockets.has(agentSessionId)
    })),
    waitingUsers: Array.from(waitingQueue.keys()),
    recentAssignments: chatAssignmentLog.slice(-10).map(log => ({
      ...log,
      agentSessionId: log.agentSessionId?.substring(0, 20)
    }))
  };
  res.json(state);
});

// =========================
// 🔹 Socket.IO Implementation
// =========================
io.on("connection", (socket) => {
  console.log("⚡ New socket connected:", socket.id);

  // 🟢 Agent joins after login
  socket.on("agent_connected", (data) => {
    const { agentId, sessionId, agentName } = data;
    
    if (!agentId || !sessionId) {
      console.error("Missing agentId or sessionId in agent_connected");
      return;
    }

    // Store agent with session ID
    agentSockets.set(sessionId, {
      socket: socket,
      agentId: agentId,
      agentName: agentName,
      connectedAt: new Date()
    });
    
    console.log(`\n🟢 AGENT CONNECTED`);
    console.log(`   - Agent: ${agentName} (ID: ${agentId})`);
    console.log(`   - Session ID: ${sessionId}`);
    console.log(`   - Socket ID: ${socket.id}`);
    console.log(`   - Total agents online: ${agentSockets.size}`);
    console.log(`   - All sessions:`, Array.from(agentSockets.keys()));

    // Notify ALL clients that an agent is online
    io.emit("agent_status", { online: true });

    // Send current queue status to this agent
    broadcastQueueStatus();
  });

  // 🔵 User joins
  socket.on("user_connected", (data) => {
    let userId = data;
    let name = null;
    if (data && typeof data === "object") {
      userId = data.userId;
      name = data.name || null;
    }

    if (!userId) return;
    userSockets.set(userId, socket);
    if (name) userNames.set(userId, name);
    console.log(`👤 User ${userId} connected${name ? ` (${name})` : ""}`);

    // Inform this user whether any agent is currently online
    const anyAgentOnline = agentSockets.size > 0;
    socket.emit("agent_status", { online: anyAgentOnline });
  });

  // 🔹 User starts live chat explicitly
  socket.on("start_live", (userId) => {
    if (!userId) return;
    
    // Check if user is already in active chat
    if (activeChats.has(userId)) {
      console.log(`ℹ️ User ${userId} is already in active chat`);
      return;
    }

    userLive.set(userId, true);
    console.log(`🔔 User ${userId} started live chat`);
    
    // Add user to waiting queue so ALL agents can see them
    addUserToQueue(userId, userNames.get(userId));
  });

  // 🔹 User stops live chat
  socket.on("stop_live", (userId) => {
    if (!userId) return;
    
    userLive.delete(userId);
    removeUserFromQueue(userId);
    
    // Remove from active chats and notify agent
    const assignedAgentSessionId = activeChats.get(userId);
    if (assignedAgentSessionId) {
      const agentData = agentSockets.get(assignedAgentSessionId);
      if (agentData && agentData.socket) {
        agentData.socket.emit("user_disconnected", { userId });
      }
      activeChats.delete(userId);
    }

    console.log(`🔕 User ${userId} stopped live chat`);
  });

  // 🟠 User sends message
  socket.on("user_to_agent", (data) => {
    const { userId, text, name } = data;
    
    // Store name if provided
    if (name) userNames.set(userId, name);

    // Save user message to database
    db.query(
      "INSERT INTO chats (user_id, user_message, sender) VALUES (?, ?, ?)",
      [userId, text, "user"],
      (err) => err && console.error("DB insert user message:", err)
    );

    const assignedAgentSessionId = activeChats.get(userId);
    
    // DEBUG: Log the entire state when user sends message
    console.log(`\n📨 USER MESSAGE RECEIVED - User ${userId}`);
    console.log(`   - Text: "${text}"`);
    console.log(`   - Assigned Agent Session: ${assignedAgentSessionId}`);
    console.log(`   - Active Chats Map:`, Array.from(activeChats.entries()));
    console.log(`   - Agent Sockets Map Keys:`, Array.from(agentSockets.keys()));
    
    // If user has an assigned agent, forward message to that specific agent
    if (assignedAgentSessionId) {
      const agentData = agentSockets.get(assignedAgentSessionId);
      
      console.log(`   - Looking up agent session ${assignedAgentSessionId}`);
      console.log(`   - Agent Data found: ${!!agentData}`);
      if (agentData) {
        console.log(`   - Agent Name: ${agentData.agentName} (ID: ${agentData.agentId})`);
        console.log(`   - Socket ID: ${agentData.socket?.id}`);
        console.log(`   - Socket connected: ${agentData.socket?.connected}`);
      }
      
      // CRITICAL: Validate socket is still connected and belongs to correct agent
      if (agentData && agentData.socket && agentData.socket.connected) {
        // Double-check: verify agent session is still in agentSockets (not stale)
        const verifyAgentData = agentSockets.get(assignedAgentSessionId);
        if (verifyAgentData && verifyAgentData.socket === agentData.socket) {
          console.log(`   ✅ VERIFIED: Forwarding message to Agent ${agentData.agentName} (${agentData.agentId})`);
          agentData.socket.emit("new_user_message", { 
            userId, 
            text, 
            name: userNames.get(userId) || name || null 
          });
          
          // Log successful routing
          chatAssignmentLog.push({
            timestamp: new Date().toISOString(),
            userId,
            agentId: agentData.agentId,
            agentSessionId: assignedAgentSessionId,
            action: "MESSAGE_ROUTED",
            text: text.substring(0, 50)
          });
        } else {
          console.log(`   ❌ STALE REFERENCE: Agent session in activeChats but socket mismatch`);
          activeChats.delete(userId);
          if (userLive.get(userId)) {
            addUserToQueue(userId, userNames.get(userId));
          }
        }
      } else {
        console.log(`   ❌ ROUTING FAILED: Agent socket invalid or disconnected`);
        console.log(`   - Socket exists: ${!!agentData?.socket}`);
        console.log(`   - Socket connected: ${agentData?.socket?.connected}`);
        
        // If agent socket is dead, remove mapping and re-queue user
        if (assignedAgentSessionId && agentData && !agentData.socket?.connected) {
          console.log(`   - Removing stale agent session ${assignedAgentSessionId}`);
          activeChats.delete(userId);
          agentSockets.delete(assignedAgentSessionId);
          
          // Re-add user to queue
          if (userLive.get(userId)) {
            addUserToQueue(userId, userNames.get(userId));
          }
        }
      }
      return;
    }

    // If user is in live chat but not assigned, ensure they are in queue
    if (userLive.get(userId) && !assignedAgentSessionId) {
      if (!waitingQueue.has(userId)) {
        addUserToQueue(userId, userNames.get(userId));
      }
      console.log(`📩 User ${userId} message queued for assignment`);
    }
  });

  // 🔵 Agent claims a user from waiting queue
  socket.on("claim_user", (data) => {
    const { userId, agentSessionId } = data;
    if (!userId || !agentSessionId) {
      console.error("❌ claim_user: Missing userId or agentSessionId");
      return;
    }

    console.log(`\n🔄 CLAIM REQUEST - Agent Session ${agentSessionId} claiming User ${userId}`);
    console.log(`   - Current Active Chats:`, Array.from(activeChats.entries()));
    console.log(`   - Waiting Queue:`, Array.from(waitingQueue.keys()));
    console.log(`   - Agent Sockets Available:`, Array.from(agentSockets.keys()));

    // Check if user is in waiting queue
    if (!waitingQueue.has(userId)) {
      console.log(`⚠️ User ${userId} not in waiting queue (already claimed or offline)`);
      
      // Notify the agent that claim failed
      const agentData = agentSockets.get(agentSessionId);
      if (agentData && agentData.socket) {
        agentData.socket.emit("claim_failed", { 
          userId, 
          reason: "User already claimed or offline" 
        });
      }
      return;
    }

    // Check if user is already assigned to another agent
    if (activeChats.has(userId)) {
      console.log(`⚠️ User ${userId} already assigned to another agent`);
      
      const agentData = agentSockets.get(agentSessionId);
      if (agentData && agentData.socket) {
        agentData.socket.emit("claim_failed", { 
          userId, 
          reason: "User already assigned to another agent" 
        });
      }
      return;
    }

    console.log(`🔄 Agent trying to claim user ${userId}...`);
    
    // Assign user to this agent
    const success = assignUserToAgent(userId, agentSessionId);
    
    if (!success) {
      const agentData = agentSockets.get(agentSessionId);
      if (agentData && agentData.socket) {
        agentData.socket.emit("claim_failed", { 
          userId, 
          reason: "Assignment failed" 
        });
      }
    }
  });

  // 🔵 Agent replies to user
  socket.on("agent_to_user", (data) => {
    const { userId, text, agentSessionId } = data;
    
    // CRITICAL: Validate that this agent actually owns this user
    const assignedAgentSessionId = activeChats.get(userId);
    
    console.log(`\n📤 AGENT REPLY RECEIVED`);
    console.log(`   - From Agent Session: ${agentSessionId}`);
    console.log(`   - For User: ${userId}`);
    console.log(`   - Assigned Agent Session: ${assignedAgentSessionId}`);
    console.log(`   - Match: ${agentSessionId === assignedAgentSessionId}`);
    
    // Prevent agent from replying to users they don't own
    if (assignedAgentSessionId !== agentSessionId) {
      console.log(`   ❌ SECURITY: Agent session ${agentSessionId} tried to reply to user ${userId} assigned to ${assignedAgentSessionId}`);
      socket.emit("reply_failed", { 
        userId, 
        reason: "You are not assigned to this user" 
      });
      return;
    }
    
    const userSocket = userSockets.get(userId);
    
    if (userSocket && userSocket.connected) {
      console.log(`   ✅ Sending reply to User ${userId}`);
      userSocket.emit("agent_reply", { text });
      
      const agentData = agentSockets.get(agentSessionId);
      console.log(`   - Agent: ${agentData?.agentName} (ID: ${agentData?.agentId})`);
    } else {
      console.log(`   ❌ User ${userId} socket not found or disconnected`);
    }

    // Save agent reply to database
    db.query(
      "INSERT INTO chats (user_id, bot_reply, sender) VALUES (?, ?, ?)",
      [userId, text, "agent"],
      (err) => err && console.error("DB insert agent reply:", err)
    );
  });

  // 🔹 Agent ends chat with user
  socket.on("end_chat", (data) => {
    const { userId, agentSessionId } = data;
    
    if (activeChats.has(userId)) {
      activeChats.delete(userId);
      console.log(`🔚 Agent ended chat with user ${userId}`);
      
      // If user is still in live mode, put them back in queue
      if (userLive.get(userId)) {
        addUserToQueue(userId, userNames.get(userId));
        console.log(`🔄 User ${userId} returned to queue after chat ended`);
      }
    }
  });

  // 🔴 Handle disconnects
  socket.on("disconnect", (reason) => {
    console.log(`🔴 Socket disconnected: ${socket.id}, reason: ${reason}`);

    // Handle agent disconnect
    for (const [sessionId, agentData] of agentSockets) {
      if (agentData.socket === socket) {
        agentSockets.delete(sessionId);
        console.log(`🔴 Agent ${agentData.agentId} (${agentData.agentName}) disconnected`);
        
        // Update online status in database
        db.query("UPDATE agents SET online_status=FALSE WHERE id=?", [agentData.agentId]);
        
        // Remove all users assigned to this agent session and put them back in queue
        for (const [userId, assignedSessionId] of activeChats) {
          if (assignedSessionId === sessionId) {
            activeChats.delete(userId);
            if (userLive.get(userId)) {
              addUserToQueue(userId, userNames.get(userId));
              console.log(`🔄 User ${userId} returned to queue due to agent disconnect`);
            }
          }
        }
        
        broadcastQueueStatus();
        break;
      }
    }

    // Handle user disconnect
    for (const [userId, s] of userSockets) {
      if (s === socket) {
        userSockets.delete(userId);
        console.log(`🔴 User ${userId} disconnected`);
        
        // Remove from active chats and queue
        const assignedAgentSessionId = activeChats.get(userId);
        if (assignedAgentSessionId) {
          const agentData = agentSockets.get(assignedAgentSessionId);
          if (agentData && agentData.socket) {
            agentData.socket.emit("user_disconnected", { userId });
          }
          activeChats.delete(userId);
        }
        removeUserFromQueue(userId);
        userLive.delete(userId);
      }
    }

    // If NO agents online → notify all users
    if (agentSockets.size === 0) {
      io.emit("agent_status", { online: false });
    }
  });
});

// =========================
// ✅ Categories with FAQs
// =========================
app.get("/api/categories", (req, res) => {
  const sql = `
    SELECT 
      c.id AS category_id,
      c.name AS category_name,
      c.sort_order,
      f.id AS faq_id,
      f.faq AS faq,
      f.faq_ans AS faq_ans
    FROM categories c
    LEFT JOIN faqs f ON c.id = f.category_id
    WHERE c.is_visible = TRUE
    ORDER BY c.sort_order ASC, c.id ASC
  `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error("❌ Error fetching categories:", err);
      return res.status(500).json({ error: "Database error" });
    }

    const categoriesMap = {};

    // Group FAQs under their category
    results.forEach((row) => {
      if (!categoriesMap[row.category_id]) {
        categoriesMap[row.category_id] = {
          id: row.category_id,
          category_name: row.category_name,
          sort_order: row.sort_order,
          faqs: [],
        };
      }

      if (row.faq_id) {
        categoriesMap[row.category_id].faqs.push({
          id: row.faq_id,
          faq: row.faq,
          faq_ans: row.faq_ans,
        });
      }
    });

    // ✅ Explicitly sort by sort_order to reflect DB changes instantly
    const sortedCategories = Object.values(categoriesMap).sort((a, b) => {
      if (a.sort_order === null) return 1;
      if (b.sort_order === null) return -1;
      return a.sort_order - b.sort_order;
    });

    res.json(sortedCategories);
  });
});

// =========================
// 🔹 Start Server
// =========================
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`🚀 Server running with live chat on http://localhost:${PORT}`));