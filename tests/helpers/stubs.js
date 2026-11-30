/**
 * tests/helpers/stubs.js — stub modul eksternal yang belum terinstall.
 *
 * Suite test harus bisa jalan TANPA `npm install` (di repo ini node_modules
 * sering tidak ada; CI yang menginstall). Helper ini menambal Module._load:
 * bila sebuah bare specifier (mis. 'undici', 'discord.js-selfbot-v13')
 * TIDAK bisa di-resolve, require mengembalikan stub Proxy universal
 * (callable, constructible, semua properti mengembalikan stub yang sama)
 * alih-alih throw MODULE_NOT_FOUND.
 *
 * Bila modulnya ADA (mis. di CI setelah `npm ci`), modul asli dipakai —
 * stub hanya fallback, bukan pengganti.
 *
 * Hanya bare specifier yang di-stub; require relatif ('./...', '../...'),
 * absolut, dan builtin ('node:...') tidak pernah disentuh.
 */
'use strict';

const Module = require('node:module');

const RELATIVE_OR_BUILTIN = /^(node:|\.{1,2}\/|[A-Za-z]:[\\/]|\/)/;
const stubCache = new Map();

function createStub() {
    const target = function stubFunction() { return stub; };
    const stub = new Proxy(target, {
        get(_t, prop) {
            // Jangan terlihat seperti Promise/iterable agar `await stub`
            // dan spread tidak berperilaku aneh.
            if (prop === 'then' || prop === Symbol.iterator) return undefined;
            if (prop === Symbol.toPrimitive) return () => '';
            return stub;
        },
        apply() { return stub; },
        construct() { return stub; },
        // Teruskan set/defineProperty/delete ke target (dengan receiver) —
        // trap yang hanya `return true` akan MENELAN assignment lewat rantai
        // prototype (mis. class yang extends stub: `obj.prop = x` pada
        // instance-nya gagal diam-diam karena set trap stub mengklaim sukses).
        set(t, prop, value, receiver) { return Reflect.set(t, prop, value, receiver); },
        defineProperty(t, prop, desc) { return Reflect.defineProperty(t, prop, desc); },
        deleteProperty(t, prop) { return Reflect.deleteProperty(t, prop); },
    });
    return stub;
}

function stubFor(request) {
    if (!stubCache.has(request)) stubCache.set(request, createStub());
    return stubCache.get(request);
}

if (!Module._load.__hymnStubPatched) {
    const originalLoad = Module._load;
    function patchedLoad(request, parent, isMain) {
        if (typeof request === 'string' && !RELATIVE_OR_BUILTIN.test(request)) {
            try {
                require.resolve(request, parent ? { paths: [parent.path] } : undefined);
            } catch {
                return stubFor(request);
            }
        }
        return originalLoad.call(this, request, parent, isMain);
    }
    patchedLoad.__hymnStubPatched = true;
    Module._load = patchedLoad;
}

module.exports = { stubFor, createStub };
