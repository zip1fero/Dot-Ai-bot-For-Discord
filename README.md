# Discord AI Bot (Gemini) + Admin Panel

## Ρύθμιση (μία φορά)

### 1. Discord app
1. Πήγαινε στο https://discord.com/developers/applications → **New Application**.
2. **Bot** → **Reset Token** → αντέγραψε το token.
   Στο ίδιο σημείο ενεργοποίησε το **Message Content Intent** και πάτα Save.
3. **OAuth2** → αντέγραψε το **Client ID** και το **Client Secret**.
   Στα **Redirects** πρόσθεσε ακριβώς: `http://localhost:3000/callback` → Save.
4. **OAuth2 → URL Generator**: τσέκαρε `bot` και `applications.commands`.
   Στα permissions τσέκαρε: View Channels, Send Messages, Read Message History, Embed Links,
   και για moderation: Moderate Members, Kick Members, Ban Members, Manage Messages, Manage Channels.
   Άνοιξε το link που βγαίνει και πρόσθεσε το bot στον server σου.

### 2. Κλειδί Gemini
https://aistudio.google.com/apikey → **Create API key**.

### 3. Το αρχείο `.env`
Αντέγραψε το `.env.example` σε `.env` και βάλε τις τιμές από τα βήματα 1–2.
Το User ID σου **δεν** χρειάζεται: το bot βρίσκει μόνο του ότι είσαι ο owner.

## Εκκίνηση
Διπλό κλικ στο **`start.bat`**. Ανοίγει και το admin panel στο http://localhost:3000.
Όσο είναι ανοιχτό το μαύρο παράθυρο, το bot είναι online.

## Χρήση στο Discord
- `@Bot ερώτηση`: απαντάει σε ό,τι ρωτήσεις
- `@Bot πόσα xp έχει ο @φίλος;` / `@Bot ποιος είναι πρώτος σε level;`
- `/ask`, `/character`, `/build`, `/xp`, `/reset`, `/help`, `/panel`

## XP από άλλα bots
- **MEE6**: στο dashboard του MEE6 το leaderboard πρέπει να είναι **public**.
- **Arcane, Tatsu, Amari, Lurkr κ.ά.**: το bot διαβάζει τα μηνύματα level-up που στέλνουν
  και κρατάει το τελευταίο level κάθε χρήστη. Ξεκινάει να μετράει από τη στιγμή που μπαίνει το bot.
  Γι' αυτό το bot πρέπει να βλέπει το κανάλι όπου στέλνονται τα level-ups.

## Moderation
- `/warn`, `/warnings`, `/clearwarns`: προειδοποιήσεις (κάθε 3 = αυτόματο timeout, ρυθμίζεται)
- `/timeout`, `/untimeout`, `/kick`, `/ban`, `/unban`
- `/purge`, `/slowmode`, `/lock`, `/unlock`
- Τα commands φαίνονται μόνο σε όσους έχουν το αντίστοιχο δικαίωμα στον server.
- **Automod**: σβήνει απαγορευμένες λέξεις, invites, spam και μαζικά mentions. Ρυθμίζεται από το panel → 🛡️ Moderation.
- **Σημαντικό:** στο Server Settings → Roles, ο ρόλος του bot πρέπει να είναι **πάνω** από τους ρόλους των μελών
  που θα κάνει timeout/kick/ban.

## Εντολές moderation με tag
Οι moderators μπορούν να γράφουν στο bot σε φυσική γλώσσα, π.χ.:
- `@Bot κάνε kick τον @Νίκο γιατί κάνει spam`
- `@Bot suppress τον @Γιώργο στο voice` / `@Bot πέτα τον @Γιώργο στο AFK`
- `@Bot mute τον @Νίκο για μισή ώρα και δώσε στον @Μαρία τον ρόλο VIP`
- `@Bot σβήσε τα τελευταία 20 μηνύματα`

Ασφάλεια: εκτελείται μόνο αν αυτός που ζητάει έχει το αντίστοιχο δικαίωμα στο Discord,
μόνο σε χρήστες που κάνει mention (ή reply), και για kick/ban ζητάει επιβεβαίωση με κουμπί.
Για όλα αυτά το bot χρειάζεται επιπλέον τα δικαιώματα: Mute Members, Deafen Members, Move Members,
Manage Roles, Manage Nicknames.
