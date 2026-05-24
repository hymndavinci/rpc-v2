const report = require('./report');
module.exports = {
  name: 'status',
  description: 'Alias for report',
  execute: report.execute
};
