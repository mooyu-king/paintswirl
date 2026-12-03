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

const game = document.querySelector(".game-player");
if (game) {
  const frame = game.querySelector(".game-frame");
  const modes = [...document.querySelectorAll(".game-modes [data-game-mode]")];
  const hints = [...game.querySelectorAll("[data-game-hint]")];
  const direct = game.querySelector("[data-game-direct]");
  let playerDocument;
  let observer;

  const updateMode = () => {
    const active = modes.find(link => "#" + link.dataset.gameMode === frame.contentWindow.location.hash) ?? modes[0];
    modes.forEach(link => {
      if (link === active) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });
    hints.forEach(hint => { hint.hidden = hint.dataset.gameHint !== active.dataset.gameMode; });
    direct.href = active.href;
  };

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
    frame.contentWindow.addEventListener("hashchange", updateMode);
    updateMode();
  };

  frame.addEventListener("load", attachPlayer);
  attachPlayer();
  modes.forEach(link => link.addEventListener("click", (event) => {
    if (!playerDocument || frame.contentDocument !== playerDocument ||
        event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    frame.contentWindow.location.replace(link.href);
  }));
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
