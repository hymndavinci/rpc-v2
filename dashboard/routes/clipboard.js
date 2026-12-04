// Dipindah verbatim dari dashboard/commands.routes.js (#26b).

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

module.exports = (app, _ctx = {}) => {
    app.get('/api/clipboard', (req, res) => {
        const clipboardManager = require('../../commands/clipboardManager');
        res.json(clipboardManager.loadData());
    });
    
    app.post('/api/clipboard', (req, res) => {
        const clipboardManager = require('../../commands/clipboardManager');
        const { action, trigger, response } = req.body;

        if (action !== 'add' && action !== 'remove') {
            return res.status(400).json({ success: false, error: 'Invalid action' });
        }
        if (typeof trigger !== 'string' || !trigger.trim() || FORBIDDEN_KEYS.has(trigger)) {
            return res.status(400).json({ success: false, error: 'Invalid trigger' });
        }
    
        if (action === 'add') {
            if (typeof response !== 'string') {
                return res.status(400).json({ success: false, error: 'Invalid response' });
            }
            clipboardManager.addTrigger(trigger, response);
        } else if (action === 'remove') {
            clipboardManager.removeTrigger(trigger);
        }
        res.json({ success: true });
    });
};
