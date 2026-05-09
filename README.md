# Link Loom

A small dashboard app for organizing links to docs, files, folders, tools, and other shared resources.

## Run Locally

```sh
node server.js
```

Then open `http://127.0.0.1:4173`.

## GitHub Pages Demo

The app includes a static fallback for GitHub Pages. When the Node API is not available, it stores demo data in browser storage and creates read-only share links that encode a snapshot in the URL.

For GitHub Pages, publish the `public/` folder. This repo includes a Pages workflow that deploys `public/` from the `main` branch.
