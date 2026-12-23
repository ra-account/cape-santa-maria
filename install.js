/* "Add to phone" button. Website only. It sits beside the Light mode button and takes no other room.
   Android Chrome installs in one tap when the browser offers it; otherwise a short how-to opens.
   Hidden on computers and when the page is already running from the home screen. */
(() => {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const mode = document.getElementById("mode");
  if (!mode || installed || !(ios || android)) return;

  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:8px";
  mode.replaceWith(row);
  const button = Object.assign(document.createElement("button"),
    { type: "button", id: "addphone", className: "mode", textContent: "Add to phone" });
  row.append(button, mode);

  const style = document.createElement("style");
  style.textContent =
    "#howto{margin:auto auto 0;width:min(100%,440px);max-width:100%;border:1px solid var(--line);border-bottom:0;" +
    "border-radius:14px 14px 0 0;background:var(--panel);color:var(--ink);padding:18px 20px calc(18px + env(safe-area-inset-bottom,0px))}" +
    "#howto::backdrop{background:rgba(0,0,0,.6)}#howto ol{padding-left:20px;margin:10px 0}#howto li{margin:6px 0}" +
    "#howto h2{margin:0;font-size:20px}#howto h2::after{display:none}";
  document.head.append(style);

  const steps = ios
    ? ["Open this page in <b>Safari</b>.",
       "Tap <b>Share</b> (the square with an arrow). If you don’t see it, tap the menu button by the address bar first.",
       "Scroll down and tap <b>Add to Home Screen</b>.",
       "Leave <b>Open as Web App</b> on if it shows, then tap <b>Add</b>."]
    : ["Open this page in <b>Chrome</b>.",
       "Tap the <b>⋮</b> menu.",
       "Tap <b>Install and create shortcut</b> or <b>Add to Home screen</b>.",
       "Tap <b>Install</b> or <b>Add</b>."];
  const howto = document.createElement("dialog");
  howto.id = "howto";
  howto.setAttribute("aria-labelledby", "howtotitle");
  howto.innerHTML = `<h2 id="howtotitle">Add to your home screen</h2><ol>${steps.map(s => `<li>${s}</li>`).join("")}</ol>` +
    `<p class="sm">Came here from WhatsApp or Facebook? Open the link in your browser first.</p>` +
    `<form method="dialog"><button class="btn">Got it</button></form>`;
  document.body.append(howto);
  howto.addEventListener("click", e => { if (e.target === howto) howto.close(); });   // tap outside to close

  let prompt = null;
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; });
  addEventListener("appinstalled", () => button.remove());
  button.addEventListener("click", async () => {
    if (!prompt) return howto.showModal();
    const offer = prompt; prompt = null;          // the browser allows each offer to be used once
    offer.prompt();
  });
})();
