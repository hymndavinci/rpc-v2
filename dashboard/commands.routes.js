// Aggregator tipis (#26b): endpoint commands dipecah per fitur ke
// dashboard/routes/*. Mount point di dashboard/index.js tidak berubah.
// Semua path literal sehingga urutan registrasi tidak memengaruhi
// pencocokan route Express.
module.exports = (app, ctx = {}) => {
    require('./routes/rpc')(app, ctx);
    require('./routes/reaction')(app, ctx);
    require('./routes/validate')(app, ctx);
    require('./routes/ai')(app, ctx);
    require('./routes/scheduler')(app, ctx);
    require('./routes/clipboard')(app, ctx);
    require('./routes/allowed')(app, ctx);
    require('./routes/mirror')(app, ctx);
    require('./routes/welcomer')(app, ctx);
    require('./routes/recorder')(app, ctx);
};
