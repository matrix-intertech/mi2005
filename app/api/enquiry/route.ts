import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { ObjectId } from "mongodb";
import { getEnquiryDb } from "@/lib/db";
import type { Enquiry } from "@/lib/types";

export const runtime = "nodejs";
const requiredEnv = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "CONTACT_FROM_EMAIL", "CONTACT_TO_EMAIL"] as const;
const rateWindowMs = 15 * 60 * 1000;
const maxRequestsPerWindow = 5;
const rateLimit = new Map<string, { count: number; resetAt: number }>();
const operationTimeoutMs = 5000;
const mailDeadlineMs = 15000;

type StoredEnquiry = Enquiry & { submissionId: string; deliveryState: "sending" | "sent" | "unconfirmed" };

export async function POST(request: Request) {
  const smtpPassword = process.env.SMTP_PASS?.trim() || process.env.SMTP_PASSWORD?.trim();
  const missing = [...requiredEnv.filter((key) => !process.env[key]?.trim()), ...(!smtpPassword ? ["SMTP_PASS"] : [])];
  if (missing.length > 0) return NextResponse.json({ message: "Enquiries are temporarily unavailable. Please try again later." }, { status: 503 });
  const port = Number(process.env.SMTP_PORT);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return NextResponse.json({ message: "Enquiries are temporarily unavailable. Please try again later." }, { status: 503 });
  if (isRateLimited(getClientKey(request))) return NextResponse.json({ message: "Too many enquiries were submitted. Please wait a few minutes and try again." }, { status: 429 });
  const formData = await request.formData();
  if (String(formData.get("company") || "").trim()) return NextResponse.json({ message: "Unable to send enquiry." }, { status: 400 });
  const submissionId = String(formData.get("submissionId") || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionId)) return NextResponse.json({ message: "Please refresh the page and try again." }, { status: 400 });
  const name = clean(formData.get("name")), email = clean(formData.get("email")), phone = clean(formData.get("phone")), companyName = clean(formData.get("companyName")), projectType = clean(formData.get("projectType")), location = clean(formData.get("location")), approxArea = clean(formData.get("approxArea")), message = clean(formData.get("message"));
  if (!name || !email || !message || !/^\S+@\S+\.\S+$/.test(email)) return NextResponse.json({ message: "Please share your name, a valid email and a project brief." }, { status: 400 });

  // The built-in unique _id index makes concurrent retries atomic without a migration.
  const _id = new ObjectId(createHash("sha256").update(submissionId.toLowerCase()).digest("hex").slice(0, 24));
  const enquiry: StoredEnquiry = { _id, submissionId: submissionId.toLowerCase(), name, email, phone, companyName, projectType, location, approxArea, message, status: "new", source: projectType?.toLowerCase().includes("project") ? "project-enquiry" : "contact", createdAt: new Date(), deliveryState: "sending" };
  let collection;
  try {
    collection = (await getEnquiryDb()).collection<StoredEnquiry>("enquiries");
    await collection.insertOne(enquiry, { timeoutMS: operationTimeoutMs });
  } catch (error) {
    if (collection && typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      try {
        const previous = await collection.findOne({ _id }, { timeoutMS: operationTimeoutMs });
        if (!previous || previous.submissionId !== enquiry.submissionId || ["name", "email", "phone", "companyName", "projectType", "location", "approxArea", "message"].some(key => previous[key as keyof StoredEnquiry] !== enquiry[key as keyof StoredEnquiry])) {
          return NextResponse.json({ message: "This submission could not be confirmed. Please contact us before retrying." }, { status: 409 });
        }
        if (previous.deliveryState === "sent") return NextResponse.json({ ok: true });
        return NextResponse.json({ message: previous.deliveryState === "sending" ? "Your enquiry was saved and email delivery is still being confirmed. Please contact us before retrying." : "Your enquiry was saved, but email delivery could not be confirmed. Please contact us directly." }, { status: 502 });
      } catch {
        return NextResponse.json({ message: "We could not confirm your enquiry. Please retry or contact us directly." }, { status: 503 });
      }
    }
    return NextResponse.json({ message: "We could not save or confirm your enquiry because the service is unavailable. Please retry or contact us directly." }, { status: 503 });
  }

  let transport: ReturnType<typeof nodemailer.createTransport> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    transport = nodemailer.createTransport({ host: process.env.SMTP_HOST!, port, secure: port === 465, requireTLS: port !== 465, connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 6000, auth: { user: process.env.SMTP_USER!, pass: smtpPassword! } });
    await Promise.race([
      transport.sendMail({ from: process.env.CONTACT_FROM_EMAIL!, to: process.env.CONTACT_TO_EMAIL!, cc: process.env.CONTACT_CC_EMAIL?.trim() || undefined, replyTo: email, subject: `New Matrix Intertech enquiry from ${name}`, text: ["New Matrix Intertech enquiry", "", `Name: ${name}`, `Email: ${email}`, `Phone: ${phone || "Not provided"}`, `Company: ${companyName || "Not provided"}`, `Project type: ${projectType || "Not provided"}`, `Location: ${location || "Not provided"}`, `Approx. area: ${approxArea || "Not provided"}`, "", "Message:", message].join("\n") }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { transport?.close(); reject(new Error("Email delivery timed out")); }, mailDeadlineMs); }),
    ]);
    const result = await collection.updateOne({ _id, submissionId: enquiry.submissionId, deliveryState: "sending" }, { $set: { deliveryState: "sent" } }, { timeoutMS: operationTimeoutMs });
    if (result.matchedCount !== 1) throw new Error("Delivery status could not be recorded");
    return NextResponse.json({ ok: true });
  } catch {
    try { await collection.updateOne({ _id, submissionId: enquiry.submissionId, deliveryState: "sending" }, { $set: { deliveryState: "unconfirmed" } }, { timeoutMS: operationTimeoutMs }); } catch { /* The saved record remains safely non-retryable for email. */ }
    return NextResponse.json({ message: "Your enquiry was saved, but email delivery could not be confirmed. Please contact us directly." }, { status: 502 });
  } finally {
    if (timer) clearTimeout(timer);
    transport?.close();
  }
}
function clean(value: FormDataEntryValue | null) { return String(value || "").replace(/[<>]/g, "").trim().slice(0, 3000); }
function getClientKey(request: Request) { return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("cf-connecting-ip") || "local"; }
function isRateLimited(key: string) { const now = Date.now(), current = rateLimit.get(key); if (!current || current.resetAt <= now) { rateLimit.set(key, { count: 1, resetAt: now + rateWindowMs }); return false; } current.count += 1; return current.count > maxRequestsPerWindow; }
