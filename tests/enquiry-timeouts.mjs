import assert from "node:assert/strict";
import { chromium } from "playwright";
const browser=await chromium.launch();
try {
 const page=await browser.newPage();
 await page.addInitScript(() => { const original=window.setTimeout; window.setTimeout=(handler, timeout, ...args)=>original(handler, timeout===35000 ? 350 : timeout, ...args); });
 let mode="slow"; const ids=[];
 await page.route("**/api/enquiry", async route=>{
  const data=route.request().postData() || ""; const match=data.match(/name="submissionId"\r?\n\r?\n([^\r\n]+)/); assert.ok(match, "retry ID is sent"); ids.push(match[1]);
  if(mode==="slow") { await new Promise(resolve=>setTimeout(resolve,1000)); try { await route.fulfill({status:200,json:{ok:true}}); } catch {} return; }
  if(mode==="offline") return route.abort("failed");
  return route.fulfill({status:200,json:{ok:true}});
 });
 const fill=async()=>{await page.getByLabel("Name",{exact:true}).fill("Local QA");await page.getByLabel("Email",{exact:true}).fill("qa@example.invalid");await page.getByLabel("Project brief").fill("Retry test");};
 await page.goto("http://localhost:5173/contact-us",{waitUntil:"domcontentloaded"}); await fill();
 const submit=page.getByRole("button",{name:"Send enquiry"}), error=page.locator("#project-enquiry [role=alert]");
 await submit.click();await error.getByText(/timed out.*could not confirm/i).waitFor();assert.equal(await submit.isEnabled(),true);assert.equal(await page.getByLabel("Name",{exact:true}).inputValue(),"Local QA");assert.equal(await page.getByRole("dialog").count(),0);
 mode="offline";await submit.click();await error.getByText(/could not connect/i).waitFor();assert.equal(await submit.isEnabled(),true);assert.equal(await page.getByLabel("Project brief").inputValue(),"Retry test");assert.equal(ids[0],ids[1]);
 await page.reload({waitUntil:"domcontentloaded"});await fill();mode="success";await submit.click();await page.getByRole("dialog",{name:"Enquiry Submitted Successfully!"}).waitFor();assert.equal(ids[0],ids[2]);
 await page.getByRole("button",{name:"Done"}).click();await fill();await submit.click();await page.getByRole("dialog").waitFor();assert.notEqual(ids[2],ids[3]);
 console.log("PASS timeout, network failure, loading recovery, preserved values, retry ID across reload, new ID after success");
} finally {await browser.close();}
