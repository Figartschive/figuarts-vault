# Figuarts Vault — starter PWA

A free, mobile-first personal Dragon Ball S.H.Figuarts tracker.

## What is included
- Dark, image-card collection interface
- Dashboard totals: owned copies, money spent, estimated value, gain/loss
- Local catalog, wishlist, search and sorting
- Add/edit/delete releases
- MSRP, purchase price, market estimate, condition, box condition, completeness and notes
- eBay sold/active search links per release
- JSON backup export/import
- Offline app shell after first visit (PWA service worker)

## Important starter limitations
- This is a working starter app, not yet a complete 211+ release catalog.
- It starts with the Nappa -Event Exclusive Color Edition- entry from your existing tracker:
  MSRP $70; paid $100; saved market estimate $150 (based on only two comparable sales); opened, complete, figure/accessories mint, box mint.
- Market prices are not automatically synchronized. eBay's public Browse API returns active listings; sold-price API access is restricted. The app therefore opens targeted sold searches and lets you save an estimate. Do not treat active asking prices as sold values.
- Data is stored in this browser on this device. Use Export Backup regularly. Clearing browser/site data can erase the local collection.

## Free iPhone install
1. Create a free GitHub account if you do not have one.
2. Create a new public repository named `figuarts-vault`.
3. Upload `index.html`, `manifest.webmanifest`, and `sw.js` to the repository root.
4. In repository Settings → Pages, choose Deploy from a branch, select `main` and `/ (root)`, then Save.
5. Open the published HTTPS URL in Safari on your iPhone.
6. Tap Share → Add to Home Screen → Add.

GitHub Pages is static hosting; no server or paid subscription is required for this local-only version. Keep the repository public only if you are comfortable with the app's source being public. Your collection data remains in your phone's browser storage and is not uploaded by this starter app.

## Next build phase
Import and verify the full Dragon Ball S.H.Figuarts catalog from TAMASHII WEB, distinguishing first releases, reissues, event/store exclusives and regional variants. Then decide on an allowed price-data source for automated market estimates. eBay's official Marketplace Insights API is limited release; third-party sold-data APIs may charge or impose quotas.
