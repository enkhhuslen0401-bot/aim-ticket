
import { verifyKey } from "discord-interactions";
import { waitUntil } from "@vercel/functions";
import { imageLog } from "../utils/imageLog.js";

// =============================================
// AIM TICKET SYSTEM V3.0
// DEVELOPED BY ANCLOUS
// VERCEL SERVERLESS | NO DATABASE
// =============================================

const e = process.env;

const TOKEN = e.DISCORD_TOKEN;
const PUBLIC_KEY = e.DISCORD_PUBLIC_KEY;
const APP_ID = e.DISCORD_APPLICATION_ID;

const GUILD_ID =
  e.GUILD_ID || "868178849618333766";

const CATEGORY_ID =
  e.TICKET_CATEGORY_ID || "1512135344991113226";

const LOG_ID =
  e.TICKET_LOG_CHANNEL_ID || "1578448404860641311";

const STAFF_ID =
  e.SUPPORT_ROLE_ID || "1511070110247419904";

const PANEL_ID =
  e.PANEL_CHANNEL_ID || "1512135889638260786";

const API = "https://discord.com/api/v10";

const COLOR = 0xff1515;

const QUIET = {
  parse: []
};

// =============================================
// TICKET TYPES
// =============================================

const TYPES = {
  join: {
    label: "Clan Application",
    emoji: "🎯",
    description: "AIM CLAN-д элсэх хүсэлт"
  },

  report: {
    label: "Player Report",
    emoji: "🚩",
    description: "Тоглогчийн талаар мэдээлэх"
  },

  staff: {
    label: "Staff Report",
    emoji: "🛡️",
    description: "Админтай холбоотой гомдол"
  },

  partner: {
    label: "Partnership",
    emoji: "🤝",
    description: "Хамтын ажиллагааны хүсэлт"
  },

  general: {
    label: "General Support",
    emoji: "💬",
    description: "Бусад асуулт, тусламж"
  }
};

// =============================================
// DISCORD REST API
// =============================================

async function api(
  path,
  method = "GET",
  body,
  authorized = true
) {

  const form = body instanceof FormData;

  for (let attempt = 0; attempt < 3; attempt++) {

    const response = await fetch(API + path, {
      method,

      headers: {
        ...(authorized ? {
          Authorization: `Bot ${TOKEN}`
        } : {}),

        ...(form ? {} : {
          "Content-Type": "application/json"
        })
      },

      body: body === undefined
        ? undefined
        : form
          ? body
          : JSON.stringify(body),

      signal: AbortSignal.timeout(15000)
    });

    if (response.status === 429) {

      const data = await response.json();

      const delay = Math.min(
        Number(data.retry_after || 1) * 1000,
        5000
      );

      await new Promise(resolve =>
        setTimeout(resolve, delay)
      );

      continue;
    }

    if (!response.ok) {

      const error = await response.text();

      console.error(
        "DISCORD API:",
        method,
        path.split("/").slice(0, 3).join("/"),
        response.status,
        error.slice(0, 500)
      );

      throw new Error(
        `Discord API error: ${response.status}`
      );
    }

    if (response.status === 204) {
      return null;
    }

    const text = await response.text();

    return text ? JSON.parse(text) : null;
  }

  throw new Error("Discord rate limit.");
}

// =============================================
// BASIC FUNCTIONS
// =============================================

const send = (channelId, data) =>
  api(
    `/channels/${channelId}/messages`,
    "POST",
    data
  );

const getChannel = id =>
  api(`/channels/${id}`);

const getUser = interaction =>
  interaction.member?.user ||
  interaction.user;

const isAdmin = interaction =>
  (
    BigInt(
      interaction.member?.permissions || "0"
    ) & 8n
  ) !== 0n;

const isStaff = interaction =>
  isAdmin(interaction) ||
  Boolean(
    interaction.member?.roles?.includes(STAFF_ID)
  );

function embed(title, description) {
  return {
    title,
    description,
    color: COLOR,

    footer: {
      text: "AIM SUPPORT SYSTEM • ANCLOUS"
    },

    timestamp: new Date().toISOString()
  };
}

function button(
  customId,
  label,
  style = 2,
  emoji = null
) {

  return {
    type: 2,
    custom_id: customId,
    label,
    style,

    ...(emoji ? {
      emoji: { name: emoji }
    } : {})
  };
}

function row(...components) {
  return {
    type: 1,
    components
  };
}

function controls(disabled = false) {

  const buttons = [
    button("claim", "Claim", 1, "👤"),
    button("unclaim", "Unclaim", 2),
    button("close", "Close Ticket", 4, "🔒")
  ];

  return [
    row(
      ...buttons.map(b => ({
        ...b,
        disabled
      }))
    )
  ];
}

// =============================================
// TICKET DATA STORAGE
// DISCORD CHANNEL TOPIC
// =============================================

function ticketData(channel) {

  if (
    channel.guild_id !== GUILD_ID ||
    channel.parent_id !== CATEGORY_ID ||
    !channel.topic?.startsWith("AIM:")
  ) {

    throw new Error(
      "Энэ суваг AIM ticket биш."
    );
  }

  try {

    const data = JSON.parse(
      channel.topic.slice(4)
    );

    if (
      !data.owner ||
      !TYPES[data.kind]
    ) {
      throw new Error("Invalid data.");
    }

    return data;

  } catch {

    throw new Error(
      "Ticket metadata алдаатай байна."
    );
  }
}

async function saveTicket(channelId, data) {

  return api(
    `/channels/${channelId}`,
    "PATCH",
    {
      topic: "AIM:" + JSON.stringify(data)
    }
  );
}

// =============================================
// GET ALL TICKET MESSAGES
// =============================================

async function getHistory(channelId) {

  let messages = [];
  let before = null;

  while (true) {

    const batch = await api(
      `/channels/${channelId}/messages?limit=100` +
      (before ? `&before=${before}` : "")
    );

    if (!batch?.length) {
      break;
    }

    messages.push(...batch);

    if (batch.length < 100) {
      break;
    }

    before = batch.at(-1).id;
  }

  return messages.reverse();
}

// =============================================
// UPLOAD PNG IMAGE
// =============================================

async function uploadPNG(
  channelId,
  buffer,
  filename
) {

  const form = new FormData();

  form.append(
    "payload_json",

    JSON.stringify({
      attachments: [
        {
          id: 0,
          filename
        }
      ],

      allowed_mentions: QUIET
    })
  );

  form.append(
    "files[0]",
    new Blob([buffer], {
      type: "image/png"
    }),
    filename
  );

  return api(
    `/channels/${channelId}/messages`,
    "POST",
    form
  );
}

// =============================================
// ARCHIVE ORIGINAL ATTACHMENTS
// =============================================

async function archiveAttachments(
  ticketId,
  messages
) {

  for (const message of messages) {

    for (
      const attachment of
      message.attachments || []
    ) {

      const url = new URL(attachment.url);

      const allowedHosts = [
        "cdn.discordapp.com",
        "media.discordapp.net"
      ];

      if (
        url.protocol !== "https:" ||
        !allowedHosts.includes(url.hostname)
      ) {
        throw new Error(
          "Attachment URL invalid."
        );
      }

      // Protect serverless memory usage.

      const maxSize = 10 * 1024 * 1024;

      if (attachment.size > maxSize) {
        throw new Error(
          "10MB-аас том хавсралт байна. " +
          "Гараар архивлах шаардлагатай."
        );
      }

      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        throw new Error(
          "Хавсралт татаж чадсангүй."
        );
      }

      const buffer = await response.arrayBuffer();

      if (buffer.byteLength > maxSize) {
        throw new Error(
          "Attachment size limit exceeded."
        );
      }

      const form = new FormData();

      form.append(
        "payload_json",

        JSON.stringify({
          content:
            `📎 Ticket: ${ticketId}\n` +
            `Author: ${message.author.username}\n` +
            `Message ID: ${message.id}`,

          allowed_mentions: QUIET,

          attachments: [
            {
              id: 0,
              filename: attachment.filename
            }
          ]
        })
      );

      form.append(
        "files[0]",

        new Blob([buffer]),

        attachment.filename
      );

      await api(
        `/channels/${LOG_ID}/messages`,
        "POST",
        form
      );
    }
  }
}

// =============================================
// TICKET PANEL
// =============================================

async function setupPanel() {

  return send(PANEL_ID, {

    embeds: [
      {
        ...embed(
          "AIM | SUPPORT CENTER",

          "**WELCOME TO SHRINE OF AIMERS**\n\n" +

          "Танд тохирох ангиллыг сонгон " +
          "ticket нээнэ үү.\n\n" +

          "🎯 **Clan Application**\n" +
          "AIM CLAN-д элсэх хүсэлт.\n\n" +

          "🚩 **Player Report**\n" +
          "Тоглогчийн талаар мэдээлэх.\n\n" +

          "🛡️ **Staff Report**\n" +
          "Админтай холбоотой гомдол.\n\n" +

          "🤝 **Partnership**\n" +
          "Хамтын ажиллагааны хүсэлт.\n\n" +

          "💬 **General Support**\n" +
          "Бусад асуулт, тусламж.\n\n" +

          "**━━━━━━━━━━━━━━━━━━━━**\n" +

          "Ticket хаагдахад харилцан яриа " +
          "болон хавсралтууд эрх бүхий " +
          "админы архивт хадгалагдана.\n\n" +

          "Нууц үг, token болон хувийн " +
          "мэдээлэл бүү илгээнэ үү."
        )
      }
    ],

    components: [
      row({
        type: 3,
        custom_id: "open",

        placeholder:
          "Select your ticket category",

        min_values: 1,
        max_values: 1,

        options: Object.entries(TYPES).map(
          ([value, data]) => ({
            value,
            label: data.label,
            description: data.description,
            emoji: {
              name: data.emoji
            }
          })
        )
      })
    ],

    allowed_mentions: QUIET
  });
}

// =============================================
// CREATE PRIVATE TICKET
// =============================================

async function createTicket(
  interaction,
  user,
  reply
) {

  if (interaction.channel_id !== PANEL_ID) {
    return reply("Invalid ticket panel.");
  }

  const kind = interaction.data.values?.[0];

  if (!TYPES[kind]) {
    return reply("Invalid ticket category.");
  }

  const channels = await api(
    `/guilds/${GUILD_ID}/channels`
  );

  const existing = channels.find(channel => {

    try {
      return ticketData(channel).owner === user.id;
    } catch {
      return false;
    }

  });

  if (existing) {

    return reply(
      "Та аль хэдийн ticket нээсэн байна: " +
      `<#${existing.id}>`
    );
  }

  const ticket = {
    owner: user.id,
    ownerName: user.username,
    kind,
    claim: null,
    claimName: null,
    created: Date.now(),
    status: "open"
  };

  const name =
    `ticket-${kind}-${user.username}`
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .slice(0, 90);

  const channel = await api(
    `/guilds/${GUILD_ID}/channels`,
    "POST",
    {
      name,
      type: 0,

      parent_id: CATEGORY_ID,

      topic: "AIM:" + JSON.stringify(ticket),

      permission_overwrites: [

        // HIDE FROM EVERYONE

        {
          id: GUILD_ID,
          type: 0,
          deny: "1024"
        },

        // TICKET OWNER

        {
          id: user.id,
          type: 1,
          allow: "117760"
        },

        // SUPPORT STAFF

        {
          id: STAFF_ID,
          type: 0,
          allow: "117760"
        },

        // BOT

        {
          id: APP_ID,
          type: 1,
          allow: "117776"
        }
      ]
    }
  );

  try {

    const message = await send(channel.id, {

      content:
        `<@${user.id}> <@&${STAFF_ID}>`,

      allowed_mentions: {
        users: [user.id],
        roles: [STAFF_ID]
      },

      embeds: [
        {
          ...embed(
            `AIM | ${TYPES[kind].label}`,

            "Таны ticket амжилттай үүслээ.\n\n" +

            `**Ticket Owner:** <@${user.id}>\n` +
            "**Assigned Staff:** Unclaimed\n" +
            "**Status:** 🟢 OPEN\n\n" +

            "Асуудлаа дэлгэрэнгүй тайлбарлана уу.\n" +

            "Support Staff хариу өгөх болно."
          ),

          thumbnail: user.avatar
            ? {
                url:
                  `https://cdn.discordapp.com/avatars/` +
                  `${user.id}/${user.avatar}.png`
              }
            : undefined,

          fields: [
            {
              name: "Ticket ID",
              value: channel.id
            },
            {
              name: "Category",
              value: TYPES[kind].label
            }
          ]
        }
      ],

      components: controls()
    });

    ticket.panelMessage = message.id;

    await saveTicket(channel.id, ticket);

  } catch (error) {

    await api(
      `/channels/${channel.id}`,
      "DELETE"
    ).catch(() => {});

    throw error;
  }

  return reply(
    `🎫 Ticket амжилттай үүслээ: <#${channel.id}>`
  );
}

// =============================================
// UPDATE TICKET INFO
// =============================================

async function updateTicketPanel(
  channelId,
  ticket,
  disabled = false
) {

  if (!ticket.panelMessage) return;

  await api(
    `/channels/${channelId}/messages/${ticket.panelMessage}`,

    "PATCH",

    {
      embeds: [
        embed(
          `AIM | ${TYPES[ticket.kind].label}`,

          `**Ticket Owner:** <@${ticket.owner}>\n` +

          `**Assigned Staff:** ${
            ticket.claim
              ? `<@${ticket.claim}>`
              : "Unclaimed"
          }\n` +

          `**Status:** ${
            disabled
              ? "🔴 CLOSING"
              : "🟢 OPEN"
          }\n\n` +

          `**Ticket ID:** ${channelId}\n\n` +

          "Асуудлаа дэлгэрэнгүй тайлбарлана уу."
        )
      ],

      components: controls(disabled),

      allowed_mentions: QUIET
    }
  );
}

// =============================================
// CLAIM TICKET
// =============================================

async function claimTicket(
  id,
  ticket,
  user,
  reply
) {

  if (ticket.claim) {

    return reply(
      `Ticket хариуцсан админ: <@${ticket.claim}>`
    );
  }

  ticket.claim = user.id;
  ticket.claimName = user.username;
  ticket.claimedAt = Date.now();

  await saveTicket(id, ticket);

  await updateTicketPanel(id, ticket)
    .catch(console.error);

  await send(id, {

    content:
      `<@${ticket.owner}> <@${user.id}>`,

    allowed_mentions: {
      users: [
        ...new Set([
          ticket.owner,
          user.id
        ])
      ]
    },

    embeds: [
      embed(
        "AIM | TICKET CLAIMED",

        `**Assigned Staff:** <@${user.id}>\n\n` +

        "Таны ticket-ийг админ " +
        "хариуцаж авлаа."
      )
    ]
  });

  return reply(
    "✅ Ticket хариуцаж авлаа."
  );
}

// =============================================
// UNCLAIM TICKET
// =============================================

async function unclaimTicket(
  interaction,
  id,
  ticket,
  user,
  reply
) {

  if (!ticket.claim) {
    return reply(
      "Хариуцсан админ байхгүй."
    );
  }

  if (
    ticket.claim !== user.id &&
    !isAdmin(interaction)
  ) {
    return reply(
      "Та энэ ticket-ийн хариуцсан админ биш."
    );
  }

  ticket.claim = null;
  ticket.claimName = null;

  delete ticket.claimedAt;

  await saveTicket(id, ticket);

  await updateTicketPanel(id, ticket)
    .catch(console.error);

  await send(id, {

    embeds: [
      embed(
        "AIM | TICKET UNCLAIMED",

        "Ticket дахин хариуцаж авахад бэлэн."
      )
    ],

    allowed_mentions: QUIET
  });

  return reply(
    "✅ Ticket unclaimed."
  );
}

// =============================================
// SEND STAFF RATING
// =============================================

async function sendRating(
  ticketId,
  ticket,
  logId
) {

  if (!ticket.claim) return;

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

        "**THANK YOU FOR CONTACTING AIM**\n\n" +

        `**Ticket:** ${ticketId}\n` +

        `**Assigned Staff:** <@${ticket.claim}>\n\n` +

        "Админы үйлчилгээг үнэлнэ үү.\n\n" +

        "⭐ 1 — Маш муу\n" +
        "⭐ 2 — Муу\n" +
        "⭐ 3 — Дундаж\n" +
        "⭐ 4 — Сайн\n" +
        "⭐ 5 — Маш сайн"
      )
    ],

    components: [
      row(
        ...[1, 2, 3, 4, 5].map(number =>
          button(
            `rate:${logId}:${number}`,
            `${number} ★`,
            number === 5 ? 3 : 2
          )
        )
      )
    ],

    allowed_mentions: QUIET
  });
}

// =============================================
// HANDLE STAFF RATING
// =============================================

async function rateTicket(
  interaction,
  user,
  reply
) {

  const [, logId, score] =
    interaction.data.custom_id.split(":");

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
    `/channels/${LOG_ID}/messages/${logId}`
  );

  if (log.author.id !== APP_ID) {
    return reply("Invalid archive.");
  }

  const original = log.embeds?.[0];

  if (
    original?.title !==
    "AIM | TICKET CLOSED"
  ) {
    return reply("Invalid archive.");
  }

  const fields = original.fields || [];

  const owner = fields.find(
    field => field.name === "Owner ID"
  )?.value;

  const staff = fields.find(
    field => field.name === "Staff ID"
  )?.value;

  const previous = fields.find(
    field => field.name === "Rating"
  )?.value;

  if (
    owner !== user.id ||
    !staff ||
    staff === "Unclaimed"
  ) {
    return reply("Үнэлгээ өгөх эрхгүй.");
  }

  if (previous !== "Pending") {
    return reply(
      "Та өмнө нь үнэлгээ өгсөн байна."
    );
  }

  const updated = {
    ...original,

    fields: fields.map(field => {

      if (field.name !== "Rating") {
        return field;
      }

      return {
        ...field,
        value:
          "⭐".repeat(rating) +
          ` (${rating}/5)`
      };
    })
  };

  await api(
    `/channels/${LOG_ID}/messages/${logId}`,

    "PATCH",

    {
      embeds: [updated],
      allowed_mentions: QUIET
    }
  );

  if (interaction.message?.id) {

    await api(
      `/channels/${interaction.channel_id}` +
      `/messages/${interaction.message.id}`,

      "PATCH",

      {
        components: []
      }
    ).catch(() => {});
  }

  return reply(
    "Үнэлгээ өгсөнд баярлалаа!\n" +
    "⭐".repeat(rating)
  );
}

// =============================================
// CLOSE AND ARCHIVE TICKET
// =============================================

async function closeTicket(
  interaction,
  id,
  ticket,
  user,
  reply
) {

  const reason =
    interaction.data.components
      ?.flatMap(component =>
        component.components || [component.component]
      )
      .find(component =>
        component?.custom_id === "reason"
      )?.value?.trim();

  if (!reason) {
    return reply(
      "Ticket хаах шалтгаан бичнэ үү."
    );
  }

  if (ticket.status !== "open") {
    return reply(
      "Ticket аль хэдийн хаагдаж байна."
    );
  }

  ticket.status = "closing";

  await saveTicket(id, ticket);

  let archived = false;

  try {

    await updateTicketPanel(
      id,
      ticket,
      true
    ).catch(console.error);

    const messages = await getHistory(id);

    // GENERATE PNG TRANSCRIPT

    const pages = await imageLog(
      {
        ...ticket,
        id
      },

      messages,

      reason
    );

    if (!pages?.length) {
      throw new Error(
        "PNG archive generation failed."
      );
    }

    for (let n = 0; n < pages.length; n++) {

      await uploadPNG(
        LOG_ID,
        pages[n],
        `AIM-TICKET-${id}-${n + 1}.png`
      );
    }

    // ARCHIVE ALL ATTACHMENTS

    await archiveAttachments(
      id,
      messages
    );

    const duration = Math.max(
      0,
      Math.floor(
        (Date.now() - ticket.created) / 60000
      )
    );

    const claimTime = ticket.claimedAt

      ? `${Math.floor(
          (ticket.claimedAt - ticket.created) / 1000
        )} seconds`

      : "Unclaimed";

    // ARCHIVE SUMMARY

    const log = await send(LOG_ID, {

      embeds: [
        {
          ...embed(
            "AIM | TICKET CLOSED",

            `**Ticket ID:** ${id}\n` +

            `**Ticket Owner:** <@${ticket.owner}>\n` +

            `**Assigned Staff:** ${
              ticket.claim
                ? `<@${ticket.claim}>`
                : "Unclaimed"
            }\n` +

            `**Closed By:** <@${user.id}>\n\n` +

            `**Reason:** ${reason}\n\n` +

            "**Status:** 🔴 CLOSED"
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
              value: TYPES[ticket.kind].label,
              inline: true
            },

            {
              name: "Duration",
              value: `${duration} minutes`,
              inline: true
            },

            {
              name: "Claim Time",
              value: claimTime,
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
              name: "Messages Archived",
              value: String(messages.length),
              inline: true
            },

            {
              name: "PNG Pages",
              value: String(pages.length),
              inline: true
            }
          ]
        }
      ],

      allowed_mentions: QUIET
    });

    // ARCHIVE COMPLETED

    archived = true;

    await saveTicket(id, {
      ...ticket,
      status: "archived",
      logId: log.id
    });

    // SEND DM FEEDBACK

    if (ticket.claim) {

      try {

        await sendRating(
          id,
          ticket,
          log.id
        );

      } catch {

        await send(LOG_ID, {

          content:
            `Ticket ${id}: Хэрэглэгчид ` +
            "DM үнэлгээ илгээж чадсангүй.",

          allowed_mentions: QUIET

        }).catch(() => {});
      }
    }

    await reply(
      "✅ Ticket амжилттай архивлагдлаа."
    ).catch(() => {});

    // DELETE ONLY AFTER ARCHIVING

    await api(
      `/channels/${id}`,
      "DELETE"
    );

  } catch (error) {

    if (!archived) {

      ticket.status = "open";

      await saveTicket(id, ticket)
        .catch(() => {});

      await updateTicketPanel(
        id,
        ticket,
        false
      ).catch(() => {});
    }

    console.error(
      "ARCHIVE FAILED:",
      error.message
    );

    throw new Error(
      archived
        ? "Архив хадгалагдсан. Сувгийг устгаж чадсангүй."
        : "Архивлахад алдаа гарлаа. Ticket устгагдаагүй."
    );
  }
}

// =============================================
// MAIN INTERACTION ROUTER
// =============================================

async function run(interaction) {

  const user = getUser(interaction);

  const data = interaction.data || {};

  const action = data.custom_id || "";

  const id = interaction.channel_id;

  // Interaction webhook does not need Bot auth.

  const reply = content =>
    api(

      `/webhooks/${APP_ID}/${interaction.token}` +
      "/messages/@original",

      "PATCH",

      {
        content,
        allowed_mentions: QUIET
      },

      false
    );

  try {

    // SETUP COMMAND

    if (data.name === "setup") {

      if (!isAdmin(interaction)) {
        return reply(
          "Administrator эрх шаардлагатай."
        );
      }

      await setupPanel();

      return reply(
        "✅ AIM Ticket Panel created."
      );
    }

    // CREATE TICKET

    if (action === "open") {

      return await createTicket(
        interaction,
        user,
        reply
      );
    }

    // STAFF RATING

    if (action.startsWith("rate:")) {

      return await rateTicket(
        interaction,
        user,
        reply
      );
    }

    if (!isStaff(interaction)) {

      return reply(
        "Support Staff эрх шаардлагатай."
      );
    }

    // VERIFY CURRENT TICKET

    const channel = await getChannel(id);

    const ticket = ticketData(channel);

    if (ticket.status !== "open") {

      return reply(
        "Ticket хаагдаж байгаа эсвэл архивлагдсан."
      );
    }

    // CLAIM

    if (action === "claim") {

      return await claimTicket(
        id,
        ticket,
        user,
        reply
      );
    }

    // UNCLAIM

    if (action === "unclaim") {

      return await unclaimTicket(
        interaction,
        id,
        ticket,
        user,
        reply
      );
    }

    // CLOSE

    if (action === "close-submit") {

      return await closeTicket(
        interaction,
        id,
        ticket,
        user,
        reply
      );
    }

    return reply(
      "Unknown interaction."
    );

  } catch (error) {

    console.error(
      "AIM ACTION ERROR:",
      error.message
    );

    await reply(
      "❌ Үйлдэл амжилтгүй: " +
      String(error.message).slice(0, 1000)
    ).catch(() => {});
  }
}

// =============================================
// VERCEL WEB STANDARD HTTP HANDLER
// FIXED FETCH EXPORT
// =============================================

export default {

  async fetch(request) {

    // HEALTH CHECK

    if (request.method === "GET") {

      return new Response(
        "AIM Ticket System is running.",
        {
          status: 200,

          headers: {
            "Content-Type":
              "text/plain; charset=utf-8"
          }
        }
      );
    }

    if (request.method !== "POST") {

      return new Response(
        "Method Not Allowed",

        {
          status: 405
        }
      );
    }

    try {

      // VERIFY DISCORD SIGNATURE

      const raw = Buffer.from(
        await request.arrayBuffer()
      );

      const signature =
        request.headers.get(
          "x-signature-ed25519"
        ) || "";

      const timestamp =
        request.headers.get(
          "x-signature-timestamp"
        ) || "";

      let verified = false;

      try {

        verified = await verifyKey(
          raw,
          signature,
          timestamp,
          PUBLIC_KEY
        );

      } catch {

        verified = false;
      }

      if (!verified) {

        return new Response(
          "Invalid request signature.",

          {
            status: 401
          }
        );
      }

      const interaction = JSON.parse(
        raw.toString("utf8")
      );

      // DISCORD PING VERIFICATION

      if (interaction.type === 1) {

        return Response.json({
          type: 1
        });
      }

      const action =
        interaction.data?.custom_id || "";

      // RESTRICT TO AIM SERVER
      // EXCEPT DM RATING BUTTONS

      if (
        interaction.guild_id !== GUILD_ID &&

        !(
          action.startsWith("rate:") &&
          !interaction.guild_id
        )
      ) {

        return Response.json({
          type: 4,

          data: {
            content:
              "This bot is only available in AIM.",

            flags: 64
          }
        });
      }

      // CLOSE TICKET MODAL

      if (action === "close") {

        if (!isStaff(interaction)) {

          return Response.json({
            type: 4,

            data: {
              content:
                "Зөвхөн Support Staff ашиглана.",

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

              {
                type: 18,

                label:
                  "Ticket хаах шалтгаан",

                component: {

                  type: 4,

                  custom_id: "reason",

                  style: 2,

                  placeholder:
                    "Хаах шалтгаанаа бичнэ үү...",

                  required: true,

                  max_length: 500
                }
              }
            ]
          }
        });
      }

      // VALID INTERACTION TYPES

      if (
        ![2, 3, 5].includes(
          interaction.type
        )
      ) {

        return new Response(
          "Invalid interaction.",

          {
            status: 400
          }
        );
      }

      // RUN BOT ACTION IN VERCEL LIFECYCLE

      waitUntil(

        run(interaction).catch(error => {

          console.error(
            "AIM BACKGROUND ERROR:",
            error.message
          );

        })
      );

      // ACKNOWLEDGE WITHIN DISCORD TIME LIMIT

      return Response.json({

        type: 5,

        data: {
          flags: 64
        }
      });

    } catch (error) {

      console.error(
        "AIM ENDPOINT ERROR:",
        error.message
      );

      return Response.json(

        {
          error: "Internal Server Error"
        },

        {
          status: 500
        }
      );
    }
  }
};

// =============================================
// AIM TICKET SYSTEM
// END OF FILE
// =============================================
