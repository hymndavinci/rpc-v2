module.exports = {
  name: 'webcard',
  aliases: [],
  description: 'Disabled webcard command',
  async execute(message) {
    return message.channel.send('```webcard lagi dimatiin. Pakai ss <url> aja.```');
  },
};
