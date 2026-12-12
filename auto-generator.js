import fs from "fs";
import path from "path";
import { fileURLToPath } from ""C:\Users\amits\Downloads\30a21107-34b3-4a3b-a9d3-742db129ae5b.pdf"";
import admin from "firebase-admin";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ID = "math-puzz-arena";
const PDF_QUESTIONS_FILE = path.resolve(__dirname, "data/rakesh_yadav_questions.json");

function initFirestore() {
  if (!admin.apps.length) {
    const rawCreds = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!rawCreds) {
      throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.");
    }
    const serviceAccount = JSON.parse(rawCreds);
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      projectId: PROJECT_ID
    });
  }
  return admin.firestore();
}

function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function loadPdfConceptQuestions(defaultDateKey) {
  if (!fs.existsSync(PDF_QUESTIONS_FILE)) {
    console.log("No PDF JSON file found at data/rakesh_yadav_questions.json");
    return [];
  }

  const parsed = JSON.parse(fs.readFileSync(PDF_QUESTIONS_FILE, "utf8"));
  if (!Array.isArray(parsed)) return [];

  return parsed.map((q) => ({
    question: String(q.question || "").trim(),
    options: Array.isArray(q.options) ? q.options.map((opt) => String(opt).trim()) : [],
    correctIndex: Number.isInteger(q.correctIndex) ? q.correctIndex : 0,
    explanation: String(q.explanation || q.solution || "").trim(),
    category: String(q.category || "Percentage").trim(),
    subject: String(q.subject || "Maths").trim(),
    examTag: String(q.examTag || "SSC CGL").trim(),
    classLevel: String(q.classLevel || "").trim(),
    difficulty: ["easy", "medium", "hard"].includes(String(q.difficulty || "").toLowerCase())
      ? String(q.difficulty).toLowerCase()
      : "hard",
    dateKey: String(q.dateKey || defaultDateKey).trim()
  }));
}

// Agar aapke purane generator mein questions banane ka code hai,
// to usse yahan call karke array return karein taaki naye PDF questions ke saath merge ho sake.
async function getOldGeneratedQuestions(dateKey) {
  return [];
}

function isValidQuestion(q) {
  return (
    q &&
    q.question.length > 0 &&
    Array.isArray(q.options) &&
    q.options.length >= 2 &&
    Number.isInteger(q.correctIndex) &&
    q.correctIndex >= 0 &&
    q.correctIndex < q.options.length
  );
}

async function runGenerator() {
  const db = initFirestore();
  const chapterFilter = String(process.env.CHAPTER_NAME || "ALL").trim();
  const todayKey = new Date().toISOString().split("T")[0];

  const existingSnap = await db.collection("questions").get();
  const seenTexts = new Set();
  existingSnap.forEach((doc) => {
    const qText = doc.data()?.question;
    if (qText) seenTexts.add(normalizeText(qText));
  });

  const oldQuestions = await getOldGeneratedQuestions(todayKey);
  const pdfQuestions = loadPdfConceptQuestions(todayKey);

  const combined = [...oldQuestions, ...pdfQuestions].filter((q) => {
    if (!isValidQuestion(q)) return false;
    if (!chapterFilter || chapterFilter.toUpperCase() === "ALL") return true;
    return String(q.category || "").toLowerCase().includes(chapterFilter.toLowerCase());
  });

  let batch = db.batch();
  let batchCount = 0;
  let inserted = 0;
  let skipped = 0;

  for (const item of combined) {
    const key = normalizeText(item.question);
    if (!key || seenTexts.has(key)) {
      skipped++;
      continue;
    }

    seenTexts.add(key);
    const ref = db.collection("questions").doc();
    batch.set(ref, {
      ...item,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

    batchCount++;
    inserted++;

    if (batchCount >= 400) {
      await batch.commit();
      batch = db.batch();
      batchCount = 0;
    }
  }

  if (batchCount > 0) {
    await batch.commit();
  }

  console.log(`Firestore sync complete. Inserted: ${inserted}, Skipped/Duplicates: ${skipped}`);
}

runGenerator().catch((err) => {
  console.error("Generator failed:", err);
  process.exit(1);
});
