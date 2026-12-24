import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.RESPONSIVE_BASE_URL || "http://localhost:5173";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
  await page.route("**/api/enquiry", route => route.fulfill({ status: 200, json: { ok: true } }));
  await page.goto(`${base}/contact-us`, { waitUntil: "networkidle" });
  const submit = async () => {
    await page.getByLabel("Name", { exact: true }).fill("Local QA");
    await page.getByLabel("Email", { exact: true }).fill("qa@example.invalid");
    await page.getByLabel("Project brief", { exact: true }).fill("Animation verification.");
    await page.getByRole("button", { name: "Send enquiry" }).click();
    await page.getByRole("dialog", { name: "Enquiry Submitted Successfully!" }).waitFor({ state: "visible" });
  };
  await submit();
  const check = page.locator(".enquiry-success-check");
  await page.waitForFunction(() => document.querySelector(".enquiry-success-check")?.getAnimations()[0]?.currentTime >= 200);
  const before = await check.evaluate(el => ({ opacity: getComputedStyle(el).opacity, offset: getComputedStyle(el).strokeDashoffset, time: el.getAnimations()[0].currentTime }));
  assert.ok(before.time < 500, `initial tick observed at ${before.time}ms`); assert.equal(before.opacity, "0"); assert.equal(before.offset, "100px");
  await page.waitForFunction(() => document.querySelector(".enquiry-success-check")?.getAnimations()[0]?.currentTime >= 650);
  const drawing = await check.evaluate(el => ({ opacity: getComputedStyle(el).opacity, offset: parseFloat(getComputedStyle(el).strokeDashoffset), time: el.getAnimations()[0].currentTime }));
  assert.ok(drawing.time < 950, `drawing observed at ${drawing.time}ms`); assert.equal(drawing.opacity, "1"); assert.ok(drawing.offset > 0 && drawing.offset < 100);
  await page.waitForFunction(() => document.querySelector(".enquiry-success-check")?.getAnimations()[0]?.playState === "finished");
  assert.equal(await check.evaluate(el => getComputedStyle(el).strokeDashoffset), "0px");
  await page.getByRole("button", { name: "Done" }).click();
  await submit();
  const replay = await check.evaluate(el => ({ opacity: getComputedStyle(el).opacity, time: el.getAnimations()[0].currentTime }));
  assert.ok(replay.time < 500); assert.equal(replay.opacity, "0");
  console.log("PASS natural tick drawing and replay on another successful submission");
} finally { await browser.close(); }
