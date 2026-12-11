const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite";

function parseGeminiJsonSafe(rawText) {
  let cleaned = String(rawText || "").trim();

  // Agar markdown ```json ... ``` fence aa jaye to hata dein
  cleaned = cleaned.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();

  try {
    return JSON.parse(cleaned);
  } catch (_) {
    // LaTeX ke single backslashes (jaise \frac, \sqrt, \pi, \theta) ko JSON-safe banayein
    const fixedBackslashes = cleaned.replace(/\\(?!["\\/bfnrtu])/g, "\\\\");
    return JSON.parse(fixedBackslashes);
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
