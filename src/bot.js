// Το Discord bot: απαντήσεις σε tag + slash commands
const {
  Client,
  GatewayIntentBits,
  Partials,
  SlashCommandBuilder,
  MessageFlags,
} = require('discord.js');
const store = require('./store');
const ai = require('./ai');
const xp = require('./xp');
const mod = require('./moderation');
const aiMod = require('./ai-moderation');
const lfg = require('./lfg');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildVoiceStates],
  partials: [Partials.Channel],
});

client.ownerId = null;

// ---------- Slash commands ----------
const commandDefs = [
  new SlashCommandBuilder()
    .setName('ask')
    .setDescription('Κάνε μια ερώτηση στο AI')
    .addStringOption((o) => o.setName('ερώτηση').setDescription('Τι θέλεις να μάθεις;').setRequired(true)),
  new SlashCommandBuilder()
    .setName('character')
    .setDescription('Πληροφορίες για χαρακτήρα / agent / champion')
    .addStringOption((o) => o.setName('όνομα').setDescription('π.χ. Jett, Wraith, Ahri').setRequired(true))
    .addStringOption((o) => o.setName('game').setDescription('π.χ. Valorant, Apex, LoL')),
  new SlashCommandBuilder()
    .setName('build')
    .setDescription('Προτεινόμενο build / loadout')
    .addStringOption((o) => o.setName('όνομα').setDescription('Χαρακτήρας, champion ή όπλο').setRequired(true))
    .addStringOption((o) => o.setName('game').setDescription('π.χ. LoL, CoD, Apex')),
  new SlashCommandBuilder()
    .setName('xp')
    .setDescription('Δες το XP / level από τα leveling bots του server')
    .addUserOption((o) => o.setName('χρήστης').setDescription('Ποιος; (κενό = εσύ)')),
  new SlashCommandBuilder().setName('reset').setDescription('Σβήνει τη μνήμη συζήτησης του bot σε αυτό το κανάλι'),
  new SlashCommandBuilder().setName('help').setDescription('Τι μπορεί να κάνει το bot'),
  new SlashCommandBuilder().setName('panel').setDescription('Link για το admin panel (μόνο για τον owner)'),
]
  .map((c) => c.toJSON())
  .concat(mod.defs);

async function registerCommands(guild) {
  try {
    await guild.commands.set(commandDefs);
  } catch (e) {
    console.warn(`[commands] αποτυχία στο ${guild.name}:`, e.message);
  }
}

// ---------- Βοηθητικά ----------
function splitMessage(text, max = 1990) {
  const parts = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

function allowed(userId, channelId, guildId) {
  const c = store.config;
  if (!c.enabled) return 'Το bot είναι προσωρινά απενεργοποιημένο.';
  if (guildId && !store.guild(guildId).aiEnabled) return 'Το AI είναι απενεργοποιημένο σε αυτόν τον server.';
  if (c.blockedUsers.includes(userId)) return 'Δεν έχεις πρόσβαση στο bot.';
  if (c.allowedChannels.length && !c.allowedChannels.includes(channelId))
    return 'Δεν απαντάω σε αυτό το κανάλι.';
  if (store.limitReached()) return 'Φτάσαμε το ημερήσιο όριο ερωτήσεων, δοκίμασε αύριο.';
  return null;
}

const XP_WORDS = /\b(xp|exp|level|lvl|rank|leaderboard)\b|λέβελ|λεβελ|επίπεδ|κατάταξ/i;
const TOP_WORDS = /\b(top|leaderboard)\b|πρώτ|περισσότερ|κατάταξ|καλύτερ/i;

// Μαζεύει δεδομένα XP όταν η ερώτηση αφορά XP/level
async function xpContext(guild, question, targets) {
  if (!guild || !XP_WORDS.test(question)) return '';
  let ctx = 'Δεδομένα XP από τα leveling bots του server (πραγματικά, χρησιμοποίησέ τα στην απάντηση):\n';
  for (const user of targets) {
    const member = await guild.members.fetch(user.id).catch(() => null);
    const name = member?.displayName || user.username;
    ctx += xp.formatXp(name, await xp.getXp(guild.id, user.id)) + '\n';
  }
  if (TOP_WORDS.test(question)) {
    const top = await xp.leaderboardText(guild.id);
    if (top) ctx += `\nTop 10 του server:\n${top}\n`;
  }
  return ctx;
}

async function answer({ guild, channelId, user, question, targets }) {
  const extraContext = await xpContext(guild, question, targets || [user]);
  const { answer, tokens } = await ai.ask({
    channelId,
    userName: user.displayName || user.username,
    question,
    extraContext,
  });
  store.countRequest(tokens);
  store.addLog({
    user: user.username,
    userId: user.id,
    guild: guild?.name || 'DM',
    question,
    answer,
    tokens,
  });
  return answer;
}

// ---------- Events ----------
client.once('clientReady', async () => {
  console.log(`✅ Συνδέθηκε ως ${client.user.tag}`);
  const app = await client.application.fetch();
  client.ownerId = process.env.OWNER_ID || app.owner?.ownerId || app.owner?.id;
  console.log(`👑 Owner ID: ${client.ownerId}`);
  for (const guild of client.guilds.cache.values()) await registerCommands(guild);
  const migrated = store.migrateLegacy([...client.guilds.cache.values()]);
  if (migrated) console.log(`🔁 Οι ρυθμίσεις LFG / moderation μεταφέρθηκαν στον server: ${migrated.name}`);
  console.log(`📋 Commands καταχωρήθηκαν σε ${client.guilds.cache.size} server(s)`);
  lfg.resume(client);
});

client.on('guildCreate', registerCommands);

// ---------- LFG: temp voice -> κάρτα "ψάχνει squad" ----------
client.on('voiceStateUpdate', (oldState, newState) => lfg.onVoiceState(client, oldState, newState));
client.on('channelDelete', (channel) => lfg.onChannelDelete(client, channel));
client.on('presenceUpdate', (oldP, newP) => lfg.onPresence(client, oldP, newP));

client.on('messageCreate', async (message) => {
  if (message.author.id === client.user.id) return;
  if (message.author.bot) return xp.trackLevelUp(message);
  if (await mod.automod(message)) return;
  if (!message.mentions.users.has(client.user.id)) return;

  // Το AI είναι κλειστό σε αυτόν τον server: μόνο εντολές moderation με tag (αν είναι ενεργές), αλλιώς σιωπή
  const aiOff = message.guildId && !store.guild(message.guildId).aiEnabled;
  const blocked = aiOff ? null : allowed(message.author.id, message.channelId);
  if (blocked) return message.reply(blocked).catch(() => {});

  // Αντικαθιστά τα <@id> με ονόματα για να καταλαβαίνει το AI
  let question = message.content;
  for (const u of message.mentions.users.values()) {
    const re = new RegExp(`<@!?${u.id}>`, 'g');
    question = question.replace(re, u.id === client.user.id ? '' : `@${u.displayName || u.username}`);
  }
  question = question.trim();
  if (!question) return aiOff ? undefined : message.reply('Ναι; Ρώτα με ό,τι θέλεις 🙂');

  // Εντολή moderation από admin/moderator; ("κάνε kick τον @Νίκο")
  try {
    if (await aiMod.handle(message, question)) return;
  } catch (e) {
    console.error('[ai-mod]', e);
    return message.reply('⚠️ Δεν μπόρεσα να εκτελέσω την εντολή. Δοκίμασε ξανά ή χρησιμοποίησε τα slash commands.').catch(() => {});
  }
  if (aiOff) return;

  // Αν κάνει reply σε μήνυμα, δώσε και αυτό ως context
  if (message.reference?.messageId) {
    const ref = await message.fetchReference().catch(() => null);
    if (ref?.content) question = `(Απαντά στο μήνυμα του ${ref.author.username}: "${ref.content.slice(0, 500)}")\n${question}`;
  }

  const others = [...message.mentions.users.values()].filter((u) => u.id !== client.user.id && !u.bot);
  try {
    await message.channel.sendTyping();
    const text = await answer({
      guild: message.guild,
      channelId: message.channelId,
      user: message.author,
      question,
      targets: others.length ? others : [message.author],
    });
    const parts = splitMessage(text);
    await message.reply({ content: parts[0], allowedMentions: { repliedUser: false } });
    for (const p of parts.slice(1)) await message.channel.send(p);
  } catch (e) {
    console.error('[mention]', e);
    message.reply('⚠️ Κάτι πήγε στραβά με το AI. Δοκίμασε ξανά σε λίγο.').catch(() => {});
  }
});

client.on('interactionCreate', async (i) => {
  if (!i.isChatInputCommand()) return;
  const name = i.commandName;

  if (mod.names.has(name)) return mod.handle(i);

  if (name === 'panel') {
    if (i.user.id !== client.ownerId)
      return i.reply({ content: 'Μόνο ο owner έχει πρόσβαση.', flags: MessageFlags.Ephemeral });
    return i.reply({
      content: `🔧 Admin panel: http://localhost:${process.env.PANEL_PORT || 3000}`,
      flags: MessageFlags.Ephemeral,
    });
  }

  if (store.config.commands[name] === false)
    return i.reply({ content: 'Αυτό το command είναι απενεργοποιημένο.', flags: MessageFlags.Ephemeral });

  if (name === 'help') {
    return i.reply({
      flags: MessageFlags.Ephemeral,
      content: [
        '**Τι κάνω:**',
        `• Κάνε με tag (<@${client.user.id}> ...) και ρώτα ό,τι θες`,
        '• `/ask` — γενική ερώτηση',
        '• `/character` — πληροφορίες για χαρακτήρα / agent / champion',
        '• `/build` — προτεινόμενο build / loadout',
        '• `/xp` — XP & level από τα leveling bots του server',
        '• `/reset` — σβήνω τη μνήμη της συζήτησης στο κανάλι',
        '',
        '**Moderation** (μόνο για όσους έχουν δικαιώματα):',
        '• `/warn` `/warnings` `/clearwarns` — προειδοποιήσεις',
        '• `/timeout` `/untimeout` `/kick` `/ban` `/unban`',
        '• `/purge` — σβήσιμο μηνυμάτων · `/slowmode` · `/lock` `/unlock`',
      ].join('\n'),
    });
  }

  if (name === 'reset') {
    ai.resetHistory(i.channelId);
    return i.reply({ content: '🧹 Η μνήμη της συζήτησης σβήστηκε.', flags: MessageFlags.Ephemeral });
  }

  if (name === 'xp') {
    if (!i.guild) return i.reply({ content: 'Μόνο μέσα σε server.', flags: MessageFlags.Ephemeral });
    await i.deferReply();
    const user = i.options.getUser('χρήστης') || i.user;
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    const results = await xp.getXp(i.guild.id, user.id);
    let text = xp.formatXp(member?.displayName || user.username, results);
    if (!results.length)
      text +=
        '\n-# Για MEE6 το leaderboard πρέπει να είναι public. Για άλλα bots, κρατάω το level από τα μηνύματα level-up που στέλνουν από εδώ και πέρα.';
    return i.editReply(text);
  }

  // ask / character / build -> AI
  const blocked = allowed(i.user.id, i.channelId, i.guildId);
  if (blocked) return i.reply({ content: blocked, flags: MessageFlags.Ephemeral });

  let question;
  if (name === 'ask') question = i.options.getString('ερώτηση');
  if (name === 'character') {
    const game = i.options.getString('game');
    question = `Δώσε πληροφορίες για τον χαρακτήρα "${i.options.getString('όνομα')}"${game ? ` από το ${game}` : ''}: ρόλος, ικανότητες, δυνατά/αδύνατα σημεία, πώς παίζεται, tips και counters. Με βάση το τρέχον patch.`;
  }
  if (name === 'build') {
    const game = i.options.getString('game');
    question = `Πρότεινε το καλύτερο τρέχον build/loadout για "${i.options.getString('όνομα')}"${game ? ` στο ${game}` : ''} (items/runes/attachments/perks ανάλογα με το παιχνίδι), με σύντομη εξήγηση. Με βάση το τρέχον patch/meta.`;
  }

  await i.deferReply();
  try {
    const text = await answer({ guild: i.guild, channelId: i.channelId, user: i.user, question });
    const parts = splitMessage(text);
    await i.editReply(parts[0]);
    for (const p of parts.slice(1)) await i.followUp(p);
  } catch (e) {
    console.error('[command]', e);
    await i.editReply('⚠️ Κάτι πήγε στραβά με το AI. Δοκίμασε ξανά σε λίγο.');
  }
});

module.exports = client;
