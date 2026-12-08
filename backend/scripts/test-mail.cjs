/**
 * Sends one test email to CONTACT_INBOX, the same way website questions are sent.
 * Run with: npm run mail:test
 */
const { MailService } = require("../dist/platform/mail/mail.service.js");

async function main() {
  const inbox = process.env.CONTACT_INBOX?.trim();
  const mail = new MailService({ get: (name, fallback) => process.env[name] || fallback });
  if (!inbox) throw new Error("Set CONTACT_INBOX in backend/.env first.");
  if (!mail.canSendContact()) throw new Error("Set SMTP_USER and SMTP_PASS in backend/.env first. For Gmail, SMTP_PASS is an app password.");
  await mail.sendContact({
    to: inbox,
    subject: "MedSync test email",
    text: "Email is working. Website questions will arrive here.",
    html: "<p>Email is working. Website questions will arrive here.</p>",
  });
  console.log("Sent. Check the CONTACT_INBOX mailbox, including spam.");
}

main().catch((error) => {
  console.error(error.message);
  console.error("If the log above says EAUTH, the username or app password is wrong.");
  process.exitCode = 1;
});
