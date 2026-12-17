// HTML/SVG documents may load external https scripts, styles, images and fonts (static or added at run time).
// Network connections, workers, forms and nested frames stay blocked. Outer documents may host the isolated srcdoc;
// artifact documents cannot embed further frames.
export function htmlPolicy(hostFrame = false) {
  const https = " https:";
  return ["default-src 'none'", "script-src 'unsafe-inline'" + https, "style-src 'unsafe-inline'" + https,
    "img-src data: blob:" + https, "font-src data:" + https, "connect-src 'none'",
    hostFrame ? "frame-src 'self' about:" : "frame-src 'none'", "worker-src 'none'",
    "form-action 'none'", "base-uri 'none'", "object-src 'none'"].join("; ");
}

// Runs inside every artifact document. A srcdoc document resolves "#x" against the page that hosts it, so a plain
// in-document link would navigate the frame away from the artifact. Complete clicked fragment links inside the document
// instead. Script-driven location.hash and scrollIntoView already work natively and are left alone.
export const hashLinkScript = String.raw`(function artifactHashLinks() {
  const decode = text => { try { return decodeURIComponent(text); } catch (_) { return text; } };
  function jump(hash) {
    const raw = hash.slice(1), id = decode(raw);
    const find = name => name ? document.getElementById(name) || document.getElementsByName(name)[0] : null;
    const target = find(raw) || find(id);
    try { location.hash = hash; } catch (_) { /* the scroll below still runs */ }
    if (target) target.scrollIntoView();
    else if (!id || id.toLowerCase() === "top") scrollTo(0, 0);
  }
  addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element)) return;
    const link = event.target.closest("a, area");
    const href = link && (link.getAttribute("href") ?? link.getAttribute("xlink:href"));
    if (typeof href !== "string" || href[0] !== "#") return;
    event.preventDefault();
    jump(href);
  });
})`;
