
// ==========================================
// VERCEL HTTP INTERACTION ENDPOINT
// ==========================================

export const config = {
  api: {
    bodyParser: false
  }
};

export default async function handler(req, res) {

  if (req.method === "GET") {
    return res.status(200).send(
      "AIM Ticket System is running."
    );
  }

  if (req.method !== "POST") {
    return res.status(405).end();
  }

  try {

    const chunks = [];

    for await (const chunk of req) {
      chunks.push(Buffer.from(chunk));
    }

    const raw = Buffer.concat(chunks);

    const signature =
      req.headers["x-signature-ed25519"] || "";

    const timestamp =
      req.headers["x-signature-timestamp"] || "";

    let verified = false;

    try {
      verified = await verifyKey(
        raw,
        signature,
        timestamp,
        e.DISCORD_PUBLIC_KEY
      );
    } catch {
      verified = false;
    }

    if (!verified) {
      return res.status(401).send(
        "Invalid signature"
      );
    }

    const i = JSON.parse(
      raw.toString("utf8")
    );

    // DISCORD ENDPOINT VERIFICATION

    if (i.type === 1) {
      return res.status(200).json({
        type: 1
      });
    }

    const action =
      i.data?.custom_id || "";

    // AIM SERVER ONLY

    if (
      i.guild_id !== G &&
      !(action.startsWith("rate:") && !i.guild_id)
    ) {
      return res.status(200).json({
        type: 4,
        data: {
          content: "AIM server only.",
          flags: 64
        }
      });
    }

    // CLOSE TICKET MODAL

    if (action === "close") {

      if (!isStaff(i)) {
        return res.status(200).json({
          type: 4,
          data: {
            content: "Staff only.",
            flags: 64
          }
        });
      }

      return res.status(200).json({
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
      return res.status(400).end();
    }

    // ACKNOWLEDGE DISCORD

    res.status(200).json({
      type: 5,
      data: {
        flags: 64
      }
    });

    // EXECUTE BOT ACTION

    waitUntil(
      run(i).catch(error => {
        console.error(
          "AIM ACTION ERROR:",
          error
        );
      })
    );

  } catch (error) {

    console.error(
      "AIM ENDPOINT ERROR:",
      error
    );

    if (!res.headersSent) {
      return res.status(500).json({
        error: "Internal server error"
      });
    }
  }
}
