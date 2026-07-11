function formatUptime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}m ${secs}s`;
}

async function getJson(path, options) {
  const response = await fetch(path, options);
  return response.json();
}

async function refreshHealth() {
  const health = await getJson("/v1/healthz");
  document.getElementById("uptime").textContent = `online ${formatUptime(health.uptime_seconds)}`;
  for (const [scope, count] of Object.entries(health.contexts_loaded || {})) {
    const node = document.getElementById(`count-${scope}`);
    if (node) node.textContent = count;
  }
}

async function refreshContexts() {
  const data = await getJson("/api/contexts");
  const select = document.getElementById("merchant-select");
  const current = select.value;
  select.innerHTML = "";
  if (!data.merchants.length) {
    select.innerHTML = '<option value="">No merchants loaded yet</option>';
    return;
  }
  for (const merchant of data.merchants) {
    const option = document.createElement("option");
    option.value = merchant.id;
    option.textContent = `${merchant.name} (${merchant.category_slug || "unknown"})`;
    select.appendChild(option);
  }
  if ([...select.options].some((option) => option.value === current)) select.value = current;
}

async function refreshLogs() {
  const logs = await getJson("/api/logs");
  const box = document.getElementById("logs");
  if (!logs.length) {
    box.textContent = "No activity yet.";
    return;
  }
  box.innerHTML = "";
  for (const log of logs.slice(0, 40)) {
    const entry = document.createElement("div");
    entry.className = "log-entry";
    const time = new Date(log.ts).toLocaleTimeString();
    entry.textContent = `[${time}] ${log.type}: ${log.message}${log.details ? `\n${JSON.stringify(log.details, null, 2)}` : ""}`;
    box.appendChild(entry);
  }
}

async function composePreview() {
  const merchantId = document.getElementById("merchant-select").value;
  const kind = document.getElementById("trigger-kind").value;
  const preview = document.getElementById("preview");
  preview.textContent = "Composing...";
  const result = await getJson("/api/manual-compose", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ merchant_id: merchantId, kind }),
  });
  if (!result.success) {
    preview.textContent = result.error || "Could not compose.";
    return;
  }
  preview.textContent = `${result.action.body}\n\nCTA: ${result.action.cta}\nSend as: ${result.action.send_as}\nRationale: ${result.action.rationale}`;
  refreshLogs();
}

document.getElementById("compose-btn").addEventListener("click", composePreview);

async function refreshAll() {
  try {
    await Promise.all([refreshHealth(), refreshContexts(), refreshLogs()]);
  } catch (error) {
    document.getElementById("uptime").textContent = "offline";
  }
}

refreshAll();
setInterval(refreshAll, 2500);

