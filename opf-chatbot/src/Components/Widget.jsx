import { useState, useEffect } from "react";
import ChatScreen from "../Pages/ChatScreen";
import FormPage from "../Pages/FormPage";

function ChatWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const handleFormSubmit = () => setShowChat(true);

  // Detect mobile screen
  useEffect(() => {
    const checkScreenSize = () => setIsMobile(window.innerWidth <= 768);
    checkScreenSize();
    window.addEventListener("resize", checkScreenSize);
    return () => window.removeEventListener("resize", checkScreenSize);
  }, []);

  // Chat Box Style
  const chatBoxStyle = {
    position: "fixed",
    bottom: isMobile ? "60px" : "80px",
    left: isMobile ? "50%" : "70px",
    transform: isMobile ? "translateX(-50%)" : "none",
    width: isMobile ? "95%" : "420px",
    height: isMobile ? "85vh" : "88vh",
    backgroundColor: "white",
    borderRadius: "12px",
    boxShadow: "0 4px 25px rgba(0,0,0,0.25)",
    overflow: "hidden",
    zIndex: 9998,
    display: isOpen ? "flex" : "none",
    flexDirection: "column",
    transition: "all 0.3s ease-in-out",
  };

  // Floating Chat Icon (now always visible)
  const chatIconStyle = {
    position: "fixed",
    bottom: "20px",
    left: "20px",
    width: "50px",
    height: "50px",
    borderRadius: "50%",
    backgroundColor: "#1B422F",
    color: "white",
    display: "flex", // always visible now
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
    fontSize: "26px",
    zIndex: 9999, // raised above chat box
  };

  return (
    <>
      {/* Floating Chat Icon — always visible */}
      <div className="chaty" onClick={() => setIsOpen(!isOpen)} style={chatIconStyle}>
        <i className="fa-brands fa-telegram" style={{ color: "white", fontSize: "45px" }}></i>
      </div>

      {/* Chat Box */}
      <div style={chatBoxStyle}>
        {/* Header */}
        <div
          className="animated-header"
          style={{
            backgroundColor: "#1d5a3cff",
            color: "white",
            padding: "14px 16px",
            position: "sticky",
            top: 0,
            zIndex: 2,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
          }}
        >
          {/* Left: Logo */}
          <img
            src="/opf icon.png"
            alt="OPF Logo"
            style={{
              width: "38px",
              height: "38px",
              borderRadius: "50%",
              objectFit: "contain",
            }}
          />

          {/* Center: Title */}
          <span
            style={{
              flexGrow: 1,
              textAlign: "center",
              fontSize: "16px",
              fontWeight: "bold",
              position: "absolute",
              left: "50%",
              transform: "translateX(-50%)",
            }}
          >
            Welcome to OPF Chatbot
          </span>

          {/* Right: Close Button */}
          <button
            onClick={() => {
              setIsOpen(false);
              setShowChat(false);
            }}
            style={{
              background: "transparent",
              border: "none",
              color: "white",
              fontSize: "20px",
              cursor: "pointer",
            }}
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        {/* Content */}
        <div
          className="chat-widget-scroll-container"
          style={{
            flex: 1,
            overflowY: "auto",
            background: "linear-gradient(to top,#fff8f0)",
            scrollBehavior: "smooth",
          }}
        >
          {!showChat ? <FormPage onSubmit={handleFormSubmit} /> : <ChatScreen />}
        </div>
      </div>
    </>
  );
}

export default ChatWidget;
