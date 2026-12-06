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


import sharp from "sharp";
import { readFile } from "node:fs/promises";

const escape = value =>
  String(value ?? "").replace(/[<>&"']/g, c => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    '"': "&quot;",
    "'": "&apos;"
  }[c]));

/**
 * STEP business rule function: wrap.
 * TODO: Describe purpose, side effects, and expected node/context state.
 * @param {*} text
 * @param {*} limit
 */
function wrap(text, limit = 65) {
  return String(text || "").split("\n").flatMap(line => {
    const chars = Array.from(line);

    return chars.length
      ? Array.from(
          { length: Math.ceil(chars.length / limit) },
          (_, i) => chars.slice(i * limit, (i + 1) * limit).join("")
        )
      : [""];
  });
}

/**
 * STEP business rule function: time.
 * TODO: Describe purpose, side effects, and expected node/context state.
 * @param {*} date
 */
function time(date) {
  return new Date(date).toLocaleString("en-GB", {
    timeZone: "Asia/Ulaanbaatar"
  });
}

async function avatar(author) {
  if (!author.avatar) return null;

  try {
    const url =
      `https://cdn.discordapp.com/avatars/${author.id}/${author.avatar}.png?size=64`;

    const response = await fetch(url, {
      signal: AbortSignal.timeout(3000)
    });

    if (!response.ok) return null;

    return await sharp(
      Buffer.from(await response.arrayBuffer())
    )
      .resize(46, 46)
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

export async function imageLog(ticket, messages, reason) {
  const pages = [];
  const width = 1200;

  let logo = null;

  try {
    logo = await sharp(
      await readFile(
        new URL("../assets/logo.png", import.meta.url)
      )
    )
      .resize(90, 90, { fit: "contain" })
      .png()
      .toBuffer();
  } catch {}

  const groups = [];

  for (let i = 0; i < messages.length; i += 8) {
    groups.push(messages.slice(i, i + 8));
  }

  if (!groups.length) groups.push([]);

  const avatars = new Map();

  for (const group of groups) {
    let y = 310;
    let content = "";
    const overlays = [];

    if (logo) {
      overlays.push({
        input: logo,
        left: 35,
        top: 25
      });
    }

    for (const m of group) {
      const lines = wrap(
        m.content || "[Attachment / Embed]"
      );

      for (const file of m.attachments || []) {
        lines.push(...wrap(`Attachment: ${file.filename}`));
      }

      const blockHeight = 85 + lines.length * 28;

      content += `
        <rect x="25" y="${y}"
          width="1150" height="${blockHeight - 12}"
          rx="12" fill="#1b1b20"/>

        <text x="100" y="${y + 33}"
          fill="#ffffff" font-size="23"
          font-weight="bold">
          ${escape(m.author.username)}
        </text>

        <text x="100" y="${y + 57}"
          fill="#999999" font-size="15">
          ${escape(time(m.timestamp))}
        </text>
      `;

      if (!avatars.has(m.author.id)) {
        avatars.set(m.author.id, await avatar(m.author));
      }

      const picture = avatars.get(m.author.id);

      if (picture) {
        overlays.push({
          input: picture,
          left: 40,
          top: y + 15
        });
      }

      lines.forEach((line, index) => {
        content += `
          <text x="100"
            y="${y + 85 + index * 28}"
            fill="#dddddd"
            font-size="22">
            ${escape(line)}
          </text>
        `;
      });

      y += blockHeight;
    }

    const height = y + 90;

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg"
        width="${width}" height="${height}">

        <rect width="100%" height="100%"
          fill="#101014"/>

        <rect width="100%" height="7"
          fill="#ff2222"/>

        <g font-family="sans-serif">

          <text x="150" y="60"
            fill="#ffffff"
            font-size="35"
            font-weight="bold">
            AIM | TICKET ARCHIVE
          </text>

          <text x="150" y="96"
            fill="#ff3535"
            font-size="20">
            SHRINE OF AIMERS
          </text>

          <text x="40" y="155"
            font-size="23" fill="#ffffff">
            Ticket: ${escape(ticket.id)}
          </text>

          <text x="40" y="188"
            font-size="23" fill="#ffffff">
            Owner ID: ${escape(ticket.owner)}
          </text>

          <text x="40" y="221"
            font-size="23" fill="#ffffff">
            Staff ID: ${escape(ticket.claim || "Unclaimed")}
          </text>

          <text x="40" y="254"
            font-size="20" fill="#ff6666">
            Reason: ${escape(String(reason).slice(0, 85))}
          </text>

          <text x="40" y="288"
            font-size="18" fill="#999999">
            ${escape(time(Date.now()))}
            | PAGE ${pages.length + 1}/${groups.length}
          </text>

          ${content}

          <text x="600" y="${height - 30}"
            text-anchor="middle"
            fill="#777777"
            font-size="18">
            AIM SUPPORT SYSTEM | DEVELOPED BY ANCLOUS
          </text>

        </g>
      </svg>
    `;

    pages.push(
      await sharp(Buffer.from(svg))
        .composite(overlays)
        .png()
        .toBuffer()
    );
  }

  return pages;
}


function aimFormatTime(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Unknown time";
    }

    const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Ulaanbaatar",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hourCycle: "h23"
        }).formatToParts(date).map(p => [p.type, p.value])
    );

    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function aimMessageName(message) {
    return message.author?.global_name ||
           message.author?.username ||
           "Unknown User";
}

function aimMessageText(message) {
    const lines = [];

    if (message.content) {
        lines.push(message.content);
    }

    for (const embed of message.embeds || []) {
        if (embed.title) lines.push(embed.title);
        if (embed.description) lines.push(embed.description);

        for (const field of embed.fields || []) {
            lines.push(`${field.name}: ${field.value}`);
        }
    }

    for (const attachment of message.attachments || []) {
        lines.push(`[Attachment] ${attachment.filename}`);
    }

    return lines.join("\n") || "[No text content]";
}

function aimTranscriptText(ticket, messages, reason) {
    const header = [
        "AIM | TICKET ARCHIVE",
        `Ticket ID: ${ticket.id}`,
        `Owner: ${ticket.owner}`,
        `Assigned Staff: ${ticket.claim || "Unclaimed"}`,
        `Opened: ${aimFormatTime(ticket.created)}`,
        `Closed: ${aimFormatTime(ticket.closedAt || Date.now())}`,
        `Reason: ${reason}`,
        `Messages: ${messages.length}`,
        "Timezone: Asia/Ulaanbaatar",
        "========================================"
    ];

    const history = messages.map(message => {
        const time = aimFormatTime(message.timestamp);
        const name = aimMessageName(message);
        const text = aimMessageText(message);

        const edited = message.edited_timestamp
            ? `\nEdited: ${aimFormatTime(message.edited_timestamp)}`
            : "";

        return `[${time}] ${name}:\n${text}${edited}`;
    });

    return [...header, ...history].join("\n\n");
}

export {
    aimFormatTime as formatTime,
    aimMessageName as messageName,
    aimMessageText as messageText,
    aimTranscriptText as transcriptText
};
