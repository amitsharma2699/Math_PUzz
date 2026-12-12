const fs = require("fs");
const path = require("path");

function normalizeQuestionText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function loadPdfConceptQuestions() {
  const filePath = path.resolve(__dirname, "data/rakesh_yadav_questions.json");
  if (!fs.existsSync(filePath)) return [];

  const rawList = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const todayKey = new Date().toISOString().split("T")[0];

  return rawList
    .filter((q) => q && q.question && Array.isArray(q.options) && q.options.length >= 2)
    .map((q) => ({
      question: String(q.question).trim(),
      options: q.options.map((opt) => String(opt).trim()),
      correctIndex: Number.isInteger(q.correctIndex) ? q.correctIndex : 0,
      explanation: String(q.explanation || "").trim(),
      category: String(q.category || "Percentage").trim(),
      subject: String(q.subject || "Maths").trim(),
      examTag: String(q.examTag || "SSC CGL").trim(),
      classLevel: String(q.classLevel || "").trim(),
      difficulty: ["easy", "medium", "hard"].includes(String(q.difficulty || "").toLowerCase())
        ? String(q.difficulty).toLowerCase()
        : "hard",
      dateKey: String(q.dateKey || todayKey).trim()
    }));
}

function mergeWithExistingQuestions(oldGeneratedQuestions, existingFirestoreTextsSet) {
  const pdfQuestions = loadPdfConceptQuestions();
  const combined = [...oldGeneratedQuestions, ...pdfQuestions];
  const finalBatch = [];

  for (const item of combined) {
    const key = normalizeQuestionText(item.question);
    if (!key || existingFirestoreTextsSet.has(key)) continue;
    existingFirestoreTextsSet.add(key);
    finalBatch.push(item);
  }

  return finalBatch;
}

module.exports = {
  loadPdfConceptQuestions,
  mergeWithExistingQuestions
};
