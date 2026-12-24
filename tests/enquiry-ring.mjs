import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright";

const base = process.env.RESPONSIVE_BASE_URL || "http://localhost:5173";
const output = ".qa/enquiry-ring";
await mkdir(output, { recursive: true });

await Promise.all([["chromium", chromium], ["webkit", webkit]].map(async ([name, engine]) => {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
    await page.route("**/api/enquiry", route => route.fulfill({ status: 200, json: { ok: true } }));
    await page.goto(`${base}/contact-us`, { waitUntil: "networkidle" });
    const submit = async () => {
      await page.getByLabel("Name", { exact: true }).fill("Local QA");
      await page.getByLabel("Email", { exact: true }).fill("qa@example.invalid");
      await page.getByLabel("Project brief", { exact: true }).fill("Rotating ring verification.");
      await page.getByRole("button", { name: "Send enquiry" }).click();
      await page.getByRole("dialog", { name: "Enquiry Submitted Successfully!" }).waitFor({ state: "visible" });
    };
    await submit();
    const ring = page.locator(".enquiry-success-ring");
    await ring.evaluate(el => { window.testRing = el; });
    const angles = [];
    for (const time of [2000, 5000, 10000]) {
      await page.waitForFunction(time => {
        const animation = document.querySelector(".enquiry-success-ring")?.getAnimations()[0];
        return animation && animation.currentTime >= time;
      }, time, { timeout: 15000 });
      const sample = await ring.evaluate(el => {
        const css = getComputedStyle(el), anim = el.getAnimations()[0];
        const matrix = new DOMMatrix(css.transform);
        const degrees = (Math.atan2(matrix.b, matrix.a) * 180 / Math.PI + 360) % 360;
        return { time: anim.currentTime, degrees, duration: anim.effect.getTiming().duration, iterations: anim.effect.getTiming().iterations, easing: anim.effect.getTiming().easing, dash: css.strokeDasharray, opacity: css.opacity, iconTransform: getComputedStyle(el.closest(".enquiry-success-icon")).transform, checkTransform: getComputedStyle(document.querySelector(".enquiry-success-check")).transform };
      });
      const expected = ((sample.time - 950) % 1800) / 1800 * 360;
      const difference = Math.abs(((sample.degrees - expected + 540) % 360) - 180);
      assert.ok(difference < 8, `${name}: clockwise position at ${time}ms`);
      assert.equal(sample.duration, 1800); assert.equal(sample.iterations, Infinity); assert.equal(sample.easing, "linear");
      assert.match(sample.dash, /70(?:px)?[, ]+30/); assert.equal(sample.opacity, "1");
      assert.equal(sample.iconTransform, "none"); assert.equal(sample.checkTransform, "none");
      angles.push(sample.degrees);
      await page.getByRole("dialog").screenshot({ path: `${output}/${name}-${time}ms.png`, animations: "allow" });
      console.log(`PASS ${name} ${time}ms: arc angle ${sample.degrees.toFixed(1)}°`);
    }
    assert.ok(Math.abs(angles[0] - angles[1]) > 20 && Math.abs(angles[1] - angles[2]) > 20, `${name}: visibly changing angle`);
    await page.getByRole("button", { name: "Done" }).click();
    await ring.waitFor({ state: "detached" });
    await page.waitForFunction(() => window.testRing.getAnimations().length === 0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await submit();
    const reduced = await page.locator(".enquiry-success-ring").evaluate(el => ({ animation: getComputedStyle(el).animationName, opacity: getComputedStyle(el).opacity, transform: getComputedStyle(el).transform }));
    assert.deepEqual(reduced, { animation: "none", opacity: "1", transform: "none" });
    assert.equal(await page.locator(".enquiry-success-check").evaluate(el => getComputedStyle(el).strokeDashoffset), "0px");
    console.log(`PASS ${name}: unmount cleanup and reduced motion`);
  } finally { await browser.close(); }
}));
