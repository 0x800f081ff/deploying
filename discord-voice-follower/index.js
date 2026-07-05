const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config();
const { Client } = require('discord.js-selfbot-v13');

const CONFIG_PATH = path.join(__dirname, 'config.json');

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error('Missing config.json. Copy config.example.json to config.json and fill in your values.');
    process.exit(1);
  }

  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

  const token = process.env.DISCORD_TOKEN || config.token;
  const targetUserId = process.env.TARGET_USER_ID || config.targetUserId;

  if (!token || token === 'YOUR_DISCORD_USER_TOKEN') {
    console.error('Set your Discord token in config.json or DISCORD_TOKEN in .env');
    process.exit(1);
  }

  if (!targetUserId || targetUserId === 'TARGET_USER_ID_HERE') {
    console.error('Set the target user ID in config.json or TARGET_USER_ID in .env');
    process.exit(1);
  }

  return {
    token,
    targetUserId,
    selfMute: config.selfMute ?? true,
    selfDeaf: config.selfDeaf ?? true,
    leaveWhenTargetLeaves: config.leaveWhenTargetLeaves ?? true,
    checkIntervalMs: config.checkIntervalMs ?? 15000,
  };
}

const config = loadConfig();

const client = new Client({
  checkUpdate: false,
});

let isJoining = false;
let checkTimer = null;

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

function getTargetVoiceState() {
  const cached = client.users.cache.get(config.targetUserId)?.voice;
  if (cached?.channelId) return cached;

  for (const guild of client.guilds.cache.values()) {
    const voiceState = guild.voiceStates.cache.get(config.targetUserId);
    if (voiceState?.channelId) return voiceState;
  }

  return client.voiceStates.cache.get(config.targetUserId) ?? null;
}

function getSelfVoiceChannelId() {
  const connection = client.voice.connection;
  if (connection?.channel?.id) return connection.channel.id;

  const selfState = client.user?.voice;
  return selfState?.channelId ?? null;
}

function isInCallWithTarget() {
  const targetState = getTargetVoiceState();
  const selfChannelId = getSelfVoiceChannelId();

  if (!targetState?.channelId) return false;
  return selfChannelId === targetState.channelId;
}

async function leaveVoice() {
  const connection = client.voice.connection;
  if (!connection) return;

  log('Leaving voice channel...');
  connection.disconnect();
}

async function joinTargetChannel() {
  if (isJoining) return;

  const targetState = getTargetVoiceState();
  if (!targetState?.channelId) return;

  const targetChannel = targetState.channel;
  if (!targetChannel) {
    log(`Target is in channel ${targetState.channelId}, but it is not cached yet.`);
    return;
  }

  if (isInCallWithTarget()) {
    return;
  }

  isJoining = true;

  try {
    log(`Joining ${targetChannel.name || targetChannel.id} to be in call with target user...`);
    await client.voice.joinChannel(targetChannel, {
      selfMute: config.selfMute,
      selfDeaf: config.selfDeaf,
    });
    log(`Now in call with target user in ${targetChannel.name || targetChannel.id}.`);
  } catch (error) {
    log(`Failed to join voice channel: ${error.message}`);
  } finally {
    isJoining = false;
  }
}

async function syncVoiceState(reason) {
  const targetState = getTargetVoiceState();
  const targetChannelId = targetState?.channelId ?? null;
  const selfChannelId = getSelfVoiceChannelId();

  if (!targetChannelId) {
    if (config.leaveWhenTargetLeaves && selfChannelId) {
      log(`Target is not in a call (${reason}). Leaving voice.`);
      await leaveVoice();
    } else if (!selfChannelId) {
      log(`Target is not in a call (${reason}). Waiting for them to join...`);
    }
    return;
  }

  if (selfChannelId === targetChannelId) {
    return;
  }

  log(`Not in call with target (${reason}). Joining their channel...`);
  await joinTargetChannel();
}

function startPeriodicCheck() {
  if (checkTimer) clearInterval(checkTimer);

  checkTimer = setInterval(() => {
    syncVoiceState('periodic check').catch(error => {
      log(`Periodic check error: ${error.message}`);
    });
  }, config.checkIntervalMs);
}

client.on('ready', async () => {
  log(`Logged in as ${client.user.tag}`);
  log(`Watching user ID: ${config.targetUserId}`);
  log('Bot will join voice when the target user is in a call and you are not with them.');

  await syncVoiceState('startup');
  startPeriodicCheck();
});

client.on('voiceStateUpdate', (oldState, newState) => {
  const userId = newState.id || newState.user?.id || oldState.id || oldState.user?.id;
  if (userId !== config.targetUserId && userId !== client.user.id) return;

  const label = userId === config.targetUserId ? 'target user' : 'self';

  if (!oldState.channelId && newState.channelId) {
    log(`${label} joined voice channel ${newState.channel?.name || newState.channelId}`);
  } else if (oldState.channelId && !newState.channelId) {
    log(`${label} left voice channel ${oldState.channel?.name || oldState.channelId}`);
  } else if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
    log(`${label} moved to ${newState.channel?.name || newState.channelId}`);
  }

  syncVoiceState('voice state update').catch(error => {
    log(`Voice sync error: ${error.message}`);
  });
});

client.on('error', error => {
  log(`Client error: ${error.message}`);
});

process.on('SIGINT', () => {
  log('Shutting down...');
  if (checkTimer) clearInterval(checkTimer);
  client.destroy();
  process.exit(0);
});

client.login(config.token);
