// Runs on the Pathao merchant page: fills the "Create New Delivery" form
(() => {
  const STORAGE_KEY = "pathaoOrder";
  const MAX_AGE_MS = 60 * 60 * 1000; // ignore saved orders older than 1 hour
  let pending = null;

  const norm = (s) =>
    (s || "").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();

  function setValue(el, val) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    el.focus();
    setter.call(el, val);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  const FIELD_SEL = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea";

  function findField(label, placeholderPart, index = 0) {
    const want = norm(label);
    for (const el of document.querySelectorAll("label, span, div, p, h5, h6")) {
      if (el.children.length > 2 || norm(el.textContent) !== want) continue;
      let p = el;
      for (let i = 0; i < 4 && p.parentElement; i++) {
        p = p.parentElement;
        const f = p.querySelector(FIELD_SEL);
        if (f) return f;
      }
    }
    // fallback: by placeholder
    const list = [...document.querySelectorAll(FIELD_SEL)].filter((f) =>
      norm(f.placeholder).startsWith(placeholderPart)
    );
    return list[index] || null;
  }

  const byId = (id) => document.querySelector(`[data-testid="${id}"]`);

  const fields = () => ({
    phone: byId("order-recipient-phone") || findField("Recipient's Phone", "enter phone number", 0),
    name: byId("order-recipient-name") || findField("Recipient's Name", "type name"),
    address: byId("order-recipient-address") || findField("Recipient's Address", "enter full address"),
    amount: byId("order-amount-to-collect") || findField("Amount to Collect", "enter the amount"),
    item: byId("order-item-description") || findField("Item Description & Price", "type items"),
  });

  function banner(text, bad) {
    let el = document.getElementById("pathao-autofill-banner");
    if (!el) {
      el = document.createElement("div");
      el.id = "pathao-autofill-banner";
      el.style.cssText =
        "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:620px;" +
        "padding:12px 16px;border-radius:8px;font:14px/1.4 system-ui,sans-serif;color:#fff;" +
        "box-shadow:0 6px 20px rgba(0,0,0,.35);cursor:pointer;";
      el.title = "Click to dismiss";
      el.onclick = () => el.remove();
      document.body.appendChild(el);
    }
    el.style.background = bad ? "#c62828" : "#2e7d32";
    el.textContent = text;
    clearTimeout(el._t);
    if (!bad) el._t = setTimeout(() => el.remove(), 3000);
  }

  function fill(d) {
    const f = fields();
    if (!f.name || !f.address || !f.phone) return false;

    const dispatch = /dispatch/i.test(d.note || "");
    const paid = /\bpaid\b/i.test(d.note || "");

    setValue(f.name, d.name || "");
    setValue(f.address, d.address || "");
    setValue(f.phone, d.phone || "");

    if (f.amount) {
      if (dispatch) setValue(f.amount, "");                 // do not type amount
      else if (paid) setValue(f.amount, "0");               // already paid
      else if (d.total != null) setValue(f.amount, String(Math.round(d.total)));
    }
    if (f.item) {
      if (!dispatch && paid) setValue(f.item, "PAID");
      else if (f.item.value.trim() === "PAID") setValue(f.item, "");
    }

    if (dispatch) {
      banner("⚠ 'Dispatch' found in the Shopify notes – the price might be HIGHER. Amount to Collect was left EMPTY. Check it manually. (click to dismiss)", true);
    } else if (paid) {
      banner("✔ Filled (note says PAID → Amount 0, Item = PAID)", false);
    } else {
      banner("✔ Filled: " + d.name, false);
    }
    return true;
  }

  function isFresh(d) { return d && Date.now() - d.ts < MAX_AGE_MS; }

  let lastFilledTs = 0;

  function tryFill() {
    if (!pending) return;
    try {
      if (fill(pending)) { lastFilledTs = pending.ts; pending = null; }
    } catch (e) { console.error(e); }
  }

  setInterval(tryFill, 700);

  try {
    chrome.storage.onChanged.addListener((ch) => {
      if (ch[STORAGE_KEY] && ch[STORAGE_KEY].newValue) {
        pending = ch[STORAGE_KEY].newValue;
        tryFill();
      }
    });
  } catch (e) {}

  // Manual button
  const btn = document.createElement("button");
  btn.textContent = "⬇ Fill from Shopify";
  btn.style.cssText =
    "position:fixed;right:16px;bottom:16px;z-index:2147483646;padding:8px 12px;border:0;border-radius:8px;" +
    "background:#e53935;color:#fff;font:13px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.3);";
  btn.onclick = () => {
    chrome.storage.local.get(STORAGE_KEY, (r) => {
      if (!r[STORAGE_KEY]) return banner("No Shopify order saved yet. Open the order page first.", true);
      if (!fill(r[STORAGE_KEY])) banner("Open the 'Create New Delivery' form first.", true);
    });
  };
  document.body.appendChild(btn);
})();
