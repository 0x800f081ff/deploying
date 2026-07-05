const fs = require('fs');
const path = require('path');
const { Client } = require('discord.js-selfbot-v13');

const CONFIG_PATH = path.join(__dirname, 'config.json');

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error('Missing config.json — copy config.example.json to config.json and fill in your values.');
    process.exit(1);
  }

  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

  if (!config.token || config.token === 'YOUR_DISCORD_USER_TOKEN') {
    console.error('Set your Discord token in config.json');
    process.exit(1);
  }

  if (!config.targetUserId || config.targetUserId === 'USER_ID_TO_FOLLOW_IN_VOICE') {
    console.error('Set targetUserId in config.json to the user you want to stay in call with.');
    process.exit(1);
  }

  return {
    token: config.token,
    targetUserId: config.targetUserId,
    guildId: config.guildId || null,
    waitChannelId: config.waitChannelId || null,
    selfMute: config.selfMute !== false,
    selfDeaf: config.selfDeaf !== false,
    leaveWhenTargetLeaves: config.leaveWhenTargetLeaves !== false,
    checkIntervalMs: config.checkIntervalMs ?? 10_000,
    reconnectDelayMs: config.reconnectDelayMs ?? 5_000,
  };
}

const cfg = loadConfig();
const client = new Client({ checkUpdate: false });

let syncing = false;
let reconnectTimer = null;

function log(...args) {
  console.log(`[${new Date().toISOString()}]`, ...args);
}

function getGuildsToScan() {
  if (cfg.guildId) {
    const guild = client.guilds.cache.get(cfg.guildId);
    return guild ? [guild] : [];
  }

  return [...client.guilds.cache.values()];
}

function getTargetVoiceChannel() {
  for (const guild of getGuildsToScan()) {
    const voiceState = guild.voiceStates.cache.get(cfg.targetUserId);
    if (voiceState?.channelId) {
      return voiceState.channel;
    }
  }

  return null;
}

function getSelfVoiceChannel() {
  for (const guild of getGuildsToScan()) {
    const voiceState = guild.voiceStates.cache.get(client.user.id);
    if (voiceState?.channelId) {
      return voiceState.channel;
    }
  }

  return null;
}

function isInCallWithTarget() {
  const targetChannel = getTargetVoiceChannel();
  const selfChannel = getSelfVoiceChannel();

  if (!targetChannel || !selfChannel) {
    return false;
  }

  return targetChannel.id === selfChannel.id;
}

async function leaveVoice() {
  const connection = client.voice.connection;
  if (connection) {
    connection.disconnect();
    log('Left voice channel.');
  }
}

async function joinVoice(channel) {
  if (!channel) {
    return false;
  }

  const current = getSelfVoiceChannel();
  if (current?.id === channel.id && client.voice.connection) {
    return true;
  }

  try {
    await client.voice.joinChannel(channel, {
      selfMute: cfg.selfMute,
      selfDeaf: cfg.selfDeaf,
      selfVideo: false,
    });
    log(`Joined voice channel: ${channel.name} (${channel.id})`);
    return true;
  } catch (error) {
    log(`Failed to join ${channel.name}: ${error.message}`);
    return false;
  }
}

async function syncVoiceState() {
  if (syncing) {
    return;
  }

  syncing = true;

  try {
    const targetChannel = getTargetVoiceChannel();
    const selfChannel = getSelfVoiceChannel();

    if (targetChannel) {
      if (!selfChannel || selfChannel.id !== targetChannel.id) {
        log(`Target is in ${targetChannel.name} — joining them.`);
        await joinVoice(targetChannel);
      }
      return;
    }

    if (cfg.waitChannelId) {
      const waitChannel = client.channels.cache.get(cfg.waitChannelId);
      if (waitChannel && (!selfChannel || selfChannel.id !== waitChannel.id)) {
        log(`Target not in voice yet — waiting in ${waitChannel.name}.`);
        await joinVoice(waitChannel);
      } else if (!waitChannel) {
        log(`waitChannelId ${cfg.waitChannelId} not found in cache.`);
      }
      return;
    }

    if (cfg.leaveWhenTargetLeaves && selfChannel) {
      log('Target left voice and no wait channel configured — leaving.');
      await leaveVoice();
    }
  } finally {
    syncing = false;
  }
}

function scheduleReconnect() {
  if (reconnectTimer) {
    return;
  }

  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;

    const targetChannel = getTargetVoiceChannel();
    const waitChannel = cfg.waitChannelId ? client.channels.cache.get(cfg.waitChannelId) : null;
    const shouldBeInVoice = targetChannel || waitChannel;

    if (shouldBeInVoice && !getSelfVoiceChannel()) {
      log('Voice connection dropped — reconnecting...');
      await syncVoiceState();
    }
  }, cfg.reconnectDelayMs);
}

client.on('ready', async () => {
  log(`${client.user.tag} is online.`);
  log(`Watching for user ${cfg.targetUserId} in voice.`);

  await syncVoiceState();
  setInterval(syncVoiceState, cfg.checkIntervalMs);
});

client.on('voiceStateUpdate', async (oldState, newState) => {
  const relevantIds = new Set([cfg.targetUserId, client.user.id]);
  if (!relevantIds.has(newState.id) && !relevantIds.has(oldState.id)) {
    return;
  }

  if (cfg.guildId && newState.guild?.id !== cfg.guildId && oldState.guild?.id !== cfg.guildId) {
    return;
  }

  const targetJoined = newState.id === cfg.targetUserId && newState.channelId;
  const targetLeft = oldState.id === cfg.targetUserId && !newState.channelId;
  const selfChanged = newState.id === client.user.id;

  if (targetJoined) {
    log(`Target joined ${newState.channel?.name ?? 'a voice channel'}.`);
  } else if (targetLeft) {
    log('Target left voice.');
  } else if (selfChanged && !newState.channelId) {
    log('Disconnected from voice — will try to rejoin if needed.');
    scheduleReconnect();
  }

  await syncVoiceState();
});

client.on('error', (error) => {
  log('Client error:', error.message);
});

process.on('unhandledRejection', (error) => {
  log('Unhandled rejection:', error);
});

client.login(cfg.token);
