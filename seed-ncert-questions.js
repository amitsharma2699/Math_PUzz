// seed-ncert-questions.js
// 1. Install dependency: npm install firebase-admin
// 2. Set credentials:
//    Windows (PowerShell): $env:GOOGLE_APPLICATION_CREDENTIALS="C:\path\to\serviceAccountKey.json"
//    Mac/Linux:           export GOOGLE_APPLICATION_CREDENTIALS="/path/to/serviceAccountKey.json"
// 3. Run script:        node seed-ncert-questions.js

const admin = require("firebase-admin");

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.applicationDefault()
  });
}

const db = admin.firestore();

function getTodayDateKey() {
  return new Date().toISOString().split("T")[0];
}

// Yahan apne NCERT chapters/topics ke naye questions add karte rahein.
// Har item ki 'id' unique rakhein taaki duplicate na bane.
const NCERT_QUESTIONS = [
  {
    id: "ncert_c09_maths_ch02_q001",
    classLevel: "Class 9",
    subject: "Maths",
    examTag: "NCERT",
    category: "Class 9 Maths • Polynomials",
    question: "What is the degree of the zero polynomial?",
    options: ["0", "1", "Not defined", "-1"],
    correctIndex: 2,
    explanation: "The degree of a zero polynomial is not defined because $0 \\cdot x^n = 0$ holds for any non-negative integer $n$."
  },
  {
    id: "ncert_c10_maths_ch04_q001",
    classLevel: "Class 10",
    subject: "Maths",
    examTag: "NCERT",
    category: "Class 10 Maths • Quadratic Equations",
    question: "For $2x^2 - 4x + 3 = 0$, what is the discriminant $\\Delta = b^2 - 4ac$?",
    options: ["-8", "8", "-20", "40"],
    correctIndex: 0,
    explanation: "Here $a = 2, b = -4, c = 3$. So $\\Delta = (-4)^2 - 4(2)(3) = 16 - 24 = -8$."
  },
  {
    id: "ncert_c10_history_ch01_q001",
    classLevel: "Class 10",
    subject: "History",
    examTag: "NCERT",
    category: "Class 10 History • Nationalism in Europe",
    question: "Who hosted the Congress of Vienna in 1815?",
    options: ["Otto von Bismarck", "Duke Metternich", "Giuseppe Mazzini", "Napoleon Bonaparte"],
    correctIndex: 1,
    explanation: "Austrian Chancellor Duke Metternich hosted the Vienna Congress of 1815."
  },
  {
    id: "ncert_c11_physics_ch03_q001",
    classLevel: "Class 11",
    subject: "Physics",
    examTag: "NCERT",
    category: "Class 11 Physics • Motion in a Straight Line",
    question: "The area under a velocity-time ($v$-$t$) graph between two instants represents:",
    options: ["Acceleration", "Displacement", "Jerk", "Impulse"],
    correctIndex: 1,
    explanation: "Since $v = \\frac{dx}{dt}$, the area $\\int v\\,dt$ equals displacement $\\Delta x$."
  },
  {
    id: "ncert_c12_polity_ch01_q001",
    classLevel: "Class 12",
    subject: "Polity",
    examTag: "NCERT",
    category: "Class 12 Political Science • Challenges of Nation Building",
    question: "When did India's Constitution come into force?",
    options: ["15 August 1947", "26 November 1949", "26 January 1950", "2 October 1950"],
    correctIndex: 2,
    explanation: "The Constitution of India came into force on 26 January 1950."
  }
];

async function seedNcertQuestions() {
  if (!Array.isArray(NCERT_QUESTIONS) || NCERT_QUESTIONS.length === 0) {
    console.log("No questions to seed.");
    return;
  }

  const dateKey = getTodayDateKey();
  const nowMs = Date.now();
  const batch = db.batch();

  for (const item of NCERT_QUESTIONS) {
    const docRef = db.collection("questions").doc(item.id);
    batch.set(
      docRef,
      {
        question: item.question,
        options: item.options,
        correctIndex: item.correctIndex,
        explanation: item.explanation,
        subject: item.subject,
        classLevel: item.classLevel,
        examTag: item.examTag,
        category: item.category,
        dateKey,
        createdAt: nowMs
      },
      { merge: true }
    );
  }

  await batch.commit();
  console.log(`Successfully uploaded ${NCERT_QUESTIONS.length} NCERT questions to Firestore 'questions' (${dateKey}).`);
}

seedNcertQuestions().catch((err) => {
  console.error("Failed to seed NCERT questions:", err);
  process.exit(1);
});
