# Discord Voice Follower

A small Discord selfbot built with [`discord.js-selfbot-v13`](https://www.npmjs.com/package/discord.js-selfbot-v13) that watches a specific user and automatically joins their voice channel when you are not already in a call with them.

## What it does

1. Monitors a target user's voice activity.
2. If the target joins a voice channel and you are **not** in the same channel, the account joins that channel.
3. If the target leaves voice (optional), the account leaves too.
4. Runs a periodic check as a backup in case a voice event is missed.

## Warning

Using a selfbot (automating a normal Discord user account) violates [Discord's Terms of Service](https://discord.com/terms) and can get your account banned. Use this at your own risk, preferably on a secondary account.

## Setup

1. Install dependencies:

```bash
cd discord-voice-follower
npm install
```

2. Create your config file:

```bash
cp config.example.json config.json
```

3. Edit `config.json`:

```json
{
  "token": "YOUR_DISCORD_USER_TOKEN",
  "targetUserId": "123456789012345678",
  "selfMute": true,
  "selfDeaf": true,
  "leaveWhenTargetLeaves": true,
  "checkIntervalMs": 15000
}
```

You can also use environment variables instead:

```bash
cp .env.example .env
```

Then set `DISCORD_TOKEN` and `TARGET_USER_ID` in `.env`.

### Getting IDs

- **User token**: Open Discord in your browser, press `F12` → Network tab → do any action → look for a request and copy the `authorization` header value. Never share this token.
- **Target user ID**: Enable Developer Mode in Discord settings, then right-click the user → Copy User ID.

## Run

```bash
npm start
```

## Config options

| Option | Default | Description |
|--------|---------|-------------|
| `token` | — | Your Discord user account token |
| `targetUserId` | — | The user ID to follow into voice |
| `selfMute` | `true` | Join muted |
| `selfDeaf` | `true` | Join deafened |
| `leaveWhenTargetLeaves` | `true` | Leave voice when the target leaves |
| `checkIntervalMs` | `15000` | How often to re-check voice state (ms) |

## How it works

```mermaid
flowchart TD
    A[Target user voice update] --> B{Is target in a voice channel?}
    B -->|No| C{Are we in voice?}
    C -->|Yes + leaveWhenTargetLeaves| D[Leave voice]
    C -->|No| E[Wait for target to join]
    B -->|Yes| F{Are we in the same channel?}
    F -->|Yes| G[Do nothing]
    F -->|No| H[Join target's channel]
```
