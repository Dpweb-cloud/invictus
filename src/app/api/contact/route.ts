import { NextResponse } from "next/server";
import nodemailer from "nodemailer";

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
    const body = await req.json();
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

    const emailSubject = `[Website Enquiry] ${subject} — ${name}`;
    const textBody = [
      `New enquiry submitted from Invictus Engineering website:`,
      ``,
      `Name: ${name}`,
      `Email: ${email}`,
      `Subject / Scope: ${subject}`,
      ``,
      `Message:`,
      message,
    ].join("\n");

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #0f172a;">
        <h2 style="margin-bottom: 12px; color: #071A2B;">New Website Enquiry</h2>
        <p><strong>Name:</strong> ${escapeHtml(name)}</p>
        <p><strong>Email:</strong> ${escapeHtml(email)}</p>
        <p><strong>Subject / Scope:</strong> ${escapeHtml(subject)}</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 16px 0;" />
        <p><strong>Message:</strong></p>
        <p style="white-space: pre-wrap;">${escapeHtml(message)}</p>
      </div>
    `;

    // Option 1: Send via SMTP (e.g. Hostinger SMTP)
    const smtpHost = process.env.SMTP_HOST;
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;

    if (smtpHost && smtpUser && smtpPass) {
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

      return NextResponse.json({ success: true }, { status: 200 });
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
        const errText = await resendRes.text();
        console.error("Resend API error:", errText);
        return NextResponse.json(
          { error: "Failed to deliver email. Please try again later." },
          { status: 502 }
        );
      }

      return NextResponse.json({ success: true }, { status: 200 });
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
    console.error("Contact form error:", error);
    return NextResponse.json(
      { error: "Failed to send enquiry. Please try again later." },
      { status: 500 }
    );
  }
}
