import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import webpush from "web-push";
import nodemailer from "nodemailer";
import dotenv from "dotenv";
import { getDb } from "./db.js";
import { renderIpoClosing } from "./emailTemplate.js";

const LOGO_CID = "akfbot-logo";

// Spacing between the individual pushes of one batch. A batch of alerts fired in
// the same tick would otherwise land as an undifferentiated stack of cards; spacing
// them lets each one be read and dismissed on its own. checkPeriodic writes its
// fired_slots rows before the sends drain, so a batch that outlives the next cron
// tick cannot double-send.
const PUSH_SPACING_MS = Number(process.env.PUSH_SPACING_MS || 5000);

// Until subscriptions carry a real `name`, derive a display name from the address
// local part (digits and separators stripped). Returns null rather than a bad
// guess for addresses that reduce to nothing, so the template says "Hi there,".
function displayName(email) {
  const local = String(email || "").split("@")[0].replace(/[0-9._-]+/g, "");
  return local ? local[0].toUpperCase() + local.slice(1) : null;
}

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");

const VAPID_SUBJECT = process.env.VAPID_CLAIMS_EMAIL || "mailto:you@example.com";
const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASSWORD = process.env.SMTP_PASSWORD;
const SMTP_FROM = process.env.SMTP_FROM || SMTP_USER;

const publicKeyEnv = process.env.VAPID_PUBLIC_KEY_B64URL_PATH || "vapid_public_key.txt";
const privateKeyEnv = process.env.VAPID_PRIVATE_KEY_PATH || "vapid_private_key.pem";
const publicKeyPath = path.resolve(projectRoot, publicKeyEnv);
const privateKeyPath = path.resolve(projectRoot, privateKeyEnv);

// The env var holds either a path to a key file (local dev) or the key itself
// (Render, where committing key files would be wrong). If the path resolves to a
// real file we read it; otherwise the value IS the key.
let publicKey = publicKeyEnv;
let privateKey = privateKeyEnv;
if (fs.existsSync(publicKeyPath)) {
  publicKey = fs.readFileSync(publicKeyPath, "utf-8").trim();
}
if (fs.existsSync(privateKeyPath)) {
  privateKey = fs.readFileSync(privateKeyPath, "utf-8").trim();
}

// A value that still looks like a filename means neither a key nor a readable file
// was supplied. setVapidDetails throws on a malformed key, and at import time that
// takes the whole process down - so validate first and degrade to email-only.
const looksLikeKey = (v) => Boolean(v) && !/\.(pem|txt|key)$/i.test(v.trim());

export const pushEnabled = looksLikeKey(publicKey) && looksLikeKey(privateKey);

if (pushEnabled) {
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, publicKey.trim(), privateKey.trim());
  } catch (err) {
    console.error("[push] invalid VAPID keys, web push disabled:", err.message);
  }
} else {
  console.warn(
    "[push] VAPID keys not configured - web push disabled, email still works. " +
      "Set VAPID_PUBLIC_KEY_B64URL_PATH and VAPID_PRIVATE_KEY_PATH to the key values."
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function sendPushToAll(title, body, extra = {}) {
  if (!pushEnabled) return;
  const subs = await getDb().collection("subscriptions").find({}).toArray();
  const payload = JSON.stringify({ title, body, ...extra });

  for (const sub of subs) {
    // Email-only subscribers are stored in this same collection with an
    // "email-only:" endpoint and empty keys. web-push throws on those, so skip
    // anything without both keys rather than logging a failure per send.
    const keys = sub.subscription?.keys;
    if (!sub.subscription?.endpoint || !keys?.p256dh || !keys?.auth) continue;
    try {
      await webpush.sendNotification(sub.subscription, payload);
      console.log(`[push] sent to ${sub.subscription.endpoint.slice(0, 40)}...`);
    } catch (err) {
      console.error("[push] failed", err.statusCode || err.message || err);
    }
  }
}

export async function sendEmailToAll(subject, body, html) {
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) {
    console.log("[email] SMTP not configured, skipping email send");
    return;
  }

  const subs = await getDb().collection("subscriptions").find({ email: { $exists: true } }).toArray();
  const emails = [...new Set(subs.map((sub) => sub.email).filter(Boolean))];
  if (!emails.length) return;

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASSWORD,
    },
  });

  for (const email of emails) {
    try {
      const info = await transporter.sendMail({
        from: SMTP_FROM,
        to: email,
        subject,
        text: body,
        ...(html ? { html } : {}),
      });
      console.log(`[email] sent to ${email}: ${info.response}`);
    } catch (err) {
      console.error("[email] failed", err.message || err);
    }
  }
}

// IPO closing-day reminder: one consolidated email per recipient (personalised
// greeting) plus one push per issue so each IPO surfaces separately on the device.
export async function notifyIpoClosing(issues, slotLabel, closeDate) {
  if (!issues.length) return;

  const pushes = (async () => {
    for (const [index, i] of issues.entries()) {
      if (index > 0) await sleep(PUSH_SPACING_MS);
      const x = i.subscription == null ? null : Number(i.subscription);
      await sendPushToAll(
        `${i.symbol} IPO closes today`,
        `${x == null ? "Subscription pending" : `${x.toFixed(2)}x subscribed`}` +
          `${i.price_band ? ` · band ${i.price_band}` : ""} · as of ${slotLabel}`,
        { tag: `ipo:${i.symbol}` }
      );
    }
  })();

  const emails = (async () => {
    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) {
      console.log("[email] SMTP not configured, skipping IPO email");
      return;
    }
    const subs = await getDb().collection("subscriptions").find({ email: { $exists: true } }).toArray();
    const recipients = [...new Set(subs.map((s) => s.email).filter(Boolean))];
    if (!recipients.length) return;

    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_PORT === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    });

    const logoPath = path.join(projectRoot, "static", "icon.png");
    const hasLogo = fs.existsSync(logoPath);

    for (const email of recipients) {
      const { subject, html, text } = renderIpoClosing({
        name: displayName(email),
        slotLabel,
        closeDate,
        issues,
        logoCid: hasLogo ? LOGO_CID : undefined,
      });
      try {
        const info = await transporter.sendMail({
          from: SMTP_FROM,
          to: email,
          subject,
          text,
          html,
          attachments: hasLogo
            ? [{ filename: "icon.png", path: logoPath, cid: LOGO_CID }]
            : [],
        });
        console.log(`[ipo-email] sent to ${email}: ${info.response}`);
      } catch (err) {
        console.error(`[ipo-email] failed for ${email}:`, err.message || err);
      }
    }
  })();

  await Promise.all([pushes, emails]);
}

export async function notify(title, body) {
  await Promise.all([sendPushToAll(title, body), sendEmailToAll(title, body)]);
}

// Batch alerts (e.g. a periodic snapshot covering several symbols) go out as ONE
// consolidated email, but as a separate browser notification per symbol so each
// stock surfaces on its own. Pushes are spaced slightly so they stack in order
// rather than collapsing into a single OS notification.
export async function notifyBatch(subject, items, { email = true } = {}) {
  if (!items.length) return;

  const pushes = (async () => {
    for (const [index, item] of items.entries()) {
      if (index > 0) await sleep(PUSH_SPACING_MS);
      // Forward the per-item tag so a newer quote for a symbol replaces its
      // previous notification instead of stacking one per refresh, and the price
      // direction as `trend`. It must not be called `dir`: an older cached service worker
      // passes data.dir to showNotification, which throws on "up"/"down" and drops the alert.
      const extra = {};
      if (item.tag) extra.tag = item.tag;
      if (item.dir) extra.trend = item.dir;
      await sendPushToAll(item.title, item.body, extra);
    }
  })();

  const emailBody = items.map((i) => `${i.title}\n${i.body}`).join("\n\n");
  await Promise.all([pushes, email ? sendEmailToAll(subject, emailBody) : null]);
}
