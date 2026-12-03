# Shopify → Pathao Autofill

A small Chrome extension that copies the shipping details of a **Shopify order** into the **Pathao Courier merchant "Create New Delivery"** form with one click, so you don't have to retype each order by hand.

> Not affiliated with, endorsed by, or sponsored by Shopify or Pathao. Both pages can change their layout at any time, which may break the extension (see [Troubleshooting](#troubleshooting)).

---

## Features

- One click on the Shopify order page sends the data; the Pathao form fills itself.
- Fills **Recipient's Name**, **Recipient's Address**, **Recipient's Phone** and **Amount to Collect**.
- Converts phone numbers to the local format: `+880 1762-044283` → `01762044283`.
- Rounds the amount to a whole number (no decimals): `৳1,008.96` → `1009`.
- Reads the Shopify **Notes** and reacts to keywords (see [Note rules](#note-rules)).
- Works across separate browser tabs (Shopify in one tab, Pathao in another).
- No server, no account, no network requests. Data stays in your browser.

---

## How it works

The extension has two content scripts that talk through `chrome.storage.local`:

| Script | Runs on | Job |
|---|---|---|
| `shopify.js` | Shopify admin order page | Adds a **➤ Send to Pathao** button. On click it reads the order and saves it. |
| `pathao.js` | Pathao merchant panel | Listens for a saved order and fills the **Create New Delivery** form. Also adds a **⬇ Fill from Shopify** button to refill manually. |

Nothing is read or filled automatically on page load. Everything starts when you click the button.

---

## Field mapping

| Shopify | Pathao field | Example |
|---|---|---|
| First line of the Shipping address | Recipient's Name | `Nithora Mehrab` |
| Lines between the name and the phone | Recipient's Address (kept on separate lines) | `House 28, Road 43, Gulshan 2, Dhaka`<br>`Dhaka`<br>`Bangladesh` |
| Phone line of the Shipping address | Recipient's Phone | `+880 1521-319102` → `01521319102` |
| Order **Total** | Amount to Collect | `৳1,008.96` → `1009` |

Fields that are **not** filled: Recipient's Secondary Phone, Delivery Area, Delivery Type, Weight, Quantity, Special Instructions, Merchant Order ID. Set these yourself.

---

## Note rules

The extension reads the order's **Notes** box (not the "Paid" badge and not the timeline).

| Note contains | What happens |
|---|---|
| `dispatch` | A red warning appears on both Shopify and Pathao saying the price might be higher. **Amount to Collect is left empty.** |
| `paid` (whole word) | **Amount to Collect = `0`** and **Item Description & Price = `PAID`**. |
| Both `dispatch` and `paid` | `dispatch` wins: warning shown, amount and item description are not filled. |
| Neither | Normal fill using the order total. |

Matching is case-insensitive. `unpaid` does **not** count as `paid`.

---

## Installation

The extension is not on the Chrome Web Store, so you load it manually:

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome (or any Chromium browser such as Edge or Brave).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the project folder (the one containing `manifest.json`).
5. **Refresh** your Shopify and Pathao tabs. Pages that were already open do not get the extension until they are refreshed.

To update after changing the code: click the reload icon on the extension card in `chrome://extensions`, then refresh both tabs.

---

## Usage

1. Open a Shopify order page (`admin.shopify.com/store/<your-store>/orders/<id>`).
2. Click **➤ Send to Pathao** (bottom left of the page).
3. A green toast confirms what was read, for example:
   `✔ Sent to Pathao: Nithora Mehrab | 01521319102 | ৳1009`
4. Open the Pathao **Create New Delivery** page in another tab. The form is filled.
5. Fill the remaining fields (Delivery Area, weight, etc.), check everything, and save.

If the Pathao form is not open when you click send, it fills as soon as you open it.
To refill the form with the last order you sent, click **⬇ Fill from Shopify** (bottom right of the Pathao page).

---

## Project structure

```
.
├── manifest.json   # Manifest V3 config, permissions and the pages each script runs on
├── shopify.js      # Reads the Shopify order, adds the "Send to Pathao" button
└── pathao.js       # Fills the Pathao form, adds the "Fill from Shopify" button
```

---

## Configuration

### Which sites the extension runs on

Edit `content_scripts[].matches` in `manifest.json`:

```json
"matches": ["https://admin.shopify.com/*", "https://*.myshopify.com/admin/*"]
```
```json
"matches": ["https://*.pathao.com/*"]
```

If your Pathao panel uses a different domain, change the second pattern.

### Rounding

In `pathao.js`, the amount is rounded to the nearest whole taka:

```js
String(Math.round(d.total))
```

Use `Math.floor` to always round down or `Math.ceil` to always round up.

### Keywords

The `dispatch` and `paid` checks are regular expressions in `pathao.js` (inside `fill`) and `shopify.js` (inside `save`). Change them there if you use different words in your notes.

---

## Permissions and privacy

- The only permission requested is **`storage`**, used to pass the order from the Shopify tab to the Pathao tab.
- The extension only runs on the Shopify admin and Pathao domains listed in `manifest.json`.
- It makes **no network requests** and sends nothing to any server. The last sent order (name, address, phone, total, note) is kept in `chrome.storage.local` on your own machine and is overwritten by the next order.

---

## Troubleshooting

**"Couldn't read the order" (red message on Shopify)**
Shopify's page layout may have changed. Open DevTools (F12) → Console and look for the `[Pathao Autofill] page text lines:` log, then open an issue with that output (remove customer details first).

**Name, address or phone are wrong or merged**
Click **➤ Send to Pathao** with the Console open and check the `[Pathao Autofill] parsed order:` log. It shows exactly what was read.

**Nothing happens on Pathao**
- Make sure you are on the *Create New Delivery* form and that you refreshed the tab after installing or reloading the extension.
- Try the **⬇ Fill from Shopify** button.

**Phone loses its leading zero**
The Pathao phone box is a number-type input. After a fill, check that it shows `01…`. If not, please open an issue.

**Fields stopped filling after a Pathao update**
The Pathao fields are found by their `data-testid` attributes (for example `order-recipient-phone`, `order-amount-to-collect`) with a label/placeholder fallback. If Pathao renames them, update the `fields` function in `pathao.js`.

---

## Limitations

- Built for the current layouts of Shopify admin and the Pathao merchant panel; both can change.
- Reads the order's **Total** line, so it does not account for refunds or edits made after the total is displayed.
- Only the shipping address block is used, not the billing address.
- Delivery Area is a search dropdown on Pathao and is not filled.

---

## Contributing

Issues and pull requests are welcome. If a page layout change breaks the extension, the most helpful thing is the console output described in [Troubleshooting](#troubleshooting) (with personal details removed).

---

## License

MIT. Add a `LICENSE` file to the repository if you want to publish it under this license.
