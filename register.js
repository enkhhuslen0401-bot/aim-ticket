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
 *
 * @param {JavaUtilLoggingLogger} log - Alias for logger, provided by STEP.
 * @returns {void} Top-level business rule scripts do not return a value - effects are applied directly via node/manager writes.
 */


const e = process.env;

const commands = [
  {
    name: "setup",
    description: "Setup AIM Ticket Panel",
    default_member_permissions: "8"
  }
];

const response = await fetch(
  `https://discord.com/api/v10/applications/${e.DISCORD_APPLICATION_ID}/guilds/${e.GUILD_ID}/commands`,
  {
    method: "PUT",
    headers: {
      Authorization: `Bot ${e.DISCORD_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(commands)
  }
);

console.log(response.status, await response.text());
