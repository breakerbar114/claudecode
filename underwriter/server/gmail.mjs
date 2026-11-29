// Read Redfin alert emails from your Gmail over IMAP with a Google app password.
// Read-only: the mailbox is opened with readOnly, nothing is marked read, moved or deleted, and only
// messages from redfin.com are fetched. Parsing happens in the app (src/lib/redfin.ts).
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

export function gmailConfigured() {
  return !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}

const MAX_MESSAGES = 120;

export async function fetchRedfinAlerts(days = 30) {
  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, "") },
    logger: false,
  });
  await client.connect();
  const out = [];
  try {
    // "All Mail" finds alerts even if a filter archived them. Fall back to the inbox.
    const boxes = await client.list();
    const all = boxes.find((b) => b.specialUse === "\\All")?.path ?? "INBOX";
    const lock = await client.getMailboxLock(all, { readOnly: true });
    try {
      const since = new Date(Date.now() - days * 864e5);
      const uids = (await client.search({ from: "redfin.com", since }, { uid: true })) || [];
      const recent = uids.slice(-MAX_MESSAGES);
      if (recent.length) {
        for await (const msg of client.fetch(recent, { source: true }, { uid: true })) {
          const parsed = await simpleParser(msg.source);
          out.push({
            subject: parsed.subject ?? "",
            date: (parsed.date ?? new Date()).toISOString(),
            html: typeof parsed.html === "string" ? parsed.html : undefined,
            text: parsed.text ?? undefined,
          });
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return out;
}
