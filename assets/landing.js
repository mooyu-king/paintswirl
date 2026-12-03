if (location.pathname === "/paint-swirl-daily-game/" && location.hash === "#leaderboard") {
  location.replace("/leaderboard/" + location.search);
}

const install = document.querySelector("#install");
const summary = install.querySelector("summary");
const copy = install.querySelector("[data-copy]");
const address = install.querySelector("input");
const feedback = install.querySelector('[role="status"]');

copy.hidden = false;
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(address.value);
    feedback.textContent = "Site link copied.";
  } catch {
    address.focus();
    address.select();
    feedback.textContent = "The link is selected. Use your device’s copy command.";
  }
});

install.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && install.open) {
    install.open = false;
    summary.focus();
  }
});

document.addEventListener("click", (event) => {
  if (install.open && !install.contains(event.target)) install.open = false;
});

const updatesToggle = document.querySelector(".updates-toggle");
if (updatesToggle) {
  const updates = updatesToggle.closest(".site-updates");
  updatesToggle.hidden = false;
  updates.classList.add("updates-ready");
  updatesToggle.addEventListener("click", () => {
    const paused = updates.classList.toggle("updates-paused");
    const label = paused ? "Resume updates" : "Pause updates";
    updatesToggle.setAttribute("aria-pressed", String(paused));
    updatesToggle.setAttribute("aria-label", label);
    updatesToggle.title = label;
    updatesToggle.textContent = paused ? "▶" : "Ⅱ";
  });
}

const frame = document.querySelector(".game-frame");
if (frame) {
  let playerDocument;
  let observer;

  const attachPlayer = () => {
    const loaded = frame.contentDocument;
    const root = loaded?.querySelector("#player-root");
    if (!root || loaded === playerDocument) return;
    playerDocument = loaded;
    observer?.disconnect();
    const fit = () => {
      const height = Math.ceil(root.getBoundingClientRect().height);
      if (height && frame.style.height !== height + "px") frame.style.height = height + "px";
    };
    if ("ResizeObserver" in window) {
      observer = new ResizeObserver(fit);
      observer.observe(root);
    }
    fit();
  };

  frame.addEventListener("load", attachPlayer);
  attachPlayer();
}

const standings = document.querySelector("#leaderboard");
if (standings) {
  const status = standings.querySelector("#leaderboard-status");
  const podium = standings.querySelector("#leaderboard-podium");
  const table = standings.querySelector("#leaderboard-table");
  const submit = standings.querySelector("#leaderboard-submit");
  const endpoint = "/api/daily-leaderboard";
  const resultKey = date => `chroma-garage:v1:color:${date}`;
  const visitorKey = "paintswirl:leaderboard-participant";
  const postedKey = "paintswirl:leaderboard-last-post";
  let day;

  function savedValue(key) {
    try { return localStorage.getItem(key); }
    catch { return null; }
  }
  function refreshSubmit() {
    let attempts;
    try { attempts = JSON.parse(savedValue(resultKey(day)))?.attempts; }
    catch { attempts = null; }
    submit.hidden = !day || attempts?.length !== 3 || !globalThis.crypto?.randomUUID || savedValue(postedKey) === day;
  }
  function renderBoard(entries) {
    const best = entries.slice(0, 3);
    const rest = entries.slice(3, 100);
    const format = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
    podium.replaceChildren(...best.map(({ rank, label, score }) => {
      const card = document.createElement("li");
      card.value = rank;
      for (const [className, value] of [
        ["podium-medal", rank], ["podium-name", label], ["podium-score", format.format(score)],
      ]) {
        const item = document.createElement("span");
        item.className = className;
        item.textContent = value;
        card.append(item);
      }
      return card;
    }));
    const rows = table.tBodies[0];
    rows.replaceChildren();
    for (const { rank, label, score } of rest) {
      const row = rows.insertRow();
      for (const value of [rank, label, format.format(score)]) row.insertCell().textContent = value;
    }
    podium.hidden = best.length === 0;
    table.hidden = rest.length === 0;
  }
  async function loadBoard(options) {
    const response = await fetch(endpoint, { cache: "no-store", ...options });
    if (!response.headers.get("content-type")?.includes("application/json")) {
      throw new Error("The shared leaderboard is unavailable.");
    }
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "The shared leaderboard is unavailable.");
    day = payload.day;
    renderBoard(payload.entries);
    status.textContent = payload.entries.length ? `${day} UTC` : `No scores submitted for ${day} UTC yet.`;
    refreshSubmit();
  }
  submit.addEventListener("click", async () => {
    submit.disabled = true;
    try {
      const roundDay = day;
      const { attempts } = JSON.parse(savedValue(resultKey(roundDay)));
      const participant = savedValue(visitorKey) ?? crypto.randomUUID();
      localStorage.setItem(visitorKey, participant);
      await loadBoard({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day: roundDay, participant, attempts }),
      });
      localStorage.setItem(postedKey, roundDay);
      refreshSubmit();
      status.textContent = `Score submitted for ${roundDay} UTC.`;
    } catch (error) {
      status.textContent = error.message;
      if (new Date().toISOString().slice(0, 10) !== day) refreshBoard();
    } finally {
      submit.disabled = false;
    }
  });
  function refreshBoard() {
    loadBoard().catch(error => {
      day = undefined;
      renderBoard([]);
      refreshSubmit();
      status.textContent = error.message;
    });
  }
  window.addEventListener("storage", event => {
    if (event.key === resultKey(day) || event.key === postedKey) refreshSubmit();
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) refreshBoard();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && new Date().toISOString().slice(0, 10) !== day) refreshBoard();
  });
  refreshBoard();
}

const liveDomain = "paintswirlgame.xyz";
if (location.protocol === "https:" && [liveDomain, `www.${liveDomain}`].includes(location.hostname)) {
  const analytics = document.createElement("script");
  analytics.src = "https://data.1back.link/js/app.js";
  analytics.dataset.api = "https://data.1back.link/api/send";
  analytics.dataset.domain = liveDomain;
  analytics.async = true;
  document.head.append(analytics);
}
