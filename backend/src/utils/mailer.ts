import nodemailer from "nodemailer";
import { env } from "../config/env";
import { logger } from "./logger";

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_PORT === 465,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
});

export async function sendAccessGrantEmail(
  to: string,
  recipientName: string,
  patientId: string,
  purpose: string,
  expiresAt: Date | null
): Promise<void> {
  try {
    await transporter.sendMail({
      from: '"MedPortal System" <no-reply@medportal.internal>',
      to,
      subject: "MedPortal: Patient Record Access Granted",
      html: `
        <h2>Record Access Notification</h2>
        <p>Dear ${recipientName},</p>
        <p>You have been granted access to a patient record in MedPortal.</p>
        <ul>
          <li><strong>Purpose:</strong> ${purpose}</li>
          <li><strong>Patient ID:</strong> ${patientId}</li>
          <li><strong>Access expires:</strong> ${expiresAt ? expiresAt.toUTCString() : "Permanent"}</li>
        </ul>
        <p>Log in at <a href="${env.FRONTEND_URL}">${env.FRONTEND_URL}</a> to view the record.</p>
        <p style="color:#888;font-size:12px">
          This message is confidential and intended only for the named recipient.
          All access is logged per HIPAA regulations.
        </p>
      `,
    });
  } catch (err) {
    logger.error("Failed to send access grant email", { to, err });
  }
}
