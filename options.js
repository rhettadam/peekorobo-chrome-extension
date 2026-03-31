const form = document.getElementById("form");
const apiKeyEl = document.getElementById("apiKey");
const apiBaseEl = document.getElementById("apiBase");
const statusEl = document.getElementById("status");

chrome.storage.sync.get(
  { apiKey: "", apiBase: "https://www.peekorobo.com/api" },
  (items) => {
    apiKeyEl.value = items.apiKey || "";
    apiBaseEl.value = items.apiBase || "https://www.peekorobo.com/api";
  }
);

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const apiKey = apiKeyEl.value.trim();
  const apiBase = (apiBaseEl.value || "https://www.peekorobo.com/api").trim().replace(/\/+$/, "");
  chrome.storage.sync.set({ apiKey, apiBase }, () => {
    statusEl.textContent = "Saved.";
    statusEl.className = "status ok";
    setTimeout(() => {
      statusEl.textContent = "";
      statusEl.className = "status";
    }, 2500);
  });
});
