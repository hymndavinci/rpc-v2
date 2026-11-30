module.exports = function registerDisabledRoutes(app) {
    app.use('/api/bio-updater', (req, res) => {
        res.status(410).json({
            success: false,
            disabled: true,
            error: 'Bio Updater removed to prevent token invalidation.',
        });
    });
};
