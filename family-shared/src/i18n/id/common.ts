import type { TranslationStrings } from '../types';

const common: TranslationStrings = {
  'family.recovery.domain.expenseReview': 'Peninjauan usulan pengeluaran',
  'family.recovery.domain.fx': 'Pengeluaran dalam mata uang lain',
  'family.recovery.domain.fxReview': 'Peninjauan pengeluaran dalam mata uang lain',
  'family.recovery.domain.receiptReview': 'Peninjauan usulan tanda terima',
  'family.recovery.domain.bundle': 'Pengeluaran dengan tanda terima',
  'family.recovery.domain.bundleReview': 'Peninjauan pengeluaran dengan tanda terima',
  'family.recovery.domain.nameSubject': 'Permintaan asli · {subject}',
  'family.recovery.domain.checkSubject': 'Periksa hasil asli: {subject}',
  'family.recovery.domain.retrySubject': 'Coba lagi permintaan asli: {subject}',
  'family.recovery.domain.retryCancelSubject': 'Coba lagi pembatalan asli: {subject}',
  'family.recovery.domain.cancelSubject': 'Batalkan permintaan asli: {subject}…',
  'family.recovery.domain.decisionSubject': 'Keputusan permintaan asli: {subject}',
  'family.recovery.domain.confirmedSubject': 'Hasil dikonfirmasi: {subject}. Memuat perjalanan saat ini…',
  'family.recovery.domain.cancelledSubject': 'Permintaan asli dibatalkan: {subject}. Memuat perjalanan saat ini…',
  'family.recovery.domain.reviewCancelled':
    'Upaya peninjauan Anda dibatalkan. Usulan tetap tersedia. Memuat perjalanan saat ini…',
  'family.recovery.domain.reviewApproved':
    'Peninjauan usulan dikonfirmasi (disetujui): {subject}. Memuat perjalanan saat ini…',
  'family.recovery.domain.reviewRejected':
    'Peninjauan usulan dikonfirmasi (ditolak): {subject}. Memuat perjalanan saat ini…',
  'family.recovery.domain.oldSession':
    'Sesi masuk ini dapat memeriksa atau membatalkan permintaan asli. Mengirim ulang memerlukan sesi masuk asli dan penulisan yang diaktifkan.',
  'family.recovery.domain.expenseReviewHelp':
    'Jika peninjauan ini sudah selesai, keputusannya tetap berlaku. Jika belum, hanya upaya peninjauan Anda yang dibatalkan; usulan tetap tersedia.',
  'family.recovery.domain.expenseChangeHelp':
    'Batalkan perubahan pengeluaran ini atau tarik usulan yang tertunda? Pengeluaran yang selesai tetap tersimpan. Yang asli dipertahankan untuk ekspor.',
  'family.recovery.domain.reviewHelp':
    'Batalkan upaya peninjauan Anda? Keputusan yang selesai tetap berlaku dan usulan penulis tetap independen.',
  'family.recovery.domain.fxChangeHelp':
    'Batalkan perubahan pengeluaran valuta asing ini atau tarik usulan yang tertunda? Pengeluaran yang selesai dan tanda terimanya tetap tersimpan.',
  'family.recovery.domain.bundleChangeHelp':
    'Batalkan perubahan pengeluaran dan tanda terima ini atau tarik usulan yang tertunda? Pengeluaran yang selesai dan tanda terimanya tetap tersimpan.',
  'family.recovery.domain.receiptChangeHelp':
    'Batalkan perubahan tanda terima ini atau tarik usulan yang tertunda? Lampiran yang selesai tetap tersimpan.',
  'family.recovery.domain.paymentCancelHelp':
    'Batalkan permintaan ini? Pembayaran, usulan, atau keputusan yang selesai tetap tersimpan. Menarik usulan tersimpan adalah tindakan terpisah.',
  'family.recovery.domain.paymentProposed':
    'Usulan disimpan untuk ditinjau: {subject}. Saldo saat ini telah dimuat ulang.',
  'family.recovery.domain.paymentSuperseded':
    'Permintaan ini tidak memutuskan usulan. Saldo saat ini telah dimuat ulang.',
  'family.recovery.domain.paymentApproved': 'Usulan disetujui: {subject}. Saldo saat ini telah dimuat ulang.',
  'family.recovery.domain.paymentRejected': 'Usulan ditolak: {subject}. Saldo saat ini telah dimuat ulang.',
  'family.recovery.domain.paymentWithdrawn': 'Usulan ditarik: {subject}. Saldo saat ini telah dimuat ulang.',
  'family.recovery.domain.paymentCancelled':
    'Permintaan asli dibatalkan: {subject}. Saldo saat ini telah dimuat ulang.',
  'family.recovery.domain.paymentConfirmed': 'Hasil dikonfirmasi: {subject}. Saldo saat ini telah dimuat ulang.',
  'family.recovery.domain.packingTitle': 'Keputusan pemulihan barang bawaan',
  'family.recovery.domain.cancelBagQuestion': 'Batalkan perubahan tas tersimpan ini?',
  'family.recovery.domain.cancelRestoreQuestion': 'Batalkan upaya pemulihan tersimpan ini?',
  'family.recovery.domain.bagCancelled': 'Perubahan tas tersimpan dibatalkan. Yang asli dipertahankan untuk ekspor.',
  'family.recovery.domain.restoreCancelled':
    'Pemulihan tersimpan ini dibatalkan. Yang asli dipertahankan untuk ekspor.',
  'family.recovery.domain.bagCommitted':
    'Perubahan tas sebelumnya sudah diterapkan. Muat ulang perjalanan untuk melihat status saat ini.',
  'family.recovery.domain.restoreCommitted':
    'Pemulihan sebelumnya sudah diterapkan. Muat ulang perjalanan untuk melihat status saat ini.',
  'family.recovery.domain.findParent': 'Cari tas induk',
  'family.recovery.domain.noParent':
    'Tidak ada tas induk yang dihapus yang perlu dipulihkan. Upaya tersimpan tidak berubah.',
  'family.recovery.domain.parentQuestion': 'Pulihkan tas induk {name}?',
  'family.recovery.domain.parentRestore': 'Pulihkan tas induk',
  'family.recovery.domain.childCommitted': 'Pemulihan tersimpan sudah diterapkan.',
  'family.recovery.domain.parentRestored': 'Tas induk dipulihkan. Pemulihan tersimpan yang tersisa tidak berubah.',
  'family.recovery.domain.parentUnknown': 'Pemulihan induk belum terselesaikan; pertahankan upaya asli.',
  'family.recovery.domain.cancelBagRestore': 'Batalkan pemulihan tas tersimpan',
  'family.recovery.domain.cancelListRestore': 'Batalkan pemulihan daftar tersimpan',
  'family.recovery.domain.cancelBagChange': 'Batalkan perubahan tas tersimpan',
  'family.recovery.domain.cancelItemRestore': 'Batalkan pemulihan item tersimpan',
  'family.recovery.domain.newQuestion': 'Coba pemulihan baru menggunakan perjalanan saat ini?',
  'family.recovery.domain.prepareNew': 'Siapkan pemulihan baru',
  'family.recovery.domain.prepareNewList': 'Siapkan pemulihan baru · daftar',
  'family.recovery.domain.prepareNewBag': 'Siapkan pemulihan baru · tas',
  'family.recovery.domain.prepareNewItem': 'Siapkan pemulihan baru · item',
  'family.recovery.domain.more': 'Pemulihan tersimpan lainnya',
  'family.recovery.domain.exportHelp': 'Upaya asli tersimpan tetap tersedia untuk ekspor.',
  'family.recovery.domain.keep': 'Pertahankan upaya saat ini',
  'family.recovery.domain.refresh': 'Muat ulang perjalanan',

  'family.recovery.title': 'Pemulihan pekerjaan tersimpan',
  'family.recovery.original': 'Pekerjaan asli tersimpan',
  'family.recovery.check': 'Periksa penyimpanan asli',
  'family.recovery.retry': 'Coba lagi penyimpanan asli',
  'family.recovery.retryCancel': 'Coba lagi pembatalan asli',
  'family.recovery.inspect': 'Periksa pekerjaan yang dipertahankan',
  'family.recovery.notRetryable':
    'Pekerjaan ini tidak dapat dicoba lagi di sini. Ekspor atau buka pengaturan Offline; tidak ada yang dihapus.',
  'family.recovery.unknownSave':
    'Penyimpanan asli masih belum terselesaikan dan dipertahankan tanpa perubahan. Mencoba lagi mengirim perintah asli yang sama.',
  'family.recovery.unknownCancel':
    'Pembatalan belum terselesaikan. Yang asli tetap dipertahankan; mencoba lagi mengulangi pembatalan yang sama.',
  'family.recovery.actionFailed':
    'Tindakan pemulihan ini tidak dapat dikonfirmasi. Periksa atau ekspor yang asli tersimpan sebelum mencoba lagi.',
  'family.recovery.proposed': 'Usulan disimpan untuk ditinjau. Memuat perjalanan saat ini…',
  'family.recovery.rejected': 'Usulan ditolak. Memuat perjalanan saat ini…',
  'family.recovery.superseded': 'Upaya peninjauan ini tidak memutuskan usulan. Memuat statusnya saat ini…',
  'family.recovery.committed': 'Penyimpanan asli dikonfirmasi. Memuat perjalanan saat ini…',
  'family.recovery.cancelBooking': 'Penyimpanan pemesanan asli dibatalkan dan diarsipkan. Memuat perjalanan saat ini…',
  'family.recovery.cancelPlanner':
    'Penyimpanan tempat atau kunjungan asli dibatalkan dan diarsipkan. Memuat perjalanan saat ini…',
  'family.recovery.cancelRestore': 'Pemulihan asli dibatalkan dan diarsipkan. Memuat perjalanan saat ini…',
  'family.recovery.cancelStay': 'Perubahan penginapan asli dibatalkan. Memuat perjalanan saat ini…',
  'family.recovery.cancelPacking': 'Perubahan tas tersimpan dibatalkan dan diarsipkan. Memuat perjalanan saat ini…',
  'family.recovery.draftCancelled': 'Draf dibatalkan secara lokal. Tanda terima aslinya tetap dipertahankan.',
  'family.recovery.bookingDecision': 'Keputusan penyimpanan pemesanan asli',
  'family.recovery.plannerDecision': 'Keputusan penyimpanan tempat asli',
  'family.recovery.cancelBookingSave': 'Batalkan penyimpanan pemesanan asli…',
  'family.recovery.cancelPlannerSave': 'Batalkan penyimpanan perencana asli…',
  'family.recovery.bookingCancelHelp':
    'Batalkan penyimpanan pemesanan asli ini? Jika sudah tersimpan, akan tetap tersimpan. Yang asli akan dipertahankan untuk ekspor. Penyimpanan yang diperbaiki harus dimulai secara terpisah setelah perjalanan dimuat ulang.',
  'family.recovery.plannerCancelHelp':
    'Batalkan penyimpanan tempat atau kunjungan asli ini? Jika sudah tersimpan, akan tetap tersimpan. Yang asli akan dipertahankan untuk ekspor. Penyimpanan yang diperbaiki harus dimulai secara terpisah setelah perjalanan dimuat ulang.',
  'family.recovery.confirmTitle': 'Konfirmasi pembatalan penyimpanan asli',
  'family.recovery.keep': 'Pertahankan penyimpanan asli',
  'family.recovery.confirm': 'Konfirmasi pembatalan',

  'common.save': 'Simpan',
  'common.showMore': 'Tampilkan lebih banyak',
  'common.showLess': 'Tampilkan lebih sedikit',
  'common.cancel': 'Batal',
  'common.clear': 'Hapus',
  'common.delete': 'Hapus',
  'common.preview': 'Pratinjau',
  'common.edit': 'Sunting',
  'common.add': 'Tambah',
  'common.loading': 'Memuat...',
  'common.import': 'Impor',
  'common.select': 'Pilih',
  'common.selectAll': 'Pilih semua',
  'common.deselectAll': 'Batalkan semua pilihan',
  'common.error': 'Kesalahan',
  'common.unknownError': 'Kesalahan tidak diketahui',
  'common.tooManyAttempts': 'Terlalu banyak percobaan. Coba lagi nanti.',
  'common.back': 'Kembali',
  'common.all': 'Semua',
  'common.close': 'Tutup',
  'common.open': 'Buka',
  'common.upload': 'Unggah',
  'common.search': 'Cari',
  'common.confirm': 'Konfirmasi',
  'common.ok': 'OK',
  'common.yes': 'Ya',
  'common.no': 'Tidak',
  'common.or': 'atau',
  'common.none': 'Tidak ada',
  'common.date': 'Tanggal',
  'common.rename': 'Ganti nama',
  'common.discardChanges': 'Buang perubahan',
  'common.discard': 'Buang',
  'common.name': 'Nama',
  'common.email': 'Email',
  'common.password': 'Kata sandi',
  'common.saving': 'Menyimpan...',
  'common.justNow': 'baru saja',
  'common.hoursAgo': '{count}j lalu',
  'common.daysAgo': '{count}h lalu',
  'common.saved': 'Tersimpan',
  'common.update': 'Perbarui',
  'common.change': 'Ubah',
  'common.uploading': 'Mengunggah…',
  'common.backToPlanning': 'Kembali ke Perencanaan',
  'common.reset': 'Atur ulang',
  'common.expand': 'Perluas',
  'common.collapse': 'Ciutkan',
  'common.copy': 'Salin',
  'common.copied': 'Disalin',
  'common.datepicker.prevMonth': 'Previous month', // en-fallback
  'common.datepicker.nextMonth': 'Next month', // en-fallback
  'common.datepicker.prevYear': 'Previous year', // en-fallback
  'common.datepicker.nextYear': 'Next year', // en-fallback
  'common.datepicker.prevYears': 'Previous years', // en-fallback
  'common.datepicker.nextYears': 'Next years', // en-fallback
  'common.datepicker.selectMonth': 'Select month', // en-fallback
  'common.datepicker.selectYear': 'Select year', // en-fallback
  'common.datepicker.enterManually': 'Enter date manually', // en-fallback
  'common.datepicker.typeDate': 'Type a date', // en-fallback
  'common.datepicker.dialog': 'Date picker', // en-fallback
  'common.datepicker.clearDate': 'Clear date', // en-fallback
  'common.success': 'Berhasil',
};
export default common;
