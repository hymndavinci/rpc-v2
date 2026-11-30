/**
 * _template.js — template command baru (lihat commands/CONTRACT.md).
 *
 * CARA PAKAI:
 *   1. Salin file ini menjadi commands/<namacommand>.js
 *   2. Ganti baris export di bawah menjadi:  module.exports = command;
 *   3. Isi name / description / execute, hapus komentar ini.
 *
 * File ini SENGAJA tidak mengekspor command (export-nya dibungkus di bawah
 * `template`) agar loader index.js mengabaikannya — jangan ubah export
 * file ini menjadi command aktif.
 */

const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');

const command = {
    // Wajib: nama command, lowercase, unik, tanpa spasi.
    name: 'contoh',
    // Opsional: alias yang juga memicu command ini.
    aliases: [],
    // Opsional: kategori untuk listing (mis. 'Music', 'Fun').
    category: 'Utility',
    // Wajib: deskripsi singkat — tampil di help/dashboard.
    description: 'Contoh command worker tipis',
    // Opsional: pola pemakaian untuk help.
    usage: 'contoh <teks>',
    // Opsional: hapus pesan pemicu setelah command jalan.
    autoDeleteInput: true,

    /**
     * @param {object} message pesan Discord pemicu
     * @param {string[]} args argumen (sudah di-split spasi, tanpa prefix/nama)
     * @param {object} client akun selfbot yang menerima pesan
     */
    async execute(message, args, client) {
        const text = args.join(' ');
        if (!text) {
            return message.channel.send(codeBlock('Usage: !contoh <teks>'));
        }

        // Pola yang dianjurkan untuk command worker: submitAndPoll menangani
        // status message + polling + error. Ganti submitXxx dengan job yang
        // sesuai (lihat utils/workerClient.js).
        await submitAndPoll(
            message,
            'CONTOH',
            (worker) => worker.submitQr(text, { size: 512 }),
            async (result, statusMsg, worker, jobId) => {
                await statusMsg.edit(codeBlock(`Selesai: ${JSON.stringify(result)}`));
                try { await worker.deleteJob(jobId); } catch {}
            }
        );
    },
};

// JANGAN diubah menjadi `module.exports = command` di file ini — lihat
// header. Salin file ini dulu, baru ubah export di salinannya.
module.exports = { template: command };
