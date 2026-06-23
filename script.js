const form = document.querySelector("#study-form");
const topicInput = document.querySelector("#topic");
const generateButton = document.querySelector("#generate-button");
const errorBox = document.querySelector("#error");
const loading = document.querySelector("#loading");
const emptyState = document.querySelector("#empty-state");
const results = document.querySelector("#results");
const apiStatus = document.querySelector("#api-status");

const resultTopic = document.querySelector("#result-topic");
const explanation = document.querySelector("#explanation");
const question = document.querySelector("#question");
const options = document.querySelector("#options");
const answer = document.querySelector("#answer");
const fact = document.querySelector("#fact");
const resetButton = document.querySelector("#reset");
const exampleButtons = document.querySelectorAll("[data-topic]");

function cleanTopic(value) {
  return value.replace(/\s+/g, " ").trim();
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function clearError() {
  errorBox.textContent = "";
  errorBox.hidden = true;
}

function setBusy(isBusy) {
  generateButton.disabled = isBusy;
  topicInput.disabled = isBusy;
  exampleButtons.forEach((button) => {
    button.disabled = isBusy;
  });
}

function validateTopic(topic) {
  if (!topic) {
    return "Please enter a study topic.";
  }

  if (topic.length < 3) {
    return "Please enter at least 3 characters.";
  }

  if (topic.length > 100) {
    return "Please keep the topic below 100 characters.";
  }

  if (!/[a-z0-9]/i.test(topic)) {
    return "Please enter a valid academic topic.";
  }

  return "";
}

async function requestStudyContent(topic) {
  const response = await fetch("/api/study", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ topic })
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Unable to generate content at the moment.");
  }

  return data;
}

async function checkApiStatus() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();

    apiStatus.classList.toggle("ready", Boolean(data.ready));
    apiStatus.classList.remove("missing-key");
    apiStatus.textContent = data.ready
      ? `AI connected (${data.model})`
      : "Demo mode";
  } catch {
    apiStatus.classList.add("missing-key");
    apiStatus.textContent = "AI server is not reachable";
  }
}

function renderStudyContent(content) {
  resultTopic.textContent = content.topic;
  explanation.textContent = content.explanation;
  question.textContent = content.question;
  fact.textContent = content.funFact;
  answer.textContent = `Correct answer: ${content.correctAnswer}`;

  options.innerHTML = "";
  content.options.forEach((option, index) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "option";
    item.textContent = `${String.fromCharCode(65 + index)}. ${option}`;
    item.dataset.correct = String(option === content.correctAnswer);
    item.addEventListener("click", () => checkAnswer(item));
    options.appendChild(item);
  });
}

function checkAnswer(selectedOption) {
  const optionButtons = options.querySelectorAll(".option");

  optionButtons.forEach((option) => {
    option.disabled = true;
    option.classList.toggle("correct", option.dataset.correct === "true");
  });

  if (selectedOption.dataset.correct !== "true") {
    selectedOption.classList.add("incorrect");
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const topic = cleanTopic(topicInput.value);
  const validationMessage = validateTopic(topic);

  if (validationMessage) {
    showError(validationMessage);
    topicInput.focus();
    return;
  }

  clearError();
  emptyState.hidden = true;
  results.hidden = true;
  loading.hidden = false;
  setBusy(true);

  try {
    const content = await requestStudyContent(topic);
    renderStudyContent(content);
    loading.hidden = true;
    results.hidden = false;
  } catch (error) {
    loading.hidden = true;
    emptyState.hidden = false;
    showError(error.message);
  } finally {
    setBusy(false);
  }
});

exampleButtons.forEach((button) => {
  button.addEventListener("click", () => {
    clearError();
    topicInput.value = button.dataset.topic;
    form.requestSubmit();
  });
});

resetButton.addEventListener("click", () => {
  topicInput.value = "";
  clearError();
  loading.hidden = true;
  results.hidden = true;
  emptyState.hidden = false;
  topicInput.focus();
});

topicInput.addEventListener("input", clearError);

checkApiStatus();
