import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { chromium, webkit } from "playwright";
import sharp from "sharp";

const base = process.env.RESPONSIVE_BASE_URL || "http://localhost:5173";
const output = ".qa/enquiry-orbit";
const axe = await readFile(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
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
      await page.getByLabel("Project brief", { exact: true }).fill("Natural rotation verification.");
      await page.getByRole("button", { name: "Send enquiry" }).click();
      await page.getByRole("dialog", { name: "Enquiry Submitted Successfully!" }).waitFor({ state: "visible" });
    };
    await submit();
    const orbit = page.locator(".enquiry-success-orbit");
    await orbit.evaluate(el => { window.testOrbit = el; });
    const samples = [];
    for (const time of [2000, 5000, 10000]) {
      await page.waitForFunction(time => {
        const animation = document.querySelector(".enquiry-success-orbit")?.getAnimations()[0];
        return animation && animation.currentTime >= time;
      }, time, { timeout: 15000 });
      const sample = await orbit.evaluate(el => {
        const css = getComputedStyle(el), anim = el.getAnimations()[0];
        const matrix = new DOMMatrix(css.transform);
        const dot = el.querySelector(".enquiry-success-dot");
        const dotRect = dot.getBoundingClientRect();
        const tick = document.querySelector(".enquiry-success-check");
        const tickRect = tick.getBoundingClientRect();
        const arc = el.querySelector("path");
        return { time: anim.currentTime, name: css.animationName, duration: css.animationDuration, iterations: css.animationIterationCount, easing: css.animationTimingFunction, playState: css.animationPlayState, transform: css.transform, degrees: (Math.atan2(matrix.b, matrix.a) * 180 / Math.PI + 360) % 360, dotX: dotRect.x + dotRect.width / 2, dotY: dotRect.y + dotRect.height / 2, dotFill: getComputedStyle(dot).fill, tickX: tickRect.x, tickY: tickRect.y, tickTransform: getComputedStyle(tick).transform, iconTransform: getComputedStyle(el.parentElement).transform, background: getComputedStyle(el.parentElement).backgroundColor, arcStroke: getComputedStyle(arc).stroke, arcPath: arc.getAttribute("d") };
      });
      const expected = (sample.time % 1400) / 1400 * 360;
      const difference = Math.abs(((sample.degrees - expected + 540) % 360) - 180);
      assert.ok(difference < 35, `${name}: clockwise position at ${time}ms (difference ${difference.toFixed(1)}°)`);
      assert.equal(sample.name, "enquiry-orbit-rotation"); assert.equal(sample.duration, "1.4s"); assert.equal(sample.iterations, "infinite"); assert.equal(sample.easing, "linear"); assert.equal(sample.playState, "running");
      assert.equal(sample.tickTransform, "none"); assert.equal(sample.iconTransform, "none"); assert.equal(sample.dotFill, "rgb(168, 83, 47)"); assert.equal(sample.arcStroke, "rgb(71, 74, 44)"); assert.equal(sample.background, "rgb(191, 192, 154)"); assert.equal(sample.arcPath, "M 48 4 A 44 44 0 0 1 92 48");
      samples.push(sample);
      await page.getByRole("dialog").screenshot({ path: `${output}/${name}-${time}ms.png`, animations: "allow" });
      const image = await page.locator(".enquiry-success-icon").screenshot({ animations: "allow" });
      const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      let count = 0, sumX = 0, sumY = 0;
      for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
        const i = (y * info.width + x) * info.channels;
        if (data[i] > 95 && data[i] > data[i + 1] * 1.35 && data[i] > data[i + 2] * 1.6) { count++; sumX += x; sumY += y; }
      }
      assert.ok(count >= 5, `${name}: terracotta dot visible in captured pixels at ${time}ms`);
      sample.pixelX = sumX / count; sample.pixelY = sumY / count;
      if (time === 2000) {
        await page.evaluate(axe);
        const violations = await page.evaluate(async () => (await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations.map(item => item.id));
        assert.deepEqual(violations, [], `${name}: accessibility violations`);
      }
      console.log(`PASS ${name} ${time}ms: ${sample.name} ${sample.duration} ${sample.iterations} ${sample.playState}, dot (${sample.dotX.toFixed(1)}, ${sample.dotY.toFixed(1)})`);
    }
    for (let i = 1; i < samples.length; i++) {
      assert.notEqual(samples[i].transform, samples[i - 1].transform);
      assert.ok(Math.hypot(samples[i].dotX - samples[i - 1].dotX, samples[i].dotY - samples[i - 1].dotY) > 5, `${name}: dot visibly moves`);
      assert.ok(Math.hypot(samples[i].pixelX - samples[i - 1].pixelX, samples[i].pixelY - samples[i - 1].pixelY) > 5, `${name}: visible dot pixels move`);
      assert.ok(Math.abs(samples[i].tickX - samples[0].tickX) < 1 && Math.abs(samples[i].tickY - samples[0].tickY) < 1, `${name}: tick stays still`);
    }
    await page.getByRole("button", { name: "Done" }).click(); await orbit.waitFor({ state: "detached" });
    await page.waitForFunction(() => window.testOrbit.getAnimations().length === 0);
    await submit();
    const replay = await orbit.evaluate(el => ({ time: el.getAnimations()[0].currentTime, playState: getComputedStyle(el).animationPlayState }));
    assert.ok(replay.time < 1000); assert.equal(replay.playState, "running");
    await page.getByRole("button", { name: "Done" }).click(); await orbit.waitFor({ state: "detached" });
    await page.emulateMedia({ reducedMotion: "reduce" }); await submit();
    const reduced = await orbit.evaluate(el => ({ animation: getComputedStyle(el).animationName, transform: getComputedStyle(el).transform }));
    assert.deepEqual(reduced, { animation: "none", transform: "none" });
    assert.equal(await page.locator(".enquiry-success-check").evaluate(el => getComputedStyle(el).strokeDashoffset), "0px");
    console.log(`PASS ${name}: accessibility, stop, restart and reduced motion`);
  } finally { await browser.close(); }
}));
