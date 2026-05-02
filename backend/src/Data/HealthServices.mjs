// src/Data/HealthServices.js
const healthServices = [
  {
    id: 1,
    question: "Am I eligible for discounted rates?",
    answer:
      "Yes. If you are an overseas Pakistani worker or a dependent, you are entitled to a priority status and a reduced fee structure. General patients are also welcome, but standard rates will apply.",
    keywords: ["eligible", "discounted", "rates", "fee", "priority", "overseas", "dependent"],
  },
  {
    id: 2,
    question: "What types of procedures and treatments are offered?",
    answer: `Services commonly include:

• General eye examinations  
• Cataract surgeries  
• Refractive procedures (e.g., LASIK)  
• Consultations and management for:
   - Glaucoma  
   - Dry Eye Syndrome  
   - Diabetic Retinopathy  

Note: For a complete list, please contact the hospital directly.`,
    keywords: ["procedures", "treatments", "services", "eye", "LASIK", "surgeries", "glaucoma"],
  },
  {
    id: 3,
    question: "How can I schedule an appointment or get more information?",
    answer: "You can contact the hospital during working hours (08:00–16:00, Monday to Friday) at 📞 0300-6787640.",
    keywords: ["appointment", "schedule", "information", "contact", "number", "timings"],
  },
  {
    id: 4,
    question: "Are weekend services or emergency visits available?",
    answer:
      "This information is not specified. To confirm weekend hours or emergency protocols, please call the hospital directly.",
    keywords: ["weekend", "emergency", "hours", "services", "hospital"],
  },
  {
    id: 5,
    question: "What should I bring to my appointment?",
    answer:
      "Bring valid identification (especially if you are an overseas Pakistani or a dependent), any relevant medical records or prescriptions, and a summary of your eye-related symptoms or concerns.",
    keywords: ["bring", "appointment", "documents", "id", "records", "prescriptions"],
  },
];

export default healthServices;
