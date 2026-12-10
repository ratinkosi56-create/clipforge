const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const B = "http://127.0.0.1:3100"; const SRC = process.env.SRC || "/tmp/e2e-src.mp4";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function signup(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(String(e))); page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await page.goto(B + "/signup");
  await page.fill('input[name=name]', name); await page.fill('input[name=email]', `${name.toLowerCase()}${Date.now()}@x.test`); await page.fill('input[name=password]', "pw-12345678");
  await page.click('button.btn-primary'); await page.waitForURL(/dashboard/, { timeout: 20000 });
  return { ctx, page, errs };
}
(async () => {
  const browser = await chromium.launch();
  const A = await signup(browser, "Alice"); const a = A.page;
  ok(/dashboard/.test(a.url()), "signup -> logged in dashboard");
  await a.goto(B + "/clipper");
  await a.setInputFiles('input[type=file]', SRC);
  await a.waitForSelector("text=Upload & find clips");
  await a.click("text=Upload & find clips");
  await a.waitForURL(/\/projects\/[0-9a-f-]{36}/, { timeout: 60000 });
  const projectId = a.url().match(/projects\/([0-9a-f-]{36})/)[1];
  ok(true, "upload finished (browser tus -> storage) and redirected to project " + projectId.slice(0, 8));
  // wait for clips to be rendered
  let clipLinks = [];
  for (let i = 0; i < 120; i++) { await sleep(2000); await a.reload(); clipLinks = await a.$$eval(`a[href*="/clips/"]`, (els) => [...new Set(els.map((e) => e.getAttribute("href")))]); if (clipLinks.length) { const txt = await a.textContent("body"); if (!/Rendering|Queued|Pending/i.test(txt)) break; } }
  ok(clipLinks.length >= 1, `AI pipeline produced ${clipLinks.length} clip(s) visible in the UI`);
  await a.screenshot({ path: "/tmp/cf-shot-project.png" });
  const clipHref = clipLinks[0]; const clipId = clipHref.split("/clips/")[1];
  await a.goto(B + clipHref); await a.waitForSelector("text=Save & re-render");
  await a.screenshot({ path: "/tmp/cf-shot-editor-before.png" });
  const disabledBefore = await a.isDisabled("text=Save & re-render"); ok(disabledBefore, "editor: Save disabled until something changes");
  await a.click("text=Neon"); await a.click('button[aria-label*="later"] >> nth=0');
  ok(!(await a.isDisabled("text=Save & re-render")), "editor: edit enables Save");
  await a.click("text=Save & re-render");
  await a.waitForSelector("text=/Rendering|Queued|re-render/i", { timeout: 10000 }).catch(() => {});
  // wait until rendered again
  let ready = false; for (let i = 0; i < 60 && !ready; i++) { await sleep(2000); const r = await a.evaluate(async (id) => (await fetch(`/api/projects/${id}/status`)).json(), projectId); ready = r.rendering === 0 && r.clips.every((c) => /:ready:/.test(c)) && r.clips.some((c) => /:ready:[1-9]/.test(c)); }
  ok(ready, "editor save -> re-render job ran -> clip back to ready with render_version>1");
  await a.reload(); await a.screenshot({ path: "/tmp/cf-shot-editor-after.png" });
  // download via the app route
  const dl = await a.evaluate(async (id) => { const r = await fetch(`/api/clips/${id}/download`, { redirect: "follow" }); return { status: r.status, size: (await r.arrayBuffer()).byteLength, type: r.headers.get("content-type") }; }, clipId);
  ok(dl.status === 200 && dl.size > 10000 && /video|octet/.test(dl.type || ""), `owner can download clip (status ${dl.status}, ${dl.size} bytes, ${dl.type})`);
  // cross-user isolation
  const Bu = await signup(browser, "Mallory"); const m = Bu.page;
  const checks = [[`/projects/${projectId}`, "project page"], [`/projects/${projectId}/clips/${clipId}`, "clip editor"]];
  for (const [path, what] of checks) { const r = await m.goto(B + path); const body = await m.textContent("body"); ok(r.status() === 404 || /not found|404|could not be found/i.test(body) || !/Save & re-render|clips/i.test(body.slice(0, 5000)) , `B cannot open A's ${what} (status ${r.status()})`); }
  const api = await m.evaluate(async ([pid, cid]) => { const o = {}; for (const [k, u] of [["dl", `/api/clips/${cid}/download`], ["status", `/api/projects/${pid}/status`]]) { const r = await fetch(u); o[k] = { s: r.status, t: (await r.text()).slice(0, 200) }; } return o; }, [projectId, clipId]);
  ok(api.dl.s === 404 || api.dl.s === 403, `B download of A's clip refused (${api.dl.s})`);
  ok(api.status.s !== 200 || /"videoStatus":null/.test(api.status.t) && /"clips":\[\]/.test(api.status.t), `B sees nothing in A's project status (${api.status.s} ${api.status.t.slice(0, 80)})`);
  // unauthenticated
  const anon = await browser.newContext(); const ap = await anon.newPage();
  await ap.goto(B + "/clipper"); ok(/login/.test(ap.url()), "logged-out user redirected to login");
  const r2 = await anon.request.get(`${B}/api/clips/${clipId}/download`, { maxRedirects: 0 }); ok([401, 403, 404].includes(r2.status()), `anonymous download refused (${r2.status()})`);
  const bad = A.errs.filter((e) => !/favicon|ERR_TUNNEL_CONNECTION_FAILED|Failed to load resource.*(404|401)/i.test(e)); ok(bad.length === 0, "no browser console/page errors for A" + (bad.length ? ": " + bad.slice(0, 3).join(" | ") : ""));
  console.log(fails ? `${fails} FAILED` : "BROWSER E2E OK"); await browser.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error("E2E CRASH", e); process.exit(2); });
