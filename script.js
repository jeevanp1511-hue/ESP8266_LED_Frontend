
const API_URL = "https://YOUR-BACKEND-NAME.onrender.com";

let dashboardKey = sessionStorage.getItem("dashboardKey") || "";

const $ = id => document.getElementById(id);

function formatDuration(ms) {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = seconds % 60;

  return [hours, minutes, remaining]
    .map(n => String(n).padStart(2, "0"))
    .join(":");
}

async function api(path, options = {}) {
  const response = await fetch(API_URL + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-dashboard-key": dashboardKey,
      ...options.headers
    }
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

async function connectDashboard() {
  dashboardKey = $("dashboardKey").value.trim();

  if (!dashboardKey) {
    $("message").textContent = "Enter your dashboard key.";
    return;
  }

  try {
    await loadDashboard();

    sessionStorage.setItem("dashboardKey", dashboardKey);
    $("dashboard").hidden = false;
    $("message").textContent = "Connected successfully.";

  } catch (error) {
    dashboardKey = "";
    $("message").textContent = "Connection failed: " + error.message;
  }
}

async function sendCommand(state) {
  try {
    $("commandMessage").textContent = "Sending command...";

    const result = await api("/api/led/command", {
      method: "POST",
      body: JSON.stringify({ state })
    });

    $("commandMessage").textContent =
      result.message + ". Waiting for ESP8266...";

    await loadDashboard();

  } catch (error) {
    $("commandMessage").textContent = error.message;
  }
}

async function loadDashboard() {
  const data = await api("/api/dashboard");

  $("status").textContent = data.reportedState;
  $("desired").textContent = data.desiredState;
  $("totalTime").textContent = formatDuration(data.totalOnMs);

  $("status").style.color =
    data.reportedState === "ON" ? "#22c55e" : "#ef4444";

  const history = $("history");
  history.innerHTML = "";

  data.events.forEach(event => {
    const row = document.createElement("tr");

    const date = new Date(event.dateTime);

    const values = [
      date.toLocaleDateString("en-IN"),
      date.toLocaleTimeString("en-IN"),
      event.status,
      event.status === "OFF"
        ? formatDuration(event.durationMs)
        : "Session started"
    ];

    values.forEach(value => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.appendChild(cell);
    });

    history.appendChild(row);
  });
}

$("connectBtn").addEventListener("click", connectDashboard);
$("onBtn").addEventListener("click", () => sendCommand("ON"));
$("offBtn").addEventListener("click", () => sendCommand("OFF"));

if (dashboardKey) {
  $("dashboardKey").value = dashboardKey;
  connectDashboard();
}

// Refresh status and history every 3 seconds
setInterval(() => {
  if (dashboardKey && !$("dashboard").hidden) {
    loadDashboard().catch(error => {
      $("commandMessage").textContent = error.message;
    });
  }
}, 3000);
