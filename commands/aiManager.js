// Facade tipis (#26c): logika aiManager dipecah per tanggung jawab ke
// commands/ai/* (discovery, client, config, history, models, breaker,
// generate, handler). Export di sini SAMA PERSIS seperti sebelumnya —
// pemakai (index.js, commands/ai.js, dashboard/routes/ai.js) tidak berubah.
const { loadData, saveData } = require('./ai/config');
const { addHistory } = require('./ai/history');
const { generateReply } = require('./ai/generate');
const { initialize } = require('./ai/handler');

module.exports = {
    loadData,
    saveData,
    initialize,
    generateReply,
    addHistory
};
