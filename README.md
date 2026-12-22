<div align="center">

# 🤖 Dot Discord AI Bot + Admin Panel

**A free, self-hosted AI assistant and moderator for gaming Discord servers**

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A521.7-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![discord.js](https://img.shields.io/badge/discord.js-v14-5865F2?logo=discord&logoColor=white)](https://discord.js.org)
[![Google Gemini](https://img.shields.io/badge/Google-Gemini-4285F4?logo=googlegemini&logoColor=white)](https://aistudio.google.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/zip1fero/discord-ai-bot?style=social)](https://github.com/zip1fero/discord-ai-bot/stargazers)

[Features](#features) · [Setup](#setup) · [Commands](#using-the-bot-in-discord) · [Moderation](#moderation) · [Admin panel](#admin-panel)

</div>

An AI assistant for gaming Discord servers, powered by **Google Gemini**. Mention it and it answers questions about characters, builds, loadouts and meta. It can also read members' XP and levels from other leveling bots, and it ships with a full **moderation suite**, including moderation by **natural language** ("`@Bot kick @Nick for spamming`"). Everything is configured from a local **web admin panel** that only the bot owner can log into with Discord.

> The bot replies in Greek by default. You can change the language and personality from the admin panel.

### Why this bot?

- 💸 **Free to run.** It works on the free Gemini API tier and runs on your own PC, with no hosting costs.
- 🗣️ **Moderate by talking.** Type "mute @Nick for half an hour" instead of remembering command syntax.
- 🎮 **Built for gamers.** It knows agents, champions, builds and the current meta, with live Google Search.
- 🔒 **Yours only.** No third-party dashboard: your data stays in local JSON files.

> ⭐ **If you find this project useful, please give it a star!** It helps other server owners find it.
---

## Table of contents

- [Features](#features)
- [Requirements](#requirements)
- [Setup](#setup)
  - [1. Create the Discord application](#1-create-the-discord-application)
  - [2. Get a Gemini API key](#2-get-a-gemini-api-key)
  - [3. Configure the `.env` file](#3-configure-the-env-file)
- [Running the bot](#running-the-bot)
- [Using the bot in Discord](#using-the-bot-in-discord)
- [XP from other leveling bots](#xp-from-other-leveling-bots)
- [Moderation](#moderation)
- [Natural-language moderation](#natural-language-moderation)
- [LFG: squad finder for temp voice](#lfg-squad-finder-for-temp-voice)
- [Admin panel](#admin-panel)
- [Using the bot in more than one server](#using-the-bot-in-more-than-one-server)
- [Configuration reference](#configuration-reference)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Troubleshooting](#troubleshooting)
- [Security notes](#security-notes)

---

## Features

**AI assistant**
- Answers anything when you `@mention` it, or through `/ask`.
- Tuned for gaming out of the box: Valorant, CS2, Apex Legends, Overwatch 2, Call of Duty, Fortnite, Rainbow Six Siege, League of Legends and more.
- `/character` and `/build` commands for agents, champions, loadouts and builds.
- **Google Search grounding**, so answers about the current meta and patches are up to date. If the free search quota runs out, the bot pauses search for an hour and keeps answering without it.
- **Conversation memory** per channel. You set how many turns it keeps, and `/reset` clears it.
- **Reply context**: if you reply to a message while mentioning the bot, it reads that message too.
- **Admin notes**: write your own facts about characters or games in the panel, and the bot uses them before anything else when a question mentions them.
- **Automatic model fallback**: if the selected Gemini model fails or takes longer than 25 seconds, the bot tries the next model in line.
- **Daily request limit** to keep usage within the free tier.

**XP & levels**
- Reads **MEE6** levels from the server's public leaderboard.
- Records levels from **Arcane, Tatsu, Amari, Lurkr** and other leveling bots by reading their level-up messages.
- `/xp @user`, or ask in plain language: `@Bot how much XP does @friend have?`, `@Bot who's top level?`

**Moderation**
- Slash commands: warnings, timeouts, kick, ban, unban, purge, slowmode, lock and unlock.
- Warning system with an **automatic timeout** every N warnings.
- **Automod**: banned words, Discord invites, optional link blocking, spam detection and mass-mention limits, with roles that can be exempted.
- **Mod log channel** that records every moderation action as an embed.
- **Natural-language moderation** through Gemini function calling, with strict permission checks and a confirmation button before kicks and bans.

**LFG / squad finder**
- When someone joins a temp voice channel, the bot posts a "looking for squad" card with the game they're playing.
- The card updates live as players join and leave, shows "4/4 · Squad full!" when it fills, and "Squad closed" when everyone leaves.
- Optional role ping, and a "Join voice" button that opens the channel.

**Admin panel** (`http://localhost:3000`)
- Discord OAuth2 login. Only the owner of the bot's application can get in.
- Dashboard with usage statistics, settings, channel and user restrictions, command toggles, moderation and automod settings, warning management, character notes, XP data and a log of recent questions.

---

## Requirements

- **Node.js 21.7 or newer.** The bot uses the built-in `process.loadEnvFile`, so no `dotenv` package is needed.
- A Discord account and a server where you can add bots.
- A free Google Gemini API key.
- Windows for the one-click `start.bat`. On Linux or macOS, run `npm start` instead.

---

## Setup

### 1. Create the Discord application

1. Go to <https://discord.com/developers/applications> and click **New Application**.
2. Open **Bot**, click **Reset Token** and copy the token.
   On the same page, turn on **Message Content Intent** and click **Save**.
   Optional: also turn on **Presence Intent** so the LFG cards can show which game each player is playing. Without it, the bot still works and the cards just leave out the game.
3. Open **OAuth2** and copy the **Client ID** and **Client Secret**.
   Under **Redirects**, add exactly `http://localhost:3000/callback` and click **Save**.
   If you change `PANEL_PORT`, change the port in this URL as well.
4. Open **OAuth2 → URL Generator** and select the `bot` and `applications.commands` scopes.
   Under bot permissions, select:

   | Purpose | Permissions |
   |---|---|
   | Basic | View Channels, Send Messages, Read Message History, Embed Links |
   | Moderation | Moderate Members, Kick Members, Ban Members, Manage Messages, Manage Channels |
   | Natural-language moderation | Mute Members, Deafen Members, Move Members, Manage Roles, Manage Nicknames |
| LFG cards | View Channels and Connect on the temp voice category, Send Messages and Embed Links in the LFG channel, Mention Everyone if the ping role isn't mentionable |

   Open the generated link and add the bot to your server.

### 2. Get a Gemini API key

Go to <https://aistudio.google.com/apikey> and click **Create API key**.

### 3. Configure the `.env` file

Copy `.env.example` to `.env` and fill in the values from steps 1 and 2:

```env
DISCORD_TOKEN=your-bot-token
DISCORD_CLIENT_ID=your-client-id
DISCORD_CLIENT_SECRET=your-client-secret
GEMINI_API_KEY=your-gemini-key

# Optional. Leave empty and the bot uses the owner of the application from the Developer Portal.
OWNER_ID=

# Port of the admin panel
PANEL_PORT=3000
```

| Variable | Required | Description |
|---|:-:|---|
| `DISCORD_TOKEN` | ✅ | Bot token from **Bot → Reset Token** |
| `DISCORD_CLIENT_ID` | ✅ | Application ID, used for the panel login |
| `DISCORD_CLIENT_SECRET` | ✅ | OAuth2 client secret, used for the panel login |
| `GEMINI_API_KEY` | ✅ | Key from Google AI Studio |
| `OWNER_ID` | ❌ | Your Discord user ID. You only need it to make someone other than the application owner the admin |
| `PANEL_PORT` | ❌ | Port for the admin panel (default `3000`) |

> ⚠️ Never share or commit your `.env`. It is already listed in `.gitignore`.

---

## Running the bot

**Windows:** double-click **`start.bat`**. The first time, it installs the packages. It then opens the admin panel at <http://localhost:3000> and starts the bot. The bot stays online for as long as the console window is open.

**Any OS:**

```bash
npm install
npm start
```

Then open <http://localhost:3000>.

On startup the console shows the bot's tag and the owner ID it detected. If anything required is missing from `.env`, the bot tells you which value it is and exits.

---

## Using the bot in Discord

### Mentions

| Example | What it does |
|---|---|
| `@Bot what's the best Jett lineup on Ascent?` | Answers any question |
| `@Bot how much XP does @friend have?` | Looks up that member's XP and levels |
| `@Bot who's the top level?` | Answers from the XP data |
| *(reply to a message)* `@Bot is this right?` | Answers with the replied message as context |

### Slash commands

| Command | Description |
|---|---|
| `/ask <question>` | Ask the AI anything |
| `/character <name> [game]` | Information about a character, agent or champion (e.g. Jett, Wraith, Ahri) |
| `/build <name> [game]` | Suggested build or loadout for a character, champion or weapon |
| `/xp [user]` | XP and level from the server's leveling bots (leave empty for yourself) |
| `/reset` | Clears the bot's conversation memory in this channel |
| `/help` | Shows what the bot can do |
| `/panel` | Link to the admin panel (owner only) |

You can turn any of these commands off from the admin panel.

> The option names of the slash commands are in Greek in Discord (for example `/ask ερώτηση:`, `/xp χρήστης:`, `/ban λόγος: σβήσε_μηνύματα:`).

---

## XP from other leveling bots

- **MEE6:** the leaderboard has to be set to **public** in the MEE6 dashboard. The bot reads it through MEE6's public API and caches it for 2 minutes.
- **Arcane, Tatsu, Amari, Lurkr and others:** the bot reads the level-up messages these bots post (for example *"GG @user, you just advanced to level 12!"*) and keeps the latest level for each member.
  - It only counts level-ups from the moment it joins the server.
  - It has to be able to see the channel where the level-ups are posted.

You can switch both sources on or off in the panel under **⭐ XP**.

---

## Moderation

### Slash commands

| Command | Description | Permission needed |
|---|---|---|
| `/warn <user> [reason]` | Warn a member (they also get a DM) | Moderate Members |
| `/warnings <user>` | List a member's warnings | Moderate Members |
| `/clearwarns <user>` | Clear all of a member's warnings | Moderate Members |
| `/timeout <user> <minutes> [reason]` | Timeout (mute) for 1 to 40320 minutes (up to 28 days) | Moderate Members |
| `/untimeout <user>` | Remove a timeout | Moderate Members |
| `/kick <user> [reason]` | Kick from the server | Kick Members |
| `/ban <user> [reason] [delete_messages]` | Ban, optionally deleting 0 to 7 days of the member's messages | Ban Members |
| `/unban <id>` | Unban by user ID | Ban Members |
| `/purge <amount> [user]` | Delete 1 to 100 recent messages, optionally from one user only | Manage Messages |
| `/slowmode <seconds>` | Set slowmode (0 turns it off, maximum 21600) | Manage Channels |
| `/lock` / `/unlock` | Stop or allow `@everyone` sending messages in the channel | Manage Channels |

Members only see the commands their Discord permissions allow.

### Warnings and the automatic timeout

Each warning is saved with its reason, the moderator and the time. When a member reaches the warning threshold (default **3**, then again at 6, 9 and so on), they get an automatic timeout (default **10 minutes**). You can change both numbers in the panel, and a threshold of `0` turns the automatic timeout off.

### Automod

Configured under **🛡️ Moderation** in the panel:

| Rule | Default |
|---|---|
| Banned words | *(empty list)* |
| Block Discord invites to other servers | on |
| Block all links | off |
| Spam: more than *N* messages in *S* seconds | 6 messages / 5 seconds |
| Maximum mentions per message | 5 |
| Exempt roles | *(none)* |

Members with the **Manage Messages** permission are never checked by automod.

When a message breaks a rule, the bot deletes it, posts a short notice that disappears after 8 seconds, and gives the member a warning, so repeat offenders run into the automatic timeout.

### Mod log

Choose a **mod log channel** in the panel and every action (warns, timeouts, kicks, bans, purges, locks, voice actions and automod hits) is posted there as an embed.

> **Important:** in **Server Settings → Roles**, the bot's role must sit **above** the roles of the members it has to time out, kick or ban. Discord blocks the action otherwise.

---

## Natural-language moderation

Moderators can tell the bot what to do in plain language, in Greek or English:

```
@Bot kick @Nick, he's spamming
@Bot suppress @George in voice
@Bot move @George to AFK
@Bot mute @Nick for half an hour and give @Maria the VIP role
@Bot delete the last 20 messages
@Bot set slowmode to 10 seconds and lock the channel
```

Gemini turns the request into one or more actions (up to 10 per message):

| Category | Actions |
|---|---|
| Text chat | warn, clear warnings, timeout, untimeout |
| Membership | kick, ban, unban |
| Voice | server mute or unmute, deafen or undeafen, disconnect, move to a channel |
| Roles and names | add role, remove role, set or reset nickname |
| Channel | purge, slowmode, lock, unlock |

### Safety rules

- The bot only treats a message as a moderation request when the sender has at least one moderation permission **and** the text contains a moderation keyword. Ordinary questions from admins still go to the AI as usual.
- Each action runs only if the person asking has the **Discord permission for that particular action**.
- Role hierarchy is enforced: nobody can act on someone with an equal or higher role, on the server owner, on themselves or on the bot.
- Only members **mentioned in the message**, the author of the replied message, or users whose IDs appear in the text can be targets. The AI cannot invent a user ID.
- **Kick and ban ask for confirmation** with a button that only the person who asked can press. It expires after 30 seconds, and you can turn it off in the panel.
- If the request is unclear, the bot asks what it is missing instead of guessing.

You can turn the whole feature off in the panel (**🛡️ Moderation → Commands by tag**).

---

## LFG: squad finder for temp voice

Works with any temp voice bot (TempVoice, VoiceMaster and others) or with your own voice channels.

**How it works**

1. A member joins a voice channel in one of the categories you picked. The "Join to create" channel can be ignored.
2. If they stay for a few seconds (you set how many), the bot posts a card in your LFG channel, saying the member is looking for a squad, with the game from their Discord "Playing" status. It pings a role if you set one.
3. While players join and leave, the bot edits the **same card**. It never posts a new one each time.
4. When everyone leaves, the card stays marked **"Squad closed"**, or is deleted straight away or after a few minutes, depending on your setting.

**Card states**

| State | When | Default look |
|---|---|---|
| 🎮 Looking for squad | Open slots | Green, "Join voice" button |
| 🔥 One slot left | One slot remaining | Orange |
| 🔒 4/4 · Squad full! | Squad is full | Red, button disabled |
| 💤 Squad closed | Channel is empty | Grey, no player list |

### Everything you can change in the panel (🔊 LFG / Squad)

| Tab | Settings |
|---|---|
| **Basics** | On/off, card channel, default ping role, default squad size, which categories and voice channels are watched, which are ignored |
| **Look** | Embed colour for each state, which parts are shown (host, voice channel, slot bar, player list, game details, image, button), image source (game art, host avatar or your own image URL) and size (small thumbnail or large banner) |
| **Texts** | Title, description, button and footer for each state, with variables `{user}` `{game}` `{count}` `{size}` `{free}` `{channel}`. What to show when nobody's game is visible (the voice channel name, your own text or nothing) |
| **Categories** | Squad size and ping role per category, e.g. Warzone 4 slots and @Warzone, Battlefield 5 slots and @BF6 |
| **Behaviour** | Delay before a new card (stops spam from people who join and leave straight away), ping cooldown per user, what happens to the card when the channel empties |

On the right there is a **live preview** that looks like Discord and changes as you edit. The **Send test** button posts a sample card to your LFG channel with the saved settings.

**Squad size:** if the voice channel has a user limit, that's the squad size. If it doesn't, the bot uses the category's size, or the default (**4**).

> The game name and art come from Discord's Presence Intent (see [Setup](#1-create-the-discord-application)). Restart the bot after you turn it on.

Open cards are saved in `data/lfg.json`, so after a restart the bot keeps updating them. Cards waiting to be deleted are saved in `data/lfg-cleanup.json`.

---

## Admin panel

Open <http://localhost:3000> (or `/panel` in Discord) and log in with Discord. Only the bot owner gets in. Anyone else sees an *access denied* page.

| Tab | What you can do |
|---|---|
| 📊 **Overview** | Requests today and in total, tokens, server count, ping, the squads that are open right now, and quick on/off switches |
| ⚙️ **Settings** | Turn the AI on or off, pick the Gemini model (loaded from your API key), set the reply language, personality (system prompt), Google Search, memory length and daily limit |
| 💬 **Channels & users** | Limit the bot to certain channels (empty means all), and block users |
| ⌨️ **Commands** | Turn individual slash commands on or off |
| 🔊 **LFG / Squad** | All the squad finder settings (see [LFG](#everything-you-can-change-in-the-panel--lfg--squad)), with a live preview and a test button |
| 🛡️ **Moderation** | Natural-language moderation, kick and ban confirmation, mod log channel, all automod rules, and a list of warnings you can delete one by one |
| 🎮 **Character notes** | Notes like *game / name / text* that the bot uses first when a question mentions that name or game |
| ⭐ **XP** | MEE6 lookup and level-up tracking switches, and the levels the bot has recorded |
| 📜 **History** | The last 200 questions with answers, user, server, source and tokens |

When you change something, a bar appears at the bottom with **Save** and **Undo** (or press **Ctrl+S**). Changes take effect straight away, with no need to restart the bot.

---

## Using the bot in more than one server

One running bot can serve several servers, and you manage all of them from the same panel.

1. Add the bot to the other server with the same invite link (OAuth2 → URL Generator, see [Setup](#1-create-the-discord-application)). As the owner of the bot you can add it to any server where you have **Manage Server**, even if the bot isn't public.
2. Open the panel and pick the server from the **server picker** at the top of the sidebar.
3. Everything you change on the per-server pages applies **only to that server**:

| Per server | Shared by all servers |
|---|---|
| LFG / squad cards (all settings) | Gemini model, language, personality |
| Automod, moderation by tag, kick/ban confirmation, mod log channel | Daily AI request limit |
| AI on/off for that server | Slash commands on/off, blocked users |
| Channels where the AI answers | XP settings, character notes |

A new server starts with LFG **off** and the AI **on**. LFG cards are only ever posted to a channel of the same server.

> When you first start this version, your existing LFG and moderation settings move automatically to the server they belong to.

---

## Configuration reference

The settings live in `data/config.json`, which the panel manages. Shared settings are at the top level. Per-server settings (`aiEnabled`, `aiModeration`, `confirmDangerous`, `modLogChannel`, `automod`, `lfg`) live under `guilds.<server ID>`. Defaults:

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | AI replies on or off in all servers (master switch) |
| `aiEnabled` *(per server)* | `true` | AI replies on or off in one server |
| `model` | `gemini-3.5-flash-lite` | Main Gemini model |
| `language` | `Ελληνικά` (Greek) | Reply language, unless the user writes in another one |
| `personality` | Friendly gaming assistant | System prompt |
| `webSearch` | `true` | Google Search grounding |
| `historyLength` | `10` | Conversation turns remembered per channel |
| `dailyLimit` | `300` | Maximum AI requests per day |
| `allowedChannels` | `[]` | Channel IDs the bot answers in (empty means all) |
| `blockedUsers` | `[]` | User IDs the bot ignores |
| `commands` | all `true` | Toggle for each slash command |
| `xpTracking` | `true` | Record level-up messages from other bots |
| `mee6Lookup` | `true` | Read the MEE6 public leaderboard |
| `aiModeration` | `true` | Natural-language moderation |
| `confirmDangerous` | `true` | Ask for confirmation before kick or ban |
| `modLogChannel` | `""` | Channel ID for the mod log |
| `automod.*` | see [Automod](#automod) | Automod rules, warning threshold and timeout length |
| `lfg.enabled` | `false` | Squad finder on or off |
| `lfg.postChannel` | `""` | Channel ID where the cards are posted |
| `lfg.categories` | `[]` | Category IDs whose voice channels are watched |
| `lfg.voiceChannels` | `[]` | Extra voice channel IDs to watch |
| `lfg.excludedChannels` | `[]` | Voice channel IDs to ignore (e.g. "Join to create") |
| `lfg.pingRole` | `""` | Role ID pinged on each new card |
| `lfg.squadSize` | `4` | Squad size when the voice channel has no user limit |
| `lfg.categorySettings` | `{}` | Squad size and ping role per category |
| `lfg.colors` | green / orange / red / grey | Embed colour per state |
| `lfg.texts` | see the panel | Title, description, button and footer per state |
| `lfg.show` | all on | Which parts of the card are shown |
| `lfg.imageSource` / `imageSize` / `customImage` | `game` / `thumbnail` / `""` | Card image |
| `lfg.fallbackGame` / `fallbackText` | `channel` / `""` | What `{game}` becomes when no game is visible |
| `lfg.joinDelay` | `5` | Seconds someone must stay before a card is posted |
| `lfg.pingCooldown` | `15` | Minutes between role pings from the same user |
| `lfg.onClose` / `closeDeleteMinutes` | `keep` / `10` | Keep the card, delete it after N minutes, or delete it at once |

When the main model fails, the bot tries these in order: `gemini-3.8-flash`, `gemini-3.7-flash`, `gemini-3.5-flash-lite`.

---

## How it works

```
             ┌──────────────┐  mention / slash   ┌──────────────────────┐
 Discord ───►│   bot.js     │───────────────────►│ ai.js (Gemini)       │
             │ discord.js   │◄───────────────────│ + Google Search      │
             └──┬───┬───┬───┘     answer         │ + model fallback     │
                │   │   │                        └──────────▲───────────┘
   moderation.js│   │   │ai-moderation.js                   │ function calling
   (slash cmds, │   │   └───────────────────────────────────┘
    automod)    │   │xp.js (MEE6 API + level-up messages)
                ▼   ▼
             ┌──────────────┐            ┌───────────────────────────┐
             │  store.js    │◄──────────►│ panel.js (Express)        │
             │  data/*.json │            │ Discord OAuth2, owner only│
             └──────────────┘            │ public/index.html         │
                                         └───────────────────────────┘
```

- **Storage** is plain JSON files in `data/` (config, warnings, notes, logs, stats, XP). Writes go to a temporary file first and are then renamed over the old one, so a crash cannot leave a half-written file.
- **Conversation memory** is kept in RAM only and is cleared when the bot restarts.
- **The panel** runs in the same process as the bot, so changes apply immediately.

---

## Project structure

```
discord-ai-bot/
├── src/
│   ├── index.js          # Entry point: loads .env, checks values, starts bot + panel
│   ├── bot.js            # Discord client, slash commands, mention handling
│   ├── ai.js             # Gemini calls, history, search, fallbacks, function calling
│   ├── ai-moderation.js  # Natural-language moderation (tools, permission checks, confirmation)
│   ├── moderation.js     # Moderation slash commands, warnings, automod, mod log
│   ├── xp.js             # MEE6 leaderboard + level-up message tracking
│   ├── lfg.js            # Temp voice squad finder cards (post, live update, close)
│   ├── store.js          # JSON storage, default config, stats, daily limit
│   ├── panel.js          # Express admin panel + Discord OAuth2 + REST API
│   └── public/
│       └── index.html    # Admin panel UI
├── data/                 # Created at runtime (git-ignored)
├── .env.example          # Template for your secrets
├── start.bat             # One-click start on Windows
└── package.json
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `Δεν βρέθηκε το αρχείο .env` (no `.env` file found) | Copy `.env.example` to `.env` and fill it in |
| `Λείπουν από το .env: …` (missing from `.env`) | Fill in the values listed |
| `Used disallowed intents` | Turn on **Message Content Intent** under Developer Portal → Bot |
| The bot doesn't reply to mentions | Check that the AI is turned on in the panel, the channel is allowed, the daily limit hasn't been reached, and the bot can see the channel |
| Slash commands don't show up | Re-invite the bot with the `applications.commands` scope, and wait a minute after it starts |
| `❌ Δεν έχω δικαίωμα…` (no permission) on moderation | Move the bot's role above the target's role and give it the moderation permissions |
| Panel login: `invalid redirect_uri` | Add `http://localhost:<PANEL_PORT>/callback` under OAuth2 → Redirects |
| Panel shows *access denied* | Log in with the account that owns the application, or set `OWNER_ID` |
| MEE6 XP not found | Make the MEE6 leaderboard public |
| LFG cards don't show the game | Turn on **Presence Intent** in the Developer Portal and restart the bot. The player also needs their game activity visible in Discord |
| No LFG card when someone joins | Check that LFG is on, a card channel is selected, the voice channel is in a selected category and not ignored, and the bot can see the voice channel |
| Answers ignore the latest patch | The search quota may have run out. The bot answers without search for an hour, then tries search again |

---

## Security notes

- The admin panel listens on `127.0.0.1` only, and its OAuth redirect is fixed to `http://localhost:<port>/callback`. It is meant to be used on the computer that runs the bot.
- Panel sessions use a random secret that is generated at every start, so you have to log in again after a restart.
- The OAuth `state` parameter is checked to protect the login against CSRF.
- Keep `.env` and the `data/` folder private. `data/` contains question logs and warning history.

---

## Contributing

Issues and pull requests are welcome. If you find a bug or have an idea for a feature, [open an issue](https://github.com/zip1fero/discord-ai-bot/issues).

## License

Released under the [MIT License](LICENSE).

<div align="center">

**⭐ Star this repo if it helped your server!**

[![Star History Chart](https://api.star-history.com/svg?repos=zip1fero/discord-ai-bot&type=Date)](https://star-history.com/#zip1fero/discord-ai-bot&Date)

</div>
