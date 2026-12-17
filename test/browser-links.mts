import assert from "node:assert/strict";
import type { FrameLocator, Page, Route } from "playwright-core";
import type { startServerFixture } from "./browser-server.mjs";

type Server = Awaited<ReturnType<typeof startServerFixture>>;

// In-document navigation must stay inside the artifact. Only safe, ordinary document features are used here.
const filler = '<div style="height:1600px">spacer</div>';
export const hashDocument = (extra = "") => '<!doctype html><html><head><title>Links</title><style>#section:target{color:green}</style></head><body>'
  + '<a id="jump" href="#section">Jump</a> <a id="totop" href="#">Top</a> <a id="topname" href="#top">Top name</a> <a id="encoded" href="#a%20b">Encoded</a> <a id="missing" href="#nothing-here">Missing</a>'
  + '<button id="prog-hash" onclick="location.hash=\'#section\'">hash</button>'
  + '<p id="still">still here</p><svg width="80" height="20"><a id="svglink" href="#section"><text x="0" y="14">svg</text></a></svg>' + filler
  + '<h2 id="section">Section</h2><h3 id="a b">Spaced</h3><p id="hashes"></p><script>addEventListener("hashchange",()=>{document.getElementById("hashes").textContent=location.hash})</script>' + filler + extra + "</body></html>";

const scrollOf = (child: FrameLocator) => child.locator("#still").evaluate(() => ({ y: Math.round(window.scrollY), top: Math.round(document.getElementById("section")!.getBoundingClientRect().top), hash: location.hash }));

async function exercise(child: FrameLocator, label: string, pages: () => string[]) {
  const reset = () => child.locator("#still").evaluate(() => { location.hash = "#reset"; window.scrollTo(0, 0); });
  for (const [id, expected] of [["#jump", "#section"], ["#svglink", "#section"], ["#prog-hash", "#section"]] as const) {
    await reset();
    const before = pages().join("|");
    await child.locator(id).click();
    await child.locator("#still").waitFor().catch(() => assert.fail(label + " " + id + ": the document vanished: " + pages().join("|")));
    await new Promise(done => setTimeout(done, 350));
    assert.equal(await child.locator("#still").count(), 1, label + " " + id + ": the document survives");
    const at = await scrollOf(child);
    assert.ok(at.y > 800 && Math.abs(at.top) < 4, label + " " + id + ": scrolled to the target " + JSON.stringify(at));
    assert.equal(at.hash, expected, label + " " + id + ": location.hash");
    assert.equal(pages().join("|"), before, label + " " + id + ": no frame navigated");
  }
  // :target styling follows the fragment, and "#" / "#top" return to the top.
  assert.equal(await child.locator("#section").evaluate(el => getComputedStyle(el).color), "rgb(0, 128, 0)", label + ": :target applies");
  await child.locator("#totop").click();
  await new Promise(done => setTimeout(done, 250));
  assert.equal((await scrollOf(child)).y, 0, label + ": # returns to the top");
  await child.locator("#jump").click();
  await child.locator("#topname").click();
  await new Promise(done => setTimeout(done, 250));
  assert.equal((await scrollOf(child)).y, 0, label + ": #top returns to the top");
  await child.locator("#encoded").click();
  await new Promise(done => setTimeout(done, 250));
  assert.ok((await scrollOf(child)).y > 1500, label + ": percent-encoded fragment finds id with a space");
  await child.locator("#jump").click();
  await child.locator("#missing").click();
  await new Promise(done => setTimeout(done, 250));
  assert.equal(await child.locator("#still").count(), 1, label + ": a missing target keeps the document");
}

export async function testHashLinks(page: Page, server: Server) {
  const panelChild = page.frameLocator('iframe[title="아티팩트 실행 화면"]').frameLocator('iframe[title="아티팩트 문서"]');
  const panelFrames = () => page.frames().map(frame => frame.url().replace(/:\d+/, ":<port>").replace(/#.*$/, ""));
  await page.getByRole("button", { name: "테스트 결과 아티팩트 열기", exact: true }).first().click();
  await panelChild.locator("#counter").waitFor();
  await page.evaluate(source => (window as any).fixture.append("html", source), hashDocument());
  await panelChild.locator("#still").waitFor();
  await exercise(panelChild, "panel", panelFrames);

  // The same document survives an older version and returning to the latest, and a new version keeps working.
  await page.getByRole("button", { name: "아티팩트 버전", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "버전 1", exact: true }).click();
  await panelChild.locator("#counter").waitFor();
  await page.getByRole("button", { name: "아티팩트 버전", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "최신 버전 따라가기" }).click();
  await panelChild.locator("#still").waitFor();
  await panelChild.locator("#jump").click();
  await new Promise(done => setTimeout(done, 300));
  assert.equal(await panelChild.locator("#still").count(), 1, "panel: version round trip keeps links working");

  // A document that mentions an external URL runs in full at once: no consent notice, scripts run, anchors stay inside.
  await page.evaluate(source => (window as any).fixture.append("html", source), hashDocument('<p><a id="ext" href="https://example.invalid/x">external</a></p>'));
  await panelChild.locator("#ext").waitFor();
  await panelChild.locator("#prog-hash").waitFor();
  assert.equal(await page.getByTestId("artifact-external-notice").count(), 0, "panel: no external-resource notice");
  assert.equal(await page.getByRole("button", { name: /외부 리소스 허용|외부 리소스 차단|Allow external resources|Block external resources/ }).count(), 0, "panel: no consent toggle");
  await exercise(panelChild, "panel external", panelFrames);

  const sessionId = "hash-links";
  const artifact = (await server.rpc("artifact.list", { sessionId })).items[0];
  const { url } = await server.rpc("artifact.manage", { sessionId, artifactId: artifact.artifactId, action: { type: "web", version: artifact.headVersion } });
  const web = await page.context().newPage();
  const errors: string[] = [];
  web.on("pageerror", error => errors.push(error.message));
  try {
    await web.goto(url);
    const child = web.frameLocator("iframe");
    const webFrames = () => web.frames().map(frame => frame.url().replace(/:\d+/, ":<port>").replace(/#.*$/, ""));
    await child.locator("#ext").waitFor();
    await child.locator("#prog-hash").waitFor();
    assert.equal(await web.getByRole("button").count(), 0, "web: no consent toggle");
    assert.equal(await web.getByRole("region").count(), 0, "web: no consent notice");
    await exercise(child, "web external", webFrames);
    assert.deepEqual(errors, []);
  } finally { await web.close(); }

  // A plain (non-external) document in the web view, before any consent decision.
  await page.evaluate(source => (window as any).fixture.append("html", source), hashDocument());
  const latest = (await server.rpc("artifact.list", { sessionId })).items[0];
  const plain = await server.rpc("artifact.manage", { sessionId, artifactId: latest.artifactId, action: { type: "web", version: latest.headVersion } });
  const second = await page.context().newPage();
  try {
    await second.goto(plain.url);
    const child = second.frameLocator("iframe");
    await child.locator("#still").waitFor();
    await exercise(child, "web plain", () => second.frames().map(frame => frame.url().replace(/:\d+/, ":<port>").replace(/#.*$/, "")));
  } finally { await second.close(); }
}

export async function testDynamicExternalConsent(page: Page, server: Server) {
  const requested: string[] = [];
  const domain = "https://dynamic-resources.invalid";
  // Only requests that reach the network layer are counted; a request the policy refuses never gets here.
  await page.context().route(domain + "/**", async (route: Route) => {
    const path = new URL(route.request().url()).pathname;
    requested.push(path);
    await route.fulfill(path.endsWith(".css") ? { contentType: "text/css", body: "p{color:rgb(0, 128, 0)}" } : path.endsWith(".json") ? { contentType: "application/json", body: "{}" } : { contentType: "text/javascript", body: "document.body.dataset.loaded=document.title" });
  });
  // The URL is assembled at run time, so only the document policy decides whether it loads.
  const content = (name: string) => '<!doctype html><title>' + name + '</title><p id="sample">' + name + '</p><script>var h=["https:","","dynamic-resources.invalid"].join("/");'
    + 'var l=document.createElement("link");l.rel="stylesheet";l.href=h+"/' + name + '.css";document.head.append(l);'
    + 'var s=document.createElement("script");s.src=h+"/' + name + '.js";document.head.append(s)</script>';
  const paths = (name: string) => ["/" + name + ".css", "/" + name + ".js"];
  const loaded = async (name: string) => {
    await preview.locator(`body[data-loaded="${name}"]`).waitFor();
    assert.equal(await preview.locator("#sample").evaluate(el => getComputedStyle(el).color), "rgb(0, 128, 0)", name + ": external stylesheet applied");
    assert.deepEqual([...new Set(requested)].sort(), paths(name).sort(), name + ": dynamic resources loaded");
    assert.equal(await page.getByTestId("artifact-external-notice").count(), 0, name + ": no external-resource notice");
    requested.length = 0;
  };
  const preview = page.frameLocator('iframe[title="아티팩트 실행 화면"]').frameLocator('iframe[title="아티팩트 문서"]');
  await page.getByRole("button", { name: "테스트 결과 아티팩트 열기", exact: true }).first().click();
  await preview.locator("#counter").waitFor();
  assert.equal(await page.getByTestId("artifact-external-notice").count(), 0, "plain documents show no notice");

  // A new version loads its dynamic resources without any prompt.
  await page.evaluate(source => (window as any).fixture.append("html", source), content("dyn"));
  await loaded("dyn");
  // A further version replaces the document and loads its own resources.
  await page.evaluate(source => (window as any).fixture.append("html", source), content("next"));
  await loaded("next");

  // Network connections stay blocked: fetch never reaches the network and offers no prompt.
  await page.evaluate(source => (window as any).fixture.append("html", source), '<div id="net">net</div><script>fetch(["https:","","dynamic-resources.invalid"].join("/")+"/x.json").catch(()=>{document.body.dataset.fetch="blocked"})</script>');
  await preview.locator('body[data-fetch="blocked"]').waitFor();
  assert.equal(await page.getByTestId("artifact-external-notice").count(), 0, "connect-src violations offer no prompt");
  assert.deepEqual(requested, [], "fetch stays blocked by connect-src");

  // The file panel exposes the editor. Conversation cards only expose the preview.
  await page.goto(new URL("?file&locale=ko", page.url()).href);
  await page.getByRole("tab", { name: "코드", exact: true }).click();
  const editor = page.getByLabel("아티팩트 코드", { exact: true });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(content("edited"));
  await page.waitForFunction(() => (window as any).fixture.state.modified === true);
  await page.getByRole("tab", { name: "미리보기", exact: true }).click();
  await loaded("edited");
  await page.getByRole("button", { name: "편집 취소" }).click();
  await page.waitForFunction(() => (window as any).fixture.state.modified === false);
  await preview.locator("#sample").waitFor({ state: "detached" });
  void server;
}
