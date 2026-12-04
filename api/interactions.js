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
import { imageLog } from "../utils/imageLog.js";

const e = process.env;

const G = e.GUILD_ID;
const C = e.TICKET_CATEGORY_ID;
const L = e.TICKET_LOG_CHANNEL_ID;
const S = e.SUPPORT_ROLE_ID;
const P = e.PANEL_CHANNEL_ID;

const API = "https://discord.com/api/v10";

const types = {
  join: "Clan Application",
  report: "Player Report",
  staff: "Staff Report",
  partner: "Partnership",
  general: "General Support"
};

// DISCORD REST API

async function api(path, method = "GET", body) {
  const form = body instanceof FormData;

  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bot ${e.DISCORD_TOKEN}`,
        ...(form ? {} : {
          "Content-Type": "application/json"
        })
      },
      body: body === undefined
        ? undefined
        : form
          ? body
          : JSON.stringify(body)
    });

    if (response.status === 429) {
      const data = await response.json();

      await new Promise(resolve =>
        setTimeout(resolve, data.retry_after * 1000)
      );

      continue;
    }

    if (!response.ok) {
      throw new Error(
        `Discord API error: ${response.status}`
      );
    }

    return response.status === 204
      ? null
      : response.json();
  }

  throw new Error("Discord rate limit.");
}

const send = (id, data) =>
  api(`/channels/${id}/messages`, "POST", data);

const getChannel = id =>
  api(`/channels/${id}`);

const getUser = i =>
  i.member?.user || i.user;

const isAdmin = i =>
  (BigInt(i.member?.permissions || 0) & 8n) !== 0n;

const isStaff = i =>
  isAdmin(i) || i.member?.roles?.includes(S);

const quiet = {
  parse: []
};

// EMBEDS AND BUTTONS

const embed = (title, description) => ({
  title,
  description,
  color: 0xff2020,
  footer: {
    text: "AIM SUPPORT SYSTEM • ANCLOUS"
  },
  timestamp: new Date().toISOString()
});

const button = (id, label, style = 2) => ({
  type: 2,
  custom_id: id,
  label,
  style
});

const row = (...components) => ({
  type: 1,
  components
});

// DISCORD TOPIC STORAGE

/**
 * STEP business rule function: ticketData.
 * TODO: Describe purpose, side effects, and expected node/context state.
 * @param {*} channel
 */
function ticketData(channel) {
  if (
    channel.guild_id !== G ||
    channel.parent_id !== C ||
    !channel.topic?.startsWith("AIM:")
  ) {
    throw new Error("Энэ бол AIM ticket биш.");
  }

  try {
    return JSON.parse(channel.topic.slice(4));
  } catch {
    throw new Error("Ticket metadata invalid.");
  }
}

async function saveTicket(id, data) {
  return api(`/channels/${id}`, "PATCH", {
    topic: "AIM:" + JSON.stringify(data)
  });
}

/**
 * STEP business rule function: controls.
 * TODO: Describe purpose, side effects, and expected node/context state.
 */
function controls() {
  return [
    row(
      button("claim", "Claim", 1),
      button("unclaim", "Unclaim"),
      button("close", "Close Ticket", 4)
    )
  ];
}

// READ ALL MESSAGES

async function getHistory(channelId) {
  const messages = [];
  let before = "";

  while (true) {
    const batch = await api(
      `/channels/${channelId}/messages?limit=100` +
      (before ? `&before=${before}` : "")
    );

    messages.push(...batch);

    if (batch.length < 100) break;

    before = batch.at(-1).id;
  }

  return messages.reverse();
}

// PNG UPLOAD

async function uploadPNG(channelId, buffer, filename) {
  const form = new FormData();

  form.append("payload_json", JSON.stringify({
    attachments: [{
      id: 0,
      filename
    }],
    allowed_mentions: quiet
  }));

  form.append(
    "files[0]",
    new Blob([buffer], { type: "image/png" }),
    filename
  );

  return api(
    `/channels/${channelId}/messages`,
    "POST",
    form
  );
}

// ARCHIVE ORIGINAL ATTACHMENTS

async function archiveAttachments(messages) {
  for (const message of messages) {
    for (const attachment of message.attachments || []) {
      const url = new URL(attachment.url);

      if (
        url.protocol !== "https:" ||
        !["cdn.discordapp.com", "media.discordapp.net"]
          .includes(url.hostname)
      ) {
        throw new Error("Invalid attachment URL.");
      }

      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        throw new Error("Attachment download failed.");
      }

      const buffer = await response.arrayBuffer();

      const form = new FormData();

      form.append("payload_json", JSON.stringify({
        content:
          `Attachment | Message ${message.id}\n` +
          `Author ID: ${message.author.id}`,
        allowed_mentions: quiet,
        attachments: [{
          id: 0,
          filename: attachment.filename
        }]
      }));

      form.append(
        "files[0]",
        new Blob([buffer]),
        attachment.filename
      );

      await api(
        `/channels/${L}/messages`,
        "POST",
        form
      );
    }
  }
}

// MAIN BOT LOGIC

async function run(i) {
  const u = getUser(i);
  const d = i.data;
  const action = d.custom_id || "";
  const id = i.channel_id;

  const reply = content =>
    api(
      `/webhooks/${e.DISCORD_APPLICATION_ID}/${i.token}/messages/@original`,
      "PATCH",
      {
        content,
        allowed_mentions: quiet
      }
    );

  try {

    // SETUP TICKET PANEL

    if (d.name === "setup") {
      if (!isAdmin(i)) {
        return reply("Administrator эрх шаардлагатай.");
      }

      await send(P, {
        embeds: [
          embed(
            "AIM | SUPPORT CENTER",
            "**WELCOME TO SHRINE OF AIMERS**\n\n" +
            "Өөрт тохирох ангиллыг сонгоно уу.\n\n" +
            "🎯 **Clan Application**\n" +
            "🚩 **Player Report**\n" +
            "🛡️ **Staff Report**\n" +
            "🤝 **Partnership**\n" +
            "💬 **General Support**\n\n" +
            "Ticket хаагдахад чат болон хавсралтууд " +
            "эрх бүхий админы архивт хадгалагдана.\n" +
            "Нууц үг, token, хувийн мэдээлэл бүү илгээ."
          )
        ],
        components: [
          row({
            type: 3,
            custom_id: "open",
            placeholder: "Select ticket category",
            options: Object.entries(types).map(
              ([value, label]) => ({
                value,
                label
              })
            )
          })
        ]
      });

      return reply("AIM Ticket Panel created.");
    }

    // CREATE TICKET

    if (action === "open") {
      if (id !== P) {
        return reply("Invalid ticket panel.");
      }

      const kind = d.values?.[0];

      if (!types[kind]) {
        return reply("Invalid category.");
      }

      const channels = await api(`/guilds/${G}/channels`);

      const existing = channels.find(ch => {
        try {
          return ticketData(ch).owner === u.id;
        } catch {
          return false;
        }
      });

      if (existing) {
        return reply(
          `Та аль хэдийн ticket нээсэн байна: <#${existing.id}>`
        );
      }

      const ticket = {
        owner: u.id,
        kind,
        claim: null,
        created: Date.now(),
        status: "open"
      };

      const channel = await api(
        `/guilds/${G}/channels`,
        "POST",
        {
          name: `ticket-${kind}-${u.username}`
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, "")
            .slice(0, 90),

          type: 0,
          parent_id: C,

          topic: "AIM:" + JSON.stringify(ticket),

          permission_overwrites: [
            {
              id: G,
              type: 0,
              deny: "1024"
            },
            {
              id: u.id,
              type: 1,
              allow: "117760"
            },
            {
              id: S,
              type: 0,
              allow: "117760"
            },
            {
              id: e.DISCORD_APPLICATION_ID,
              type: 1,
              allow: "117776"
            }
          ]
        }
      );

      try {
        await send(channel.id, {
          content: `<@${u.id}> <@&${S}>`,

          allowed_mentions: {
            users: [u.id],
            roles: [S]
          },

          embeds: [
            embed(
              "AIM | " + types[kind],
              `**Ticket Owner:** <@${u.id}>\n` +
              `**Ticket ID:** ${channel.id}\n` +
              "**Assigned Staff:** Unclaimed\n" +
              "**Status:** OPEN\n\n" +
              "Асуудлаа дэлгэрэнгүй тайлбарлана уу."
            )
          ],

          components: controls()
        });

      } catch (error) {
        await api(
          `/channels/${channel.id}`,
          "DELETE"
        ).catch(() => {});

        throw error;
      }

      return reply(
        `Ticket амжилттай үүслээ: <#${channel.id}>`
      );
    }

    // STAFF RATING

    if (action.startsWith("rate:")) {
      const [, logId, score] = action.split(":");
      const rating = Number(score);

      if (
        !/^\d{17,20}$/.test(logId) ||
        !Number.isInteger(rating) ||
        rating < 1 ||
        rating > 5
      ) {
        return reply("Invalid rating.");
      }

      const log = await api(
        `/channels/${L}/messages/${logId}`
      );

      if (log.author.id !== e.DISCORD_APPLICATION_ID) {
        return reply("Invalid archive.");
      }

      const original = log.embeds?.[0];

      if (original?.title !== "AIM | TICKET CLOSED") {
        return reply("Invalid archive.");
      }

      const fields = original.fields || [];

      const owner = fields.find(
        f => f.name === "Owner ID"
      )?.value;

      const staff = fields.find(
        f => f.name === "Staff ID"
      )?.value;

      const oldRating = fields.find(
        f => f.name === "Rating"
      )?.value;

      if (owner !== u.id || !staff || staff === "Unclaimed") {
        return reply("Үнэлгээ өгөх эрхгүй.");
      }

      if (oldRating !== "Pending") {
        return reply("Та өмнө нь үнэлгээ өгсөн байна.");
      }

      const updated = {
        ...original,
        fields: fields.map(f =>
          f.name === "Rating"
            ? {
                ...f,
                value: `${"★".repeat(rating)} (${rating}/5)`
              }
            : f
        )
      };

      await api(
        `/channels/${L}/messages/${logId}`,
        "PATCH",
        {
          embeds: [updated],
          allowed_mentions: quiet
        }
      );

      if (i.message?.id) {
        await api(
          `/channels/${id}/messages/${i.message.id}`,
          "PATCH",
          { components: [] }
        ).catch(() => {});
      }

      return reply(
        `Үнэлгээ өгсөнд баярлалаа! ${"★".repeat(rating)}`
      );
    }

    // CHECK TICKET

    const channel = await getChannel(id);
    const ticket = ticketData(channel);

    if (!isStaff(i)) {
      return reply("Зөвхөн Support Staff ашиглана.");
    }

    if (ticket.status !== "open") {
      return reply(
        "Ticket хаагдаж байгаа эсвэл архивлагдсан байна."
      );
    }

    // CLAIM TICKET

    if (action === "claim") {
      if (ticket.claim) {
        return reply(
          `Хариуцсан админ: <@${ticket.claim}>`
        );
      }

      ticket.claim = u.id;
      ticket.claimedAt = Date.now();

      await saveTicket(id, ticket);

      await send(id, {
        content: `<@${ticket.owner}> <@${u.id}>`,

        allowed_mentions: {
          users: [...new Set([ticket.owner, u.id])]
        },

        embeds: [
          embed(
            "AIM | TICKET CLAIMED",
            `**Assigned Staff:** <@${u.id}>\n\n` +
            "Таны ticket-ийг админ хариуцаж авлаа."
          )
        ]
      });

      return reply("Ticket claimed successfully.");
    }

    // UNCLAIM

    if (action === "unclaim") {
      if (
        ticket.claim !== u.id &&
        !isAdmin(i)
      ) {
        return reply("Та хариуцсан админ биш.");
      }

      ticket.claim = null;
      delete ticket.claimedAt;

      await saveTicket(id, ticket);

      await send(id, {
        embeds: [
          embed(
            "AIM | TICKET UNCLAIMED",
            "Ticket дахин нээлттэй хариуцлагад шилжлээ."
          )
        ]
      });

      return reply("Ticket unclaimed.");
    }

    // CLOSE TICKET

    if (action === "close-submit") {
      const reason =
        d.components[0].components[0].value;

      ticket.status = "closing";

      await saveTicket(id, ticket);

      let archived = false;

      try {
        const messages = await getHistory(id);

        const pages = await imageLog(
          { ...ticket, id },
          messages,
          reason
        );

        // PNG ARCHIVE

        for (let n = 0; n < pages.length; n++) {
          await uploadPNG(
            L,
            pages[n],
            `AIM-ticket-${id}-${n + 1}.png`
          );
        }

        // ORIGINAL FILES

        await archiveAttachments(messages);

        const duration = Math.max(
          0,
          Math.floor(
            (Date.now() - ticket.created) / 60000
          )
        );

        const responseTime = ticket.claimedAt
          ? `${Math.floor(
              (ticket.claimedAt - ticket.created) / 1000
            )} seconds to claim`
          : "Unclaimed";

        const log = await send(L, {
          embeds: [
            {
              ...embed(
                "AIM | TICKET CLOSED",
                `**Ticket ID:** ${id}\n` +
                `**Owner:** <@${ticket.owner}>\n` +
                `**Handled by:** ${
                  ticket.claim
                    ? `<@${ticket.claim}>`
                    : "Unclaimed"
                }\n` +
                `**Closed by:** <@${u.id}>\n` +
                `**Reason:** ${reason}`
              ),

              fields: [
                {
                  name: "Owner ID",
                  value: ticket.owner,
                  inline: true
                },
                {
                  name: "Staff ID",
                  value: ticket.claim || "Unclaimed",
                  inline: true
                },
                {
                  name: "Category",
                  value: types[ticket.kind],
                  inline: true
                },
                {
                  name: "Duration",
                  value: `${duration} minutes`,
                  inline: true
                },
                {
                  name: "Claim time",
                  value: responseTime,
                  inline: true
                },
                {
                  name: "Rating",
                  value: ticket.claim
                    ? "Pending"
                    : "Not applicable",
                  inline: true
                },
                {
                  name: "Messages archived",
                  value: String(messages.length)
                }
              ]
            }
          ],
          allowed_mentions: quiet
        });

        archived = true;

        // SEND RATING TO USER

        if (ticket.claim) {
          try {
            const dm = await api(
              "/users/@me/channels",
              "POST",
              {
                recipient_id: ticket.owner
              }
            );

            await send(dm.id, {
              embeds: [
                embed(
                  "AIM | SUPPORT FEEDBACK",
                  "**Thank you for contacting AIM.**\n\n" +
                  `**Staff:** <@${ticket.claim}>\n` +
                  `**Ticket:** ${id}\n\n` +
                  "Админы үйлчилгээг 1–5 одоор үнэлнэ үү."
                )
              ],

              allowed_mentions: quiet,

              components: [
                row(
                  ...[1, 2, 3, 4, 5].map(n =>
                    button(
                      `rate:${log.id}:${n}`,
                      `${n} ★`,
                      1
                    )
                  )
                )
              ]
            });

          } catch {
            await send(L, {
              content:
                `Ticket ${id}: DM хаалттай тул ` +
                "үнэлгээ илгээж чадсангүй.",
              allowed_mentions: quiet
            }).catch(() => {});
          }
        }

        await saveTicket(id, {
          ...ticket,
          status: "archived",
          logId: log.id
        });

        await reply(
          "Ticket архивлагдлаа. Сувгийг устгаж байна."
        ).catch(() => {});

        await api(`/channels/${id}`, "DELETE");

      } catch (error) {
        if (!archived) {
          await saveTicket(id, {
            ...ticket,
            status: "open"
          }).catch(() => {});
        }

        throw error;
      }

      return;
    }

    return reply("Unknown action.");

  } catch (error) {
    console.error(error.message);

    await reply(
      "Үйлдэл амжилтгүй: " + error.message
    ).catch(() => {});
  }
}

// HTTP INTERACTION ENDPOINT

export default async function handler(request) {
  if (request.method !== "POST") {
    return new Response("AIM Ticket System", {
      status: 405
    });
  }

  const raw = Buffer.from(
    await request.arrayBuffer()
  );

  let verified = false;

  try {
    verified = await verifyKey(
      raw,
      request.headers.get("x-signature-ed25519") || "",
      request.headers.get("x-signature-timestamp") || "",
      e.DISCORD_PUBLIC_KEY
    );
  } catch {}

  if (!verified) {
    return new Response("Invalid signature", {
      status: 401
    });
  }

  const i = JSON.parse(raw.toString("utf8"));

  if (i.type === 1) {
    return Response.json({
      type: 1
    });
  }

  const action = i.data?.custom_id || "";

  if (
    i.guild_id !== G &&
    !(action.startsWith("rate:") && !i.guild_id)
  ) {
    return Response.json({
      type: 4,
      data: {
        content: "AIM server only.",
        flags: 64
      }
    });
  }

  // CLOSE MODAL

  if (action === "close") {
    if (!isStaff(i)) {
      return Response.json({
        type: 4,
        data: {
          content: "Staff only.",
          flags: 64
        }
      });
    }

    return Response.json({
      type: 9,
      data: {
        custom_id: "close-submit",
        title: "AIM | Close Ticket",

        components: [
          row({
            type: 4,
            custom_id: "reason",
            label: "Ticket хаах шалтгаан",
            style: 2,
            required: true,
            max_length: 500
          })
        ]
      }
    });
  }

  if (![2, 3, 5].includes(i.type)) {
    return new Response(null, { status: 400 });
  }

  waitUntil(run(i));

  return Response.json({
    type: 5,
    data: {
      flags: 64
    }
  });
}
