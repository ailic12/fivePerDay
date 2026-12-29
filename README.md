# 5 a Day – Fruit & Veg Tracker (PWA)

An installable, offline-capable web app for tracking daily fruit & vegetable portions.
Data is stored only on the phone (localStorage); nothing is sent to a server.

## Install on your phone
The app must be served over **HTTPS** (any static host: GitHub Pages, Netlify, Cloudflare Pages…).
Upload this folder as-is, then open the URL on your phone:
- **Android (Chrome):** menu ⋮ → *Install app* / *Add to Home screen*
- **iPhone (Safari):** Share ⎋ → *Add to Home Screen*

## Bring in your existing data
Settings → *Import Excel (.xlsx)* and pick your "5 a day.xlsx".
Sheets named `March` … `December` use the "Year for sheets without a year suffix" setting;
sheets like `January27` are read as 2027.

## Files
index.html, style.css, app.js – the app · sw.js – offline cache · manifest.webmanifest + icons/ – install metadata
xlsx.full.min.js – SheetJS (Apache-2.0), loaded only when importing Excel.
