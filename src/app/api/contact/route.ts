import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import {
  checkApiRateLimit,
  getClientIp,
  isSameOriginRequest,
  isValidEmail,
  lockIpTemporarily,
} from "@/lib/security";

const RECIPIENT_EMAIL = process.env.CONTACT_TO_EMAIL || "a.unavane@invictusengg.com";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function POST(req: Request) {
  try {
    const clientIp = getClientIp(req);

    // 1. Enforce same-origin policy for browser submissions
    if (!isSameOriginRequest(req)) {
      return NextResponse.json(
        { error: "Cross-origin requests are not permitted." },
        { status: 403 }
      );
    }

    // 2. Per-IP rate limit & temporary IP lock check
    const rateCheck = checkApiRateLimit(clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: rateCheck.error },
        {
          status: rateCheck.status,
          headers: {
            "Retry-After": String(rateCheck.retryAfterSeconds),
            "X-RateLimit-Remaining": "0",
          },
        }
      );
    }

    // 3. Reject oversized payloads (> 16 KB)
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (contentLength > 16_384) {
      return NextResponse.json(
        { error: "Request payload is too large." },
        { status: 413 }
      );
    }

    const body = await req.json();

    // 4. Honeypot check: bots filling hidden "website" field get temporarily locked
    if (body?.website && String(body.website).trim().length > 0) {
      lockIpTemporarily(clientIp);
      return NextResponse.json(
        { error: "Submission rejected." },
        { status: 403 }
      );
    }

    const name = String(body?.name || "").trim();
    const email = String(body?.email || "").trim();
    const subject = String(body?.subject || "").trim() || "New Project Enquiry";
    const message = String(body?.message || "").trim();

    if (!name || !email || !message) {
      return NextResponse.json(
        { error: "Please fill in all required fields." },
        { status: 400 }
      );
    }

    if (!isValidEmail(email)) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    if (name.length > 100 || subject.length > 200 || message.length > 5000) {
      return NextResponse.json(
        { error: "Input exceeds maximum allowed length." },
        { status: 400 }
      );
    }

    const cleanSubject = subject.replace(/[\r\n]+/g, " ");
    const cleanName = name.replace(/[\r\n]+/g, " ");
    const emailSubject = `[Website Enquiry] ${cleanSubject} — ${cleanName}`;
    const textBody = [
      `New enquiry submitted from Invictus Engineering website:`,
      ``,
      `Name: ${cleanName}`,
      `Email: ${email}`,
      `Subject / Scope: ${cleanSubject}`,
      ``,
      `Message:`,
      message,
    ].join("\n");

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #0f172a;">
        <h2 style="margin-bottom: 12px; color: #071A2B;">New Website Enquiry</h2>
        <p><strong>Name:</strong> ${escapeHtml(cleanName)}</p>
        <p><strong>Email:</strong> ${escapeHtml(email)}</p>
        <p><strong>Subject / Scope:</strong> ${escapeHtml(cleanSubject)}</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 16px 0;" />
        <p><strong>Message:</strong></p>
        <p style="white-space: pre-wrap;">${escapeHtml(message)}</p>
      </div>
    `;

    // Option 1: Send via SMTP (e.g. Google Workspace / Hostinger SMTP)
    const smtpHost = process.env.SMTP_HOST;
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;

    if (smtpHost && smtpUser && smtpPass && smtpPass !== "REPLACE_WITH_EMAIL_PASSWORD") {
      const smtpPort = Number(process.env.SMTP_PORT || 465);
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });

      await transporter.sendMail({
        from: process.env.SMTP_FROM || `"Invictus Engineering Website" <${smtpUser}>`,
        to: RECIPIENT_EMAIL,
        replyTo: email,
        subject: emailSubject,
        text: textBody,
        html: htmlBody,
      });

      return NextResponse.json(
        { success: true },
        {
          status: 200,
          headers: { "X-RateLimit-Remaining": String(rateCheck.remaining) },
        }
      );
    }

    // Option 2: Send via Resend API
    const resendApiKey = process.env.RESEND_API_KEY;
    if (resendApiKey) {
      const resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM || "Invictus Engineering <onboarding@resend.dev>",
          to: [RECIPIENT_EMAIL],
          reply_to: email,
          subject: emailSubject,
          text: textBody,
          html: htmlBody,
        }),
      });

      if (!resendRes.ok) {
        console.error("Resend API error:", resendRes.status);
        return NextResponse.json(
          { error: "Failed to deliver email. Please try again later." },
          { status: 502 }
        );
      }

      return NextResponse.json(
        { success: true },
        {
          status: 200,
          headers: { "X-RateLimit-Remaining": String(rateCheck.remaining) },
        }
      );
    }

    console.error(
      "Contact form email not sent: neither SMTP (SMTP_HOST, SMTP_USER, SMTP_PASS) nor RESEND_API_KEY is configured."
    );
    return NextResponse.json(
      {
        error:
          "Email service is not configured on the server yet. Please email a.unavane@invictusengg.com directly.",
      },
      { status: 503 }
    );
  } catch (error) {
    console.error("Contact form error:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json(
      { error: "Failed to send enquiry. Please try again later." },
      { status: 500 }
    );
  }
}
