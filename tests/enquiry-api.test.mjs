import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { ObjectId } from "mongodb";
import { createHash } from "node:crypto";

function setup({ dbFails = false, mailFails = false, transportFails = false, sendMail, forceMailDeadline = false } = {}) {
  const records = new Map(); const state = { inserts: 0, mails: 0, transportOptions: null, operationOptions: [] };
  const collection = {
    async insertOne(doc, options) { state.operationOptions.push(options); if (records.has(String(doc._id))) throw Object.assign(new Error("duplicate"), { code: 11000 }); records.set(String(doc._id), { ...doc }); state.inserts++; return { acknowledged: true }; },
    async findOne(query, options) { state.operationOptions.push(options); return records.get(String(query._id)) || null; },
    async updateOne(query, update, options) { state.operationOptions.push(options); const item=records.get(String(query._id)); if (!item || item.deliveryState !== query.deliveryState) return { matchedCount: 0 }; Object.assign(item, update.$set); return { matchedCount: 1 }; },
  };
  const transport = { async sendMail() { state.mails++; if (sendMail) return sendMail(); if (mailFails) throw new Error("smtp failure"); }, close() {} };
  const modules = {
    "node:crypto": { createHash }, mongodb: { ObjectId }, "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    nodemailer: { __esModule: true, default: { createTransport(options) { state.transportOptions = options; if (transportFails) throw new Error("transport unavailable"); return transport; } } },
    "@/lib/db": { async getEnquiryDb() { if (dbFails) throw new Error("unavailable"); return { collection: () => collection }; } },
  };
  const env = { SMTP_HOST: "example.invalid", SMTP_PORT: "587", SMTP_USER: "user", SMTP_PASS: "secret", CONTACT_FROM_EMAIL: "from@example.invalid", CONTACT_TO_EMAIL: "to@example.invalid" };
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync("app/api/enquiry/route.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const schedule = forceMailDeadline ? callback => setTimeout(callback, 0) : setTimeout;
  new Function("exports", "require", "process", "setTimeout", code)(exports, name => { assert.ok(modules[name], name); return modules[name]; }, { env }, schedule);
  const request = (id = "8e1cbfee-1b59-40dd-ab15-57eea9e0d410", name = "QA") => { const body = new FormData(); for (const [k,v] of Object.entries({ submissionId: id, name, email: "qa@example.invalid", message: "Project details" })) body.set(k,v); return new Request("http://localhost/api/enquiry", { method: "POST", body }); };
  return { post: exports.POST, state, records, request };
}

test("database unavailable returns a controlled error without attempting email", async () => { const s=setup({dbFails:true}); const res=await s.post(s.request()); assert.equal(res.status,503); assert.match((await res.json()).message,/could not save or confirm/i); assert.equal(s.state.mails,0); });
test("successful retries use one saved record and one email", async () => { const s=setup(); assert.equal((await s.post(s.request())).status,200); assert.equal((await s.post(s.request())).status,200); assert.equal(s.state.inserts,1); assert.equal(s.state.mails,1); assert.equal(s.state.transportOptions.connectionTimeout,4000); assert.equal(s.state.transportOptions.greetingTimeout,4000); assert.equal(s.state.transportOptions.socketTimeout,6000); assert.ok(s.state.operationOptions.every(o=>o.timeoutMS===5000)); });
test("SMTP failure retains the saved enquiry and never resends on retry", async () => { const s=setup({mailFails:true}); const res=await s.post(s.request()); assert.equal(res.status,502); assert.match((await res.json()).message,/saved.*email delivery/i); assert.equal((await s.post(s.request())).status,502); assert.equal(s.state.inserts,1); assert.equal(s.state.mails,1); });
test("SMTP transport setup failure reports the saved enquiry", async () => { const s=setup({transportFails:true}); const res=await s.post(s.request()); assert.equal(res.status,502); assert.match((await res.json()).message,/saved.*email delivery/i); assert.equal(s.state.inserts,1); assert.equal(s.state.mails,0); });
test("a stalled SMTP request times out without resending on retry", async () => { const s=setup({forceMailDeadline:true,sendMail:()=>new Promise(()=>{})}); const res=await s.post(s.request()); assert.equal(res.status,502); assert.equal((await s.post(s.request())).status,502); assert.equal(s.state.inserts,1); assert.equal(s.state.mails,1); });
test("concurrent retries and mismatched payloads never create another record or mail", async () => { let resolveMail,started; const ready=new Promise(r=>{started=r}); const s=setup({sendMail:()=>new Promise(r=>{resolveMail=r;started()})}); const first=s.post(s.request()); await ready; assert.equal((await s.post(s.request())).status,502); assert.equal((await s.post(s.request(undefined,"Different"))).status,409); assert.equal(s.state.inserts,1); assert.equal(s.state.mails,1); resolveMail(); assert.equal((await first).status,200); });
test("honeypot and missing retry identifier never return fake success", async () => { const s=setup(); const body=new FormData();body.set("company","spam");const res=await s.post(new Request("http://localhost/api/enquiry",{method:"POST",body}));assert.equal(res.status,400);assert.equal(s.state.inserts,0); });
test("enquiry timeouts use a separate pool and leave the shared database client unchanged", async () => {
  const created = [];
  class MongoClient {
    constructor(uri, options) { created.push({ uri, options }); }
    async connect() { return this; }
    db() { return {}; }
  }
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync("lib/db.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("exports", "require", "global", "process", code)(exports, name => { assert.equal(name, "mongodb"); return { MongoClient }; }, {}, { env: { MONGODB_URI: "test-uri" } });
  await Promise.all([exports.getDb(), exports.getDb(), exports.getEnquiryDb(), exports.getEnquiryDb()]);
  assert.equal(created.length, 2);
  assert.equal(created.filter(client => client.options === undefined).length, 1);
  assert.deepEqual(created.find(client => client.options)?.options, { serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 });
});
