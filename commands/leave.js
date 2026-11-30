/**
 * leave.js — alias dari `left` (#18).
 * MUSIC_COMMANDS di index.js mencantumkan `leave`, tapi tidak ada file
 * command-nya — command ini melengkapi itu dengan mendelegasikan penuh ke
 * left.js (perilaku identik, satu sumber kebenaran tetap di left.js).
 */
const left = require('./left');

module.exports = {
    name: 'leave',
    category: 'Music',
    description: 'Leave the voice channel and stop music (alias of left)',
    execute: left.execute,
};
