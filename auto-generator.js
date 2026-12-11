import crypto from "crypto";
import Parser from "rss-parser";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

// =========================================================
// 1. FIREBASE ADMIN INIT (Via Environment Variables / GitHub Secrets)
// =========================================================
function initFirebaseAdmin() {
  if (!getApps().length) {
    const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!serviceAccountRaw) {
      throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.");
    }
    const serviceAccount = JSON.parse(serviceAccountRaw);
    initializeApp({
      credential: cert(serviceAccount)
    });
  }
  return getFirestore();
}

const db = initFirebaseAdmin();
const parser = new Parser();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

// PIB & The Hindu RSS Feeds (National & Global)
const RSS_FEEDS = [
  { url: "https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3", scope: "National", source: "PIB" },
  { url: "https://www.thehindu.com/news/national/feeder/default.rss", scope: "National", source: "The Hindu" },
  { url: "https://www.thehindu.com/news/international/feeder/default.rss", scope: "Global", source: "The Hindu" }
];

const NCERT_SYLLABUS_TOPICS = [
  { classNum: "9", subject: "Math", topic: "Polynomials & Linear Equations", formulaHint: "$p(x) = ax^2 + bx + c$" },
  { classNum: "9", subject: "Physics", topic: "Laws of Motion & Gravitation", formulaHint: "$F = ma, \\; F = G\\frac{m_1 m_2}{r^2}$" },
  { classNum: "9", subject: "Chemistry", topic: "Atoms, Molecules & States of Matter", formulaHint: "$n = \\frac{m}{M}$" },
  { classNum: "9", subject: "Biology", topic: "Cell Structure & Fundamental Unit of Life", formulaHint: "Mitochondria & Ribosomes" },
  { classNum: "10", subject: "Math", topic: "Quadratic Equations & Arithmetic Progressions", formulaHint: "$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$" },
  { classNum: "10", subject: "Physics", topic: "Electricity & Reflection/Refraction of Light", formulaHint: "$V = IR, \\; \\frac{1}{f} = \\frac{1}{v} + \\frac{1}{u}$" },
  { classNum: "10", subject: "Chemistry", topic: "Acids, Bases, Salts & Carbon Compounds", formulaHint: "$\\text{pH} = -\\log_{10}[\\text{H}^+]$" },
  { classNum: "10", subject: "Biology", topic: "Life Processes & Heredity", formulaHint: "Photosynthesis & Mendelian Ratios" },
  { classNum: "11", subject: "Math", topic: "Trigonometric Functions & Limits", formulaHint: "$\\sin^2\\theta + \\cos^2\\theta = 1$" },
  { classNum: "11", subject: "Physics", topic: "Kinematics & Rotational Dynamics", formulaHint: "$v^2 - u^2 = 2as, \\; \\tau = r \\times F$" },
  { classNum: "11", subject: "Chemistry", topic: "Chemical Thermodynamics & Equilibrium", formulaHint: "$\\Delta G = \\Delta H - T\\Delta S$" },
  { classNum: "11", subject: "Biology", topic: "Plant Physiology & Biomolecules", formulaHint: "Calvin Cycle & Enzymes" },
  { classNum: "12", subject: "Math", topic: "Matrices, Calculus & Integrals", formulaHint: "$\\int x^n\\,dx = \\frac{x^{n+1}}{n+1} + C$" },
  { classNum: "12", subject: "Physics", topic: "Electrostatics, Current & Wave Optics", formulaHint: "$E = \\frac{1}{4\\pi\\varepsilon_0}\\frac{q}{r^2}$" },
  { classNum: "12", subject: "Chemistry", topic: "Chemical Kinetics & Electrochemistry", formulaHint: "$k = A e^{-E_a/(RT)}$" },
  { classNum: "12", subject: "Biology", topic: "Molecular Basis of Inheritance & Biotechnology", formulaHint: "DNA Replication & Gene Expression" }
];

function createQuestionHash(text) {
  const normalized = String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
  return crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 24);
}

// =========================================================
// 2. FETCH LAST 24 HOURS NEWS FROM PIB & THE HINDU RSS
// =========================================================
async function fetchLast24HoursNews() {
  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
  const collected = [];

  for (const feedInfo of RSS_FEEDS) {
    try {
      const feed = await parser.parseURL(feedInfo.url);
      for (const item of feed.items || []) {
        const pubDateStr = item.isoDate || item.pubDate;
        const pubMs = pubDateStr ? new Date(pubDateStr).getTime() : Date.now();
        if (!Number.isFinite(pubMs) || pubMs >= cutoffMs) {
          collected.push({
            title: (item.title || "").trim(),
            snippet: (item.contentSnippet || item.summary || "").trim().slice(0, 240),
            scope: feedInfo.scope,
            source: feedInfo.source,
            pubDate: new Date(Number.isFinite(pubMs) ? pubMs : Date.now()).toISOString()
          });
        }
      }
    } catch (err) {
      console.warn(`RSS fetch warning for ${feedInfo.source} (${feedInfo.scope}): ${err.message}`);
    }
  }

  return collected.slice(0, 35);
}

// =========================================================
// 3. CALL GEMINI API FOR STRUCTURED JSON MCQs
// =========================================================
async function callGeminiJson(prompt) {
  if (!GEMINI_API_KEY) {
    throw new Error("Missing GEMINI_API_KEY environment variable.");
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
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
    throw new Error(`Gemini API HTTP ${response.status}: ${errText}`);
  }

  const payload = await response.json();
  const rawJson = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
  return JSON.parse(rawJson);
}

async function generateCurrentAffairsMCQs(newsItems) {
  const newsSummary = newsItems.length
    ? newsItems.map((n, idx) => `${idx + 1}. [${n.scope} | ${n.source}] ${n.title} — ${n.snippet}`).join("\n")
    : "No 24h RSS items retrieved; generate 10 exam-relevant National & Global Current Affairs MCQs for December 2026.";

  const prompt = `You are an expert UPSC, SSC, and competitive exam question setter.
Based on the following news from the last 24 hours, generate EXACTLY 10 unique multiple-choice questions (mix of National and Global current affairs).
Each question must have:
- "question": clear exam-style question string
- "options": array of 4 distinct option strings
- "answer": exact string matching one item in "options"
- "scope": either "National" or "Global"
- "explanation": concise 1-2 line explanation

Return ONLY a valid JSON array of 10 objects.

News Items:
${newsSummary}`;

  const result = await callGeminiJson(prompt);
  return Array.isArray(result) ? result.slice(0, 10) : [];
}

// =========================================================
// 4. GENERATE 10 NCERT MCQs (CLASS 9-12, MATH/PHY/CHEM/BIO)
// =========================================================
async function generateNcertMCQs() {
  const todayStr = new Date().toISOString().slice(0, 10);
  const daySeed = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
  const rotatedTopics = [];

  for (let i = 0; i < 10; i++) {
    rotatedTopics.push(NCERT_SYLLABUS_TOPICS[(daySeed + i) % NCERT_SYLLABUS_TOPICS.length]);
  }

  const prompt = `You are an NCERT curriculum specialist for Classes 9, 10, 11, and 12 (Math, Physics, Chemistry, Biology).
Generate EXACTLY 10 unique NCERT-based MCQs covering the topics below.
Include clear LaTeX math/physics/chemistry formulas using $...$ where relevant so MathJax renders them cleanly.

Each object in the JSON array must contain:
- "classNum": string ("9", "10", "11", or "12")
- "subject": string ("Math", "Physics", "Chemistry", or "Biology")
- "topic": string
- "question": string (with LaTeX formulas where applicable)
- "options": array of 4 distinct strings (with LaTeX where applicable)
- "answer": exact string matching one item in "options"
- "explanation": concise explanation

Return ONLY a valid JSON array of 10 objects. Date context: ${todayStr}.

Topics:
${JSON.stringify(rotatedTopics)}`;

  const result = await callGeminiJson(prompt);
  return Array.isArray(result) ? result.slice(0, 10) : [];
}

// =========================================================
// 5. AUTO-SAVE TO FIRESTORE 'questions' (NO DUPLICATES)
// =========================================================
async function saveUniqueQuestionDoc(docData) {
  if (!docData || !docData.question || !docData.answer || !Array.isArray(docData.options) || docData.options.length < 2) {
    return false;
  }

  const docId = createQuestionHash(`${docData.category}::${docData.question}`);
  const docRef = db.collection("questions").doc(docId);
  const existing = await docRef.get();

  if (existing.exists) {
    return false;
  }

  await docRef.set({
    category: docData.category,
    class: docData.class || null,
    subject: docData.subject,
    topic: docData.topic || docData.category,
    question: String(docData.question).trim(),
    options: docData.options.map(String),
    answer: String(docData.answer).trim(),
    explanation: String(docData.explanation || "").trim(),
    date: docData.date,
    createdAt: new Date().toISOString()
  });

  return true;
}

async function runDailyGenerator() {
  const dateStr = new Date().toISOString().slice(0, 10);
  console.log(`Starting Daily Quiz Generator for ${dateStr}...`);

  const newsItems = await fetchLast24HoursNews();
  console.log(`Fetched ${newsItems.length} recent news entries from PIB & The Hindu.`);

  const caQuestions = await generateCurrentAffairsMCQs(newsItems);
  const ncertQuestions = await generateNcertMCQs();

  let savedCount = 0;

  for (const item of caQuestions) {
    const scope = item.scope === "Global" ? "Global" : "National";
    const saved = await saveUniqueQuestionDoc({
      category: `Daily Current Affairs - ${scope}`,
      class: null,
      subject: "Current Affairs",
      topic: `${scope} Current Affairs`,
      question: item.question,
      options: item.options,
      answer: item.answer,
      explanation: item.explanation,
      date: dateStr
    });
    if (saved) savedCount++;
  }

  for (const item of ncertQuestions) {
    const cls = ["9", "10", "11", "12"].includes(String(item.classNum)) ? String(item.classNum) : "10";
    const subj = ["Math", "Physics", "Chemistry", "Biology"].includes(String(item.subject))
      ? String(item.subject)
      : "Math";
    const saved = await saveUniqueQuestionDoc({
      category: `NCERT Class ${cls} - ${subj}`,
      class: cls,
      subject: subj,
      topic: item.topic || subj,
      question: item.question,
      options: item.options,
      answer: item.answer,
      explanation: item.explanation,
      date: dateStr
    });
    if (saved) savedCount++;
  }

  console.log(`Completed! Saved ${savedCount} new unique questions to Firestore 'questions' collection.`);
}

runDailyGenerator().catch((err) => {
  console.error("Daily generator failed:", err);
  process.exit(1);
});
