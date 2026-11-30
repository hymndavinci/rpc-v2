// Helper bersama route commands (#26b) — dipindah verbatim dari
// dashboard/commands.routes.js. Dipakai rpc + scheduler.
function getRequestAccountIndex(req) {
    // Selaras home.routes: pakai req.accountIndex dari guard (sudah di-clamp)
    // agar rpc_N.json yang dibaca/ditulis selalu akun yang ditampilkan UI.
    const guarded = Number(req.accountIndex);
    if (Number.isInteger(guarded) && guarded >= 0) return guarded + 1;

    const direct = Number(req.client?.accountIndex ?? req.client?._accountIndex);
    if (Number.isInteger(direct) && direct > 0) return direct;

    const cookieIndex = Number.parseInt(req.cookies?.active_account || '0', 10);
    return (Number.isInteger(cookieIndex) && cookieIndex >= 0 ? cookieIndex : 0) + 1;
}

module.exports = { getRequestAccountIndex };
