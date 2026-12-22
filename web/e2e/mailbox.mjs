// Stand-in for the mail service: appends every message to a file. MAIL_LOG=/tmp/mail.log node e2e/mailbox.mjs
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  appendFileSync(process.env.MAIL_LOG, `${JSON.stringify(JSON.parse(body))}\n`);
  res.setHeader("content-type", "application/json").end(JSON.stringify({ message_id: "local", thread_id: "local" }));
}).listen(Number(process.env.PORT || 3078));
