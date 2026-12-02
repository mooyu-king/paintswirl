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

const liveDomain = "paintswirlgame.xyz";
if (location.protocol === "https:" && [liveDomain, `www.${liveDomain}`].includes(location.hostname)) {
  const analytics = document.createElement("script");
  analytics.src = "https://data.1back.link/js/app.js";
  analytics.dataset.api = "https://data.1back.link/api/send";
  analytics.dataset.domain = liveDomain;
  analytics.async = true;
  document.head.append(analytics);
}
