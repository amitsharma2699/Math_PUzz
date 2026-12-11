const admin = require("firebase-admin");

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-2.5-flash-lite";
const SERVICE_ACCOUNT_RAW = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

function initFirestore() {
  if (!SERVICE_ACCOUNT_RAW) {
    throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.");
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(SERVICE_ACCOUNT_RAW);
  } catch (err) {
    throw new Error(`Invalid FIREBASE_SERVICE_ACCOUNT_JSON format: ${err.message}`);
  }

  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      projectId: serviceAccount.project_id || "math-puzz-arena"
    });
  }

  const db = admin.firestore();
  console.log(`Initialized Firestore for project: ${serviceAccount.project_id || "math-puzz-arena"}`);
  return db;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestGeminiWithModel(modelName, prompt) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.6
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    const err = new Error(`Gemini API HTTP ${response.status} (${modelName}): ${errText}`);
    err.statusCode = response.status;
    throw err;
  }

  const payload = await response.json();
  const rawJson = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawJson) {
    throw new Error(`Empty response text from Gemini (${modelName}).`);
  }

  return JSON.parse(rawJson);
}

async function callGeminiJson(prompt) {
  if (!GEMINI_API_KEY) {
    throw new Error("Missing GEMINI_API_KEY environment variable.");
  }

  const modelsToTry = [GEMINI_MODEL, FALLBACK_MODEL].filter(Boolean);
  let lastError = null;

  for (const modelName of modelsToTry) {
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        console.log(`Calling Gemini model: ${modelName} (attempt ${attempt})...`);
        return await requestGeminiWithModel(modelName, prompt);
      } catch (err) {
        lastError = err;
        console.warn(`Attempt ${attempt} failed on ${modelName}: ${err.message}`);
        const isRetryable = err.statusCode === 503 || err.statusCode === 429 || err.statusCode >= 500;
        if (!isRetryable || attempt === 4) {
          break;
        }
        await sleep(attempt * 3000);
      }
    }
  }

  throw lastError;
}

function sanitizeQuestions(parsed) {
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.questions) ? parsed.questions : [];

  return list
    .map((item) => {
      const options = Array.isArray(item.options) ? item.options.map((o) => String(o).trim()).filter(Boolean) : [];
      const correctIndex = Number(item.correctIndex);

      if (
        !item.question ||
        options.length !== 4 ||
        !Number.isInteger(correctIndex) ||
        correctIndex < 0 ||
        correctIndex > 3
      ) {
        return null;
      }

      return {
        category: String(item.category || "Mathematics").trim(),
        question: String(item.question).trim(),
        options,
        correctIndex,
        explanation: String(item.explanation || "").trim(),
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      };
    })
    .filter(Boolean);
}

async function main() {
  const db = initFirestore();

  const today = new Date().toISOString().split("T")[0];
  const prompt = `
Generate 12 unique, high-quality multiple-choice quiz questions for Indian students on ${today}.
Mix categories evenly across:
1. Quantitative Aptitude & Math Puzzles
2. NCERT Class 9-12 Mathematics & Science (use valid LaTeX inline formulas wrapped in $...$ where helpful, e.g. $x^2 - 5x + 6 = 0$)
3. India & World General Knowledge / Current Affairs

Return strictly a JSON object with a single key "questions" containing an array of 12 objects.
Each object MUST have exact keys:
- "category": string ("Math Puzzle", "NCERT Math", "NCERT Science", or "General Knowledge")
- "question": string
- "options": array of exactly 4 distinct strings
- "correctIndex": integer (0, 1, 2, or 3)
- "explanation": string (concise step-by-step solution or fact)
`;

  const rawResult = await callGeminiJson(prompt);
  const validQuestions = sanitizeQuestions(rawResult);

  console.log(`Parsed ${validQuestions.length} valid questions from Gemini.`);
  if (validQuestions.length === 0) {
    throw new Error("Gemini returned 0 valid questions after schema validation.");
  }

  const batch = db.batch();
  const collectionRef = db.collection("questions");

  for (const q of validQuestions) {
    const docRef = collectionRef.doc();
    batch.set(docRef, q);
  }

  await batch.commit();
  console.log(`Successfully wrote ${validQuestions.length} documents to Firestore collection 'questions'.`);
}

main().catch((err) => {
  console.error("FATAL ERROR in auto-generator.js:", err);
  process.exit(1);
});
