// Runs on the Shopify order page: reads the order and saves it to chrome.storage
(() => {
  const STORAGE_KEY = "pathaoOrder";
  const IS_TOP = window === window.top;
  let lastDiag = "";

  const SECTION_HEADINGS = ["customer", "shipping address", "billing address", "conversion", "tags", "additional details", "timeline"];
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PHONE_RE = /^\+?[\d\s\-().]{8,}$/;
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "SVG"]);

  // Reads visible text INCLUDING text inside shadow DOM (Shopify's web components)
  function getLines() {
    const out = [];
    let buf = "";
    const flush = () => {
      const t = buf.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
      if (t) out.push(t);
      buf = "";
    };
    function walk(n) {
      if (n.nodeType === 3) {
        const pe = n.parentElement;
        if (pe && /^pre/.test(getComputedStyle(pe).whiteSpace)) {
          // text that keeps its own line breaks (white-space: pre-line / pre-wrap)
          n.nodeValue.split("\n").forEach((part, i) => { if (i > 0) flush(); buf += part; });
        } else {
          buf += n.nodeValue;
        }
        return;
      }
      if (n.nodeType === 11) { n.childNodes.forEach(walk); return; }
      if (n.nodeType !== 1) return;
      if (SKIP_TAGS.has(n.tagName.toUpperCase())) return;
      if (n.tagName === "BR") { flush(); return; }   // <br> = new line
      const cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      const block = cs.display !== "inline" && cs.display !== "contents";
      if (block) flush();
      if (n.tagName === "SLOT") {
        const a = n.assignedNodes({ flatten: true });
        (a.length ? a : [...n.childNodes]).forEach(walk);
      } else if (n.shadowRoot) {
        n.shadowRoot.childNodes.forEach(walk);
      } else {
        n.childNodes.forEach(walk);
      }
      if (block) flush();
    }
    walk(document.body);
    flush();
    return out;
  }

  function normPhone(raw) {
    let d = (raw || "").replace(/\D/g, "");
    if (d.startsWith("880")) d = d.slice(3);
    if (d && !d.startsWith("0")) d = "0" + d;
    return d; // +880 1762-044283 -> 01762044283
  }

  function scan() {
    const m = location.pathname.match(/\/orders\/(\d+)/);
    const L = getLines();
    const lower = L.map((l) => l.toLowerCase());
    lastDiag = `read ${L.length} text lines; URL path: ${location.pathname}`;

    // ---------- Shipping address block ----------
    let start = -1, end = -1;
    const iHead = lower.findIndex((l) => l.startsWith("shipping address"));
    if (iHead >= 0) {
      start = iHead + 1;
      end = lower.findIndex((l, i) => i >= start && (l.startsWith("billing address") || l.startsWith("same as shipping address")));
      if (end < 0) end = Math.min(L.length, start + 12);
    } else {
      // heading not rendered: anchor on "View map" / "Same as shipping address"
      end = lower.indexOf("view map");
      if (end < 0) end = lower.findIndex((l) => l.startsWith("same as shipping address"));
      if (end < 0) {
        lastDiag += "; no 'Shipping address' heading and no 'View map' line";
        if (IS_TOP) console.log("[Pathao Autofill] page text lines:", L);
        return null;
      }
      for (let i = end - 1; i >= 0; i--) {
        if (EMAIL_RE.test(L[i]) || /^\d+ orders?$/i.test(L[i])) { start = i + 1; break; }
      }
      if (start < 0) {
        lastDiag += "; couldn't find where the shipping block starts";
        if (IS_TOP) console.log("[Pathao Autofill] page text lines:", L);
        return null;
      }
    }

    const block = L.slice(start, end).filter((l) => !/^(view map|edit|\.\.\.|…|⋯)$/i.test(l));
    // drop customer contact lines (phone / "No phone number") that sit before the shipping name
    while (block.length && (PHONE_RE.test(block[0]) || /^no (phone|email)/i.test(block[0]))) block.shift();
    if (!block.length || /^no shipping address/i.test(block[0])) {
      lastDiag += "; shipping address block is empty";
      return null;
    }

    let phoneIdx = -1;
    block.forEach((l, i) => { if (i > 0 && PHONE_RE.test(l)) phoneIdx = i; });
    const name = block[0];
    const addrLines = block.slice(1, phoneIdx >= 0 ? phoneIdx : undefined);
    const address = addrLines.join("\n");
    const phone = phoneIdx >= 0 ? normPhone(block[phoneIdx]) : "";

    // ---------- Order total ----------
    let total = null;
    const iSub = lower.indexOf("subtotal");
    for (let i = Math.max(iSub, 0); i < L.length && total === null; i++) {
      if (/^total(\s|$)/i.test(L[i]) && !/^total\s+sales/i.test(L[i])) {
        const chunk = [L[i], L[i + 1] || "", L[i + 2] || ""].join(" ");
        const mm = chunk.match(/(\d[\d,]*\.\d{2})/);
        if (mm) total = parseFloat(mm[1].replace(/,/g, ""));
      }
    }

    // ---------- Notes ----------
    let noteLines = [];
    const iNotes = lower.indexOf("notes");
    if (iNotes >= 0) {
      let e = L.length;
      for (let i = iNotes + 1; i < L.length; i++) {
        if (SECTION_HEADINGS.includes(lower[i])) { e = i; break; }
      }
      noteLines = L.slice(iNotes + 1, e);
    } else {
      // no "Notes" heading: note text (if any) sits before the customer's name line
      let iOrders = -1;
      for (let i = 0; i < start; i++) if (/^\d+ orders?$/i.test(L[i])) { iOrders = i; break; }
      if (iOrders > 0) noteLines = L.slice(0, iOrders - 1);
    }
    const note = noteLines
      .filter((l) => !/^(skip to content|no notes.*|\+|edit|notes)$/i.test(l))
      .join(" ");

    return { orderId: m ? m[1] : "", name, address, phone, total, note };
  }

  // ---- small on-page toast ----
  function toast(text, bad) {
    let el = document.getElementById("pathao-autofill-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "pathao-autofill-toast";
      el.style.cssText =
        "position:fixed;left:16px;bottom:64px;z-index:2147483647;max-width:360px;padding:10px 14px;" +
        "border-radius:8px;font:13px/1.4 system-ui,sans-serif;color:#fff;box-shadow:0 4px 16px rgba(0,0,0,.3);";
      document.body.appendChild(el);
    }
    el.style.background = bad ? "#c62828" : "#2e7d32";
    el.textContent = text;
    clearTimeout(el._t);
    el._t = setTimeout(() => el.remove(), bad ? 9000 : 5000);
  }

  function save(data) {
    console.log("[Pathao Autofill] parsed order:", data);
    chrome.storage.local.set({ [STORAGE_KEY]: { ...data, ts: Date.now() } });
    const summary = `${data.name} | ${data.phone} | ৳${data.total != null ? Math.round(data.total) : "?"}` +
      (data.note ? ` | note: ${data.note.slice(0, 40)}` : "");
    if (/dispatch/i.test(data.note)) {
      toast("⚠ 'Dispatch' found in notes – the price might be higher. Amount to Collect will NOT be filled.\n" + summary, true);
    } else {
      toast("✔ Sent to Pathao: " + summary);
    }
  }

  // Manual button
  const btn = document.createElement("button");
  btn.textContent = "➤ Send to Pathao";
  btn.style.cssText =
    "position:fixed;left:16px;bottom:16px;z-index:2147483646;padding:8px 12px;border:0;border-radius:8px;" +
    "background:#e53935;color:#fff;font:13px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.3);";
  btn.onclick = () => {
    try {
      const data = scan();
      if (data) return save(data);
      toast("Couldn't read the order. Details: " + lastDiag, true);
    } catch (e) { toast("Extension was reloaded – refresh this page.", true); }
  };
  if (IS_TOP) document.body.appendChild(btn);
})();
