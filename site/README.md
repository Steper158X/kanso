# Kanso landing page

A standalone React + Vite site. It reuses the Kanso icon and the English and Thai screenshots from the parent repository. Vite builds with relative URLs, so the same output works at a GitHub Pages project path such as `/kanso/`.

## Develop locally

Use Node.js 24 (the version used in CI). From the repository root:

```sh
npm --prefix site ci
npm --prefix site run dev
```

To serve the built site locally:

```sh
npm --prefix site run build
npm --prefix site run preview
```

Translations are in `src/copy.js`. The site starts with the visitor’s system theme and browser language (Thai or English) and remembers explicit choices locally.

## Publish to GitHub Pages

In the GitHub repository, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. Merge the site into `main`, or run the **Landing page** workflow manually on `main` if the setting was enabled after the merge.

The workflow publishes only `site/dist/`. App installers continue to come from [GitHub Releases](https://github.com/Steper158X/kanso/releases).
