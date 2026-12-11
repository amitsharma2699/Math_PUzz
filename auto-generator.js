import admin from "firebase-admin";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite";
const SERVICE_ACCOUNT_RAW = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

const SUBJECT_OPTIONS = [
  "GK",
  "Maths",
  "Physics",
  "Chemistry",
  "Biology",
  "Current Affairs",
  "UPSC Polity",
  "UPSC History",
  "UPSC Geography",
  "UPSC Economy"
];

const CLASS_OPTIONS = [
  "Class 9",
  "Class 10",
  "Class 11",
  "Class 12",
  "General"
];

const EXAM_OPTIONS = [
  "NCERT",
  "SSC CGL",
  "SSC CHSL",
  "SSC MTS",
  "RRB NTPC",
  "RRB Group D",
  "UPSC"
];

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

function escapeInvalidJsonBackslashes(str) {
  let out = "";
  let inString = false;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];

    if (ch === '"') {
      // Count consecutive preceding backslashes
      let backslashes = 0;
      for (let j = i - 1; j >= 0 && str[j] === "\\"; j--) {
        backslashes++;
      }
      if (backslashes % 2 === 0) {
        inString = !inString;
      }
      out += ch;
      continue;
    }

    if (inString && ch === "\\") {
      const next = str[i + 1] || "";
      const validEscape = ['"', "\\", "/", "b", "f", "n", "r", "t", "u"].includes(next);
      if (!validEscape) {
        out += "\\\\";
        continue;
      }
    }

    if (inString && (ch === "\n" || ch === "\r")) {
      out += ch === "\n" ? "\\n" : "\\r";
      continue;
    }

    out += ch;
  }

  return out;
}

function parseGeminiJsonSafe(rawText) {
  let cleaned = String(rawText || "").trim();
  cleaned = cleaned
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch (_) {
    const fixed = escapeInvalidJsonBackslashes(cleaned);
    return JSON.parse(fixed);
  }
}

async function requestGeminiWithModel(modelName, prompt) {
  const endpoint = `[https://generativelanguage.googleapis.com/v1beta/models/$](https://generativelanguage.googleapis.com/v1beta/models/$){modelName}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.5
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

  return parseGeminiJsonSafe(rawJson);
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

function normalizeSubject(rawSubject, rawCategory = "") {
  const text = `${rawSubject || ""} ${rawCategory || ""}`.toLowerCase();

  if (SUBJECT_OPTIONS.includes(rawSubject)) return rawSubject;
  if (text.includes("math")) return "Maths";
  if (text.includes("phys")) return "Physics";
  if (text.includes("chem")) return "Chemistry";
  if (text.includes("bio")) return "Biology";
  if (text.includes("current")) return "Current Affairs";
  if (text.includes("polity")) return "UPSC Polity";
  if (text.includes("history")) return "UPSC History";
  if (text.includes("geo")) return "UPSC Geography";
  if (text.includes("econ")) return "UPSC Economy";
  return "GK";
}

function normalizeClassLevel(rawClass, subject) {
  const text = String(rawClass || "").toLowerCase();

  if (CLASS_OPTIONS.includes(rawClass)) return rawClass;
  if (text.includes("9")) return "Class 9";
  if (text.includes("10")) return "Class 10";
  if (text.includes("11")) return "Class 11";
  if (text.includes("12")) return "Class 12";

  if (["Maths", "Physics", "Chemistry", "Biology"].includes(subject)) {
    return "Class 10";
  }
  return "General";
}

function normalizeExamTag(rawExam, subject) {
  if (EXAM_OPTIONS.includes(rawExam)) return rawExam;
  if (subject.startsWith("UPSC")) return "UPSC";
  return "NCERT";
}

function sanitizeQuestions(parsed, dateKey) {
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.questions)
    ? parsed.questions
    : [];

  return list
    .map((item) => {
      const options = Array.isArray(item.options)
        ? item.options.map((o) => String(o).trim()).filter(Boolean)
        : [];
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

      const subject = normalizeSubject(item.subject, item.category);
      const classLevel = normalizeClassLevel(item.classLevel, subject);
      const examTag = normalizeExamTag(item.examTag, subject);

      return {
        category: String(item.category || `${classLevel} • ${subject}`).trim(),
        subject,
        classLevel,
        examTag,
        dateKey,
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
Generate 16 unique multiple-choice quiz questions for Indian students and exam aspirants on ${today}.
Distribute questions across:
- Subjects: GK, Maths, Physics, Chemistry, Biology, Current Affairs, UPSC Polity, UPSC History, UPSC Geography, UPSC Economy
- Classes: Class 9, Class 10, Class 11, Class 12, General
- Exams: NCERT, SSC CGL, SSC CHSL, SSC MTS, RRB NTPC, RRB Group D, UPSC

Every question MUST clearly match its "subject" and "classLevel".
Avoid raw backslashes like \\frac or \\sqrt inside strings; use clean plain-text math notation like "x^2 - 5x + 6 = 0", "22/7", "sqrt(144)", "v = u + at", "H2SO4".

Return strictly a JSON object with a single key "questions" containing an array of 16 objects.
Each object MUST have exact keys:
- "subject": exact string from ${JSON.stringify(SUBJECT_OPTIONS)}
- "classLevel": exact string from ${JSON.stringify(CLASS_OPTIONS)}
- "examTag": exact string from ${JSON.stringify(EXAM_OPTIONS)}
- "category": string (e.g. "Class 10 • Physics" or "SSC CGL • GK")
- "question": string
- "options": array of 4 distinct strings
- "correctIndex": integer (0, 1, 2, or 3)
- "explanation": string
`;

  const rawResult = await callGeminiJson(prompt);
  const validQuestions = sanitizeQuestions(rawResult, today);

  console.log(`Parsed ${validQuestions.length} valid questions from Gemini.`);
  if (validQuestions.length === 0) {
    throw new Error("Gemini returned 0 valid questions after schema validation.");
  }

  const batch = db.batch();
  const collectionRef = db.collection("questions");

  for (const q of validQuestions) {
    batch.set(collectionRef.doc(), q);
  }

  await batch.commit();
  console.log(`Successfully wrote ${validQuestions.length} documents to Firestore collection 'questions'.`);
}

main().catch((err) => {
  console.error("FATAL ERROR in auto-generator.js:", err);
  process.exit(1);
});
