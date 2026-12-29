// Reenvía al servicio local los avisos que GitHub manda al canal de smee.io.
// Solo para desarrollo: `npm run webhooks`, con `npm run dev` en otra terminal.
import SmeeClient from "smee-client";

const source = process.env.SMEE_URL;
if (!source) {
  console.error("Falta SMEE_URL en .env.local (la URL del canal de smee.io).");
  process.exit(1);
}

const port = process.env.PORT || "3000";
await new SmeeClient({ source, target: `http://localhost:${port}/api/v1/webhooks/github` }).start();
