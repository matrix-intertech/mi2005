import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const base = process.env.RESPONSIVE_BASE_URL || "http://localhost:5173";
for (const [browserName, engine] of [["Chromium", chromium], ["WebKit", webkit]]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 568 }, reducedMotion: "reduce" });
    let calls = 0;
    let result = "error";
    let release;
    await page.route("**/api/enquiry", async route => {
      calls++;
      if (result === "error") return route.fulfill({ status: 503, json: { message: "Please try again shortly." } });
      if (result === "malformed") return route.fulfill({ status: 200, json: {} });
      if (result === "pending") await new Promise(resolve => { release = resolve; });
      return route.fulfill({ status: 200, json: { ok: true } });
    });
    await page.goto(`${base}/contact-us`, { waitUntil: "networkidle" });
    const name = page.getByLabel("Name", { exact: true });
    const email = page.getByLabel("Email", { exact: true });
    const brief = page.getByLabel("Project brief", { exact: true });
    const submit = page.getByRole("button", { name: "Send enquiry" });
    const dialog = page.getByRole("dialog", { name: "Enquiry Submitted Successfully!" });
    const fill = async () => { await name.fill("Local QA"); await email.fill("qa@example.invalid"); await brief.fill("Intercepted submission."); };
    await fill(); await submit.click();
    await page.getByRole("alert").getByText("Please try again shortly.").waitFor();
    assert.equal(await name.inputValue(), "Local QA"); assert.equal(await email.inputValue(), "qa@example.invalid"); assert.equal(await brief.inputValue(), "Intercepted submission."); assert.equal(await dialog.count(), 0);
    result = "malformed"; await submit.click(); await page.getByRole("alert").getByText("Unable to send enquiry.").waitFor(); assert.equal(await name.inputValue(), "Local QA"); assert.equal(await dialog.count(), 0);
    result = "pending"; await submit.focus(); await submit.click(); await page.waitForFunction(() => document.querySelector('button[type="submit"]')?.disabled);
    await page.locator("#project-enquiry").evaluate(form => form.requestSubmit()); assert.equal(calls, 3); release();
    await dialog.waitFor({ state: "visible" });
    assert.equal(await name.inputValue(), ""); assert.equal(await email.inputValue(), ""); assert.equal(await brief.inputValue(), "");
    assert.equal(await page.evaluate(() => document.documentElement.style.overflow), "hidden");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const bounds = await dialog.boundingBox(); assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320 && bounds.height <= 568);
    assert.equal(await dialog.evaluate(el => getComputedStyle(el).animationName), "none");
    assert.equal(await page.locator(".enquiry-success-check").evaluate(el => getComputedStyle(el).strokeDashoffset), "0px");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Done");
    for (let i = 0; i < 4; i++) { await page.keyboard.press("Tab"); assert.equal(await dialog.evaluate(el => el.contains(document.activeElement)), true, "focus remains in modal"); }
    await page.keyboard.press("Escape"); await dialog.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.documentElement.style.overflow === ""); await page.waitForFunction(() => document.activeElement === document.querySelector('#project-enquiry button[type="submit"]'));
    result = "success"; await fill(); await submit.click(); await dialog.waitFor({ state: "visible" }); await page.getByRole("button", { name: "Close success message" }).click(); await dialog.waitFor({ state: "detached" });
    await fill(); await submit.click(); await dialog.waitFor({ state: "visible" }); await page.getByRole("button", { name: "Done" }).click(); await dialog.waitFor({ state: "detached" });
    assert.equal(calls, 5); console.log(`PASS ${browserName}: error preservation, confirmed success, duplicate guard, modal focus and closing, repeat submissions, mobile, reduced motion`);
  } finally { await browser.close(); }
}
