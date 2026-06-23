import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

await loadEnvFile();

const port = Number(process.env.PORT || 3000);
const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8"
};

const studySchema = {
  type: "object",
  additionalProperties: false,
  required: ["topic", "explanation", "question", "options", "correctAnswer", "funFact"],
  properties: {
    topic: { type: "string" },
    explanation: { type: "string" },
    question: { type: "string" },
    options: {
      type: "array",
      minItems: 4,
      maxItems: 4,
      items: { type: "string" }
    },
    correctAnswer: { type: "string" },
    funFact: { type: "string" }
  }
};

async function loadEnvFile() {
  try {
    const envText = await readFile(join(root, ".env"), "utf8");

    for (const line of envText.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
        continue;
      }

      const index = trimmed.indexOf("=");
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim().replace(/^['"]|['"]$/g, "");

      if (key && process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  } catch {
    // A .env file is optional; deployed hosts usually provide environment variables directly.
  }
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function validateTopic(topic) {
  if (typeof topic !== "string") {
    return "Please enter a study topic.";
  }

  const cleanTopic = topic.replace(/\s+/g, " ").trim();

  if (!cleanTopic) {
    return "Please enter a study topic.";
  }

  if (cleanTopic.length < 3) {
    return "Please enter at least 3 characters.";
  }

  if (cleanTopic.length > 100) {
    return "Please keep the topic below 100 characters.";
  }

  if (!/[a-z0-9]/i.test(cleanTopic)) {
    return "Please enter a valid academic topic.";
  }

  return "";
}

async function readRequestBody(request) {
  let body = "";

  for await (const chunk of request) {
    body += chunk;
    if (body.length > 12_000) {
      throw new Error("Request body is too large.");
    }
  }

  return body;
}

function extractResponseText(payload) {
  if (typeof payload.output_text === "string") {
    return payload.output_text;
  }

  const texts = [];
  for (const item of payload.output || []) {
    for (const content of item.content || []) {
      if (typeof content.text === "string") {
        texts.push(content.text);
      }
    }
  }

  return texts.join("\n").trim();
}

function generateDemoContent(topic) {
  return {
    topic,
    explanation: `${topic} is a study topic you can understand by breaking it into smaller parts. Start with a short definition, look at one real example, then explain the idea in your own words. This helps you move from memorizing words to actually understanding the concept.`,
    question: `What is a strong first step when learning ${topic}?`,
    options: [
      "Break the topic into smaller ideas",
      "Memorize without understanding",
      "Skip all examples",
      "Avoid testing yourself"
    ],
    correctAnswer: "Break the topic into smaller ideas",
    funFact:
      "Short quizzes help your brain practice recalling information, which can make later revision easier."
  };
}

async function generateStudyContent(topic) {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    return generateDemoContent(topic);
  }

  const prompt = [
    "Create study help for a student.",
    `Topic: ${topic}`,
    "Use clear, age-appropriate language.",
    "Keep the explanation under 120 words.",
    "Create exactly four answer options.",
    "The correctAnswer value must exactly match one of the options.",
    "Avoid personal data, unsafe advice, and unsupported claims."
  ].join("\n");

  const openAiResponse = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      input: prompt,
      text: {
        format: {
          type: "json_schema",
          name: "study_content",
          strict: true,
          schema: studySchema
        }
      }
    })
  });

  const payload = await openAiResponse.json().catch(() => ({}));

  if (!openAiResponse.ok) {
    const error = new Error(payload.error?.message || "Unable to generate content at the moment.");
    error.statusCode = openAiResponse.status;
    throw error;
  }

  const text = extractResponseText(payload);

  if (!text) {
    throw new Error("The AI response did not include study content.");
  }

  const content = JSON.parse(text);

  if (!content.options.includes(content.correctAnswer)) {
    throw new Error("The AI response used an invalid answer format.");
  }

  return content;
}

async function handleStudyRequest(request, response) {
  try {
    const body = await readRequestBody(request);
    const data = JSON.parse(body || "{}");
    const topic = String(data.topic || "").replace(/\s+/g, " ").trim();
    const validationMessage = validateTopic(topic);

    if (validationMessage) {
      sendJson(response, 400, { error: validationMessage });
      return;
    }

    const content = await generateStudyContent(topic);
    sendJson(response, 200, content);
  } catch (error) {
    const statusCode = error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
    const publicMessage =
      statusCode >= 500
        ? "Unable to generate content right now. Check the server API key and try again."
        : error.message;

    sendJson(response, statusCode, { error: publicMessage });
  }
}

function handleHealthRequest(response) {
  const ready = Boolean(process.env.OPENAI_API_KEY);

  sendJson(response, 200, {
    ready,
    model,
    mode: ready ? "openai" : "demo"
  });
}

async function serveStaticFile(request, response) {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const requestedPath = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const safePath = normalize(requestedPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(root, safePath);

  if (!filePath.startsWith(root)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const content = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[extname(filePath)] || "application/octet-stream"
    });
    response.end(content);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }
}

const server = createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/api/health") {
    handleHealthRequest(response);
    return;
  }

  if (request.method === "POST" && request.url === "/api/study") {
    await handleStudyRequest(request, response);
    return;
  }

  if (request.method === "GET" || request.method === "HEAD") {
    await serveStaticFile(request, response);
    return;
  }

  response.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
  response.end("Method not allowed");
});

server.listen(port, () => {
  console.log(`AI Study Assistant running at http://localhost:${port}`);
});
