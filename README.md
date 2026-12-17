# Figuarts Vault

A Funko-app-style tracker for **official Dragon Ball S.H.Figuarts** figures: browse every release from 2009 to upcoming, view photos and details, add figures to your collection or wishlist, and see what your collection is worth from eBay prices.

It's a static web app (no server, no build step) that installs to your phone's home screen.

## What's in it

| | |
|---|---|
| **Home** | Collection value, total paid, gain/loss, total retail (MSRP), plus shelves for upcoming releases, latest releases, your most valuable figures and figures rising in value |
| **Catalog** | Every official S.H.Figuarts Dragon Ball release: search, filter by series / release type / year / owned / upcoming, sort by date, name, value or MSRP. Tap **+** to add a figure, **♥** to wishlist it |
| **Figure page** | Official photo gallery, estimated value with a weekly price chart, low / average / high, recent eBay sales, original Japanese retail price (and a USD estimate), release date, re-releases, release type, size, set contents and description |
| **My copy** | Quantity, price paid, your own value override, condition, box, date and place bought, notes |
| **Collection / Wishlist** | Totals, search, sort; export to CSV; backup and restore (JSON) |

Your collection is stored on your device (browser local storage). Use **Settings → Back up collection** to move it to another device. Collections from the previous version of the app are carried over automatically.

## Data

* **Catalog**: `data/catalog.json`, built by `scripts/build-catalog.mjs` from Bandai Spirits' own product database at tamashiiweb.com, using the official English product names. Only products whose brand is S.H.Figuarts and whose series is a Dragon Ball title are kept. Figuarts ZERO, Figuarts mini, third-party and knock-off figures are excluded. Re-releases (resales, second shipments, lottery sales) are merged into the original figure.
* **Prices**: `data/prices.json`, built by `scripts/update-prices.mjs` using eBay's official APIs. Each value is the median of matching listings after outliers are removed. Lots, customs, knock-offs (e.g. Demoniacal Fit), parts-only listings and the wrong variant (e.g. an event-exclusive color) are filtered out.

Both update automatically every Monday through the GitHub Action in `.github/workflows/update-data.yml`. You can also run it any time from **Actions → Weekly catalog & price update → Run workflow**.

## Setup

### 1. Publish with GitHub Pages
Repository **Settings → Pages → Build and deployment**: Source "Deploy from a branch", branch `main`, folder `/ (root)`. Then open the site on your phone and use **Share → Add to Home Screen**.

### 2. Switch on eBay prices
eBay doesn't allow its sold-listing pages to be scraped, so prices come from eBay's developer API:

1. Create a free account at <https://developer.ebay.com> and create a **Production** application keyset.
2. In this repository go to **Settings → Secrets and variables → Actions** and add:
   * `EBAY_CLIENT_ID`: the App ID (Client ID)
   * `EBAY_CLIENT_SECRET`: the Cert ID (Client Secret)
3. Run the workflow once from the Actions tab.

**Sold prices versus asking prices:** eBay's sold-listing data (the *Marketplace Insights API*) is only available to developers eBay approves. You can request access from your developer account. Until it's granted, the updater uses the standard *Browse API*, which returns current Buy It Now listings. The app labels those values as asking prices, not sales. Once Insights access is granted, the same job switches to sold listings automatically.

Without keys, the app still works: each figure page links to its eBay sold-listings search, and you can enter your own value under **My copy**.

### eBay price reader (no keys needed)
**Settings → eBay price reader** gives you a bookmark (`js/price-reader.js`). On a figure's page, tap **eBay sold**, then run the bookmark on the eBay results page in your own browser. It reads the prices shown, skips lots, parts, knock-offs, other versions, non-USD prices and eBay's "fewer words" results, and drops extreme prices. It then shows the listings it used so you can untick any mistakes. **Save to Figuarts Vault** stores the middle price as that figure's value on your device, along with a history of your checks. If you use the app from a home-screen icon, use **Copy** on eBay and **Paste price** in the app instead, because phones keep home-screen apps' data separate from the browser.

Value priority: your own value in **My copy**, then your latest price-reader check, then the weekly eBay value (only if it's newer than your check).

## Running the scripts locally

```bash
node scripts/build-catalog.mjs          # incremental: new and recent pages only
node scripts/build-catalog.mjs --full   # re-check every Tamashii product page (~1 hour)
EBAY_CLIENT_ID=... EBAY_CLIENT_SECRET=... node scripts/update-prices.mjs
```
Requires Node 20+.

---
Fan-made, and not affiliated with Bandai Spirits, Tamashii Nations, Toei Animation or eBay. Product names and photos belong to their owners.
