import type { CustomPageMeta } from '../shared/custom-widgets';

export interface RenderSpaHtmlOptions {
  basePath: string;
  entryJs: string;
  entryCss: string;
  hasCustomWidgets: boolean;
  customPages: CustomPageMeta[];
}

export function renderSpaHtml(options: RenderSpaHtmlOptions): string {
  const prefix = options.basePath;
  const assetBase = `${prefix}/_assets`;
  const configJson = JSON.stringify({
    basePath: prefix,
    hasCustomWidgets: options.hasCustomWidgets,
    customPages: options.customPages,
  }).replace(/</g, '\\u003c');

  const cssTag = options.entryCss
    ? `<link rel="stylesheet" href="${assetBase}/${options.entryCss}" />`
    : '';

  return `<!doctype html>
<html lang="en" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex, nofollow" />
    <title>PulseEdge Analytics</title>
    ${cssTag}
  </head>
  <body class="bg-[#18181b] text-zinc-100 antialiased selection:bg-emerald-500/25 selection:text-emerald-200">
    <div id="root"></div>
    <script>window.__PULSEEDGE_CONFIG__=${configJson};</script>
    <script type="module" src="${assetBase}/${options.entryJs}"></script>
  </body>
</html>`;
}
