module.exports = function registerDisabledRoutes(app) {
    app.get('/bio-updater', (req, res) => {
        res.redirect('/commands');
    });

    app.use('/api/bio-updater', (req, res) => {
        res.status(410).json({
            success: false,
            disabled: true,
            error: 'Bio Updater removed to prevent token invalidation.',
        });
    });
};
