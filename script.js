// Update this URL to your deployed Render backend URL (no trailing slash).
const API_URL = "https://YOUR-BACKEND-NAME.onrender.com";
const POLL_INTERVAL_MS = 3000;

let dashboardKey = sessionStorage.getItem("dashboardKey") || "";
let latestSnapshot = null;
let lastFetchedAtMs = 0;
let isSendingCommand = false;
let isFetching = false;

const $ = (id) => document.getElementById(id);

function isPlaceholderUrl(url) {
  return !url || url.includes("YOUR-BACKEND-NAME");
}

function formatDuration(ms) {
  const safeMs = Math.max(0, Number(ms) || 0);
  const seconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = seconds % 60;

  return [hours, minutes, remaining]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function setStatusMessage(elId, text, tone = "info") {
  const el = $(elId);
  el.textContent = text;
  el.classList.remove("error", "success");
  if (tone === "error" || tone === "success") {
    el.classList.add(tone);
  }
}

async function api(path, options = {}) {
  if (isPlaceholderUrl(API_URL)) {
    throw new Error(
      "Backend URL is not configured yet. Deploy the backend and set API_URL in script.js."
    );
  }

  let response;
  try {
    response = await fetch(API_URL + path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        "x-dashboard-key": dashboardKey,
        ...options.headers
      }
    });
  } catch (networkErr) {
    throw new Error("Unable to reach backend server.");
  }

  const contentType = response.headers.get("content-type") || "";
  let data = {};
  if (contentType.includes("application/json")) {
    data = await response.json();
  } else {
    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(
        `Server returned HTTP ${response.status}. It may still be waking up.`
      );
    }
    data = { message: rawText };
  }

  if (!response.ok) {
    const err = new Error(data.error || `Request failed (${response.status})`);
    err.status = response.status;
    throw err;
  }

  return data;
}

function renderDurationTick() {
  if (!latestSnapshot) return;

  const isPhysicallyOn = latestSnapshot.reportedState === "ON";
  const elapsedSinceFetch =
    isPhysicallyOn && lastFetchedAtMs ? Date.now() - lastFetchedAtMs : 0;

  const totalOnMs = (latestSnapshot.totalOnMs || 0) + elapsedSinceFetch;
  const currentSessionMs = isPhysicallyOn
    ? (latestSnapshot.currentSessionMs || 0) + elapsedSinceFetch
    : 0;

  $("totalTime").textContent = formatDuration(totalOnMs);
  $("currentSessionText").textContent = isPhysicallyOn
    ? `Active session: ${formatDuration(currentSessionMs)}`
    : "Current session: 00:00:00";
}

function renderDashboard(data) {
  latestSnapshot = data;
  lastFetchedAtMs = Date.now();

  // Connection status
  const connDot = $("connDot");
  connDot.className = "dot";

  if (!data.lastSeenAt) {
    $("connectionStatus").textContent = "WAITING";
    $("connectionStatus").style.color = "#f59e0b";
    connDot.classList.add("dot-unknown");
    $("lastSeenText").textContent = "ESP8266 has not connected yet";
  } else if (data.deviceOnline) {
    $("connectionStatus").textContent = "ONLINE";
    $("connectionStatus").style.color = "#22c55e";
    connDot.classList.add("dot-online");
    $("lastSeenText").textContent =
      "Last seen: " + new Date(data.lastSeenAt).toLocaleTimeString();
  } else {
    $("connectionStatus").textContent = "OFFLINE";
    $("connectionStatus").style.color = "#ef4444";
    connDot.classList.add("dot-offline");
    $("lastSeenText").textContent =
      "Last seen: " + new Date(data.lastSeenAt).toLocaleString();
  }

  // Physical LED status — strictly reflects hardware-reported state
  const ledBulb = $("ledBulb");
  ledBulb.className = "led-bulb";
  $("status").textContent = data.reportedState;

  if (data.reportedState === "ON") {
    $("status").style.color = "#22c55e";
    ledBulb.classList.add("led-on");
  } else if (data.reportedState === "OFF") {
    $("status").style.color = "#ef4444";
    ledBulb.classList.add("led-off");
  } else {
    $("status").style.color = "#f59e0b";
    ledBulb.classList.add("led-unknown");
  }

  if (data.reportedState === "UNKNOWN") {
    $("physicalNote").textContent = "Waiting for initial ESP8266 report";
  } else if (!data.deviceOnline) {
    $("physicalNote").textContent = "Device offline (showing last reported state)";
  } else {
    $("physicalNote").textContent = "Verified by ESP8266 GPIO5";
  }

  // Requested state
  $("desired").textContent = data.desiredState;
  $("desired").style.color =
    data.desiredState === "ON" ? "#38bdf8" : "#94a3b8";

  if (data.desiredState !== data.reportedState) {
    $("syncNote").textContent = data.deviceOnline
      ? "Pending ESP8266 confirmation..."
      : "Queued — waiting for ESP8266 to come online";
  } else {
    $("syncNote").textContent = "Hardware matches requested state";
  }

  $("syncTimestamp").textContent =
    "Last sync: " + new Date().toLocaleTimeString();

  renderDurationTick();

  // Event history
  const events = Array.isArray(data.events) ? data.events : [];
  $("eventCount").textContent = `${events.length} event${events.length === 1 ? "" : "s"}`;

  const history = $("history");
  history.innerHTML = "";

  if (events.length === 0) {
    const emptyRow = document.createElement("tr");
    const emptyCell = document.createElement("td");
    emptyCell.colSpan = 4;
    emptyCell.className = "empty-row";
    emptyCell.textContent = "No ON/OFF events recorded yet.";
    emptyRow.appendChild(emptyCell);
    history.appendChild(emptyRow);
    return;
  }

  events.forEach((event, index) => {
    const row = document.createElement("tr");
    const date = new Date(event.dateTime);

    const dateCell = document.createElement("td");
    dateCell.textContent = date.toLocaleDateString();

    const timeCell = document.createElement("td");
    timeCell.textContent = date.toLocaleTimeString();

    const statusCell = document.createElement("td");
    const badge = document.createElement("span");
    badge.className =
      "badge " + (event.status === "ON" ? "badge-on" : "badge-off");
    badge.textContent = event.status;
    statusCell.appendChild(badge);

    const durationCell = document.createElement("td");
    if (event.status === "OFF") {
      durationCell.textContent = formatDuration(event.durationMs);
    } else if (index === 0 && data.reportedState === "ON") {
      durationCell.textContent = "Active session";
    } else {
      durationCell.textContent = "Session started";
    }

    row.append(dateCell, timeCell, statusCell, durationCell);
    history.appendChild(row);
  });
}

async function loadDashboard() {
  if (isFetching) return;
  isFetching = true;
  try {
    const data = await api("/api/dashboard");
    renderDashboard(data);
  } finally {
    isFetching = false;
  }
}

async function connectDashboard(event) {
  if (event) event.preventDefault();

  const candidateKey = $("dashboardKey").value.trim();
  if (!candidateKey) {
    setStatusMessage("message", "Enter your dashboard key.", "error");
    return;
  }

  $("connectBtn").disabled = true;
  $("connectBtn").textContent = "Connecting...";
  setStatusMessage("message", "Verifying dashboard access...");

  dashboardKey = candidateKey;

  try {
    await loadDashboard();
    sessionStorage.setItem("dashboardKey", dashboardKey);
    $("loginSection").hidden = true;
    $("dashboard").hidden = false;
    $("disconnectBtn").hidden = false;
    setStatusMessage("message", "Connected successfully.", "success");
    setStatusMessage("commandMessage", "Connected. Ready for commands.", "success");
  } catch (error) {
    dashboardKey = "";
    sessionStorage.removeItem("dashboardKey");
    setStatusMessage("message", "Connection failed: " + error.message, "error");
  } finally {
    $("connectBtn").disabled = false;
    $("connectBtn").textContent = "Connect";
  }
}

function disconnectDashboard() {
  dashboardKey = "";
  latestSnapshot = null;
  sessionStorage.removeItem("dashboardKey");
  $("dashboardKey").value = "";
  $("dashboard").hidden = true;
  $("disconnectBtn").hidden = true;
  $("loginSection").hidden = false;
  setStatusMessage("message", "Disconnected. Enter your key to reconnect.");
}

async function sendCommand(state) {
  if (isSendingCommand) return;
  isSendingCommand = true;
  $("onBtn").disabled = true;
  $("offBtn").disabled = true;
  setStatusMessage("commandMessage", `Sending ${state} command...`);

  try {
    const result = await api("/api/led/command", {
      method: "POST",
      body: JSON.stringify({ state })
    });

    const msg = result.deviceOnline
      ? `${result.message} (${state}). Waiting for ESP8266 hardware confirmation...`
      : `${result.message} (${state}). ESP8266 is offline and will apply it on reconnect.`;

    setStatusMessage("commandMessage", msg, "success");
    await loadDashboard();
  } catch (error) {
    setStatusMessage("commandMessage", "Command failed: " + error.message, "error");
  } finally {
    isSendingCommand = false;
    $("onBtn").disabled = false;
    $("offBtn").disabled = false;
  }
}

$("loginForm").addEventListener("submit", connectDashboard);
$("disconnectBtn").addEventListener("click", disconnectDashboard);
$("onBtn").addEventListener("click", () => sendCommand("ON"));
$("offBtn").addEventListener("click", () => sendCommand("OFF"));

if (dashboardKey) {
  $("dashboardKey").value = dashboardKey;
  connectDashboard();
}

// Refresh status and history every 3 seconds
setInterval(() => {
  if (dashboardKey && !$("dashboard").hidden) {
    loadDashboard().catch((error) => {
      if (error.status === 401) {
        disconnectDashboard();
        setStatusMessage("message", "Session unauthorized. Please reconnect.", "error");
      } else {
        setStatusMessage("commandMessage", "Refresh error: " + error.message, "error");
      }
    });
  }
}, POLL_INTERVAL_MS);

// Tick live active ON duration every second between backend polls
setInterval(() => {
  if (dashboardKey && !$("dashboard").hidden) {
    renderDurationTick();
  }
}, 1000);
