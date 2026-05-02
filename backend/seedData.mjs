// seedData.js
import mysql from "mysql2/promise";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import readline from "readline";

dotenv.config();

const __dirname = path.resolve();

// 🧠 Simple confirmation prompt
const askConfirmation = async (question) => {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim().toLowerCase());
    });
  });
};

// 🚀 Main seeding logic
const seed = async () => {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "opf_chatbot",
  });

  console.log("🌱 Starting full data reset and import...");

  // 🧠 1️⃣ Ensure `sort_order` column exists
  await connection.execute(`
    ALTER TABLE categories 
    ADD COLUMN IF NOT EXISTS sort_order INT DEFAULT 0;
  `);

  // ⚠️ 2️⃣ Ask for confirmation before deleting
  const answer = await askConfirmation(
    "\n⚠️  This will DELETE ALL data from `categories` and `faqs`. Continue? (yes/no): "
  );

  if (answer !== "yes") {
    console.log("❌ Operation cancelled by user. No data was deleted.");
    process.exit(0);
  }

  // 🧹 3️⃣ Clear existing data
  console.log("🗑️ Deleting all existing FAQs and Categories...");
  await connection.execute("SET FOREIGN_KEY_CHECKS = 0;");
  await connection.execute("TRUNCATE TABLE faqs;");
  await connection.execute("TRUNCATE TABLE categories;");
  await connection.execute("SET FOREIGN_KEY_CHECKS = 1;");
  console.log("✅ Database cleared successfully.");

  // 🧠 4️⃣ Define your desired category order
  const categoryOrder = [
    "Membership",
    "Complaint",
    "Health Services",
    "Discount Program",
    "Airport",
    "forign Employment Dues",
    "financial",
    "Airport F A Q S",
  ];

  // 🧠 5️⃣ Load and seed data
  const dataFolder = path.join(__dirname, "src", "Data");
  const jsFiles = fs
    .readdirSync(dataFolder)
    .filter((file) => file.endsWith(".js") || file.endsWith(".mjs"));

  for (const file of jsFiles) {
    const filePath = path.join(dataFolder, file);
    console.log(`📂 Reading file: ${filePath}`);

    const module = await import("file://" + filePath);
    const data = module.default || [];

    const categoryName = file.replace(/\.js|\.mjs/, "").replace(/([A-Z])/g, " $1").trim();

    // 🧮 Assign sort order (default = 999 if not found)
    const sortOrder =
      categoryOrder.findIndex((cat) => cat.toLowerCase() === categoryName.toLowerCase()) + 1 || 999;

    // 🆕 Insert category
    const [result] = await connection.execute(
      "INSERT INTO categories (name, is_visible, sort_order) VALUES (?, 1, ?)",
      [categoryName, sortOrder]
    );
    const categoryId = result.insertId;
    console.log(`🆕 Created category: ${categoryName} (order ${sortOrder})`);

    // 💬 Insert FAQs for this category
    let insertedCount = 0;
    for (const item of data) {
      const question = item.question?.trim();
      const answer = item.answer?.trim();
      if (!question || !answer) continue;

      await connection.execute(
        `INSERT INTO faqs 
          (category_id, faq_type, faq, faq_ans, faq_link, faq_attachment, is_visible, ask_count)
          VALUES (?, ?, ?, ?, ?, ?, 1, 0)`,
        [categoryId, categoryName, question, answer, null, null]
      );
      insertedCount++;
    }

    console.log(`💬 Inserted ${insertedCount} FAQs for category: ${categoryName}`);
  }

  console.log("🎉 Full data seeding complete! Fresh data successfully imported.");
  await connection.end();
};

// 🏁 Run the seeder
seed().catch((err) => {
  console.error("❌ Error during seeding:", err);
  process.exit(1);
});
