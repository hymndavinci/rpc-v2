const report = require('./report');
module.exports = {
  name: 'health',
  description: 'Alias for report',
  execute: report.execute
};
