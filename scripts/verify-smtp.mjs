import nodemailer from "nodemailer";

const host = process.env.SMTP_HOST;
const port = Number(process.env.SMTP_PORT || 465);
const user = process.env.SMTP_USER;
const pass = process.env.SMTP_PASS;

if (!host || !user || !pass) {
  throw new Error("SMTP_HOST, SMTP_USER, and SMTP_PASS are required.");
}

const transporter = nodemailer.createTransport({
  host,
  port,
  secure: port === 465,
  auth: { user, pass },
});

try {
  await transporter.verify();
  console.log("Google SMTP login verified successfully.");
} catch (error) {
  if (error?.responseCode === 535 || error?.code === "EAUTH") {
    console.error(
      "Google rejected this sender email/App Password pair. Use an App Password created by the same Google account.",
    );
  } else {
    console.error(`SMTP connection failed: ${error instanceof Error ? error.message : "Unknown error"}`);
  }
  process.exitCode = 1;
}
