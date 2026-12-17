// Sends what is waiting in the outbox to everyone's devices. Woken by the database (see setup.sql).
// Needs one secret: VAPID_PRIVATE_KEY. Deploy with: npx supabase functions deploy notify --no-verify-jwt
import webpush from "npm:web-push@3.6.7";

const CLOUD = "https://prpjqavtmqzdrjtpfrch.supabase.co";
const CLOUD_KEY = "sb_publishable_VS61au8g4BTHnZV11xKWtg_Hjpkcvp2";
const VAPID_PUBLIC = "BFiNazsFyRdQaR9Lqmj-RXdWZvK_vzV8CnYEjIaCXVDV0cY10MzKTim1nT-bKwFZqjJybtxjV9066POb46RXTi4";
webpush.setVapidDetails("https://youssefbhrn.github.io/goal-bowl/", VAPID_PUBLIC, Deno.env.get("VAPID_PRIVATE_KEY"));

const rpc = async (name, args) => {
  const res = await fetch(`${CLOUD}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: CLOUD_KEY, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.status === 204 ? null : res.json();
};

Deno.serve(async (req) => {
  const secret = req.headers.get("x-secret") || "";
  let sent = 0, gone = 0;
  try {
    for (let round = 0; round < 5; round++) {
      const list = await rpc("take_outbox", { p_secret: secret });
      if (!list.length) break;
      await Promise.all(list.map(async (m) => {
        try {
          await webpush.sendNotification({ endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } }, JSON.stringify(m.message), { TTL: 86400, urgency: "normal" });
          sent++;
        } catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) { gone++; await rpc("drop_dead_push", { p_secret: secret, p_endpoint: m.endpoint }); }
        }
      }));
    }
  } catch { return new Response("no", { status: 401 }); }
  return Response.json({ sent, gone });
});
