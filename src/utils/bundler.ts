import { IdeFile } from '../types/ide';

/**
 * Bundles workspace HTML, CSS, and JS files into a self-contained srcDoc HTML string,
 * injecting a lightweight console/error bridge that forwards logs via postMessage.
 */
export function buildPreviewHtml(files: IdeFile[], runNonce: number): string {
  const htmlFile =
    files.find((f) => f.name.toLowerCase() === 'index.html') ??
    files.find((f) => f.language === 'html');

  const cssFiles = files.filter((f) => f.language === 'css');
  const jsFiles = files.filter((f) => f.language === 'javascript');

  const combinedCss = cssFiles.map((f) => `/* ${f.name} */\n${f.content}`).join('\n\n');
  const combinedJs = jsFiles.map((f) => `// ${f.name}\n${f.content}`).join('\n\n');

  const bridgeScript = `
<script>
(function() {
  var originTag = 'ipad-ide-console';
  function serialize(args) {
    return Array.prototype.slice.call(args).map(function(arg) {
      if (arg === null) return 'null';
      if (arg === undefined) return 'undefined';
      if (typeof arg === 'object') {
        try { return JSON.stringify(arg, null, 2); } catch (e) { return String(arg); }
      }
      return String(arg);
    }).join(' ');
  }
  ['log', 'warn', 'error', 'info'].forEach(function(level) {
    var original = console[level];
    console[level] = function() {
      try {
        window.parent.postMessage({
          source: originTag,
          level: level,
          message: serialize(arguments)
        }, '*');
      } catch (e) {}
      if (original) original.apply(console, arguments);
    };
  });
  window.addEventListener('error', function(event) {
    window.parent.postMessage({
      source: originTag,
      level: 'error',
      message: event.message + (event.lineno ? ' (line ' + event.lineno + ')' : '')
    }, '*');
  });
  window.addEventListener('unhandledrejection', function(event) {
    window.parent.postMessage({
      source: originTag,
      level: 'error',
      message: 'Unhandled Promise Rejection: ' + String(event.reason)
    }, '*');
  });
  window.addEventListener('message', function(event) {
    if (event.data && event.data.source === 'ipad-ide-eval') {
      try {
        var result = eval(event.data.code);
        window.parent.postMessage({
          source: originTag,
          level: 'info',
          message: '← ' + serialize([result])
        }, '*');
      } catch (err) {
        window.parent.postMessage({
          source: originTag,
          level: 'error',
          message: String(err)
        }, '*');
      }
    }
  });
})();
</script>`;

  let html = htmlFile
    ? htmlFile.content
    : `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Preview</title></head><body><div id="app"></div></body></html>`;

  // Remove external local stylesheet/script tags that point to workspace files so we inject live contents cleanly
  for (const css of cssFiles) {
    const escaped = css.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    html = html.replace(new RegExp(`<link[^>]*href=["']\\.?/?${escaped}["'][^>]*>`, 'gi'), '');
  }
  for (const js of jsFiles) {
    const escaped = js.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    html = html.replace(new RegExp(`<script[^>]*src=["']\\.?/?${escaped}["'][^>]*>\\s*</script>`, 'gi'), '');
  }

  const styleBlock = combinedCss ? `<style>\n${combinedCss}\n</style>` : '';
  const scriptBlock = combinedJs ? `<script>\n${combinedJs}\n</script>` : '';
  const nonceMeta = `<meta name="ide-run" content="${runNonce}" />`;

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (match) => `${match}\n${nonceMeta}\n${bridgeScript}`);
  } else {
    html = `${nonceMeta}\n${bridgeScript}\n${html}`;
  }

  if (/<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, `${styleBlock}\n</head>`);
  } else {
    html = `${styleBlock}\n${html}`;
  }

  if (/<\/body>/i.test(html)) {
    html = html.replace(/<\/body>/i, `${scriptBlock}\n</body>`);
  } else {
    html = `${html}\n${scriptBlock}`;
  }

  return html;
}
