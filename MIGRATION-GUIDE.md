# Hymn+ HeroUI Migration Guide — untuk subagent Fase 1–4

> Baca file ini sampai habis sebelum menyentuh kode. Semua API HeroUI di sini
> sudah diverifikasi dari paket `@heroui/react@3.2.7` / `@heroui/styles@3.2.7`
> yang terinstal — JANGAN mengandalkan pengetahuan HeroUI v2.

## 0. Konteks

- Repo kerja: `~/workspace/hymnplus-review/web/` (Vite 8 + React 19 + TS + Tailwind 4).
- **HANYA ubah file di dalam partisimu** (lihat §6). Jangan sentuh backend
  (`dashboard/`, `commands/`, `worker/`, `index.js`), jangan baca `.env`,
  jangan jalankan perintah git, jangan install/hapus dependency.
- **JANGAN ubah**: `src/components/ui/*` (adapter sudah selesai),
  `src/index.css`, `src/main.tsx`, `package.json`, `vite.config.*`.
- Build saat ini LOLOS (`npm run build` ✓ 3.47s, `npm run lint` 0 errors /
  29 warnings = baseline). Tugasmu: migrasi + redesign sambil **menjaga build
  tetap lolos**. Di akhir kerjamu, jalankan `npm run build` dan
  `npm run lint` dan laporkan hasilnya. (Jika build gagal karena subagent lain
  sedang build bersamaan, tunggu sebentar lalu ulangi sekali.)

## 1. Yang sudah selesai (koordinator)

- **Adapter `ui/*`**: 19 file `src/components/ui/*.tsx` sudah ditulis ulang
  dengan HeroUI di dalamnya, API shadcn dipertahankan. File fitur yang memakai
  `Button`, `Card`, `Input`, `Select`, `Dialog`, `AlertDialog`, `Tabs`,
  `Switch`, `Slider`, `Progress`, `Avatar`, `Badge`, `Alert`, `Separator`,
  `Skeleton`, `Label`, `Textarea`, `Form*`, `ScrollArea` **tidak perlu diubah**
  — mereka sudah memakai HeroUI lewat adapter.
- **Toast**: Sonner sudah diganti HeroUI Toast di semua 35 file
  (`toast.success/danger/info/warning` dari `@heroui/react`). `ui/sonner.tsx`
  sudah dihapus. Jangan import `sonner` lagi.
- **Token CSS** (`src/index.css`): satu set token bersama, semantik HeroUI
  menang untuk nama yang sama. Identitas mauve/lavender dipertahankan.
- **Radius**: `.card`/`.alert`/dialog HeroUI (24px) sudah diturunkan ke
  `var(--radius-xl)` (12px) via override di index.css. Avatar sudah bulat
  penuh. Jangan override lagi.

## 2. Token & class — cheat sheet

| Dulu (shadcn) | Sekarang (HeroUI) | Catatan |
|---|---|---|
| `bg-muted` | `bg-default` | Sudah di-replace global. Jangan pakai `bg-muted` lagi. |
| `bg-accent` | `bg-accent-soft` | `bg-accent` sekarang = mauve vivid (untuk tombol/fokus). |
| `text-muted-foreground` | tetap boleh, atau `text-muted` | Keduanya ada; `text-muted` = warna teks sekunder HeroUI. |
| `bg-card` / `bg-popover` | tetap, atau `bg-surface` / `bg-overlay` | `surface` = card, `overlay` = popover/dialog. |
| `border-border` | tetap, atau `border-separator` | `separator` sedikit lebih lembut. |
| `bg-primary` / `text-primary-foreground` | tetap | Token dipertahankan. |
| `bg-destructive` | `bg-danger` (atau `bg-danger-soft` untuk wash) | Keduanya ada. |

- Warna status: `text-success`, `bg-success-soft`, `text-warning`,
  `bg-warning-soft`, `text-danger`, `bg-danger-soft`.
- `font-heading` tersedia (Geist). `font-mono` = JetBrains Mono.

## 3. Selera desain Bintang (WAJIB)

- **Clean, dense, structured, technical, modern.** Dashboard harus terasa
  seperti tools teknis, bukan landing page.
- **DILARANG**: `backdrop-blur` / `backdrop-filter` (hapus yang masih ada),
  animated background, gradient dekoratif, efek visual yang hanya noise.
  Backdrop modal/drawer: pakai variant `opaque` (default), JANGAN `blur`.
- Tetap pertahankan identitas mauve/lavender. Warna cerah boleh untuk aksen
  fungsional (status, CTA utama).
- "Menarik" = hierarki lebih jelas, spacing konsisten, grouping yang masuk
  akal, empty state yang bagus — BUKAN dekorasi.
- Jangan ubah fungsi/fitur, endpoint API, atau bentuk data. Hanya tampilan
  dan komponen.

## 4. HeroUI v3 — API yang akan kamu pakai

Import dari `@heroui/react`. Tidak ada provider. Semua komponen compound.

### 4.1 Table (WAJIB — `ui/table.tsx` akan dihapus setelah semua termigrasi)

```tsx
import { Table } from '@heroui/react'

<Table>
  <Table.ScrollContainer>
    <Table.Content aria-label="Daftar backup" selectionMode="none">
      <Table.Header>
        <Table.Column>Nama</Table.Column>
        <Table.Column allowsSorting>Ukuran</Table.Column>
      </Table.Header>
      <Table.Body items={rows} renderEmptyState={() => <EmptyState ... />}>
        {(row) => (
          <Table.Row id={row.id}>
            <Table.Cell>{row.name}</Table.Cell>
            <Table.Cell>{row.size}</Table.Cell>
          </Table.Row>
        )}
      </Table.Body>
    </Table.Content>
  </Table.ScrollContainer>
  <Table.Footer>{/* opsional: pagination / ringkasan */}</Table.Footer>
</Table>
```

- `Table` root TIDAK punya props `selectionMode` — itu milik `Table.Content`.
- `Table.Content` props: `aria-label` (wajib), `selectionMode`
  (`"none" | "single" | "multiple"`), `sortDescriptor`, `onSortChange`.
- Sorting: kolom dengan `allowsSorting` + `Table.SortableColumnHeader`
  (atau `Table.Column` biasa + kelola `sortDescriptor` sendiri). Kalau tabel
  lama tidak punya sorting, jangan tambahkan — migrasi 1:1 saja.
- `Table.Body` bisa pakai `items` + render function (di atas) ATAU children
  `<Table.Row>` langsung. `Table.Row` butuh `id` (key stabil).
- `Table.Cell` menerima children apa pun (Badge/Chip, Button, teks).
- Empty state: `renderEmptyState` di Body, atau render kondisional di luar
  Table seperti kode lama. Keduanya boleh.
- Variant: `variant="primary"` (default) atau `"secondary"`.
- Bungkus tabel lama yang ada di dalam `div` dengan border/rounded: HeroUI
  Table sudah punya border+radius sendiri — hapus wrapper `rounded-lg border`
  yang membungkus `<Table>` lama (akan dobel), kecuali wrapper itu juga
  menampung elemen lain (toolbar, pagination).

### 4.2 Dropdown (pengganti DropdownMenu)

```tsx
import { Dropdown } from '@heroui/react'

<Dropdown>
  <Dropdown.Trigger>
    <Button variant="ghost" size="icon-sm"><MoreIcon /></Button>
  </Dropdown.Trigger>
  <Dropdown.Popover>
    <Dropdown.Menu>
      <Dropdown.Item id="edit" onAction={() => ...}>
        <Label>Edit</Label>
      </Dropdown.Item>
      <Dropdown.Item id="delete" variant="danger" onAction={() => ...}>
        <Label>Delete</Label>
      </Dropdown.Item>
      <Dropdown.Section><Header>Section</Header>...</Dropdown.Section>
    </Dropdown.Menu>
  </Dropdown.Popover>
</Dropdown>
```

- `Dropdown.Item` butuh `id`. Aksi lewat `onAction` (bukan `onClick`).
- `variant="danger"` untuk item destruktif. `isDisabled` untuk disable.
- `Label` di-import dari `@heroui/react` (bukan `ui/label`).
- DropdownMenu lama: `DropdownMenuTrigger` → `Dropdown.Trigger`,
  `DropdownMenuContent` → `Dropdown.Popover` + `Dropdown.Menu`,
  `DropdownMenuItem` → `Dropdown.Item`, `DropdownMenuLabel` → `Header`,
  `DropdownMenuSeparator` → `Dropdown.Separator` (cek ekspor; kalau tidak
  ada, pakai `<Separator />` dari `ui/separator` di dalam Menu — atau lewati
  separatornya).

### 4.3 Drawer (pengganti Sheet — sidebar mobile)

```tsx
import { Drawer, useOverlayState } from '@heroui/react'

const state = useOverlayState({ isOpen: open, defaultOpen, onOpenChange })

<Drawer state={state}>
  <Drawer.Trigger><Button>...</Button></Drawer.Trigger>
  <Drawer.Backdrop variant="opaque">
    <Drawer.Content placement="left">
      <Drawer.Dialog>
        <Drawer.CloseTrigger />
        <Drawer.Header><Drawer.Heading>Menu</Drawer.Heading></Drawer.Header>
        <Drawer.Body>{/* nav */}</Drawer.Body>
        <Drawer.Footer>{/* opsional */}</Drawer.Footer>
      </Drawer.Dialog>
    </Drawer.Content>
  </Drawer.Backdrop>
</Drawer>
```

- `placement`: `"left" | "right" | "top" | "bottom"`. Sidebar mobile = `left`.
- Kalau Sheet lama dikontrol via `open`/`onOpenChange` tanpa trigger, pakai
  `useOverlayState` seperti di atas + suntikkan hidden trigger:
  `<Drawer.Trigger><span className="hidden" aria-hidden="true" /></Drawer.Trigger>`
  (pola yang sama dipakai adapter Dialog — React Aria butuh trigger child).
- `Drawer.CloseTrigger` render sendiri (tombol X), self-closing.

### 4.4 Modal (kalau perlu dialog BARU — dialog lama sudah lewat adapter)

Pola sama seperti Drawer, dengan `Modal` + `Modal.Backdrop` +
`Modal.Container` + `Modal.Dialog` + `Modal.Header`/`Modal.Heading`/
`Modal.Body`/`Modal.Footer`/`Modal.CloseTrigger`. Backdrop `variant="opaque"`.
Jangan membuat dialog baru kecuali benar-benar dibutuhkan redesign.

### 4.5 Komponen lain (pakai langsung dari `@heroui/react`)

- **Card**: `<Card><Card.Header><Card.Title/><Card.Description/></Card.Header><Card.Content/><Card.Footer/></Card.Header></Card>`.
  Catatan: `.card` punya `p-4 gap-3` bawaan; `Card.Content` punya `gap-1`.
  Untuk card yang padat, tambah `className="gap-2 p-3"`.
- **Chip** (pengganti Badge visual): `color="accent|danger|default|success|warning"`,
  `variant="primary|secondary|soft|tertiary"`, `size="sm|md|lg"`.
- **Tabs**: `<Tabs selectedKey onSelectionChange><Tabs.ListContainer><Tabs.List><Tabs.Tab id="x">…</Tabs.Tab><Tabs.Indicator/></Tabs.List></Tabs.ListContainer><Tabs.Panel id="x">…</Tabs.Panel></Tabs>`.
- **Accordion**: `<Accordion><Accordion.Item id="x"><Accordion.Heading><Accordion.Trigger>Judul<Accordion.Indicator/></Accordion.Trigger></Accordion.Heading><Accordion.Panel><Accordion.Body>…</Accordion.Body></Accordion.Panel></Accordion.Item></Accordion>`.
- **Checkbox**: `<Checkbox isSelected={v} onChange={setV} isDisabled><Checkbox.Control><Checkbox.Indicator/></Checkbox.Control><Checkbox.Content><Label>…</Label><Description>…</Description></Checkbox.Content></Checkbox>`.
  (`Label`/`Description` dari `@heroui/react`.)
- **Switch**: `<Switch isSelected onChange><Switch.Control><Switch.Thumb/></Switch.Control></Switch>`.
- **EmptyState**: `<EmptyState><EmptyState.Indicator><Icon/></EmptyState.Indicator><EmptyState.Title>…</EmptyState.Title><EmptyState.Description>…</EmptyState.Description></EmptyState>`.
  (Cek nama sub-komponen di `node_modules/@heroui/react/dist/components/empty-state/empty-state.d.ts` sebelum pakai — kalau ragu, pakai Card + teks biasa.)
- **Avatar**: `<Avatar size="sm|md|lg"><Avatar.Image src={...}/><Avatar.Fallback>AB</Avatar.Fallback></Avatar>`.
  Catatan: `Avatar.Image` TIDAK punya prop `alt` — jangan pass `alt`.
- **ProgressBar**: `<ProgressBar value={v} maxValue={100} size="sm"><ProgressBar.Track><ProgressBar.Fill/></ProgressBar.Track></ProgressBar>`.
- **Alert**: `<Alert status="default|danger|success|warning|accent"><Alert.Indicator><Icon/></Alert.Indicator><Alert.Content><Alert.Title/><Alert.Description/></Alert.Content></Alert>`.
  Title/Description HARUS di dalam `Alert.Content`.
- **Separator**: `<Separator orientation="horizontal|vertical" />`.
- **Skeleton**: `<Skeleton className="h-4 w-32" />` (shimmer default).
- **Surface**: `<Surface variant="default|secondary|tertiary|transparent">` untuk
  panel polos tanpa Card.
- **ScrollShadow**: wrapper fade untuk area scroll
  (`<ScrollShadow orientation="vertical" className="overflow-auto">`).
- **Button**: `variant="primary|secondary|tertiary|outline|ghost|danger|danger-soft"`,
  `size="sm|md|lg"`, `isIconOnly`, `isDisabled`. **Perhatian**: HeroUI Button
  default `type="button"` — di dalam `<form>`, tombol submit harus eksplisit
  `type="submit"`. (Adapter `ui/button` sudah menangani ini; hanya relevan
  kalau kamu pakai HeroUI Button langsung.)
- **Select**: `<Select selectedKey={v} onSelectionChange={...} placeholder="…"><Select.Trigger><Select.Value/><Select.Indicator/></Select.Trigger><Select.Popover><ListBox><ListBox.Item id="x" textValue="X">X<ListBox.ItemIndicator/></ListBox.Item></ListBox></Select.Popover></Select>`.
  (`ListBox` dari `@heroui/react`.)
- **Toast**: `import { toast } from '@heroui/react'` lalu
  `toast.success(msg)`, `toast.danger(msg)`, `toast.info(msg)`,
  `toast.warning(msg)`. TIDAK ADA `toast.error`.

### 4.6 Aturan umum HeroUI v3

- Props React Aria: `isDisabled` (bukan `disabled`), `isSelected` (bukan
  `checked`), `onSelectionChange` (bukan `onValueChange`), `selectedKey`
  (bukan `value`) — KECUALI `Input`/`TextArea` yang pakai `disabled` native.
- Jangan pernah import dari `radix-ui`, `cmdk`, `sonner`, `next-themes`
  di file baru/ubahanmu.
- Kalau ragu soal API sebuah komponen, baca `.d.ts`-nya di
  `node_modules/@heroui/react/dist/components/<nama>/<nama>.d.ts` — itu
  sumber kebenaran, bukan ingatanmu tentang HeroUI v2.

## 5. Aturan kerja

1. **Fungsi tidak berubah**: semua pemanggilan API, query TanStack Query,
   state, handler, dan alur data HARUS identik. Hanya JSX tampilan + komponen
   yang berubah. Jangan ubah endpoint, payload, atau bentuk data.
2. **Jangan ubah file di luar partisimu**, termasuk `ui/*` dan `index.css`.
   Kalau menemukan bug di luar partisimu, catat di laporan, jangan perbaiki.
3. **Hapus `backdrop-blur`** yang kamu temui di partisimu (ganti dengan
   warna solid, mis. `bg-background` / `bg-default`).
4. **Tabel WAJIB dimigrasi** ke HeroUI Table (daftar di §6). `ui/table.tsx`
   akan dihapus koordinator setelah semua selesai.
5. Pertahankan Recharts, TanStack Query, react-router apa adanya.
6. Jangan menambahkan dependency baru. Jangan mengubah `package.json`.
7. Setelah selesai: `npm run build` HARUS lolos dan `npm run lint` tanpa
   error baru. Laporkan hasil persisnya + daftar file yang kamu ubah.
8. Kalau ada file di partisimu yang murni logika (`.ts`, hooks, format,
   types) dan tidak ada JSX-nya, lewati saja — tidak perlu diubah.

## 6. Partisi (disjoint — jangan sentuh file partisi lain)

### Fase 1 — Shell + Home (Subagent A)

- `src/components/layout/` — SEMUA file KECUALI `themed-toaster.tsx`
  (sudah selesai, jangan sentuh):
  `account-switcher.tsx`, `app-layout.tsx`, `appearance-menu.tsx`,
  `live-clock.tsx`, `nav-config.ts`, `page-error-boundary.tsx`,
  `page-placeholder.tsx`, `session-guard.tsx`, `session-screens.tsx`,
  `sidebar-nav.tsx`, `topbar.tsx`
- `src/components/home/` — SEMUA: `add-monitor-dialog.tsx`, `bot-monitor.tsx`,
  `format.ts`, `kpi-grid.tsx`, `live-logs-panel.tsx`, `monitors-table.tsx`,
  `presence-identity.tsx`, `status-badge.tsx`, `status-settings-card.tsx`,
  `uptime-monitors-card.tsx`
- `src/routes/home-page.tsx`
- `src/router.tsx` (hanya `PageFallback` bila perlu)

Tugas wajib Fase 1:
- `account-switcher.tsx`, `appearance-menu.tsx`: DropdownMenu → HeroUI
  Dropdown (§4.2).
- `app-layout.tsx`: Sheet → HeroUI Drawer placement `left` (§4.3).
- `monitors-table.tsx`: `ui/table` → HeroUI Table (§4.1).
- `topbar.tsx`: hapus `backdrop-blur` (baris ~23: `bg-background/80
  backdrop-blur supports-backdrop-filter:bg-background/70` → solid
  `bg-background`).
- Redesign shell: sidebar/topbar lebih terstruktur; Home: hierarki KPI,
  monitor, log lebih jelas (manfaatkan Card/Chip/ProgressBar HeroUI).

### Fase 2 — Music + AI + Commands hub (Subagent B)

- `src/components/music/` — SEMUA: `format.ts`, `music-empty-state.tsx`,
  `music-skeleton.tsx`, `music-status-error.tsx`, `now-playing.tsx`,
  `player-controls.tsx`, `playlists-dialog.tsx`, `queue-panel.tsx`,
  `stop-button.tsx`, `use-music-actions.ts`, `use-music-status.ts`,
  `use-ticking-now.ts`, `voice-connection.tsx`
- `src/routes/music-page.tsx`
- `src/components/ai/` — SEMUA: `ai-options-card.tsx`,
  `ai-personality-card.tsx`, `ai-servers-card.tsx`
- `src/routes/ai-page.tsx`
- `src/routes/commands-hub-page.tsx`

Tugas wajib Fase 2:
- Tidak ada Table/DropdownMenu/Sheet di partisi ini — fokus redesign:
  now-playing + player-controls (Slider sudah lewat adapter — jaga
  perilaku seek/volume), queue-panel (Tabs sudah lewat adapter),
  voice-connection, kartu AI (Avatar + Chip untuk server), commands hub
  (grid kartu perintah yang lebih terstruktur).
- `music-empty-state.tsx`: pakai HeroUI EmptyState bila cocok.

### Fase 3 — 9 halaman Commands (Subagent C)

- `src/components/rpc/` — SEMUA: `rpc-asset-slot.tsx`, `rpc-assets.tsx`,
  `rpc-button-fields.tsx`, `rpc-form.tsx`, `rpc-image-url.ts`,
  `rpc-preset-dialog.tsx`, `rpc-presets.tsx`, `rpc-preview.tsx`,
  `rpc-spoof-fields.tsx`, `rpc-time-fields.tsx`, `rpc-types.ts`
- `src/routes/rpc-page.tsx`
- `src/components/commands/` — SEMUA: `clipboard-entry-dialog.tsx`,
  `confirm-delete-button.tsx`, `entity-validator.tsx`, `list-states.tsx`,
  `mirror-add-dialog.tsx`, `mirror-rule-card.tsx`, `page-header.tsx`,
  `reaction-scope-card.tsx`, `reaction-triggers-card.tsx`
- `src/components/schedulers/` — SEMUA: `auto-msg-form.tsx`,
  `auto-msg-table.tsx`, `interval-fields.tsx`, `timed-msg-form.tsx`,
  `timed-msg-table.tsx`, `timezone-select.tsx`, `timezones.ts`
- `src/components/welcomer/` — SEMUA: `welcomer-defaults-card.tsx`,
  `welcomer-fields.tsx`, `welcomer-guild-select.tsx`,
  `welcomer-setup-card.tsx`, `welcomer-setup-dialog.tsx`
- `src/components/recorder/` — SEMUA: `recording-panel.tsx`,
  `recordings-list.tsx`, `use-recorder-actions.ts`,
  `use-recorder-status.ts`
- Routes: `reaction-page.tsx`, `mirror-page.tsx`, `clipboard-page.tsx`,
  `allowed-users-page.tsx`, `auto-msg-page.tsx`, `timed-msg-page.tsx`,
  `welcomer-page.tsx`, `recorder-page.tsx`

Tugas wajib Fase 3:
- Migrasi Table di: `reaction-triggers-card.tsx`, `recordings-list.tsx`,
  `auto-msg-table.tsx`, `timed-msg-table.tsx`, `allowed-users-page.tsx`,
  `clipboard-page.tsx` (§4.1).
- `rpc-page.tsx`: hapus `backdrop-blur-sm` pada sticky action bar
  (~baris 124) → solid.
- Redesign: preview RPC + form berdampingan yang lebih jelas, kartu
  mirror/reaction, form scheduler/welcomer dengan grouping lebih baik.
- Hati-hati: `page-header.tsx`, `list-states.tsx`,
  `confirm-delete-button.tsx`, `entity-validator.tsx` dipakai banyak halaman
  — ubah tampilannya boleh, tapi JANGAN ubah props/ API-nya.

### Fase 4 — Halaman lain (Subagent D)

- `src/components/afk/` — SEMUA: `afk-logs-panel.tsx`,
  `afk-settings-card.tsx`, `use-afk.ts`
- `src/routes/afk-page.tsx`
- `src/components/quest/` — SEMUA: `quest-controls.tsx`,
  `quest-log-panel.tsx`, `quest-status-card.tsx`
- `src/routes/quest-page.tsx`
- `src/components/cloner/` — SEMUA: `cloner-options-list.tsx`,
  `cloner-run-panel.tsx`, `dry-run-preview.tsx`, `guild-id-field.tsx`,
  `option-checkbox.tsx`, `use-cloner-wizard.ts`, `wizard-steps.tsx`
- `src/routes/server-cloner-page.tsx`
- `src/components/worker/` — SEMUA: `health-card.tsx`,
  `job-confirm-dialog.tsx`, `job-detail-dialog.tsx`,
  `job-status-badge.tsx`, `jobs-table.tsx`, `jobs-toolbar.tsx`
- `src/routes/worker-page.tsx`
- `src/components/ops/` — SEMUA: `backups-table.tsx`,
  `cleanup-button.tsx`, `debug-panel.tsx`, `status-cards.tsx`,
  `sysinfo-cards.tsx`
- `src/routes/ops-page.tsx`
- `src/routes/login-page.tsx`, `src/routes/not-found-page.tsx`

Tugas wajib Fase 4:
- `option-checkbox.tsx`: Radix Checkbox → HeroUI Checkbox (§4.5). Ini
  satu-satunya import Radix langsung di luar `ui/`.
- Migrasi Table di: `backups-table.tsx`, `jobs-table.tsx` (§4.1).
- Redesign: wizard cloner (steps lebih jelas), jobs table + toolbar,
  kartu sysinfo/ops, halaman login (Card HeroUI + form rapi).
- `login-page.tsx`: form login harus tetap berfungsi identik (submit →
  endpoint yang sama).

## 7. Verifikasi akhir (masing-masing subagent)

```bash
cd ~/workspace/hymnplus-review/web
npm run build   # harus lolos (tsc + vite)
npm run lint    # 0 errors; warnings baru = 0 (baseline 29 warnings)
```

Laporkan ke koordinator: daftar file yang diubah, hasil build/lint persis,
dan hal apa pun yang belum terverifikasi atau terpaksa dilewati.


---

## 8. Perbaikan pasca-delivery (2026-11-13, ditemukan lewat screenshot runtime)

Build dan lint lolos, tapi verifikasi visual menemukan dua bug runtime:

1. **Music + Welcomer crash** — `Tabs.Indicator` ditaruh sebagai anak langsung
   `Tabs.List`, padahal menurut docs HeroUI v3 Indicator harus berada DI DALAM
   tiap `Tabs.Tab` (ia membaca `isSelected` dari context Tab, dan butuh scope
   `SharedElementTransition` milik TabList). Error: `<SharedElement> must be
   rendered inside a <SharedElementTransition>`. Diperbaiki di
   `src/components/ui/tabs.tsx`: Indicator dipindah ke dalam `TabsTrigger`.
   Hanya 2 file yang memakai adapter Tabs (`queue-panel.tsx`,
   `welcomer-fields.tsx`).
2. **Account switcher di topbar menumpuk vertikal** — class
   `.dropdown__trigger` (`inline-block`) menang atas `.button` (`inline-flex`)
   karena urutan stylesheet. Diperbaiki di
   `src/components/layout/account-switcher.tsx` dengan menambahkan utility
   `inline-flex items-center` pada trigger.

Setelah perbaikan: semua 19 route + halaman login di-screenshot dan
terverifikasi render tanpa error boundary (build tetap lolos, lint tetap
0 errors / 29 warnings).

---

## 9. Redesign layout gaya Linear (2026-11-13)

Keputusan user: layout di-redesign mengikuti Linear ("linear aja") — padat,
minimal, dark-first, keyboard-friendly. Implementasi di `web/` saja.

**Token + shell (`src/index.css`, `index.html`, `theme.ts`)**
- Font: Inter Variable (`@fontsource-variable/inter`; Geist dihapus).
  JetBrains Mono dipertahankan untuk angka/kode.
- Dark near-black (#0A0A0F app, #12121A surface), border putih 8%,
  radius 6px (button/card/input) / 8px (dialog/popover), `box-shadow: none`
  untuk elevasi, body 14px, transisi 120ms ease-out di elemen interaktif,
  gradient glow di body dihapus.
- Dark jadi default (inline script di `index.html` + `getStoredTheme()`);
  toggle light/dark tetap berfungsi.
- Sidebar ramping (~220px, link 13px, active state sederhana), topbar `h-12`
  bergaya command bar, padding konten `py-6`.
- Aksen mauve dipertahankan (bukan indigo Linear), dipakai hemat: primary
  action, active state, status.

**Home** — Header minimal (pill username dihapus); hero card "Bot status"
(latensi + chip Online sebagai satu angka utama, kartu Latency terpisah
dihapus; total 4 KPI); gradient chart + bayangan dihapus.

**Tabel (8 file)** — Baris compact (sel 6px vertikal / 12px horizontal),
angka tabular rata kanan, status jadi Chip, empty state dipadatkan.
Sticky table header sengaja dilewati: tabel pendek dan `.table__scroll-container`
overflow-x menghalangi sticky viewport.

**Halaman lain (19 file) + form (AI, RPC, scheduler, welcomer, AFK)** —
Header distandardisasi, spacing dirapatkan, shadow dihapus, label form 13px,
grouping lebih tajam.

**Command palette (Cmd+K / Ctrl+K)** — Baru:
`src/components/layout/command-palette.tsx` (HeroUI v3 Modal + ListBox +
input filter, tanpa cmdk, tanpa package baru). 20 perintah: 18 halaman
(semua NAV_ITEMS + children, ikon asli + path mono) + Toggle theme +
Log out. Keyboard: Cmd/Ctrl+K toggle, panah + wrap-around, Enter jalankan,
Esc tutup, filter substring + empty state. Trigger "Search… ⌘K" di topbar
(hidden di mobile). Catatan teknis: `@heroui/react` 3.2.7 tidak mengekspor
`Dialog` standalone — primitifnya `Modal` (`Modal.Dialog`); dipakai
`selectionMode="none"` + `onAction` agar klik sekali langsung jalan.

**Cacat yang ditemukan lewat screenshot runtime (putaran 1, sudah diperbaiki
+ diverifikasi putaran 2):**
1. **Chip `kbd` tidak terbaca** (⌘K, ↑↓, ↵, esc tampil kotak kosong): di tema
   ini `--muted` dan `--muted-foreground` nilainya identik (muted adalah
   warna teks, bukan background), jadi `bg-muted` + `text-muted-foreground`
   = teks sewarna background. Fix: `bg-muted` → `bg-default` di 3 tempat
   (topbar + 2 di palette). Terverifikasi terbaca di dark maupun light.
2. **Serpihan pink di bawah "Samples 1/60"** di Home: progress bar buffer
   1/60 yang track-nya tak terlihat, hanya fill 1,6% yang tampak seperti
   titik liar. Fix: progress bar dihapus (nilai "1/60" sudah menyampaikan
   infonya); import `ProgressBar` + prop `progress` dihapus.
3. **Ikon tab Queue menempel ke teks "Queue"** di Music (ditemukan di review
   akhir): adapter `TabsTrigger` kehilangan gap shadcn saat migrasi
   (`HeroTabs.Tab` tanpa flex/gap). Fix di `src/components/ui/tabs.tsx`:
   `inline-flex items-center gap-1.5` pada Tab — berlaku untuk semua
   konsumen adapter (Music + Welcomer). Diverifikasi lewat screenshot ulang.

**Verifikasi:** build lolos (index 243.21 kB / gzip 77.90 kB), lint 0 errors /
29 warnings (= baseline, 164 file). 23 screenshot di
`layout-linear-screenshots/`: 19/19 route + login tanpa error boundary,
palette terbuka + ter-filter, 2 halaman light mode (Home, RPC).

**Yang belum terverifikasi:** interaksi runtime dengan backend asli
(screenshot memakai mock server — tabel berisi penuh, dialog/modal form, dan
aksi tulis belum diuji visual); tampilan mobile/responsif sempit belum
di-screenshot (viewport 1440×900 saja); glyph ⌘ di headless Chromium tampak
sedikit kabur tapi terbaca — di font sistem nyata akan tampil normal.

---

## 10. Eksekusi fix-all #1–#32 (2026-11-13)

Keputusan user ("fix all"): eksekusi item #1–#32 dari
`hymnplus-improvement-plan.md` (P0+P1+P2). Dikecualikan: #33 (SSE/WebSocket,
worker proses terpisah, SQLite) dan O1/O2 (command `!pdf`, backup terjadwal).
Semua item selesai dan terverifikasi; satu-satunya yang sengaja tidak
dikerjakan adalah pemindahan manager ke direktori sendiri di #32 (churn
tinggi, nilai rendah). Aturan keras user: tidak ada fitur yang ditinggal
rusak — setiap perubahan perilaku diberi solusi (alias, signed URL, allowlist
lengkap, dll.).

**Security (P0/P1):** #1 mitigasi Node2Shell (CVE-2026-111497) —
`inflate: false` + tolak `Content-Encoding: br`, `engines: >=22.23.4`
(upgrade runtime di server tetap tindakan user); #2 backup terenkripsi
(lihat bawah); #3 sanitasi `filename` recorder (`resolveRecordingPath`,
traversal ditolak 400); #4 `WORKER_SECRET` fail-closed di kedua file
(worker config + workerClient, tanpa fallback hardcode); #5 allowlist format
media + clamp numerik + perbaikan injeksi ffmpeg `-vf` + clamp screenshot;
#10 axios `^1.21.1`, multer `^2.5.0`; #11 `/worker-api/files` diproteksi
(`x-worker-key` timing-safe, signed URL HMAC-SHA256 TTL 6 jam, cookie sesi,
limiter); #12 guard URL publik + byte cap 25 MB di tiga jalur download;
#22 CSRF double-submit, `GET /logout` dihapus (frontend pakai
`POST /api/logout`), helmet + CSP, error 5xx generik, compression;
#28 sesi sliding (idle 24 jam + absolut 7 hari), `POST /api/logout-all`,
`timingSafeEqual` untuk worker key; #29 regex di worker thread + timeout
5 dtk; #30 supervisi Lavalink (PID di `.runtime/`, reuse instans yang
merespons, TLS remote opt-in).

**Backup terenkripsi (#2, keputusan user: .env TETAP masuk backup):**
format `.enc` — magic `HPBKENC1` + salt 16B + IV 12B + ciphertext
AES-256-GCM streaming + auth tag; kunci dari passphrase via scrypt
(N=16384, r=8, p=1). Passphrase tidak pernah disimpan (min 8 karakter);
arsip plaintext hanya di `os.tmpdir()` dan dihapus di `finally`;
`backups/` hanya berisi `.enc`; `data/activity_log.json` dikecualikan.
Cara pakai: `!backup --pass <nilai>` (tanpa passphrase ditolak dengan pesan
cara pakai; pesan trigger dihapus best-effort); dashboard
`POST /api/ops/backup {passphrase}` + form passphrase di UI Ops (badge
"Encrypted" / "Plaintext — cannot download"; unduh plaintext lama → HTTP
410). Restore: `scripts/restore-backup.js <file.enc> [dest] [--list]`
(prompt passphrase tersembunyi, ekstrak ke direktori BARU). Pengiriman via
Discord TETAP AKTIF tapi ciphertext saja (`sendBackupFile` menolak
non-`.enc`). Caveat: passphrase diketik di chat Discord — pakai DM/channel
privat atau jalur dashboard. **Rotasi secret tetap wajib bila backup
plaintext pernah terkirim di masa lalu** — user belum pernah menjawab ini.

**Performa & reliabilitas:** #6 logger webhook batch 5 dtk + dedup + redaksi
secret + cap antrean 500; #7 jobStore snapshot debounce 1,5 dtk; #8 cache
20 dtk `/api/sysinfo` + `/api/ops/status`; #9 timeout dispatcher
`JOB_TIMEOUT_MS` 15 mnt + cancel menutup browser + queue cap 50 → 429;
#13 cache afklog (allowed.json ternyata sudah tercache — klaim plan
kedaluwarsa); #14 `AbortSignal.timeout` di semua fetch tanpa timeout;
#15 exit gate `EXIT_ON_FATAL=1` default MATI (opt-in, setelah restart
Pterodactyl diverifikasi) + watchdog boot opt-in + `GET /api/health`;
#16 `/jobs` limit clamp 100, logs hanya di detail; #21 `utils/jsonStore.js`
(cache + antrean tulis + debounce) + 12 manager dimigrasi; #23 browser pool
Playwright + cache health 30 dtk + cache proxy 3 dtk.

**Kualitas kode & DX:** #17 lima file command generated 221 baris → 16–17
baris (1105 → 84 total, logika tunggal di `runDownloadJob()`); #18 pause/
resume musik (`POST /api/music/pause|resume` + command `pause`/`resume`/
`nowplaying`/`leave` + tombol di frontend); #24 `utils/config.js` terpusat
+ README + `.env.example` (~85 var, placeholder saja) + `.gitignore` +
PORT disatukan (default 2105); #25 `tests/` (12 file, 1092 baris,
`node:test`, tanpa dependensi baru, **47/47 lolos**) + oxlint root + CI
GitHub Actions; #26 god files dipecah (`index.js` 1058 → 482 baris,
`commands.routes.js` 804 → 16 baris aggregator + 11 modul,
`aiManager.js` 626 → 16 baris facade + 8 modul); #27 sembilan dependensi
tak terpakai dihapus, endpoint HF dimigrasi ke router baru, yt-dlp
diperbarui ke 2026.10.26 (checksum terverifikasi), `gc()` no-op dihapus,
password bias diperbaiki, `ip-api.com` → https; #31 nama channel scheduler
+ tombol download rekaman + mirror pause di localStorage; #32 penertiban
commands & help (`mirror` jadi alias `reupload`, `report.js` single source
of truth, `CONTRACT.md` + `_template.js`, entri phantom help dihapus,
`ai_imgManager.js` → `img.js`, service recorder dipisah).

**UX (#19, #20, #31):** countdown timed-msg tick 30 dtk, 7 panel sticky
`top-16`, badge RPC/search Clipboard tidak menumpuk, "UTC" di dropdown
timezone, tombol Quest sesuai state, dialog konfirmasi AI Global + Reaction
"Enable everywhere", error terpusat, dialog Mirror/Clipboard jadi `<form>`,
WaitingScreen refetch + tombol retry, chunk-error reload diperbaiki,
auto-save terserialisasi, dialog Welcomer + snapshot guard, dirty-check
4 kartu, auto-scroll log diperbaiki, error AFK/guild ditangani, sysinfo
"—"/"Unknown", `useId` untuk ID duplikat.

**Cacat di luar plan yang ditemukan & diperbaiki:**
1. **Semua Switch di dashboard MATI (cacat v3):** adapter `ui/switch.tsx`
   tidak memakai `Switch.Content` HeroUI — tidak ada `<input>`, `role`,
   atau handler klik; klik tidak berpengaruh. Ini berarti **v3 yang sudah
   dikirim memiliki toggle yang tidak berfungsi**. Diperbaiki dengan
   membungkus Control/Thumb dalam `<HeroSwitch.Content>` — visual tidak
   berubah, switch kini bekerja penuh (klik + keyboard).
2. **Semua tabel kekurangan `isRowHeader`:** React Aria melempar error saat
   rebuild koleksi (crash setelah toggle Switch Reaction). Diperbaiki di
   kolom pertama 9 tabel.
3. **Bug smoke test fase 2 (#26b):** 22 lazy require dengan path relatif
   salah (`../commands/` harusnya `../../commands/` dari `dashboard/routes/`)
   — tanpa perbaikan, semua endpoint dashboard commands akan 500.
4. **Bug jsonStore #21:** fallback legacy `loadData()` yang salah setelah
   `saveData()` — diperbaiki dengan `store.hasFile()`.
5. **Patch wajib quests** (`quests/manager.js:10`): injeksi `QuestManager`
   tanpa itu `fetchQuests` melempar.

**Verifikasi:** backend `npm test` 47/47 lolos; `node --check` 213 file
backend + tests, 0 gagal; oxlint root 0 errors / 262 warnings (baseline
gaya pra-eksistensi). Frontend: `tsc -b` 0 errors, build lolos, lint
0 errors / 28 warnings / 168 file (baseline v3: 29). Screenshot: 44 file di
`hymnplus-v4-screenshots/` — 18 route + login + not-found, 2× run regresi,
0 error boundary; tes interaksi DOM 11/11 lolos. Uji input berbahaya:
traversal recorder → 400; round-trip backup 19/19; CSRF mock 15/15;
suite Area 2: 81 PASS, 0 FAIL. `.env` tidak pernah dibaca (mtime tetap
17 Sep 2026); bot tidak pernah dijalankan dengan token asli.

**Catatan pengiriman v4:** zip v4 TIDAK menyertakan `data/` dan `backups/`
(runtime state, kini ada di `.gitignore`) — mengekstrak di atas proyek live
tidak akan menimpa data runtime. **Perhatian: zip v2/v3 MENYERTAKAN `data/`
dari backup 21 Okt** — bila sudah diekstrak di atas proyek live, data
runtime mungkin sudah tergantikan versi lama; periksa `data/` bila ragu.

**Terbuka untuk user:** (1) `node -v` di server Pterodactyl + upgrade ke
`>=22.23.4`; (2) apakah backup plaintext pernah terkirim via Discord
(rotasi secret); (3) aktifkan restart-on-crash Pterodactyl sebelum
`EXIT_ON_FATAL=1`; (4) tes `!img` sekali setelah deploy (migrasi endpoint
HF tidak bisa dites live tanpa token); (5) smoke test pasca-deploy
(helmet/CSP, compression, upload multer, login end-to-end, pause/resume,
nama channel scheduler, download rekaman) — belum teruji terhadap backend
nyata; (6) opsional: `LAVALINK_FORCE_TLS=1`, `DASHBOARD_ALLOWED_HOSTS`.
