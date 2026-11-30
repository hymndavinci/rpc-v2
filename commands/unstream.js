'use strict';

const { manager } = require('../streaming/manager');

module.exports = {
    name: 'unstream',
    aliases: ['stopstream', 'streamstop'],
    category: 'Music',
    description: 'Stop active Go Live stream and leave voice channel',
    usage: 'unstream',
    async execute(message, args, client) {
        const accountIndex = (client && client.accountIndex) || 1;
        try {
            await manager.stop(accountIndex);
            return message.reply('Go Live stream stopped and disconnected from voice channel.');
        } catch (err) {
            return message.reply(`Failed to stop Go Live stream: ${err.message || err}`);
        }
    },
};
