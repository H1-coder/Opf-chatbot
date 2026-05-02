import { useState } from "react";
import "react-phone-input-2/lib/style.css";
import PhoneInput from "react-phone-input-2";

function FormPage({ onSubmit }) {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
  });

  const [loading, setLoading] = useState(false);

  // Handle text fields
  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  // Handle phone input
  const handlePhoneChange = (value) => {
    setFormData({ ...formData, phone: value });
  };

  // ✅ Updated Submit Form — registers user & stores userId
  const handleSubmit = async (e) => {
    e.preventDefault();
    const { name, email, phone } = formData;

    if (name && email && phone) {
      try {
        setLoading(true);

        const res = await fetch("http://localhost:5000/api/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(formData),
        });

        const data = await res.json();

        if (data.userId) {
          sessionStorage.setItem("userId", data.userId); // ✅ Use sessionStorage (per-tab)
          sessionStorage.setItem("userName", name); // ✅ Use sessionStorage (per-tab)
          onSubmit(); // move to chat screen
        } else {
          alert("Failed to register user.");
        }
      } catch (error) {
        console.error("Registration error:", error);
        alert("Failed to connect to the server.");
      } finally {
        setLoading(false);
      }
    } else {
      alert("⚠️ Please fill all fields!");
    }
  };

  return (
    <div style={containerStyle}>
      <form onSubmit={handleSubmit} style={{ textAlign: "left" }}>
        {/* Name */}
        <label style={labelStyle}>
          Name <span style={{ color: "red" }}>*</span>
        </label>
        <input
          className="field-one"
          type="text"
          name="name"
          value={formData.name}
          onChange={handleChange}
          style={inputStyle}
        />

        {/* Email */}
        <label style={labelStyle}>
          Email <span style={{ color: "red" }}>*</span>
        </label>
        <input
          className="field-one"
          type="email"
          name="email"
          value={formData.email}
          onChange={handleChange}
          style={inputStyle}
        />

        {/* Phone Input */}
        <label style={labelStyle}>
          Phone Number <span style={{ color: "red" }}>*</span>
        </label>
        <PhoneInput
          country={"pk"}
          value={formData.phone}
          onChange={handlePhoneChange}
          enableSearch={true}
          className="field"
          inputStyle={{
            width: "100%",
            height: "40px",
            borderRadius: "5px",
            border: "1px solid #ccc",
            backgroundColor: "transparent",
            boxShadow: "none",
          }}
          dropdownStyle={{
            maxHeight: "200px",
            overflowY: "auto",
            color: "black",
          }}
        />

        {/* Buttons */}
        <div style={buttonRow}>
          <button
            type="button"
            style={whatsappBtnStyle}
            onClick={() => window.open("https://web.whatsapp.com/send?phone=923060329901&text=", "_blank")}
          >
            Chat on WhatsApp
          </button>

          <button type="submit" style={btnStyle} disabled={loading}>
            {loading ? "Submitting..." : "Submit"}
          </button>
        </div>
      </form>
    </div>
  );
}

// Styles
const containerStyle = {
  padding: "20px",
  borderRadius: "10px",
  width: "100%",
  maxWidth: "420px",
  marginTop: "40px",
  fontFamily: "Arial, sans-serif",
  color: "#fff",
};

const labelStyle = {
  display: "block",
  fontSize: "14px",
  color: "black",
  marginTop: "20px",
  marginBottom: "10px",
};

const inputStyle = {
  width: "100%",
  marginTop: "5px",
  marginBottom: "10px",
  padding: "5px",
  boxShadow: "none",
  fontSize: "14px",
  outline: "none",
};

const buttonRow = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: "10px",
  marginTop: "20px",
};

const whatsappBtnStyle = {
  backgroundColor: "#1d5a3cff",
  color: "white",
  border: "none",
  padding: "8px",
  borderRadius: "5px",
  cursor: "pointer",
  fontSize: "14px",
  flex: 1,
  marginTop: "80px",
};

const btnStyle = {
  backgroundColor: "#1d5a3cff",
  color: "white",
  border: "none",
  padding: "8px",
  borderRadius: "5px",
  cursor: "pointer",
  fontSize: "15px",
  flex: 1,
  marginTop: "80px",
};

export default FormPage;
