// RECONSTRUCTED: HTML + text body for the IPO closing-day reminder email.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function renderIpoClosing({ name, slotLabel, closeDate, issues, logoCid }) {
  const greeting = name ? `Hi ${name},` : "Hi there,";
  const subject = `IPO closing today: ${issues.map((i) => i.symbol).join(", ")}`;
  const line = (i) => {
    const x = i.subscription == null ? null : Number(i.subscription);
    return `${i.symbol}${i.name ? ` (${i.name})` : ""} - ${x == null ? "subscription pending" : `${x.toFixed(2)}x subscribed`}` +
      `${i.price_band ? `, band ${i.price_band}` : ""}`;
  };
  const text = `${greeting}\n\nThese IPOs close today (${closeDate}), status as of ${slotLabel}:\n\n${issues.map(line).join("\n")}\n`;
  const rows = issues.map((i) => `<li><b>${esc(i.symbol)}</b> ${esc(i.name || "")} - ${esc(line(i).split(" - ")[1])}</li>`).join("");
  const html = `<div style="font-family:system-ui,sans-serif">${logoCid ? `<img src="cid:${logoCid}" width="40" alt="">` : ""}
<p>${esc(greeting)}</p><p>These IPOs close today (${esc(closeDate)}), status as of ${esc(slotLabel)}:</p><ul>${rows}</ul></div>`;
  return { subject, html, text };
}

// Consolidated market digest: one email covering every watched symbol.
export function renderDigest({ slotLabel, dateLabel, rows, targetsHit }) {
  const fmt = (n) => (n == null ? "-" : Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const pct = (n) => (n == null ? "-" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`);
  const subject = `Market digest ${slotLabel} - ${rows.length} symbols`;

  const textRows = rows.map((r) => `${r.symbol.padEnd(12)} Rs ${fmt(r.price).padStart(10)}  ${pct(r.pct)}`).join("\n");
  const textHit = targetsHit.length
    ? `\n\nPrice targets hit:\n${targetsHit.map((t) => `${t.symbol} ${t.dir} Rs ${fmt(t.target)} (now Rs ${fmt(t.price)})`).join("\n")}`
    : "";
  const text = `Market digest - ${dateLabel}, ${slotLabel}\n\n${textRows}${textHit}\n`;

  const tr = (r) => {
    const c = r.pct == null ? "#888" : r.pct >= 0 ? "#00a87e" : "#d94a2b";
    return `<tr><td style="padding:9px 12px;border-top:1px solid #eee;font-weight:700">${esc(r.symbol)}</td>` +
      `<td style="padding:9px 12px;border-top:1px solid #eee;text-align:right">Rs ${fmt(r.price)}</td>` +
      `<td style="padding:9px 12px;border-top:1px solid #eee;text-align:right;color:${c};font-weight:700">${pct(r.pct)}</td></tr>`;
  };
  const hit = targetsHit.length
    ? `<h3 style="margin:22px 0 8px">Price targets hit</h3><ul style="padding-left:18px;margin:0">${targetsHit
        .map((t) => `<li><b>${esc(t.symbol)}</b> went ${esc(t.dir)} Rs ${fmt(t.target)} (now Rs ${fmt(t.price)})</li>`)
        .join("")}</ul>`
    : "";
  const html = `<div style="font-family:system-ui,sans-serif;max-width:560px;color:#14162e">
<h2 style="margin:0 0 4px">Market digest</h2><div style="color:#777;margin-bottom:14px">${esc(dateLabel)} &middot; ${esc(slotLabel)}</div>
<table style="width:100%;border-collapse:collapse;font-size:14px"><thead><tr style="text-align:left;color:#777;font-size:12px">
<th style="padding:6px 12px">Symbol</th><th style="padding:6px 12px;text-align:right">Price</th><th style="padding:6px 12px;text-align:right">Today</th></tr></thead>
<tbody>${rows.map(tr).join("")}</tbody></table>${hit}</div>`;
  return { subject, html, text };
}
