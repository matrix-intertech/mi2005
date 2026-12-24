import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const base = process.env.RESPONSIVE_BASE_URL || "http://localhost:5173";
const output = ".qa/enquiry-animation";
await mkdir(output, { recursive: true });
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
  const dialog = page.getByRole("dialog");
  await page.evaluate(() => {
    const modal = document.querySelector(".enquiry-success");
    modal.getAnimations().forEach(animation => animation.finish());
    for (const selector of [".enquiry-success-circle", ".enquiry-success-check", ".enquiry-success-icon"]) {
      const animation = modal.querySelector(selector).getAnimations()[0];
      if (!animation) throw new Error(`Missing animation: ${selector}`);
      animation.pause();
    }
  });
  for (const time of [0, 300, 600, 950, 1300]) {
    const frame = await page.evaluate(time => {
      const modal = document.querySelector(".enquiry-success");
      const circle = modal.querySelector(".enquiry-success-circle");
      const check = modal.querySelector(".enquiry-success-check");
      const icon = modal.querySelector(".enquiry-success-icon");
      for (const element of [circle, check, icon]) element.getAnimations()[0].currentTime = time;
      return new Promise(resolve => requestAnimationFrame(() => resolve({
        circle: parseFloat(getComputedStyle(circle).strokeDashoffset),
        check: parseFloat(getComputedStyle(check).strokeDashoffset),
        opacity: parseFloat(getComputedStyle(check).opacity),
        scale: new DOMMatrix(getComputedStyle(icon).transform).a,
        iterations: icon.getAnimations()[0].effect.getComputedTiming().iterations,
      })));
    }, time);
    if (time === 0) { assert.equal(frame.circle, 100); assert.equal(frame.check, 100); assert.equal(frame.opacity, 0); }
    if (time === 300) { assert.ok(frame.circle > 0 && frame.circle < 100); assert.equal(frame.opacity, 0); }
    if (time === 600) { assert.equal(frame.circle, 0); assert.ok(frame.check > 0 && frame.check < 100); assert.equal(frame.opacity, 1); }
    if (time >= 950) { assert.equal(frame.circle, 0); assert.equal(frame.check, 0); assert.equal(frame.opacity, 1); }
    assert.equal(frame.iterations, 1);
    await dialog.screenshot({ path: `${output}/${time}ms.png`, animations: "allow" });
    console.log(`PASS ${time}ms ${JSON.stringify(frame)}`);
  }
  const scale = await page.locator(".enquiry-success-icon").evaluate(icon => {
    icon.getAnimations()[0].currentTime = 1125;
    return new Promise(resolve => requestAnimationFrame(() => resolve(new DOMMatrix(getComputedStyle(icon).transform).a)));
  });
  assert.ok(scale > 1.08 && scale < 1.10, `bounce midpoint ${scale}`);
  await page.getByRole("button", { name: "Done" }).click();
  await submit();
  const replay = await page.locator(".enquiry-success-check").evaluate(check => {
    const animation = check.getAnimations()[0]; animation.pause(); animation.currentTime = 0;
    return new Promise(resolve => requestAnimationFrame(() => resolve({ opacity: getComputedStyle(check).opacity, offset: getComputedStyle(check).strokeDashoffset })));
  });
  assert.equal(replay.opacity, "0"); assert.equal(replay.offset, "100px");
  console.log("PASS bounce midpoint and replay on another successful submission");
} finally { await browser.close(); }
