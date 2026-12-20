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

startPanel(client);
client.login(process.env.DISCORD_TOKEN).catch((e) => {
  console.error('❌ Αποτυχία σύνδεσης στο Discord:', e.message);
  if (/disallowed intents/i.test(e.message))
    console.error('   → Ενεργοποίησε το "Message Content Intent" στο Developer Portal → Bot.');
  process.exit(1);
});

process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
