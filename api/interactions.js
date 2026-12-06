function getStepLogger(manager) {
    try {
        if (manager && typeof manager.getLogger === "function") {
            return manager.getLogger();
        }
    }
    catch (_error) {
        // Ignore and fall back to console logger.
    }
    return {
        info: function (message) { if (typeof console !== "undefined" && console.log) { console.log(message); } },
        warn: function (message) { if (typeof console !== "undefined" && console.warn) { console.warn(message); } },
        error: function (message) { if (typeof console !== "undefined" && console.error) { console.error(message); } },
        severe: function (message) { if (typeof console !== "undefined" && console.error) { console.error(message); } }
    };
}

/**
 * STEP Business Rule
 * Trademark: AI Labz Ltd (TM)
 * Purpose: Describe the rule intent and expected side effects.
 * Notes: Keep transactions short and avoid repeated writes in loops.
 */

import { verifyKey } from "discord-interactions";
import { waitUntil } from "@vercel/functions";
import { AsyncLocalStorage } from "node:async_hooks";
import { imageLog, formatTime, transcriptText, messageText, messageName } from "../utils/imageLog.js";

// AIM TICKET SYSTEM V4.5 | ANCLOUS | Vercel / no database
const e = process.env;
const G = e.GUILD_ID || "868178849618333766";
const C = e.TICKET_CATEGORY_ID || "1512135344991113226";
const L = e.TICKET_LOG_CHANNEL_ID || "1578448404860641311";
const S = e.SUPPORT_ROLE_ID || "1511070110247419904";
const P = e.PANEL_CHANNEL_ID || "1512135889638260786";
const A = e.DISCORD_APPLICATION_ID;
const API = "https://discord.com/api/v10";
const QUIET = { parse: [] };
const FOOTER = "AIM SUPPORT SYSTEM • ANCLOUS | V4.5";
const ctx = new AsyncLocalStorage();
const TYPES = {
  join: ["Clan Application", "🎯", "AIM CLAN-д элсэх хүсэлт"],
  report: ["Player Report", "🚩", "Тоглогчийн талаар мэдээлэх"],
  staff: ["Staff Report", "🛡️", "Админтай холбоотой гомдол"],
  partner: ["Partnership", "🤝", "Хамтын ажиллагааны хүсэлт"],
  general: ["General Support", "💬", "Бусад асуулт, тусламж"]
};
const APPLICATION = [
  "**SHRINE OF AIMERS / RECRUITMENT**",
  "Дараах таван асуултад дугаарын дагуу хариулна уу.",
  "**1.** Хэдэн настай вэ?",
  "**2.** CS- дээр хэдэн цагтай вэ?",
  "**3.** AIM CLAN-д орох болсон гол шалтгаан?",
  "**4.** Steam Link",
  "**5.** Faceit Link"
].join("\n\n");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const remaining = () => (ctx.getStore()?.deadline ?? Date.now()+12000) - Date.now();
const routeName = path => path.startsWith("/webhooks/") ? "/webhooks/[redacted]" : path.split("?")[0];

// Respect the real retry_after; never retry a long limit early.
async function api(path, method = "GET", body, auth = true) {
  const form = body instanceof FormData;
  for (let attempt = 0; attempt < 5; attempt++) {
    const left = remaining();
    if (left < 500) throw Error("Хугацааны хязгаар тулгарлаа. Дахин оролдоно уу.");
    const r = await fetch(API + path, {
      method,
      headers: { ...(auth ? { Authorization: `Bot ${e.DISCORD_TOKEN}` } : {}),
        ...(form ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(Math.max(1, Math.min(12000, left)))
    });
    if (r.status === 429) {
      const data = await r.json().catch(() => ({}));
      const seconds = Number(data.retry_after ?? r.headers.get("retry-after") ?? 1);
      const delay = (Number.isFinite(seconds) && seconds >= 0 ? seconds : 1) * 1000 + 150;
      console.warn("DISCORD 429", method, routeName(path), "retry_after:", seconds);
      if (attempt === 4 || delay + 1000 > remaining()) {
        throw Error(`Discord rate limit: ${Math.ceil(delay/1000)} секундийн дараа дахин оролдоно уу.`);
      }
      await sleep(delay);
      continue;
    }
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      console.error("DISCORD API", method, routeName(path), r.status, err.code ?? "");
      throw Error(`Discord API ${r.status}${err.code ? ` (${err.code})` : ""}`);
    }
    if (r.status === 204) return null;
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  }
}
const send = (id, body) => api(`/channels/${id}/messages`, "POST", body);
const patch = (id, msg, body) => api(`/channels/${id}/messages/${msg}`, "PATCH", body);
const getMessage = (id, msg) => api(`/channels/${id}/messages/${msg}`);
const userOf = i => i.member?.user || i.user;
const admin = i => (BigInt(i.member?.permissions || "0") & 8n) !== 0n;
const staff = i => admin(i) || Boolean(i.member?.roles?.includes(S));
const row = (...components) => ({ type: 1, components });
const btn = (custom_id, label, style = 2, disabled = false) => ({ type: 2, custom_id, label, style, disabled });
const embed = (title, description) => ({ title, description, color: 0xff1515, footer: { text: FOOTER }, timestamp: new Date().toISOString() });
const mention = id => `<@${id}>`;
const timeValue = ms => ms ? `<t:${Math.floor(ms/1000)}:R>` : "—";
const parseTime = text => Number(/^<t:(\d+):R>$/.exec(text || "")?.[1] || 0) * 1000;
const parseMention = text => /^<@(\d{17,20})>$/.exec(text || "")?.[1] || null;
const field = (name, value, inline = true) => ({ name, value: String(value), inline });

// The channel topic is written ONCE at creation; only immutable metadata lives there.
/**
 * STEP business rule function: ticketData.
 * TODO: Describe purpose, side effects, and expected node/context state.
 * @param {*} ch
 */
function ticketData(ch) {
  if (ch.guild_id !== G || ch.parent_id !== C || !ch.topic?.startsWith("AIM:")) throw Error("Энэ суваг AIM ticket биш.");
  const t = JSON.parse(ch.topic.slice(4));
  if (!/^\d{17,20}$/.test(t.owner || "") || !Object.hasOwn(TYPES, t.kind)) throw Error("Ticket metadata алдаатай.");
  return t;
}
/**
 * STEP business rule function: panelBody.
 * TODO: Describe purpose, side effects, and expected node/context state.
 * @param {*} id
 * @param {*} t
 */
function panelBody(id, t) {
  const closing = t.status === "closing";
  const archived = t.status === "archived";
  const description = t.kind === "join"
    ? (t.v === 43 ? "Дээрх анкетын таван асуултад хариулна уу." : APPLICATION)
    : "Асуудлаа дэлгэрэнгүй тайлбарлана уу. Manager хариу өгөх болно.";
  const locked = closing || archived;
  return {
    embeds: [{ ...embed(`AIM | ${TYPES[t.kind][0].toUpperCase()}`, description), fields: [
      field("Ticket Owner", mention(t.owner)),
      field("Assigned Staff", t.claim ? mention(t.claim) : "Unclaimed"),
      field("Status", archived ? "ARCHIVED" : closing ? "CLOSING" : "OPEN"),
      field("Claimed At", timeValue(t.claimedAt)),
      field("Closing Since", timeValue(t.closingSince)),
      field("Opened (UB)", formatTime(t.created)),
      field("Ticket ID", id, false)
    ] }],
    components: [row(btn("claim", "Claim", 1, Boolean(t.claim) || closing || archived),
      btn("unclaim", "Unclaim", 2, !t.claim || closing || archived),
      btn("close", locked ? "Retry Close" : "Close Ticket", 4),
      ...(t.kind === "join" ? [btn("accept", "Accept", 3, locked), btn("reject", "Reject", 4, locked)] : []))],
    allowed_mentions: QUIET
  };
}
async function readTicket(i) {
  const id = i.channel_id;
  const channel = await api(`/channels/${id}`);
  const t = ticketData(channel);
  t.channelName = channel.name;
  // Legacy V3 topic contains panelMessage; V4 uses signed interaction message IDs.
  const modalId = /^(?:close-submit|accept-submit|reject-submit):(\d{17,20})$/.exec(i.data?.custom_id || "")?.[1];
  const mid = modalId || i.message?.id || t.panelMessage;
  if (!mid || (t.panelMessage && t.panelMessage !== mid)) throw Error("Ticket panel олдсонгүй.");
  const m = await getMessage(id, mid);
  if (m.author?.id !== A || !m.components?.some(r => r.components?.some(b => b.custom_id === "close"))) throw Error("Invalid ticket panel.");
  const emb = m.embeds?.[0];
  if ([FOOTER, "AIM SUPPORT SYSTEM • ANCLOUS | V4.4", "AIM SUPPORT SYSTEM • ANCLOUS | V4.3", "AIM SUPPORT SYSTEM • ANCLOUS | V4.1", "AIM SUPPORT SYSTEM • ANCLOUS | V4.2", "AIM SUPPORT SYSTEM • ANCLOUS | V4"].includes(emb?.footer?.text)) {
    const get = name => emb.fields?.find(f => f.name === name)?.value;
    if (get("Ticket ID") !== id || parseMention(get("Ticket Owner")) !== t.owner) throw Error("Invalid panel data.");
    t.claim = parseMention(get("Assigned Staff"));
    t.claimedAt = parseTime(get("Claimed At"));
    t.closingSince = parseTime(get("Closing Since"));
    t.status = ({ OPEN: "open", CLOSING: "closing", ARCHIVED: "archived" })[get("Status")];
    if (!t.status) throw Error("Invalid ticket status.");
  } else {
    // Existing V3 tickets migrate on the first edit; no topic PATCH is needed.
    t.status ||= "open";
    t.closingSince ||= 0;
  }
  t.panelMessage = mid;
  return t;
}
const saveState = (id, t) => patch(id, t.panelMessage, panelBody(id, t));

async function setupPanel() {
  const body = {
    embeds: [embed("AIM | SERVICE DESK", "**SHRINE OF AIMERS — SUPPORT SYSTEM**\n\n" +
      "Өөрт тохирох ангиллыг сонгоод private ticket нээнэ үү.\n\n" +
      Object.values(TYPES).map(([label, emoji, desc]) => `${emoji} **${label}** — ${desc}`).join("\n\n") +
      "\n\n**Privacy:** Ticket хаагдахад чат, хавсралт эрх бүхий админы архивт хадгалагдана. Нууц үг, token, хувийн холбоо барих мэдээлэл бүү илгээ.")],
    components: [row({ type: 3, custom_id: "open", placeholder: "Choose a ticket category", min_values: 1, max_values: 1,
      options: Object.entries(TYPES).map(([value, [label, emoji, description]]) => ({ value, label, description, emoji: { name: emoji } })) })],
    allowed_mentions: QUIET
  };
  // Update our own existing panel rather than creating another one each time.
  const recent = await api(`/channels/${P}/messages?limit=100`);
  const old = recent.find(m => m.author?.id === A && m.components?.some(r => r.components?.some(c => c.custom_id === "open")));
  return old ? patch(P, old.id, body) : send(P, body);
}
async function createTicket(i, u, reply) {
  if (i.channel_id !== P) return reply("Invalid ticket panel.");
  const kind = i.data.values?.[0];
  if (!Object.hasOwn(TYPES, kind)) return reply("Invalid category.");
  const channels = await api(`/guilds/${G}/channels`);
  const existing = channels.find(ch => { try { return ticketData(ch).owner === u.id; } catch { return false; } });
  if (existing) return reply(`Та аль хэдийн ticket нээсэн байна: <#${existing.id}>`);
  const t = { owner: u.id, ownerName: u.username, kind, created: Date.now(), v: 45 };
  const ch = await api(`/guilds/${G}/channels`, "POST", {
    name: `ticket-${kind}-${u.username}`.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0,90), type: 0, parent_id: C,
    topic: "AIM:" + JSON.stringify(t), permission_overwrites: [
      { id: G, type: 0, deny: "1024" }, { id: u.id, type: 1, allow: "117760" },
      { id: S, type: 0, allow: "117760" }, { id: A, type: 1, allow: "117776" }
    ]
  });
  try {
    await send(ch.id, { ...panelBody(ch.id, { ...t, status: "open" }), content: `${mention(u.id)} <@&${S}>`, allowed_mentions: { parse: [], users: [u.id], roles: [S] } });
  } catch (err) {
    // Keep the channel if a request failed ambiguously; never delete potentially submitted messages.
    console.error("PANEL CREATION FAILED", ch.id);
    throw Error(`Ticket <#${ch.id}> үүссэн боловч panel байрлуулахад алдаа гарлаа. Админ шалгана уу.`);
  }
  return reply(`🎫 Ticket амжилттай үүслээ: <#${ch.id}>`);
}
async function getHistory(id) {
  const all = [];
  let before;
  for (;;) {
    const batch = await api(`/channels/${id}/messages?limit=100${before ? `&before=${before}` : ""}`);
    all.push(...batch);
    if (all.length > 5000) throw Error("5000-аас олон мессежтэй ticket. Гараар архивлана уу.");
    if (batch.length < 100) return all.reverse();
    before = batch.at(-1).id;
  }
}
async function upload(id, filename, buffer, content = "", type = "application/octet-stream") {
  const form = new FormData();
  form.append("payload_json", JSON.stringify({ content, allowed_mentions: QUIET, attachments: [{ id: 0, filename }] }));
  form.append("files[0]", new Blob([buffer], { type }), filename);
  return send(id, form);
}
const MAX_ATTACHMENT = 10 * 1024 * 1024;
async function archiveAttachments(id, messages) {
  for (const m of messages) for (const a of m.attachments || []) {
    const url = new URL(a.url);
    if (url.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname)) throw Error("Invalid attachment URL.");
    if (a.size > MAX_ATTACHMENT) throw Error("10 MB-аас том хавсралтыг гараар архивлана уу.");
    if (remaining() < 1000) throw Error("Архивлах хугацаа дууслаа.");
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(Math.max(1, Math.min(10000, remaining()))) });
    if (!r.ok) throw Error("Хавсралт татаж чадсангүй.");
    const buffer = await r.arrayBuffer();
    if (buffer.byteLength > MAX_ATTACHMENT) throw Error("Attachment too large.");
    await upload(L, a.filename, buffer, `📎 Ticket: ${id} | ${formatTime(m.timestamp)} (UB) | Message: ${m.id} | Author ID: ${m.author.id}`, a.content_type || "application/octet-stream");
  }
}
async function sendRating(id, t, logId, decision) {
  const dm = await api("/users/@me/channels", "POST", { recipient_id: t.owner });
  const eligible = Boolean(t.claim && t.claim !== t.owner);
  const decisionLabel = {ACCEPTED:"Хүсэлтийг зөвшөөрсөн", REJECTED:"Хүсэлтийг татгалзсан", CLOSED:"Ticket хаагдсан"}[decision];
  return send(dm.id, { embeds: [embed("AIM | TICKET RESULT", `**Ticket:** ${id}\n**Result:** ${decisionLabel}\n**Assigned Staff:** ${t.claim ? mention(t.claim) : "Unclaimed"}` +
    (eligible ? "\n\nАдмины үйлчилгээг 1–5 одоор үнэлнэ үү." : ""))],
    ...(eligible ? { components: [row(...[1,2,3,4,5].map(n => btn(`rate:${logId}:${n}`, `${n} ★`, n === 5 ? 3 : 2)))] } : {}), allowed_mentions: QUIET });
}
async function rateTicket(i, u, reply) {
  const [, id, raw] = i.data.custom_id.split(":");
  const n = Number(raw);
  if (!/^\d{17,20}$/.test(id) || !Number.isInteger(n) || n < 1 || n > 5) return reply("Invalid rating.");
  const log = await getMessage(L, id);
  const emb = log.embeds?.[0];
  if (log.author?.id !== A || emb?.title !== "AIM | TICKET CLOSED") return reply("Invalid archive.");
  const get = name => emb.fields?.find(f => f.name === name)?.value;
  if (get("Owner ID") !== u.id || get("Staff ID") === u.id || !/^\d{17,20}$/.test(get("Staff ID") || "")) return reply("Үнэлгээ өгөх эрхгүй.");
  if (get("Rating") !== "Pending") return reply("Та өмнө нь үнэлгээ өгсөн байна.");
  const updated = { title: emb.title, description: emb.description, color: emb.color, footer: emb.footer, timestamp: emb.timestamp,
    fields: emb.fields.map(f => f.name === "Rating" ? { ...f, value: `${"⭐".repeat(n)} (${n}/5)` } : f) };
  await patch(L, id, { embeds: [updated], allowed_mentions: QUIET });
  if (i.message?.id) await patch(i.channel_id, i.message.id, { components: [] }).catch(() => {});
  return reply("Үнэлгээ өгсөнд баярлалаа! " + "⭐".repeat(n));
}
/**
 * STEP business rule function: transcriptMessages.
 * TODO: Describe purpose, side effects, and expected node/context state.
 * @param {*} messages
 */
function transcriptMessages(messages) {
  for (const m of messages) {
    if (!m.author?.bot && [0, 19].includes(m.type) && !m.content &&
        !m.attachments?.length && !m.embeds?.length && !m.sticker_items?.length && !m.poll && !m.components?.length) {
      throw Error("Хэрэглэгчийн мессежийн агуулга хоосон байна. Message Content Intent-ийг шалгана уу.");
    }
  }
  return messages.map(m => {
    const extra = (m.embeds || []).flatMap(e => [e.title, e.description,
      ...(e.fields || []).map(f => `${f.name}: ${f.value}`), e.image?.url, e.thumbnail?.url]).filter(Boolean);
    const stickers = (m.sticker_items || []).map(s => `[Sticker: ${s.name}]`);
    const content = [m.content, ...extra, ...stickers, m.poll?.question?.text].filter(Boolean).join("\n")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
    return { ...m, content };
  });
}
// Discord-native transcript: chronological, copyable, safe code fences.
/**
 * STEP business rule function: historyPages.
 * TODO: Describe purpose, side effects, and expected node/context state.
 * @param {*} messages
 * @param {*} limit
 */
function historyPages(messages, limit = 2500) {
  const pages = [];
  let current = "";
  const safe = value => String(value ?? "").replace(/`/g, "ˋ");
  const push = entry => {
    if (current && current.length + entry.length + 2 > limit - 8) {
      pages.push("```\n" + current + "\n```");
      current = "";
    }
    current += (current ? "\n\n" : "") + entry;
  };
  for (const m of messages) {
    const name = safe(messageName(m)).replace(/\s+/g, " ").slice(0, 80);
    const head = `[${formatTime(m.timestamp)}] ${name}${m.author?.bot ? " [BOT]" : ""}${m.edited_timestamp ? ` [Edited: ${formatTime(m.edited_timestamp)}]` : ""}`;
    const max = limit - head.length - 40;
    const text = safe(messageText(m));
    let part = "", continued = false;
    for (const ch of text) {
      if (part.length + ch.length > max) {
        push(head + (continued ? " (continued)" : "") + ": " + part);
        part = ""; continued = true;
      }
      part += ch;
    }
    push(head + (continued ? " (continued)" : "") + ": " + part);
  }
  if (current) pages.push("```\n" + current + "\n```");
  return pages;
}

async function closeTicket(i, id, t, u, reply) {
  const decision = i.data.custom_id.startsWith("accept-submit:") ? "ACCEPTED" : i.data.custom_id.startsWith("reject-submit:") ? "REJECTED" : "CLOSED";
  if (decision !== "CLOSED" && t.kind !== "join") return reply("Зөвхөн Clan Application-д ашиглана.");
  const reason = i.data.components?.flatMap(c => c.components || [c.component]).find(c => c?.custom_id === "reason")?.value?.trim();
  if (!reason || reason.length > 500) return reply("Хаах шалтгаанаа бичнэ үү (1–500 тэмдэгт).");
  if (t.status === "closing" && Date.now() - t.closingSince < 90000) return reply("Архив үүсгэж байна. 90 секундийн дараа шаардлагатай бол дахин оролдоно уу.");
  if (!["open", "closing", "archived"].includes(t.status)) return reply("Invalid ticket status.");
  const logChannel = await api(`/channels/${L}`);
  if (logChannel.guild_id !== G || ![0, 5].includes(logChannel.type) || L === id) throw Error("Ticket log сувгийн ID буруу байна.");
  const everyone = logChannel.permission_overwrites?.find(o => o.type === 0 && o.id === G);
  if (!everyone || !(BigInt(everyone.deny || "0") & 1024n)) throw Error("ticket-log сувгийн @everyone → View Channel эрхийг Deny болгоно уу.");
  t.status = "closing"; t.closingSince = Date.now();
  await saveState(id, t);
  let summary;
  const description = `**Ticket ID:** ${id}\n**Суваг:** ${String(t.channelName || id).replace(/`/g, "ˋ").slice(0,100)}\n**Owner:** ${mention(t.owner)}\n**Assigned Staff:** ${t.claim ? mention(t.claim) : "Unclaimed"}\n**Closed By:** ${mention(u.id)}\n**Decision:** ${decision}\n**Reason:** ${reason}`;
  try {
    summary = await send(L, { embeds: [embed("AIM | ARCHIVING", description + "\n\nАрхив үүсгэж байна...")], allowed_mentions: QUIET });
    const messages = await getHistory(id);
    if (!messages.length) throw Error("Чатны түүх олдсонгүй. Read Message History эрхийг шалгана уу.");
    const last = messages.at(-1)?.id;
    const transcript = transcriptMessages(messages);
    const firstStaffReply = t.claim ? messages.find(m => m.author?.id === t.claim && m.author.id !== t.owner && !m.author.bot) : null;
    const closedAt = Date.now();
    const archive = { ...t, id, closedAt, decision, closedBy: u.id };
    const visible = historyPages(transcript);
    const historyHeading = `\n\n**💬 Мессежийн түүх • ${visible.length ? `1/${visible.length}` : "0/0"}**\nУлаанбаатарын цаг (UTC+8)\n`;
    const historyDescription = description + historyHeading + (visible[0] || "Мессеж байхгүй.");
    // First page belongs to the summary itself, like the reference screenshot.
    await patch(L, summary.id, { embeds: [embed("AIM | ARCHIVING", historyDescription)], allowed_mentions: QUIET });
    for (let n = 1; n < visible.length; n++) {
      await send(L, { embeds: [embed(`AIM | МЕССЕЖИЙН ТҮҮХ ${n+1}/${visible.length}`,
        `Ticket: ${id} | Улаанбаатарын цаг\n\n` + visible[n])], allowed_mentions: QUIET });
    }
    const textFile = Buffer.from("\uFEFF" + transcriptText(archive, transcript, reason), "utf8");
    if (textFile.length > MAX_ATTACHMENT) throw Error("Текст архив 10 MB-аас хэтэрсэн. Гараар архивлана уу.");
    const txt = await upload(L, `AIM-TICKET-${id}.txt`, textFile, `Ticket ${id} | Full transcript | Улаанбаатарын цаг`, "text/plain; charset=utf-8");
    await archiveAttachments(id, messages);
    // PNG transcript is optional; native text and original attachments are primary.
    const pngIds = [];
    let pngStatus = "Disabled";
    if (e.PNG_TRANSCRIPT === "true") {
      try {
        const pages = await imageLog(archive, transcript, reason);
        if (!pages?.length) throw Error("PNG archive generation failed.");
        for (let n = 0; n < pages.length; n++) {
          const pic = await upload(L, `AIM-TICKET-${id}-${n+1}.png`, pages[n], `Ticket ${id} | Page ${n+1}/${pages.length}`, "image/png");
          pngIds.push(pic.id);
        }
        pngStatus = `${pngIds.length}`;
      } catch (err) {
        console.warn("OPTIONAL PNG FAILED", id, err.message);
        pngStatus = "Incomplete / failed";
      }
    }
    t.status = "archived";
    await saveState(id, t);
    const link = mid => `https://discord.com/channels/${G}/${L}/${mid}`;
    await patch(L, summary.id, { embeds: [{ ...embed("AIM | TICKET CLOSED", historyDescription), fields: [
      field("Owner ID", t.owner), field("Staff ID", t.claim || "Unclaimed"), field("Category", TYPES[t.kind][0]), field("Decision", decision),
      field("Duration", `${Math.max(0, Math.floor((closedAt-t.created)/60000))} min`),
      field("Claim Time", t.claimedAt ? `${Math.max(0, Math.floor((t.claimedAt-t.created)/1000))} sec` : "Unclaimed"),
      field("Assigned Staff First Reply", firstStaffReply ? `${Math.max(0, Math.floor((Date.parse(firstStaffReply.timestamp)-t.created)/1000))} sec` : "No recorded reply"),
      field("Rating", t.claim && t.claim !== t.owner ? "Pending" : "Not applicable"), field("Messages Archived", messages.length),
      field("History Pages", visible.length), field("PNG Pages", pngStatus),
      field("Opened (UB)", formatTime(t.created)), field("Claimed (UB)", t.claimedAt ? formatTime(t.claimedAt) : "Unclaimed"), field("Closed (UB)", formatTime(closedAt)),
      field("Attachments", messages.reduce((n, m) => n + (m.attachments?.length || 0), 0)),
      field("Transcript", `[Бүтэн TXT архив](${link(txt.id)})` + (pngIds.length ? ` | [PNG эхний хуудас](${link(pngIds[0])})` : ""), false)
    ] }], allowed_mentions: QUIET });
    const latest = await getHistory(id);
    const fingerprint = arr => JSON.stringify(arr.filter(m => m.id !== t.panelMessage).map(m => [m.id, m.edited_timestamp || null, m.content, (m.attachments || []).map(a => a.id)]));
    if (latest.at(-1)?.id !== last || fingerprint(latest) !== fingerprint(messages)) throw Error("Архивлах явцад чат өөрчлөгдсөн. Дахин Close хийнэ үү.");
    await api(`/channels/${id}`, "DELETE");
  } catch (err) {
    const local = ctx.getStore(); if (local) local.deadline = local.cleanupDeadline;
    t.status = "open"; t.closingSince = 0;
    await saveState(id, t).catch(() => {});
    if (summary) await patch(L, summary.id, { embeds: [embed("AIM | ARCHIVE FAILED", description + "\n\n" + String(err.message).slice(0,500))], allowed_mentions: QUIET }).catch(() => {});
    throw Error(`Ticket хаалт баталгаажаагүй: ${err.message}`);
  }
  const local = ctx.getStore(); if (local) local.deadline = local.cleanupDeadline;
  await sendRating(id, t, summary.id, decision).catch(err => console.warn("RESULT DM FAILED", id, err.message));
  await reply("✅ Ticket амжилттай архивлагдаж хаагдлаа.").catch(() => {});
}
async function run(i) {
  const u = userOf(i), d = i.data || {}, action = d.custom_id || "", id = i.channel_id;
  const reply = content => api(`/webhooks/${A}/${i.token}/messages/@original`, "PATCH", { content: String(content).slice(0,1900), allowed_mentions: QUIET }, false);
  try {
    if (d.name === "setup") {
      if (!admin(i)) return await reply("Administrator эрх шаардлагатай.");
      await setupPanel(); return await reply("✅ AIM Ticket Panel created.");
    }
    if (action === "open") return await createTicket(i, u, reply);
    if (action.startsWith("rate:")) return await rateTicket(i, u, reply);
    if (!staff(i)) return await reply("Support Staff эрх шаардлагатай.");
    const t = await readTicket(i);
    if (action === "close-submit" || /^(close|accept|reject)-submit:/.test(action)) return await closeTicket(i, id, t, u, reply);
    if (t.status !== "open") return await reply("Ticket хаагдаж байгаа эсвэл архивлагдсан.");
    if (action === "claim") {
      if (t.claim) return await reply(`Хариуцсан админ: ${mention(t.claim)}`);
      t.claim = u.id; t.claimedAt = Date.now();
      await saveState(id, t);
      return await reply("✅ Ticket хариуцаж авлаа.");
    }
    if (action === "unclaim") {
      if (!t.claim || (t.claim !== u.id && !admin(i))) return await reply("Та хариуцсан админ биш.");
      t.claim = null; t.claimedAt = 0;
      await saveState(id, t);
      return await reply("✅ Ticket unclaimed.");
    }
    return await reply("Unknown interaction.");
  } catch (err) {
    console.error("AIM ACTION", err.message);
    const local = ctx.getStore(); if (local) local.deadline = local.cleanupDeadline;
    await reply("❌ Үйлдэл амжилтгүй: " + err.message).catch(() => {});
  }
}

// Vercel Web Standard handler: keep the working V3 export format.
const ephemeral = content => Response.json({ type: 4, data: { content, flags: 64 } });
export default {
  async fetch(request) {
    if (request.method === "GET") return new Response("AIM Ticket System V4.5 is running.", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    if (request.method !== "POST") return new Response(null, { status: 405 });
    let raw;
    try { raw = Buffer.from(await request.arrayBuffer()); } catch { return new Response(null, { status: 400 }); }
    let valid = false;
    try { valid = await verifyKey(raw, request.headers.get("x-signature-ed25519") || "", request.headers.get("x-signature-timestamp") || "", e.DISCORD_PUBLIC_KEY); } catch {}
    if (!valid) return new Response("Invalid signature", { status: 401 });
    let i;
    try { i = JSON.parse(raw.toString("utf8")); } catch { return new Response(null, { status: 400 }); }
    if (i.type === 1) return Response.json({ type: 1 });
    const action = i.data?.custom_id || "";
    if (i.guild_id !== G && !(action.startsWith("rate:") && !i.guild_id)) return ephemeral("AIM server only.");
    if (["close", "accept", "reject"].includes(action)) {
      if (!staff(i)) return ephemeral("Support Staff эрх шаардлагатай.");
      if (!/^\d{17,20}$/.test(i.message?.id || "")) return ephemeral("Invalid ticket panel.");
      return Response.json({ type: 9, data: { custom_id: `${action}-submit:${i.message.id}`, title: action === "accept" ? "AIM | Accept Application" : action === "reject" ? "AIM | Reject Application" : "AIM | Close Ticket", components: [
        { type: 18, label: "Ticket хаах шалтгаан", component: { type: 4, custom_id: "reason", style: 2, required: true, max_length: 500 } }
      ] } });
    }
    if (![2,3,5].includes(i.type)) return new Response(null, { status: 400 });
    if (!e.DISCORD_TOKEN || !A) return ephemeral("Bot configuration incomplete. Contact an administrator.");
    const now = Date.now();
    waitUntil(ctx.run({ deadline: now+45000, cleanupDeadline: now+55000 }, () => run(i)));
    return Response.json({ type: 5, data: { flags: 64 } });
  }
};
