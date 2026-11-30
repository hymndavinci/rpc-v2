const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('../utils/atomicJson');
const { manager: streamBadgeManager } = require('../streaming/manager');

const favsFile = path.join(__dirname, '../data/playlists.json');

function loadFavs() {
    if (!fs.existsSync(favsFile)) {
        atomicWriteJson(favsFile, { fav: [] }, 2);
        return { fav: [] };
    }
    try {
        const data = JSON.parse(fs.readFileSync(favsFile, 'utf8'));
        if (!data || typeof data !== 'object') return { fav: [] };
        if (!data.fav) {
            data.fav = [];
            saveFavs(data);
        }
        return data;
    } catch (e) {
        return { fav: [] };
    }
}

function saveFavs(data) {
    atomicWriteJson(favsFile, data, 2);
}

module.exports = {
    name: 'fav',
    aliases: ['favorite', 'favourite'],
    category: 'Music',
    description: 'Manage favorites: `fav`, `fav list`, `fav remove`, `fav load`',
    usage: 'fav [list|remove|load]',
    async execute(message, args, client) {
        const data = loadFavs();
        const action = args[0] ? args[0].toLowerCase() : 'add';

        try {
            switch (action) {
                case 'add': {
                    if (!message.guild) return message.reply('Command ini hanya bisa dipakai di server.');
                    const queue = client.queueManager.get(message.guild.id);
                    if (!queue || !queue.nowPlaying) {
                        return message.channel.send('No music is currently playing to add to favorites!');
                    }

                    const track = queue.nowPlaying;
                    const exists = data.fav.find(s => s.uri === track.info.uri);

                    if (exists) {
                        return message.channel.send(`**${track.info.title}** is already in your favorites!`);
                    }

                    data.fav.push({
                        title: track.info.title,
                        uri: track.info.uri,
                        author: track.info.author
                    });
                    saveFavs(data);

                    message.channel.send(`❤️ Added **${track.info.title}** to favorites!`);
                    break;
                }

                case 'list':
                    if (data.fav.length === 0) {
                        return message.channel.send('Your favorite list is empty.');
                    }

                    let listMsg = '```\n╭─[ FAVORITES ]─╮\n\n';
                    data.fav.forEach((song, i) => {
                        listMsg += `  ${i + 1}. ${song.title}\n`;
                    });
                    listMsg += '\n╰───────────────╯\n```';
                    message.channel.send(listMsg);
                    break;

                case 'remove':
                    if (data.fav.length === 0) {
                        return message.channel.send('Your favorite list is already empty.');
                    }

                    let rmList = '```\n╭─[ FAVORITES TO REMOVE ]─╮\n\n';
                    data.fav.forEach((song, i) => {
                        rmList += `  ${i + 1}. ${song.title}\n`;
                    });
                    rmList += '\n╰─────────────────────────╯\n```';
                    await message.channel.send(rmList);
                    await message.channel.send('send the song number in chat which you want to remove.');

                    const filter = m => !m.author.bot && m.author.id === message.author.id && !isNaN(m.content);
                    const collector = message.channel.createMessageCollector({ filter, time: 30000, max: 1 });

                    collector.on('collect', m => {
                        const currentData = loadFavs();
                        const index = parseInt(m.content) - 1;
                        if (index < 0 || index >= currentData.fav.length) {
                            return message.channel.send('Invalid number. Please enter a number from the list above.');
                        }

                        const removed = currentData.fav.splice(index, 1);
                        saveFavs(currentData);
                        message.channel.send(`Removed **${removed[0].title}** from favorites.`);
                    });

                    collector.on('end', collected => {
                        if (collected.size === 0) {
                            message.channel.send('Timed out. No song removed.');
                        }
                    });
                    break;

                case 'load':
                case 'play':
                    if (!message.guild) return message.reply('Command ini hanya bisa dipakai di server.');
                    if (!client.lavalink) return message.reply('Lavalink tidak aktif.');

                    if (data.fav.length === 0) {
                        return message.channel.send('Your favorite list is empty.');
                    }

                    const vc = message.member?.voice?.channel;
                    if (!vc) return message.channel.send('```You need to be in a voice channel```');

                    if (message.deletable) message.delete().catch(() => { });

                    try {
                        const streamStatus = streamBadgeManager.getStatus(client.accountIndex || 1, client);
                        if (streamStatus && streamStatus.isRunning) {
                            await streamBadgeManager.stop(client.accountIndex || 1, { silent: true }).catch(() => {});
                        }

                        let voiceState = client.lavalinkVoiceStates?.[message.guild.id];
                        if (!voiceState || !voiceState.token || !voiceState.sessionId || !voiceState.endpoint) {
                            const shard = (client.ws.shards && client.ws.shards.size > 0)
                                ? client.ws.shards.get(message.guild.shardId || 0)
                                : client.ws;

                            shard.send({
                                op: 4,
                                d: {
                                    guild_id: vc.guild.id,
                                    channel_id: vc.id,
                                    self_mute: false,
                                    self_deaf: false
                                }
                            });

                            let waited = 0;
                            while (waited < 5000) {
                                await new Promise(resolve => setTimeout(resolve, 200));
                                waited += 200;
                                const vs = client.lavalinkVoiceStates?.[message.guild.id];
                                if (vs && vs.token && vs.sessionId && vs.endpoint) break;
                            }
                            voiceState = client.lavalinkVoiceStates?.[message.guild.id];
                        }

                        let loadQueue = client.queueManager.get(message.guild.id);
                        if (!loadQueue) {
                            loadQueue = client.queueManager.create(message.guild.id);
                        }

                        if (!voiceState || !voiceState.token || !voiceState.sessionId || !voiceState.endpoint) {
                            return message.channel.send('```Bot not connected to voice```');
                        }

                        let added = 0;
                        const loadingMsg = await message.channel.send(`\`\`\`Loading ${data.fav.length} favorite tracks...\`\`\``);

                        const maxLoad = parseInt(process.env.MUSIC_MAX_QUEUE_SIZE || '50', 10);
                        for (const song of data.fav.slice(0, maxLoad)) {
                            try {
                                const lRes = await client.lavalink.loadTracks(song.uri);
                                let trackToLoad;

                                if (lRes.loadType === 'track') trackToLoad = lRes.data;
                                else if (lRes.loadType === 'playlist') trackToLoad = lRes.data.tracks[0];
                                else if (lRes.loadType === 'search') trackToLoad = lRes.data[0];

                                if (trackToLoad) {
                                    client.queueManager.addSong(message.guild.id, trackToLoad);
                                    added++;
                                }
                            } catch (e) {
                                console.error('Error loading fav track:', e);
                            }
                        }

                        if (added > 0 && !loadQueue.nowPlaying) {
                            const nextSong = client.queueManager.getNext(message.guild.id);
                            if (nextSong) {
                                loadQueue.nowPlaying = nextSong;
                                await client.lavalink.updatePlayer(message.guild.id, nextSong, voiceState, {
                                    volume: loadQueue.volume,
                                    filters: loadQueue.filters
                                });
                                loadQueue.textChannel = message.channel;
                            }
                        }

                        if (loadQueue && loadQueue.autoplay && loadQueue.songs.length < 5) {
                            await client.queueManager.fillAutoplayQueue(client, message.guild.id);
                        }

                        if (loadingMsg.deletable) loadingMsg.delete().catch(() => { });
                        message.channel.send(`\`\`\`loaded ${added} favorite tracks into the queue!\`\`\``);

                    } catch (err) {
                        console.error('Load Error:', err);
                        message.channel.send(`\`\`\`Error loading favs\`\`\``);
                    }
                    break;

                default:
                    message.channel.send('Use `!fav` (adds playing song), `!fav list`, `!fav remove`, or `!fav load`.');
                    break;
            }
        } catch (error) {
            console.error('Fav Error:', error);
            message.channel.send('```Error processing favorites command```');
        }
    }
};
