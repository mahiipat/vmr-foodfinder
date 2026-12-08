import nodemailer from "nodemailer";

export type SmtpConfig = { host: string; port: number; username: string; password: string; from: string };
export type Email = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: Array<{ filename: string; content: Buffer; contentType: string; cid: string }>;
};

export function smtpFromEnvironment(env: Record<string, string | undefined>): SmtpConfig | undefined {
  const values = [env.SMTP_HOST, env.SMTP_PORT, env.SMTP_USERNAME, env.SMTP_PASSWORD, env.SMTP_FROM];
  if (values.every((value) => !value)) return undefined;
  if (values.some((value) => !value?.trim())) throw new Error("Set all five SMTP variables, or leave all unset to disable email.");
  const port = Number(env.SMTP_PORT);
  if (port !== 587 && port !== 465) throw new Error("SMTP_PORT must be 587 (STARTTLS) or 465 (TLS).");
  return { host: env.SMTP_HOST!, port, username: env.SMTP_USERNAME!, password: env.SMTP_PASSWORD!, from: env.SMTP_FROM! };
}

export async function sendSmtpEmail(config: SmtpConfig, email: Email) {
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: true,
    auth: { user: config.username, pass: config.password },
    tls: { rejectUnauthorized: true },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
  try {
    const result = await transport.sendMail({ from: config.from, ...email });
    if (!result.accepted?.length || result.rejected?.length) throw new Error("SMTP server did not accept the recommendation email.");
  } catch (error) {
    // SMTP errors can include account details; expose only the error code in public workflow logs.
    const rawCode = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    const code = /^E[A-Z]{1,24}$/.test(rawCode) ? rawCode : "SEND_FAILED";
    throw new Error(`Recommendation email failed (${code}). Check SMTP credentials and Gmail account settings.`);
  } finally { transport.close(); }
}
