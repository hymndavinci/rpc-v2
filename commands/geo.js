const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = {
  name: 'geo',
  description: 'IP/domain geolocation lookup',
  async execute(message, args) {
    const target = args[0];
    if (!target) return message.channel.send(codeBlock('Usage: !geo <ip|domain>'));
    if (message.deletable) message.delete().catch(() => {});
    await submitAndPoll(message, 'GEO',
      worker => worker.submitIplookup(target),
      async (r, msg, worker, jobId) => {
        let out = `╭─[ GEO LOOKUP ]───────────────────\n\nTarget   : ${r.query}\nIP       : ${r.ip}\nCountry  : ${r.country} (${r.countryCode})\nRegion   : ${r.region}\nCity     : ${r.city}\nISP      : ${r.isp}\nOrg      : ${r.org}\nAS       : ${r.as}\nTimezone : ${r.timezone}\nLat/Lon  : ${r.lat}, ${r.lon}\n\n╰──────────────────────────────────`;
        await msg.edit(codeBlock(out));
        try { await worker.deleteJob(jobId); } catch {}
      });
  }
};
