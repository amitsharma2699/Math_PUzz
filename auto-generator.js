const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-2.5-flash-lite";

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
  const rawJson = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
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
        return await requestGeminiWithModel(modelName, prompt);
      } catch (err) {
        lastError = err;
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
