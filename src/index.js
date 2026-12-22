// Εκκίνηση: διαβάζει το .env, ξεκινάει bot + admin panel
const path = require('path');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  console.error('❌ Δεν βρέθηκε το αρχείο .env. Αντέγραψε το .env.example σε .env και συμπλήρωσέ το.');
  process.exit(1);
}

const missing = ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'GEMINI_API_KEY'].filter(
  (k) => !process.env[k]
);
if (missing.length) {
  console.error('❌ Λείπουν από το .env:', missing.join(', '));
  process.exit(1);
}

const client = require('./bot');
const startPanel = require('./panel');

const { GatewayIntentBits, IntentsBitField, ApplicationFlags } = require('discord.js');

// Το Presence Intent (για να φαίνεται τι παίζει ο καθένας στις κάρτες LFG) είναι privileged.
// Το ζητάμε μόνο αν είναι ενεργό στο Developer Portal, αλλιώς το Discord θα απέρριπτε τη σύνδεση.
async function enablePresenceIfAllowed() {
  try {
    const res = await fetch('https://discord.com/api/v10/applications/@me', {
      headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` },
    });
    if (!res.ok) return;
    const { flags = 0 } = await res.json();
    const allowed = flags & (ApplicationFlags.GatewayPresence | ApplicationFlags.GatewayPresenceLimited);
    if (allowed) {
      client.options.intents = new IntentsBitField(client.options.intents).add(GatewayIntentBits.GuildPresences);
    } else {
      console.warn('ℹ️  Το "Presence Intent" δεν είναι ενεργό: οι κάρτες LFG δεν θα δείχνουν το παιχνίδι.');
      console.warn('   → Developer Portal → Bot → Privileged Gateway Intents → Presence Intent.');
    }
  } catch {
    /* χωρίς presence, όλα τα άλλα δουλεύουν κανονικά */
  }
}

startPanel(client);
enablePresenceIfAllowed()
  .then(() => client.login(process.env.DISCORD_TOKEN))
  .catch((e) => {
    console.error('❌ Αποτυχία σύνδεσης στο Discord:', e.message);
    if (/disallowed intents/i.test(e.message))
      console.error('   → Ενεργοποίησε το "Message Content Intent" στο Developer Portal → Bot.');
    process.exit(1);
  });

process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
