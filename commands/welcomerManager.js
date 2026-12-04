const fs = require('fs');
const path = require('path');
const { getStore } = require('../utils/jsonStore');

const dataFile = path.join(__dirname, '../data/welcomer.json');

// Cache in-memory + debounce flush via jsonStore (#21).
// normalize menjamin welcomeSetups selalu ada (menggantikan self-heal lama
// yang menulis file di dalam loadData).
const store = getStore(dataFile, {
    defaultValue: () => ({ welcomeSetups: {} }),
    indent: 2,
    normalize: (data) => {
        if (!data || typeof data !== 'object') return { welcomeSetups: {} };
        if (!data.welcomeSetups || typeof data.welcomeSetups !== 'object') data.welcomeSetups = {};
        return data;
    },
});

function loadData() {
    return store.get();
}

function saveData(data) {
    store.set(data);
}

function addSetup(guildId, channelId, template, background, textcolor, welcomeType = 'card', textMessage, cardMessage) {
    const data = loadData();
    data.welcomeSetups[guildId] = { channelId, template, background, textcolor, welcomeType, textMessage, cardMessage };
    saveData(data);
}

function removeSetup(guildId) {
    const data = loadData();
    if (data.welcomeSetups[guildId]) {
        delete data.welcomeSetups[guildId];
        saveData(data);
    }
}

function getSetup(guildId) {
    const data = loadData();
    return data.welcomeSetups[guildId];
}

// Render kartu welcome (canvas 1024x450) — dipindah verbatim dari handler
// guildMemberAdd di index.js (#26). Mengembalikan Buffer PNG; pengiriman ke
// channel tetap dilakukan pemanggil. Background: data/welcome.{png,jpg,jpeg,
// webp} bila ada, fallback dashboard/public/welcome.jpg.
async function renderWelcomeCard(member, setup) {
    const { createCanvas, loadImage } = require('canvas');

    const dataDir = path.join(__dirname, '../data');
    const extList = ['.png', '.jpg', '.jpeg', '.webp'];
    let bgPath = path.join(__dirname, '../dashboard', 'public', 'welcome.jpg');

    for (const ext of extList) {
        const checkPath = path.join(dataDir, `welcome${ext}`);

        if (fs.existsSync(checkPath)) {
            bgPath = checkPath;
            break;
        }
    }

    const canvas = createCanvas(1024, 450);
    const ctx = canvas.getContext('2d');

    const background = await loadImage(bgPath);
    ctx.drawImage(background, 0, 0, canvas.width, canvas.height);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cleanGuild = member.guild.name.replace(/[^\p{ASCII}]/gu, '').trim() || 'Server';
    let cleanUser = member.user.username.replace(/[^\p{ASCII}]/gu, '').trim() || 'User';

    if (member.user.discriminator && member.user.discriminator !== '0') {
        cleanUser += `#${member.user.discriminator}`;
    }

    let userColor = setup.textcolor || '#ffffff';
    if (/^[0-9A-Fa-f]{6}$/.test(userColor)) userColor = '#' + userColor;

    ctx.textAlign = 'center';

    const lines = (setup.cardMessage || 'WELCOME TO {server}\n{user}\nMember #{count}').split('\n');
    let startY = 290;

    lines.forEach((line) => {
        let parsedLine = line
            .replace(/{server}/gi, cleanGuild)
            .replace(/{user}/gi, cleanUser)
            .replace(/{count}/gi, member.guild.memberCount.toString());

        if (line.toLowerCase().includes('{user}')) {
            ctx.font = 'bold 50px Arial';
            ctx.fillStyle = userColor;
            startY += 10;
        } else {
            ctx.font = 'bold 36px Arial';
            ctx.fillStyle = '#ffffff';
        }

        ctx.fillText(parsedLine, canvas.width / 2, startY);
        startY += 45;
    });

    const userAvatar = member.user.displayAvatarURL({
        format: 'png',
        size: 256
    }) || 'https://cdn.discordapp.com/embed/avatars/0.png';

    const avatar = await loadImage(userAvatar);

    const arcX = canvas.width / 2;
    const arcY = 140;
    const arcRadius = 90;

    ctx.save();
    ctx.beginPath();
    ctx.arc(arcX, arcY, arcRadius, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, arcX - arcRadius, arcY - arcRadius, arcRadius * 2, arcRadius * 2);
    ctx.restore();

    ctx.beginPath();
    ctx.arc(arcX, arcY, arcRadius, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.lineWidth = 8;
    ctx.strokeStyle = userColor;
    ctx.stroke();

    return canvas.toBuffer('image/png');
}

module.exports = { loadData, saveData, addSetup, removeSetup, getSetup, renderWelcomeCard };
